# KYC Approval Lifecycle

This guide documents every state a holder can be in on the KYC registry, every transition between those states, and the role required for each transition. It is written for verifiers, registry admins, and reviewers who need to reason about what a given call will do to a holder's record.

The source of truth is [`contracts/kyc-registry/src/lib.rs`](../contracts/kyc-registry/src/lib.rs). If this document and the contract disagree, the contract is authoritative. Please open an issue so this document can be corrected.

Related guides:

- [KYC expiry-reminder operating checklist](kyc-expiry-reminder-checklist.md): what to do before, at, and after an approval expires
- [Jurisdiction and tier guidance](kyc-jurisdiction-tier-guidance.md): which tier and jurisdiction values to write at approval time
- [Verifier roster review worksheet](kyc-verifier-roster-review.md): periodic review of who can perform the transitions below
- [Contract API reference: KYC Registry](contract-api-reference.md#kyc-registry): method signatures, data structures, and error codes

---

## Table of Contents

1. [Stored status and derived state](#1-stored-status-and-derived-state)
2. [Holder states](#2-holder-states)
3. [Roles](#3-roles)
4. [Transitions](#4-transitions)
5. [What each transition writes](#5-what-each-transition-writes)
6. [Behaviors that are easy to miss](#6-behaviors-that-are-easy-to-miss)
7. [Contract and test cross-reference](#7-contract-and-test-cross-reference)
8. [Assumptions](#8-assumptions)
9. [Validation record](#9-validation-record)

---

## 1. Stored status and derived state

The registry tracks a holder's lifecycle in two layers. Mixing them up is the most common source of confusion.

| Layer | Type | Where it lives | Values |
|---|---|---|---|
| **Stored status** | `KycStatus` | `KycRecord.status` in persistent storage, key `KycStatus(Address)` | `Pending`, `Approved`, `Rejected`, `Revoked` |
| **Derived state** | `KycState` | Computed on every call to `get_kyc_state`. It is never stored. | `Missing`, `Approved`, `Expired`, `Revoked`, `Rejected`, `Pending` |

`get_kyc_state` derives the state as follows:

| Stored record | Condition | Derived `KycState` |
|---|---|---|
| None | No record under `KycStatus(addr)` | `Missing` |
| `status = Approved` | `expiry == 0`, or `expiry > ledger timestamp` | `Approved` |
| `status = Approved` | `expiry != 0` and `expiry <= ledger timestamp` | `Expired` |
| `status = Revoked` | none | `Revoked` |
| `status = Rejected` | none | `Rejected` |
| `status = Pending` | none | `Pending` |

**`Expired` is not a stored status.** No transaction moves a holder into `Expired`. A record stays `status = Approved`, and the derived state changes once the ledger timestamp reaches `expiry`. "Ledger timestamp" is the close time of the ledger the call executes in (`env.ledger().timestamp()`), not your local clock.

`is_approved(addr)` returns `true` only when the derived state is `Approved`.

---

## 2. Holder states

| State | How a holder gets here | `is_approved` | Compliance-engine denial reason when the holder is a transfer party |
|---|---|---|---|
| `Missing` | Never written. This is the starting state for every address. | `false` | `FromKycMissing` / `ToKycMissing` |
| `Approved` | `approve` or `approve_batch` with `expiry = 0` or a future `expiry` | `true` | none: the KYC check passes |
| `Expired` | Time passes until the ledger timestamp is at or past a non-zero `expiry` | `false` | `FromKycExpired` / `ToKycExpired` |
| `Revoked` | `revoke`, `revoke_batch`, or `revoke_all_by_verifier` | `false` | `FromKycRevoked` / `ToKycRevoked` |
| `Rejected` | `reject` | `false` | `FromKycRejected` / `ToKycRejected` |
| `Pending` | **No current entry point writes `Pending`.** See note below. | `false` | `FromKycPending` / `ToKycPending` |

**About `Pending`.** The `KycStatus::Pending` variant exists, and the compliance engine maps it to a denial reason. However, no public method persists a record with `status = Pending`. The only place the contract constructs a `Pending` value is the internal `get_record_or_default` helper. `reject` and `revoke` then overwrite that status before writing the record. Treat `Pending` as reserved: do not build operational procedures that expect to observe it. If a future contract version starts writing it, update this table.

Asset-token transfers deny a holder in any state other than `Approved`. The order in which the compliance engine reports KYC denials is documented under [Denial reason precedence](contract-api-reference.md#compliance-engine).

---

## 3. Roles

Admin membership and verifier membership are independent lists. An address can hold one, both, or neither.

| Role | How the role is granted | Lifecycle powers |
|---|---|---|
| **Admin** | `initialize` (first admin), then `add_admin` or `propose_admin` + `accept_admin` | Manage the verifier list (`add_verifier`, `remove_verifier`). Bulk-revoke a verifier's subjects (`revoke_all_by_verifier`). Read any subject's full record (`get_full_record`). |
| **Verifier** | `add_verifier`, called by an admin | Every per-subject transition: `approve`, `approve_batch`, `reject`, `revoke`, `revoke_batch`, `update_tier` |
| **Subject** | Any address | Read its own full record (`get_full_record` with `requester == subject`). A subject cannot change its own state. |
| **Anyone** | No role | Plain reads: `is_approved`, `get_kyc_state`, `get_record`, `get_record_opt`, `get_tier`, `get_lifecycle_history`, `get_lifecycle_count`, `get_expiring_soon`, `get_subjects_by_verifier`, `get_verifier_log` |

An admin who is not also a verifier cannot approve, reject, revoke, or change a tier. Calls fail with `NotVerifier` (error code 2). The helper scripts in [`scripts/admin/`](../scripts/admin/) pass the admin identity as `--verifier`, so that admin must also be added as a verifier for them to work.

Every write method calls `require_auth()` on the acting address (`verifier` or `caller`) before checking membership.

---

## 4. Transitions

Rows are the holder's derived state before the call. Cells give the state after the call succeeds, or the error the call fails with. "Approved (renewed)" means the record is overwritten with the new `tier`, `expiry`, `jurisdiction`, and `verifier` supplied by the call.

| From \ action | `approve` / `approve_batch` | `reject` | `revoke` | `revoke_batch` | `update_tier` | `revoke_all_by_verifier(V)` | Time passes |
|---|---|---|---|---|---|---|---|
| **Missing** | Approved | Rejected¹ | Revoked¹ | Revoked¹ | ✗ `NoRecord` (4) | No effect² | No effect |
| **Approved** | Approved (renewed) | Rejected | Revoked, or ✗ `InvalidRevokeTier` (16)³ | Revoked | Approved, new tier⁴ | Revoked if listed under V² | Expired, once ledger time ≥ `expiry` (non-zero `expiry` only) |
| **Expired** | Approved (renewed) | Rejected | Revoked, or ✗ `InvalidRevokeTier` (16)³ | Revoked | Expired, new tier⁴ ⁵ | Revoked if listed under V² | No effect |
| **Revoked** | Approved (renewed) | Rejected | Revoked (new history entry)³ | Revoked (new history entry) | ✗ `NotApproved` (3) | No effect | No effect |
| **Rejected** | Approved (renewed) | Rejected (new history entry) | Revoked³ | Revoked | ✗ `NotApproved` (3) | No effect | No effect |

Required role: `revoke_all_by_verifier` needs an admin. Every other column needs a verifier. "Time passes" needs no transaction.

Footnotes:

1. **Terminal record on a missing subject.** `reject` and `revoke` on an address with no record create one with `tier = 0`, `expiry = 0`, `jurisdiction = ""` (empty), and `verifier` set to the caller. The holder moves from `Missing` to `Rejected` or `Revoked`, and `get_record` stops panicking for that address.
2. **`revoke_all_by_verifier(V)` scope.** It walks the `VerifierSubjects(V)` index, not `KycRecord.verifier`. It revokes only entries whose stored status is `Approved`, which includes `Expired`. It processes at most the first 50 entries of that index. See [§6](#6-behaviors-that-are-easy-to-miss) for two consequences that matter during an incident.
3. **`revoke` tier guard.** `revoke` fails with `InvalidRevokeTier` (16) when the stored `tier` is greater than 2. `revoke_batch`, `reject`, and `revoke_all_by_verifier` have no tier guard. See [tier guidance](kyc-jurisdiction-tier-guidance.md#3-what-the-contract-enforces).
4. **`update_tier` guard.** `new_tier` must be `0`, `1`, or `2`. Any other value fails with `InvalidTier` (13) and leaves the record unchanged. `update_tier` keeps `expiry`, `jurisdiction`, and `verifier` as they are.
5. **`update_tier` does not renew.** An expired holder's stored status is still `Approved`, so `update_tier` succeeds, but the holder stays `Expired`. To bring an expired holder back to `Approved`, call `approve` with a new future `expiry` (or `0`).

Input validation for `approve` and `approve_batch`, applied before anything is written:

- `jurisdiction` must be exactly two ASCII uppercase letters `A`–`Z`. Otherwise the call fails with `InvalidJurisdiction` (5).
- `expiry` must be `0` or strictly greater than the current ledger timestamp. Otherwise the call fails with `InvalidExpiry` (14).
- `approve_batch` accepts 1–20 entries. An empty batch fails with `EmptyBatch` (15), and more than 20 fails with `BatchTooLarge` (11). A failing entry fails the whole batch, and no entry is written.
- `tier` is **not** validated by `approve` or `approve_batch`. See [tier guidance](kyc-jurisdiction-tier-guidance.md).

`revoke_batch` accepts 0–20 entries. An empty list succeeds and writes nothing. More than 20 fails with `BatchTooLarge` (11).

---

## 5. What each transition writes

| Call | `KycRecord` fields changed | Lifecycle history (`KycTransition.kind`) | Verifier log (`get_verifier_log`, `get_full_record`) | Expiry index (`get_expiring_soon`) | Event topic |
|---|---|---|---|---|---|
| `approve` | All fields: `status = Approved`, plus `verifier`, `tier`, `expiry`, `jurisdiction` from the call | `Approve` | `"approve"` | Indexed when `expiry != 0`. Cleared when `expiry == 0`. | `approved` |
| `approve_batch` | Same as `approve`, per entry | `Approve` per entry | `"approve"` per entry | Same as `approve` | `approved` per entry, then `batch_app` |
| `reject` | `status = Rejected`. Other fields kept. | `Reject` | `"reject"` | Cleared | `rejected` |
| `revoke` / `revoke_batch` | `status = Revoked`. Other fields kept. | `Revoke` | `"revoke"` | Cleared | `revoked` per subject |
| `update_tier` | `tier` only | `TierUpdate` | **Not written** | Unchanged | `tier_upd` |
| `revoke_all_by_verifier` | `status = Revoked` | `Revoke`, with `verifier` set to the **bulk-revoked verifier V**, not the admin who called | **Not written** | **Not cleared**. Revoked subjects are still filtered out of `get_expiring_soon` by their status. | `revoked` per subject, then `bulk_rvkd` with `(V, revoked_count)` |

Field semantics that follow from this table:

- **`KycRecord.verifier`** is the verifier of the most recent `approve`. `reject`, `revoke`, `revoke_batch`, and `update_tier` do not change it. The exception is `reject` or `revoke` on a `Missing` subject, which sets it to the caller. To find who performed the latest action, read the last entry of `get_lifecycle_history`, not `KycRecord.verifier`.
- **Lifecycle history** (`get_lifecycle_history`, `get_lifecycle_count`) is the complete per-subject audit trail. It is append-only, gapless (`seq` 0, 1, 2, …), and records every successful transition, including repeats such as two revokes in a row. `model_version` is `1` for every entry written by the current contract.
- **Verifier log** covers only `approve`, `reject`, and `revoke` (including the batch forms). Do not use it as a complete audit trail.

---

## 6. Behaviors that are easy to miss

Each item below was confirmed by reading the contract, then exercising it in a local unit test (see [§9](#9-validation-record)). None of them changes during this documentation work.

1. **Removing a verifier does not touch its approvals.** After `remove_verifier`, every holder that verifier approved stays `Approved` until the approval expires, is renewed, or is revoked. The removed address can no longer act (`NotVerifier`). An admin can still call `revoke_all_by_verifier` on it.
2. **`revoke_all_by_verifier` revisits the same 50 entries.** The `VerifierSubjects(V)` index is never pruned, and each call processes entries `0..min(len, 50)`. A second call therefore revokes nothing new, even when holders at index 50 or later are still `Approved`. Treat `revoked = 0` in the `bulk_rvkd` event as "nothing left in the first 50", not "nothing left". Revoke the rest with `revoke` or `revoke_batch`. The [roster worksheet](kyc-verifier-roster-review.md#6-removing-or-bulk-revoking-a-verifier) shows how to find them.
3. **`revoke_all_by_verifier` also hits holders that another verifier re-approved.** A holder approved by verifier A and later re-approved by verifier B stays in A's index. Calling `revoke_all_by_verifier(A)` revokes that holder, even though `KycRecord.verifier` is now B.
4. **Renewal overwrites every field.** `approve` on an existing holder replaces `tier`, `expiry`, `jurisdiction`, and `verifier`. Read the current record with `get_record` first, and pass the values you intend to keep.
5. **Passing `expiry = 0` on renewal removes the expiry.** The holder becomes a permanent approval and drops out of `get_expiring_soon`. This is covered by `test_renew_finite_expiry_approval_with_zero_clears_expiry`.
6. **The expiry boundary is inclusive.** At the exact second `ledger timestamp == expiry`, the holder is already `Expired`. This is covered by `test_approved_at_boundary_expiry_is_expired` and `test_expiry_boundary_one_second_before_at_and_after`.
7. **Approval expiry and storage TTL are different clocks.** `expiry` is a business rule evaluated against ledger time. Separately, the persistent `KycStatus(Address)` entry has a Soroban storage TTL that is extended on write but not on plain reads. See [storage-patterns.md](storage-patterns.md) (`KycStatus(Address)`, Issues 8 and 9) for that risk. A permanent approval (`expiry = 0`) still has a storage TTL.

---

## 7. Contract and test cross-reference

Names below were checked against `contracts/kyc-registry/src/lib.rs` and `contracts/kyc-registry/src/test.rs` at the commit listed in [§9](#9-validation-record).

| Lifecycle behavior | Contract entry point(s) | Covering test(s) in `test.rs` |
|---|---|---|
| Missing → Approved | `approve` | `test_add_verifier_and_approve`, `test_get_kyc_state_approved_returns_approved` |
| Missing is reported consistently by every read | `get_kyc_state`, `is_approved`, `get_record_opt`, `get_tier` | `test_never_seen_all_read_methods_consistent`, `test_get_kyc_state_missing_returns_missing` |
| Missing → Rejected / Revoked creates a terminal record | `reject`, `revoke` | `test_reject_without_existing_record_creates_terminal_record`, `test_revoke_without_existing_record_creates_terminal_record` |
| Approved → Expired, boundary inclusive | `is_approved`, `get_kyc_state` | `test_expiry_makes_approval_inactive`, `test_approved_at_boundary_expiry_is_expired`, `test_expiry_boundary_one_second_before_at_and_after`, `test_get_kyc_state_approved_but_expired_returns_expired` |
| `expiry = 0` never expires | `approve` | `test_no_expiry_never_expires`, `test_zero_expiry_subject_remains_approved_after_time_advance` |
| Expiry at or before now is rejected | `approve` (`validate_expiry`) | `test_approve_rejects_expiry_equal_to_now` |
| Renewal, including clearing expiry | `approve` | `test_renew_finite_expiry_approval_with_zero_clears_expiry`, `test_double_approve_records_both_transitions` |
| Approved → Revoked / Rejected | `revoke`, `reject` | `test_revoke_and_reject`, `test_get_kyc_state_revoked_returns_revoked`, `test_get_kyc_state_rejected_returns_rejected` |
| Revoked after expiry stays inactive | `revoke` | `test_revoked_after_expiry_is_still_inactive` |
| Any approve makes the subject Approved | `approve` | `test_any_approve_makes_subject_approved` |
| Tier change only when Approved, only 0–2 | `update_tier` | `test_update_tier_requires_approved_status`, `test_update_tier_rejects_invalid_tier_without_mutation`, `test_tier_validation_boundary_cases` |
| `revoke` tier guard; `approve` stores tier > 2 | `revoke`, `approve` | `test_revoke_rejects_invalid_tier_without_state_change`, `test_approve_stores_tier_above_max_and_revoke_rejects_it` |
| Batch limits and all-or-nothing behavior | `approve_batch`, `revoke_batch` | `test_approve_batch_at_maximum_of_20_succeeds`, `test_approve_batch_one_over_maximum_returns_batch_too_large`, `test_approve_batch_empty_returns_empty_batch_error`, `test_approve_batch_size_boundary_rejects_oversized_without_partial_state`, `test_revoke_batch_empty_succeeds_with_no_side_effects`, `test_revoke_batch_one_over_maximum_returns_batch_too_large` |
| Jurisdiction validation | `approve`, `approve_batch` | `test_approve_rejects_jurisdiction_*`, `test_approve_*_jurisdiction_no_mutation`, `test_batch_approve_rejects_invalid_jurisdiction` |
| Bulk revoke by verifier | `revoke_all_by_verifier` | `test_revoke_all_by_verifier_revokes_approved_subjects`, `test_revoke_all_at_cap`, `test_revoke_all_by_verifier_records_lifecycle`, `test_non_admin_cannot_revoke_all_by_verifier` |
| Removed verifier cannot act | `remove_verifier` | `test_remove_verifier`, `test_verifier_cannot_approve_after_removal`, `test_removed_verifier_cannot_revoke` |
| Lifecycle history is gapless and matches the record | `record_transition` (internal) | `test_seq_numbers_are_gapless`, `test_record_always_matches_latest_lifecycle_entry`, `test_lifecycle_kinds_are_correct_in_order`, `test_lifecycle_history_rejects_duplicate_sequence_key` |

The [§6](#6-behaviors-that-are-easy-to-miss) behaviors below have **no committed test**. They were checked with temporary local tests that were not committed:

- §6.1: approvals survive `remove_verifier`
- §6.2: the bulk revoke never reaches index 50 or later
- §6.3: the bulk revoke hits a holder re-approved by another verifier
- §5: `KycRecord.verifier` is unchanged by `reject`, `revoke`, and `update_tier`
- §5: `update_tier` and the bulk revoke do not write the verifier log
- §4 footnote 5: `update_tier` on an expired holder

§6.2 and §6.3 describe current behavior that a maintainer may want to change. A test pinning them was deliberately not added, so that a future fix is not blocked by a test asserting the old behavior.

---

## 8. Assumptions

- The contract described is the `kyc-registry` crate at the commit in [§9](#9-validation-record), with `LIFECYCLE_MODEL_VERSION = 1`. Schema migrations (`migrate_schema`) change storage layout, not the lifecycle rules described here.
- "Transfer denied" refers to asset tokens that call the compliance engine's `evaluate_transfer`, or the registry's `is_approved`, as the contracts in this repository do. A third-party token integrating the registry may behave differently.
- Error codes are the `KycError` discriminants in `lib.rs`.
- No real addresses or personal data appear in this document. All addresses are placeholders.

---

## 9. Validation record

| Item | Detail |
|---|---|
| Date | 2026-12-17 |
| Commit inspected | `8b4aea5` (`main`) |
| Unit tests | `cargo test -p kyc-registry`: 152 passed, 0 failed (local, macOS, cargo 1.95.0) |
| Interface check | `cargo build -p kyc-registry --target wasm32v1-none --release`, then `stellar contract info interface --wasm target/wasm32v1-none/release/kyc_registry.wasm` (stellar-cli 26.0.0). Parameter names in this guide match the built interface. |
| Behavior probes | The undocumented-by-test behaviors in §7 were exercised as temporary tests in `contracts/kyc-registry/src/test.rs`. All passed. They were then removed, and `test.rs` was restored byte-for-byte. |
| Not exercised | No CLI command was submitted to testnet or mainnet. Network-dependent behavior, such as storage TTL archival, is described from source and existing docs only. |
| Reviewer | _Pending: a KYC-registry maintainer should confirm §2–§6 before this guide is cited in compliance material._ |
