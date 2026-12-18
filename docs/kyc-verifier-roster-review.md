# KYC Verifier Roster Review Worksheet

This is a repeatable procedure for reviewing who can write KYC records, and a worksheet for recording the result. Run it on a schedule and after any event that changes trust in a verifier. Each run produces a review record that a second person can check.

Audience: KYC registry admins, and the reviewer who signs off the result.

Related guides:

- [KYC approval lifecycle](kyc-approval-lifecycle.md): what verifiers can do to a holder
- [Incident response, §3 Compromised Verifier Response](incident-response.md#3-compromised-verifier-response): use that runbook instead of this worksheet when a key may be compromised
- [Mainnet deployment: Onboarding KYC Verifiers](mainnet-deployment.md#onboarding-kyc-verifiers)

---

## Table of Contents

1. [Verifier categories](#1-verifier-categories)
2. [When to run a review](#2-when-to-run-a-review)
3. [Before you start](#3-before-you-start)
4. [Review procedure](#4-review-procedure)
5. [Actions by category](#5-actions-by-category)
6. [Removing or bulk-revoking a verifier](#6-removing-or-bulk-revoking-a-verifier)
7. [Worksheet template](#7-worksheet-template)
8. [Assumptions and validation record](#8-assumptions-and-validation-record)

---

## 1. Verifier categories

**On-chain, the registry knows exactly one fact about a verifier: whether its address is in the verifier list** (`verifier_list_pub`). It has no concept of a verifier expiry date or a backup verifier. Those categories exist only in your off-chain **verifier register**: the document that records who each verifier is, who authorized them, and until when. This worksheet reconciles the two.

| Category | Definition | On-chain listed? | Can write KYC records? |
|---|---|---|---|
| **Active** | Listed in the register as authorized, with an "authorized until" date in the future | Yes | Yes |
| **Revoked** (removed) | Authorization withdrawn, and `remove_verifier` has been called | No | No |
| **Expired** | The register's "authorized until" date has passed (for example, the agreement or accreditation lapsed), but the address may still be on-chain | Must become No | **Yes, until removed.** The contract does not expire verifiers. |
| **Backup** | Authorized in the register as standby. Record which mode it uses: **pre-registered** (already on-chain, so it can act immediately) or **cold** (not on-chain; `add_verifier` is run at activation). | Pre-registered: Yes. Cold: No. | Pre-registered: Yes. Cold: No. |

Two consequences drive most of the review:

- **An expired verifier keeps full power until an admin removes it.** Finding expired verifiers that are still listed is the main purpose of this review.
- **Removing a verifier does not revoke its approvals.** Holders it approved stay `Approved` until they expire, are renewed, or are revoked. See [lifecycle §6.1](kyc-approval-lifecycle.md#6-behaviors-that-are-easy-to-miss). Every removal therefore needs a decision about those holders.

A pre-registered backup is an extra live key. Count it as active for key-custody purposes.

---

## 2. When to run a review

These cadences are suggestions. Record the cadence your deployment adopts in the worksheet header.

| Trigger | Scope |
|---|---|
| Scheduled, for example quarterly | Full procedure |
| A verifier's "authorized until" date is within the next 30 days | Steps 4.2–4.4 for that verifier; plan renewal of the authorization or activation of a backup |
| A person with access to a verifier key leaves, or custody changes | Full procedure for that verifier |
| Suspected key compromise | Stop. Follow [incident-response.md §3](incident-response.md#3-compromised-verifier-response) first, then record the outcome here. |
| Before a mainnet deployment or contract migration | Full procedure |

Keep at least one active verifier and one backup at all times. The contract allows an empty verifier list, but then no one can approve or renew, and every time-limited approval will eventually lapse.

---

## 3. Before you start

```bash
export KYC_ID=<kyc-registry-contract-id>
export NETWORK=testnet          # or mainnet
export IDENTITY=<any-funded-identity>   # used only to build simulations for reads
```

- All read steps below use `--send=no`. The CLI simulates the call and returns the result without signing or submitting a transaction.
- Write steps (`add_verifier`, `remove_verifier`, `revoke_all_by_verifier`) need an **admin** identity, passed as `--caller`.
- Have the current verifier register open. Never paste key material, seed phrases, or personal data into the worksheet. Identify people by role or alias, and shorten addresses to the first and last four characters (for example `GABC…WXYZ`) unless the full address is needed for an action.

---

## 4. Review procedure

### 4.1 Export the on-chain verifier list

```bash
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- verifier_count

# Page through the list, 20 per call (the contract caps limit at 20)
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_verifiers --start 0 --limit 20
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_verifiers --start 20 --limit 20
# ...until a page returns fewer than 20 addresses

# Or read the whole list in one call
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- verifier_list_pub
```

Check that the number of addresses returned equals `verifier_count`. If it does not, record the mismatch and stop for maintainer review.

### 4.2 Reconcile against the register

For every on-chain address, find its register row and assign a [category](#1-verifier-categories). Flag these cases:

- **On-chain but not in the register.** Unknown verifier. Treat it as a potential incident.
- **On-chain and Expired or Revoked in the register.** Must be removed. See [§5](#5-actions-by-category).
- **Active in the register but not on-chain.** Either onboarding was never completed, or the address was removed without the register being updated.
- **Admin addresses that are also verifiers.** The `scripts/admin/` helpers rely on this. It is allowed, but list it explicitly so the dual role is a deliberate choice.

Also check the admin list (`get_admins`). Admins are not verifiers, but they control the verifier list.

### 4.3 Measure each verifier's footprint

For each verifier in any category, including removed ones that still have holders:

```bash
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_subjects_by_verifier --verifier "G...VERIFIER" --start 0 --limit 50
# repeat with --start 50, 100, ... until a page returns fewer than 50 addresses
```

`get_subjects_by_verifier` returns the `VerifierSubjects` index. That index only grows: it lists every holder whose record was ever written with this verifier as `KycRecord.verifier`, including holders since revoked or re-approved by someone else. To count holders the verifier is actually responsible for now, check each one:

```bash
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_record --addr "G...HOLDER"
```

A holder counts as **currently approved by this verifier** when `status` is `Approved` **and** `verifier` equals this verifier. Record two numbers: the index size and the currently-approved count.

### 4.4 Check recent activity

```bash
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- verifier_log_count
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_verifier_log --start <count-50> --limit 50
```

The verifier log is global. Filter it by the `verifier` field. It records `approve`, `reject`, and `revoke` only. `update_tier` and `revoke_all_by_verifier` do not appear in it. For a complete per-holder trail, use `get_lifecycle_history`. Flag any activity by a verifier after its "authorized until" date.

---

## 5. Actions by category

| Category | Action | Decision to record |
|---|---|---|
| Active | None on-chain. Confirm the "authorized until" date and the backup arrangement. | Next review date |
| Expired, still on-chain | `remove_verifier` ([§6](#6-removing-or-bulk-revoking-a-verifier)) | What happens to its currently-approved holders: (a) leave them until their approvals expire, (b) re-verify them under an active verifier with `approve`, or (c) revoke them |
| Revoked, still has approved holders | Same decision as Expired | Same |
| Revoked, holders all resolved | None | None |
| Backup, cold | Confirm the address and key custody are still valid. No on-chain change. | Activation procedure owner |
| Backup, pre-registered | Treat as Active for key custody | Confirm it is still needed on-chain |
| Unknown on-chain address | Escalate. Consider [incident-response.md §3](incident-response.md#3-compromised-verifier-response). | Incident reference |

**Activating a cold backup:**

```bash
stellar contract invoke --source-account "$ADMIN_IDENTITY" --network "$NETWORK" \
  --id "$KYC_ID" -- add_verifier --caller "G...ADMIN" --verifier "G...BACKUP_VERIFIER"
```

Or run `bash scripts/admin/add-verifier.sh G...BACKUP_VERIFIER`, which reads `VITE_KYC_REGISTRY_ID` and `ADMIN_IDENTITY` from `frontend/.env` and the environment. `add_verifier` is idempotent: adding an address already in the list changes nothing and emits no event. A new addition emits an `add_vrf` event.

---

## 6. Removing or bulk-revoking a verifier

```bash
stellar contract invoke --source-account "$ADMIN_IDENTITY" --network "$NETWORK" \
  --id "$KYC_ID" -- remove_verifier --caller "G...ADMIN" --verifier "G...VERIFIER"
```

`remove_verifier` **emits no event**. Record the transaction hash in the worksheet as evidence, then confirm with `verifier_list_pub` that the address is gone.

If you decided to revoke the verifier's holders, be aware of two limits of `revoke_all_by_verifier` (see [lifecycle §6](kyc-approval-lifecycle.md#6-behaviors-that-are-easy-to-miss)):

1. **It only ever reaches the first 50 index entries.** The index is not pruned, so repeat calls revisit the same 50, and a `bulk_rvkd` event with `revoked = 0` does **not** mean every holder is revoked. If step 4.3 showed more than 50 index entries, revoke the holders at index 50 and later explicitly. An **active** verifier submits `revoke_batch` with up to 20 addresses per call.
2. **It revokes holders that another verifier has since re-approved.** Before running it, compare the index from step 4.3 with each holder's `KycRecord.verifier`. If a holder should keep a re-approval from a different verifier, do not use the bulk call. Revoke the intended holders with `revoke_batch` instead.

```bash
# Revoke specific holders (run by an active verifier, max 20 per call)
stellar contract invoke --source-account "verifier-identity" --network "$NETWORK" \
  --id "$KYC_ID" -- revoke_batch --verifier "G...ACTIVE_VERIFIER" \
  --subjects '["G...HOLDER_1","G...HOLDER_2"]'
```

After any revocation, re-run step 4.3 and confirm that the currently-approved count for the removed verifier is what you decided it should be.

---

## 7. Worksheet template

Copy this section into your operating records for each review. The filled row is a **synthetic example**.

**Header**

| Field | Value |
|---|---|
| Review date (UTC) | `YYYY-MM-DD` |
| Network / `KYC_ID` | `testnet` / `C…` |
| Trigger | Scheduled / authorization expiry / custody change / pre-deployment |
| Adopted cadence | e.g. quarterly |
| Preparer (role) | |
| Second reviewer (role) | |
| `verifier_count` / addresses returned | `n` / `n` |
| Admin list (`get_admins`) reviewed | Yes / No |

**Roster**

| Alias | Address (shortened) | Category | On-chain listed | Authorized until | Index size (4.3) | Currently approved (4.3) | Last log activity (4.4) | Action | Tx hash / evidence |
|---|---|---|---|---|---|---|---|---|---|
| verifier-a _(example)_ | `GAAA…AAAA` | Active | Yes | 2027-06-30 | 12 | 9 | 2026-12-01 | None | none |
| verifier-b _(example)_ | `GBBB…BBBB` | Expired | Yes → No | 2026-11-30 | 64 | 40 | 2026-11-28 | `remove_verifier`; 40 holders re-verified by verifier-a | `<tx hash>` |
| verifier-c _(example)_ | `GCCC…CCCC` | Backup (cold) | No | 2027-12-31 | 0 | 0 | none | Custody confirmed | none |

**Findings and sign-off**

- [ ] Every on-chain verifier has a register row
- [ ] No Expired or Revoked verifier remains on-chain
- [ ] Every removal has a recorded decision for its currently-approved holders
- [ ] Bulk revocations were checked against the 50-entry limit and against re-approvals by other verifiers
- [ ] At least one active verifier and one backup exist
- [ ] No secrets or personal data in this record

Preparer: `<role>` / date. Second reviewer: `<role>` / date.

---

## 8. Assumptions and validation record

**Assumptions**

- The verifier register (names, "authorized until" dates, and backup mode) is maintained off-chain by the deployment. This repository does not provide one.
- Suggested cadences are operational defaults, not requirements. Adjust and record them per deployment.
- CLI flag names are the contract parameter names from `stellar contract info interface`. Commands were not submitted to a network. `--send=no` is a stellar-cli 26 option, so older CLIs may need `--is-view` instead.

**Correction made alongside this worksheet:** [`scripts/admin/add-verifier.sh`](../scripts/admin/add-verifier.sh) passed `--admin`, but the contract parameter is `caller`. The script now passes `--caller`. The `add_verifier` and `remove_verifier` examples in [mainnet-deployment.md](mainnet-deployment.md) were missing `--caller` and now include it. [incident-response.md §3](incident-response.md#3-compromised-verifier-response) now warns about the 50-entry bulk-revoke limit.

**Validation record**

| Item | Detail |
|---|---|
| Date | 2026-12-17 |
| Commit inspected | `8b4aea5` (`main`) |
| Sources checked | `add_verifier`, `remove_verifier`, `get_verifiers`, `verifier_list_pub`, `verifier_count`, `get_subjects_by_verifier`, `get_verifier_log`, `revoke_all_by_verifier`, `revoke_batch`, and `write_record` in `contracts/kyc-registry/src/lib.rs`; `scripts/admin/add-verifier.sh`; `docs/incident-response.md` §3; `docs/mainnet-deployment.md` |
| Tests | `cargo test -p kyc-registry`: 152 passed. The behaviors in §1 and §6 (approvals survive removal, the 50-entry bulk limit, re-approvals hit by the bulk revoke, the verifier log omitting `update_tier` and bulk revoke) were confirmed with temporary local tests that were not committed. |
| Interface check | `stellar contract info interface --wasm target/wasm32v1-none/release/kyc_registry.wasm` shows `add_verifier(caller, verifier)`, `remove_verifier(caller, verifier)`, `revoke_all_by_verifier(caller, verifier)` |
| Not exercised | No network invocation of any command in this worksheet |
| Reviewer | _Pending: a registry admin should confirm the category definitions match the deployment's verifier agreements._ |
