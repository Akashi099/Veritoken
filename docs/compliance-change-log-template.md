# Jurisdiction and Blocklist Change Log Template

Use this template to record every change to a deployment's **address
blocklist** or **blocked-jurisdiction list** in the `compliance-engine`
contract: who asked for it, who approved it, when it took effect, which
addresses or jurisdictions it touched, and, if it was reversed, why.

The contract keeps some of this history on-chain, but not all of it (see
[What the contract records for you](#what-the-contract-records-for-you)). The
log fills the gaps and links each on-chain transaction to an approved request.

Related documents:

- [Compliance rule inventory template](compliance-rule-inventory-template.md):
  the per-deployment snapshot of the current rules, lists, and owners.
- [Rollback and Recovery Guide](rollback-and-recovery.md#2-compliance-config-rollback):
  commands for reversing a compliance change.
- [Contract error-code catalog](contract-error-catalog.md): what holders see
  when a blocklist or jurisdiction rule denies them.

---

## Rules for using this log

- **One entry per change request.** A request may touch several addresses or
  jurisdictions; list each one in the entry.
- **No personal or KYC data.** Record Stellar addresses, ISO country codes, and
  internal case or ticket IDs only. Do not record names, documents, sanctions
  screening details, or the reason a specific person was blocked; put those in
  the access-controlled case system and reference its ID here.
- **Separate requester and approver.** The contract does not enforce this:
  any call signed by the engine's admin key succeeds. Separation of duties is
  an operating control that this log makes visible.
- **UTC timestamps** in ISO 8601 (`2026-12-17T14:05:00Z`). Record the ledger
  sequence and ledger close time for the effective time.
- **Store the log outside the repository,** in an access-controlled location
  your compliance owner chooses, with the deployment's
  [rule inventory](compliance-rule-inventory-template.md). Do not commit filled
  logs to this repository.

---

## What the contract records for you

These behaviors come from `contracts/compliance-engine/src/lib.rs`. They
decide what evidence exists on-chain and what you must capture yourself.

| Function | Signer | Takes effect | Event emitted | Policy history record | Repeat or absent call |
|---|---|---|---|---|---|
| `add_to_blocklist(addr)` | Engine admin | Immediately, in the ledger that includes the transaction (no time-lock) | `blocked` with the address | Yes, `BlocklistAdd` | Address already listed: returns with **no** event and **no** new record |
| `remove_from_blocklist(addr)` | Engine admin | Immediately | **None** | Yes, `BlocklistRemove` | Address not listed: returns with no record |
| `add_blocked_jurisdiction(jurisdiction)` | Engine admin | Immediately | `jur_add` with the code | **No** | Code already listed: list unchanged, event still emitted |
| `remove_blocked_jurisdiction(jurisdiction)` | Engine admin | Immediately | `jur_rem` with the code | **No** | Code not listed: list unchanged, event still emitted |

Consequences for the log:

- **Effective time** is the close time of the ledger that included the
  transaction. For blocklist changes it is also the `activation_timestamp` of
  the new policy record. Jurisdiction changes write no policy record, so take
  the time from the transaction itself (Stellar RPC `getTransaction`, or a
  block explorer for the network).
- **Blocklist history records have an empty description.** The policy record
  does not say who asked or why. This log is the only link between the
  on-chain record and the approval.
- **Jurisdiction codes are not validated by the engine.** It compares the
  stored string exactly against the `jurisdiction` in each party's KYC record,
  which the KYC registry stores as two uppercase letters. `us` or `USA` would be
  accepted but would never match anyone. Always use the uppercase ISO 3166-1
  alpha-2 code.
- **A non-empty blocked-jurisdiction list also denies parties with no KYC
  record.** Once any jurisdiction is blocked, the engine treats a party without
  a KYC record as jurisdiction-blocked.
- **Known interaction with `rwa-token` minting.** `rwa-token` `mint` to an
  address with a zero balance asks the engine whether the token contract
  itself may send to the recipient. The token contract has no KYC record, so
  once **any** jurisdiction is blocked, minting to new holders on `rwa-token`
  fails with `TransferBlocked` (3). Minting to existing holders and transfers
  between approved holders are not affected. This was confirmed with a
  temporary local unit test (see the [validation record](#validation-record)).
  Include it in the impact check before adding the first blocked jurisdiction.
- **Blocklist wins over allowlist.** An address on both lists is denied, and
  `add_to_allowlist` rejects a blocklisted address with
  `BlocklistedAddressOnAllowlist` (11).

---

## Procedure

The shell variables follow the
[Incident Response Runbook prerequisites](incident-response.md#prerequisites).
Calls that only read state (`is_blocklisted`, `get_blocklist`, and so on) are
simulated by the Stellar CLI and do not submit a transaction.

### 1. Request and approve

1. The requester opens an entry with the change ID, network, contract ID,
   change type, affected addresses or jurisdictions, and justification
   reference.
2. A different person approves the entry and records the approval time and
   planned effective time.

### 2. Capture the before state

```bash
# Per affected address
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- is_blocklisted --addr "G...AFFECTED"

# Whole-list state
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- blocklist_count
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- get_blocked_jurisdictions
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- policy_version_count
```

For the impact check, simulate a representative transfer for each affected
party with `evaluate_transfer` (see the
[error-code catalog](contract-error-catalog.md#how-to-read-a-contract-error)).
For jurisdiction changes, also check the KYC jurisdiction of known holders, and
review the `rwa-token` minting interaction above.

### 3. Execute

```bash
# Blocklist (wrapper scripts read frontend/.env and ADMIN_IDENTITY)
bash scripts/veritoken-cli.sh compliance blocklist add "G...AFFECTED"
bash scripts/veritoken-cli.sh compliance blocklist remove "G...AFFECTED"

# Blocked jurisdictions (no wrapper script; invoke directly)
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- add_blocked_jurisdiction --jurisdiction "XX"
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- remove_blocked_jurisdiction --jurisdiction "XX"
```

Record each transaction hash. The wrapper scripts take their network and
contract ID from `frontend/.env`. Before running them, confirm that file points
at the deployment named in the entry.

Optionally, link the change to the on-chain policy history by appending the
change ID (and nothing else) as a governance comment. The comment is public and
permanent:

```bash
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- append_policy_record --comment "CL-2026-0042"
```

### 4. Verify and record

Repeat the reads from step 2 and record the after state. For blocklist
changes, read the new policy record:

```bash
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- get_current_policy_version
```

If `policy_version_count` did not increase after a blocklist change, the call
was a no-op: the address was already listed (for an add) or not listed (for a
remove). Record that outcome; do not repeat the call.

### 5. Roll back (if needed)

A rollback is a new, opposite change, so it gets its own approval. Fill in the
rollback section of the original entry, run the opposite function, and repeat
step 4. See
[Rollback and Recovery Guide §2](rollback-and-recovery.md#2-compliance-config-rollback).

---

## Template

Copy this block for each change request.

```markdown
### Change <CHANGE-ID>

| Field | Value |
|---|---|
| Change ID | |
| Status | Requested / Approved / Executed / Verified / Rolled back / Rejected |
| Network | testnet / mainnet / standalone |
| Compliance engine contract ID | |
| Change type | Blocklist add / Blocklist remove / Jurisdiction block / Jurisdiction unblock |
| Requester (role and internal ID, no personal data) | |
| Request time (UTC) | |
| Justification reference (case or ticket ID) | |
| Approver (role and internal ID) | |
| Approval time (UTC) | |
| Planned effective time (UTC) | |
| Executed by (role and internal ID) | |
| Actual effective time (UTC ledger close time) | |
| Ledger sequence | |
| Transaction hash(es) | |
| Policy version after change (blocklist only) | |
| Governance comment appended (yes/no, version) | |

#### Affected addresses

| Address | Action | `is_blocklisted` before | `is_blocklisted` after | Notes |
|---|---|---|---|---|
| | add / remove | | | |

#### Affected jurisdictions

| ISO 3166-1 alpha-2 code | Action | List before | List after |
|---|---|---|---|
| | block / unblock | | |

#### Impact check (before execution)

- [ ] `evaluate_transfer` simulated for each affected party; expected result recorded
- [ ] For jurisdiction changes: known holders in the jurisdiction reviewed
- [ ] For the first blocked jurisdiction: `rwa-token` minting to new holders reviewed
- [ ] Holder communication needed? (yes/no, reference)

#### Verification (after execution)

- [ ] After-state reads match the intended state
- [ ] Blocklist changes: `policy_version_count` increased, or a no-op was recorded
- [ ] Representative `evaluate_transfer` result matches expectation

#### Rollback

| Field | Value |
|---|---|
| Rollback reason | |
| Rollback requester | |
| Rollback approver | |
| Rollback effective time (UTC) and ledger | |
| Rollback transaction hash(es) | |
| Post-rollback verification | |
```

---

## Example entry (synthetic)

All values below are synthetic. Addresses are shortened placeholders, not real
accounts.

| Field | Value |
|---|---|
| Change ID | CL-2026-0042 |
| Status | Rolled back |
| Network | testnet |
| Compliance engine contract ID | `C...EXAMPLE` |
| Change type | Blocklist add |
| Requester | Compliance analyst, staff ID `CA-07` |
| Request time (UTC) | 2026-12-01T09:10:00Z |
| Justification reference | Case `CASE-1180` |
| Approver | Compliance lead, staff ID `CL-02` |
| Approval time (UTC) | 2026-12-01T09:40:00Z |
| Planned effective time (UTC) | 2026-12-01T10:00:00Z |
| Executed by | Operator, staff ID `OP-03` |
| Actual effective time (UTC) | 2026-12-01T10:02:15Z |
| Ledger sequence | 1234567 |
| Transaction hash(es) | `a1b2...c3d4` |
| Policy version after change | 12 |
| Governance comment appended | Yes, version 13 (`CL-2026-0042`) |

| Address | Action | `is_blocklisted` before | `is_blocklisted` after | Notes |
|---|---|---|---|---|
| `G...EXAMPLE01` | add | false | true | |

| Field | Value |
|---|---|
| Rollback reason | Case `CASE-1180` closed as a false positive after review |
| Rollback requester | Compliance analyst, `CA-07` |
| Rollback approver | Compliance lead, `CL-02` |
| Rollback effective time (UTC) and ledger | 2026-12-03T15:20:40Z, ledger 1268901 |
| Rollback transaction hash(es) | `e5f6...a7b8` |
| Post-rollback verification | `is_blocklisted` = false; policy version 14 (`BlocklistRemove`) |

---

## Validation record

| Item | Value |
|---|---|
| Source revision reviewed | `main` at `8b4aea5` |
| Behavior table | Read from `add_to_blocklist`, `remove_from_blocklist`, `add_blocked_jurisdiction`, `remove_blocked_jurisdiction`, and `evaluate_transfer_inner` in `contracts/compliance-engine/src/lib.rs`; consistent with the existing tests `test_duplicate_blocklist_add_is_noop`, `test_remove_absent_blocklist_entry_is_noop`, and `test_blocklist_remove_creates_blocklist_remove_version` |
| `rwa-token` minting interaction | Confirmed with a temporary unit test (not committed): with `KP` blocked and the recipient approved as `US`, `mint` to a zero-balance recipient returned `RwaError::TransferBlocked`; `mint` to an existing holder and `transfer` between approved holders succeeded. Command: `cargo test -p rwa-token --features testutils <test-name>` |
| CLI argument names | Match the contract parameter names (`addr`, `jurisdiction`, `comment`) |
| Network behavior | Not exercised. No testnet or mainnet transactions were submitted for this template. |

**Assumptions.** The engine has a single admin address that signs every
change. If your deployment puts that admin behind a multisig or custody
service, record each signer's approval in the approver fields.
