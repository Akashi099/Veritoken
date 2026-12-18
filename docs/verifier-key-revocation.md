# Verifier-Key Revocation Runbook

Use this runbook to take a KYC verifier out of service in the `kyc-registry`
without unexpectedly blocking holders from transferring. It covers two cases:

- **[A. Planned retirement](#a-planned-retirement)** — the key is not
  compromised. Goal: no holder loses access.
- **[B. Compromised key](#b-compromised-key)** — the key may have issued bad
  approvals. Goal: stop new approvals at once, revoke what the key approved,
  then restore legitimate holders.

The [Incident Response Runbook §3](incident-response.md#3-compromised-verifier-response)
links here for the detailed revocation steps. To decide *whether* a verifier
should be retired, use the
[Verifier Roster Review](kyc-verifier-roster-review.md); for every KYC state
and transition, see the [Approval Lifecycle](kyc-approval-lifecycle.md).

> **Compliance note.** Whether a holder approved by a retired or compromised
> verifier may keep trading, or must be re-verified, is a compliance decision.
> This runbook shows how to carry out that decision on-chain. It does not make
> the decision.

---

## How the registry behaves

Read this before you act. Each behavior is pinned by a test in
`contracts/kyc-registry/src/test.rs`.

| # | Behavior | Why it matters | Test |
|---|---|---|---|
| 1 | `remove_verifier` stops the address from calling `approve`, `approve_batch`, `reject`, `revoke`, `revoke_batch`, and `update_tier` (error `NotVerifier`, `2`). It does **not** change any KYC record: holders it approved stay `Approved` and can keep transferring. | Removal alone causes no holder disruption, and it also does not undo bad approvals. | `test_remove_verifier_leaves_existing_approvals_active` |
| 2 | `revoke_all_by_verifier` is admin-only and still works after the verifier has been removed. | You can remove a compromised key first, then revoke. | `test_revoke_all_by_verifier_works_after_verifier_removed` |
| 3 | `revoke_all_by_verifier` reads only the **first 50 entries** of the verifier's subject index, on every call. The index never shrinks, so calling it again never reaches entry 51 or later. | Repeating the call until it revokes 0 subjects does **not** mean every subject is revoked. Entries past 50 need `revoke_batch` (step B4). | `test_revoke_all_by_verifier_never_reaches_subjects_past_cap` |
| 4 | The index (`get_subjects_by_verifier`) keeps every subject the verifier ever wrote a record for, even after another verifier re-approves that subject. `revoke_all_by_verifier` revokes any of those that are currently `Approved`, and records the revocation under the old verifier. | A bulk revoke can revoke holders that a trusted verifier has since re-verified. Never run it after you have restored holders. | `test_revoke_all_by_verifier_revokes_subject_reapproved_by_other_verifier` |
| 5 | `revoke` refuses records with tier above `2` (error `InvalidRevokeTier`, `16`). `revoke_batch` does not check the tier. | If `revoke` fails with `16`, use `revoke_batch` with that one subject. | `test_revoke_rejects_tier_above_two_but_revoke_batch_succeeds` |
| 6 | `revoke` and `revoke_batch` need a **registered verifier's** signature. Registry admins are not verifiers unless they were added as one. | Revoking past the 50-entry window needs a trusted verifier key, not just the admin key. | `test_admin_cannot_revoke_batch_without_verifier_role` |

Also from the source (`contracts/kyc-registry/src/lib.rs`):

- `add_verifier` emits an `add_vrf` event. `remove_verifier` emits **no**
  event. Record the removal transaction hash yourself, and confirm the result
  with `verifier_list_pub`.
- `revoke_all_by_verifier` emits one `revoked` event per subject and one
  `bulk_rvkd` event with `(verifier, revoked_count)`. It writes lifecycle
  history but not the verifier log (`get_verifier_log`).
- A revoked holder keeps their token balance. Their transfers fail with the
  token's `KycNotApproved` code until a verifier approves them again; see the
  [Transfer-Denial Troubleshooting Matrix](transfer-denial-troubleshooting.md#sender-kyc).

---

## Setup

```bash
export ADMIN_KEY=<registry-admin-identity>     # Stellar CLI identity of a kyc-registry admin
export NETWORK=testnet                          # or mainnet
export KYC_ID=<kyc-registry-contract-id>
export CE_ID=<compliance-engine-contract-id>
export ADMIN_ADDR="$(stellar keys address "$ADMIN_KEY")"

export VERIFIER=G...RETIRING_VERIFIER           # the verifier you are taking out of service
```

For steps that need a trusted verifier:

```bash
export TRUSTED_VERIFIER_KEY=<trusted-verifier-identity>
export TRUSTED_VERIFIER_ADDR="$(stellar keys address "$TRUSTED_VERIFIER_KEY")"
```

The subject lists you export below link addresses to KYC status. Store them
under your data-handling policy (see
[metadata-retention-policy.md](metadata-retention-policy.md)) and keep them
out of public tickets and chat.

---

## A. Planned retirement

### A1. Make sure another verifier is active

Holders approved by `$VERIFIER` will need someone to renew them when their
approvals expire.

```bash
stellar contract invoke --id "$KYC_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" \
  -- verifier_list_pub
```

If the list contains only `$VERIFIER`, add the replacement first:

```bash
# (writes) uses ADMIN_IDENTITY and frontend/.env; see scripts/admin/README.md
bash scripts/veritoken-cli.sh kyc add-verifier G...REPLACEMENT_VERIFIER
```

### A2. Remove the verifier

```bash
# (writes)
stellar contract invoke --id "$KYC_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" \
  -- remove_verifier \
  --caller "$ADMIN_ADDR" \
  --verifier "$VERIFIER"
```

Or, with `frontend/.env` configured, run
`bash scripts/veritoken-cli.sh kyc remove-verifier "$VERIFIER"`.

Record the transaction hash, because no event is emitted. Run `verifier_list_pub`
again and confirm that `$VERIFIER` is gone.

### A3. Leave existing approvals alone

That is the whole procedure. Holders keep their current approvals until they
expire (behavior 1). When an approval expires, the replacement verifier renews
it with `approve` after your normal renewal review. That re-attributes the
record to the replacement verifier.

**Do not** run `revoke_all_by_verifier` for a retired, non-compromised
verifier. It would block up to 50 holders who did nothing wrong.

If your policy requires every active approval to belong to an active verifier,
the replacement verifier must re-approve those holders with `approve`. Keep
their current `tier`, `expiry`, and `jurisdiction` from `get_record`. A
re-approval is a new attestation by the replacement verifier. Do it only when
that verifier may rely on the original KYC evidence.

---

## B. Compromised key

Do the steps in this order. Removing the verifier first closes the window in
which the key can approve new addresses.

### B1. Remove the verifier

```bash
# (writes)
stellar contract invoke --id "$KYC_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" \
  -- remove_verifier \
  --caller "$ADMIN_ADDR" \
  --verifier "$VERIFIER"
```

Record the transaction hash, then confirm with `verifier_list_pub`. From this
point the key cannot write KYC records. Approvals it already issued are
**still active** (behavior 1).

### B2. Decide whether to pause transfers

If fraudulent holders may be moving tokens right now, pause the compliance
engine ([Incident Response §1](incident-response.md#1-emergency-pause)). A
pause stops **every** holder, not just those approved by this verifier, so
weigh it against the disruption. Skip this step if the exposure is small.

```bash
# (writes)
stellar contract invoke --id "$CE_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" -- pause
```

### B3. Inventory the verifier's subjects

Page through the index in steps of 50 until a page comes back empty:

```bash
stellar contract invoke --id "$KYC_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" \
  -- get_subjects_by_verifier --verifier "$VERIFIER" --start 0 --limit 50
stellar contract invoke --id "$KYC_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" \
  -- get_subjects_by_verifier --verifier "$VERIFIER" --start 50 --limit 50
# ...continue with --start 100, 150, ... until the result is []
```

Save the addresses in index order, one per line, in a file such as
`verifier-subjects.txt`. Write down the total, `N`.

For each subject, `get_record --addr <subject>` shows the current `status` and
`verifier`. A subject whose `verifier` is no longer `$VERIFIER` was re-approved
by someone else after `$VERIFIER` touched it (behavior 4).

### B4. Revoke

Choose one path.

**Path 1 — Bulk (default).** Use this when revoking every currently approved
subject in the index is acceptable, including subjects another verifier
re-approved.

1. Revoke the first 50 index entries, once:

   ```bash
   # (writes)
   stellar contract invoke --id "$KYC_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" \
     -- revoke_all_by_verifier \
     --caller "$ADMIN_ADDR" \
     --verifier "$VERIFIER"
   ```

   The `bulk_rvkd` event reports how many subjects were revoked. Running the
   call again does nothing new (behavior 3).

2. If `N` is greater than 50, a trusted verifier revokes entries 51 to `N`
   with `revoke_batch`, at most 20 addresses per call:

   ```bash
   # (writes) one call per group of up to 20 addresses from lines 51..N of verifier-subjects.txt
   stellar contract invoke --id "$KYC_ID" --source-account "$TRUSTED_VERIFIER_KEY" --network "$NETWORK" \
     -- revoke_batch \
     --verifier "$TRUSTED_VERIFIER_ADDR" \
     --subjects '["G...SUBJECT_51","G...SUBJECT_52"]'
   ```

   `revoke_batch` sets the status to `Revoked` whatever it was before, so leave
   out subjects that are not currently `Approved`.

**Path 2 — Selective.** Use this when holders re-verified by a trusted
verifier must not be disrupted. Do not call `revoke_all_by_verifier` at all.
Build the list from B3, keeping only subjects whose `get_record` shows
`status` `Approved` **and** `verifier` equal to `$VERIFIER`. Revoke that list
with `revoke_batch` as in Path 1, step 2, in groups of 20.

### B5. Verify

For every address in `verifier-subjects.txt`, check `get_kyc_state --addr
<subject>`:

- Path 1: no subject is `Approved`.
- Path 2: no subject whose record still names `$VERIFIER` is `Approved`.

Spot-check one denied transfer with `evaluate_transfer` (see the
[matrix](transfer-denial-troubleshooting.md#step-1--get-the-exact-deny-reason)):
it should return `FromKycRevoked` or `ToKycRevoked`.

### B6. Review what the key did

Page through `get_verifier_log --start <n> --limit 50` and pick out entries
where `verifier` is `$VERIFIER`, from the suspected compromise time onward.
Look for:

- `approve` entries for addresses you did not onboard (fraudulent approvals)
- `revoke` or `reject` entries against legitimate holders (disruption caused
  by the attacker)

`update_tier` changes do not appear in the verifier log. Check
`get_lifecycle_history --subject <addr> --start 0 --limit 50` for
`TierUpdate` entries on affected subjects.

### B7. Restore legitimate holders

After compliance sign-off, a trusted verifier re-approves each legitimate
holder:

```bash
# (writes)
stellar contract invoke --id "$KYC_ID" --source-account "$TRUSTED_VERIFIER_KEY" --network "$NETWORK" \
  -- approve \
  --verifier "$TRUSTED_VERIFIER_ADDR" \
  --subject G...SUBJECT \
  --tier 1 \
  --expiry 0 \
  --jurisdiction US
```

Use the holder's real tier, expiry, and jurisdiction; the values above are
placeholders. `expiry` must be `0` or a future timestamp, otherwise the call
fails with `InvalidExpiry` (`14`). `approve_batch` takes up to 20 subjects per
call.

**After this step, never run `revoke_all_by_verifier` for `$VERIFIER` again.**
Restored holders are still in its index, and a second bulk call would revoke
any of them in the first 50 entries (behavior 4).

### B8. Resume and record

If you paused in B2, unpause once the incident owner agrees:

```bash
# (writes)
stellar contract invoke --id "$CE_ID" --source-account "$ADMIN_KEY" --network "$NETWORK" -- unpause
```

For the post-incident review, record:

- the `remove_verifier` transaction hash
- the `bulk_rvkd` count and every `revoke_batch` transaction hash
- `N`, how many subjects were revoked, and how many were restored

---

## Validation record

| Item | Evidence |
|---|---|
| Registry behaviors 1–6 | `cargo test -p kyc-registry`. The tests named in the table pass against the current source. |
| Function and argument names | Checked against `contracts/kyc-registry/src/lib.rs` (`remove_verifier(caller, verifier)`, `revoke_all_by_verifier(caller, verifier)`, `revoke_batch(verifier, subjects)`, `get_subjects_by_verifier(verifier, start, limit)`). |
| `veritoken-cli.sh kyc add-verifier` / `remove-verifier` | Run with a stub `stellar` binary on `PATH`. Both invoke the contract with `--caller` and `--verifier`. |
| Network behavior | **Not exercised.** No testnet or mainnet calls were made. The JSON array format for `--subjects` follows the Stellar CLI convention for `Vec` arguments and was not run on a network. |

**Review:** compliance and security wording needs maintainer review before
this runbook is used in a live incident.
