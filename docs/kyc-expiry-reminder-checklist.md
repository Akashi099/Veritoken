# KYC Expiry-Reminder Operating Checklist

This checklist describes how to monitor time-limited KYC approvals and what to do before, at, and after each one expires. It is written for verifiers and operations staff who keep holders able to transact without letting stale approvals linger.

Related guides:

- [KYC approval lifecycle](kyc-approval-lifecycle.md): how `Approved` becomes `Expired`, and what renewal does
- [Jurisdiction and tier guidance](kyc-jurisdiction-tier-guidance.md): choosing an expiry policy per tier and jurisdiction
- [Verifier roster review](kyc-verifier-roster-review.md): making sure a verifier is available to renew
- [Contract API reference: KYC Registry](contract-api-reference.md#kyc-registry)

---

## Table of Contents

1. [How expiry works](#1-how-expiry-works)
2. [Monitoring cadence](#2-monitoring-cadence)
3. [Before expiry](#3-before-expiry)
4. [At expiry](#4-at-expiry)
5. [After expiry](#5-after-expiry)
6. [Query and command reference](#6-query-and-command-reference)
7. [Expiry index housekeeping](#7-expiry-index-housekeeping)
8. [Run checklist template](#8-run-checklist-template)
9. [Assumptions and validation record](#9-assumptions-and-validation-record)

---

## 1. How expiry works

| Fact | Detail |
|---|---|
| Field | `KycRecord.expiry`, in Unix seconds |
| `expiry = 0` | Never expires. The holder is not listed by `get_expiring_soon` and needs no reminders. |
| Expired when | The ledger timestamp is greater than or equal to `expiry`. The boundary second is already expired. |
| Clock | The close time of the ledger the call executes in, not wall-clock time. Ledger time advances in steps of roughly 5 seconds and can differ slightly from your machine's clock. |
| What changes at expiry | Nothing is written. `get_kyc_state` starts returning `Expired`, and `is_approved` starts returning `false`. The stored status stays `Approved`. |
| Effect on transfers | Transfers to or from the holder are denied. The compliance engine reports `FromKycExpired` or `ToKycExpired`, which asset tokens surface as their KYC error (for example `KycNotApproved`). |
| Renewal | `approve` again with a new future `expiry` (or `0`). There is no separate renew method. |
| Earliest valid `expiry` | Strictly after the current ledger timestamp, or `approve` fails with `InvalidExpiry` (14). Leave a margin for submission latency. |

**Approval expiry is not storage TTL.** Separately from `expiry`, the persistent `KycStatus(Address)` entry has a Soroban storage TTL. It is extended when the record is written, not when it is read. This affects permanent approvals too. See [storage-patterns.md](storage-patterns.md) (`KycStatus(Address)`, Issues 8 and 9). This checklist covers only the `expiry` field.

**The frontend uses a 30-day warning window.** The dashboard's `KycExpiryPanel` shows "⚠ KYC expiring soon" when an approval expires within 30 days, measured with the browser's clock. The cadence below starts at T-30 so that operators begin before holders see that banner.

---

## 2. Monitoring cadence

"T" is the holder's `expiry`. These cadences are suggested defaults. Record the ones your deployment adopts in the [run template](#8-run-checklist-template).

| When | Query | Purpose |
|---|---|---|
| **Weekly** | `get_expiring_soon` with a 30-day window (`2592000` s) | Find holders entering the T-30 stage |
| **Daily** | `get_expiring_soon` with a 7-day window (`604800` s) | Track T-7 to T-1 and confirm renewals landed |
| **Daily** | `get_kyc_state` for each holder in the previous day's snapshot | Detect holders that passed T without renewal |
| **Each run** | Save the returned list (address, `expiry`, `tier`, `jurisdiction`, `verifier`) | `get_expiring_soon` stops listing a holder once it expires, so your saved list is the only way to follow up afterwards |

`get_expiring_soon` returns only holders whose stored status is `Approved` and whose `expiry` falls in `(now, now + within_seconds]`. It never returns holders that are already expired, have `expiry = 0`, or are revoked or rejected.

---

## 3. Before expiry

| Stage | Action | Done when |
|---|---|---|
| **T-30** | Notify the holder, through your own off-chain channel, that re-verification is due. Open a renewal task assigned to an **active** verifier ([roster review](kyc-verifier-roster-review.md)). Confirm the tier and jurisdiction the holder should keep ([tier guidance](kyc-jurisdiction-tier-guidance.md)). | Task opened and holder notified |
| **T-14** | Chase missing evidence. Escalate if the holder has not responded. | Evidence received, or escalation recorded |
| **T-7** | Confirm the renewal can be submitted: evidence is complete, the verifier is active and its "authorized until" date is after T, and the new `expiry` is chosen per the register. | Renewal scheduled |
| **T-1** | Final check against the 7-day query. Save the list of holders still due to expire in the next 24 hours; this list drives §5. Decide for each: renew now, or let it lapse. | Snapshot saved |

**Submitting a renewal.** Renewal overwrites `tier`, `expiry`, `jurisdiction`, and `verifier`. Read the record first and carry forward the values you intend to keep:

```bash
# 1. Read the current record
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_record --addr "G...HOLDER"

# 2. Renew with the same tier and jurisdiction and a new expiry
#    (1893456000 = 2030-01-01T00:00:00Z)
stellar contract invoke --source-account "verifier-identity" --network "$NETWORK" \
  --id "$KYC_ID" -- approve \
  --verifier "G...ACTIVE_VERIFIER" \
  --subject "G...HOLDER" \
  --tier 1 \
  --expiry 1893456000 \
  --jurisdiction GB

# 3. Confirm
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_kyc_state --addr "G...HOLDER"
```

To renew up to 20 holders in one transaction, use `approve_batch`. If any entry has an invalid jurisdiction or expiry, the whole batch fails and nothing is written. Fix the entry and resubmit.

Renewal by a different verifier than the original sets `KycRecord.verifier` to the renewing verifier. That is expected.

To convert a time-limited approval into a permanent one, renew with `--expiry 0`, but only where your register allows permanent approvals.

---

## 4. At expiry

There is no on-chain action at T. From the first ledger whose timestamp is at or past `expiry`:

- [ ] `get_kyc_state` returns `Expired`, and `is_approved` returns `false`.
- [ ] The holder can neither send nor receive the deployment's asset tokens.
- [ ] The holder no longer appears in `get_expiring_soon`.
- [ ] Support staff know that a holder reporting failed transfers at this point needs renewal, not a technical fix. See [troubleshooting.md: `KycNotApproved`](troubleshooting.md#kycnotapproved-error-code-2-on-transfer).

If a renewal was submitted moments before T but landed after it, the holder is briefly `Expired`, then `Approved` again once the renewal executes. Nothing else needs to happen.

---

## 5. After expiry

Work from the T-1 snapshot (§3), because expired holders cannot be listed by any registry query.

| Stage | Action | Done when |
|---|---|---|
| **T+1** | Run `get_kyc_state` for each holder in the snapshot. `Approved` means the renewal landed, so close the task. `Expired` means it is still open. | Every snapshot entry classified |
| **T+7** | For each still-`Expired` holder, contact them again, or decide to close the case. | Decision recorded |
| **T+30** | Close out each remaining case. Either leave it `Expired`, or `revoke` it if your policy requires an explicit terminal record. | Every case closed |

Notes for the close-out decision:

- **Leaving a holder `Expired` is functionally safe.** They cannot transfer. Revoking adds a `Revoke` entry to the lifecycle history and makes the end state explicit, which some audit policies prefer.
- `revoke` works on an expired holder. It fails only if the stored tier is above 2 ([tier guidance §3](kyc-jurisdiction-tier-guidance.md#3-what-the-contract-enforces)), in which case use `revoke_batch`.
- **`update_tier` does not renew.** It succeeds on an expired holder, because the stored status is still `Approved`, but the holder stays `Expired`.
- A holder who returns later is re-approved with `approve` like any renewal.

---

## 6. Query and command reference

```bash
export KYC_ID=<kyc-registry-contract-id>
export NETWORK=testnet
export IDENTITY=<any-funded-identity>
```

**List holders expiring in the next 7 days, 50 per page:**

```bash
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_expiring_soon --within_seconds 604800 --start 0 --limit 50
# If 50 results come back, repeat with --start 50, 100, ... until a page has fewer than 50.
```

- `limit` is capped at 50. `start` skips that many matching results.
- Run the pages back to back and de-duplicate by `addr`. The result set can change between calls if approvals are written in between.
- Each result is `{ addr, record }`, where `record` is the full `KycRecord`.

| Window | `--within_seconds` |
|---|---|
| 1 day | `86400` |
| 7 days | `604800` |
| 14 days | `1209600` |
| 30 days | `2592000` |

**Check one holder:**

```bash
stellar contract invoke --source-account "$IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- get_kyc_state --addr "G...HOLDER"
```

**Convert a UTC date to an `expiry` value:**

```bash
# macOS / BSD date
date -u -j -f "%Y-%m-%dT%H:%M:%SZ" 2030-01-01T00:00:00Z +%s   # 1893456000
# GNU date (Linux)
date -u -d 2030-01-01T00:00:00Z +%s                            # 1893456000
```

**Helper script and dashboard.** `bash scripts/admin/check-kyc.sh <ADDRESS>` prints a holder's full record, including `expiry`. The dashboard's KYC panel shows the connected holder a countdown based on the browser clock.

---

## 7. Expiry index housekeeping

`get_expiring_soon` reads per-day buckets (`ExpiryBucket(epoch_day)`, where `epoch_day = expiry / 86400`). Buckets for past days are no longer useful. An admin can delete them with `compact_expiry_buckets`. This is optional storage housekeeping; it does not affect any holder's approval.

```bash
# epoch day for "yesterday" in UTC: a safe upper bound
BEFORE_DAY=$(( $(date -u +%s) / 86400 - 1 ))

# Simulate first
stellar contract invoke --source-account "$ADMIN_IDENTITY" --network "$NETWORK" --send=no \
  --id "$KYC_ID" -- compact_expiry_buckets \
  --caller "G...ADMIN" --before_day "$BEFORE_DAY" --max_buckets 100
```

- **`before_day` must not be later than the current epoch day.** Every bucket with a day below `before_day` is deleted, including buckets for future days. A too-large value removes upcoming expiries from `get_expiring_soon`, so reminders would silently stop. The records themselves are unaffected.
- `max_buckets` is capped at 100 deletions per call. The contract keeps a cursor, so repeated calls continue where the last one stopped.
- Run the simulation, check the result, and submit (drop `--send=no`) only if the simulation succeeds. The first call on a long-running deployment scans forward from day 0, so check its resource cost in simulation.

---

## 8. Run checklist template

Copy this into your operating records for each daily or weekly run. Use shortened addresses (`GABC…WXYZ`) and no personal data.

```markdown
### KYC expiry run: YYYY-MM-DD (UTC)

- Network / KYC_ID: testnet / C…
- Run type: daily (7-day window) / weekly (30-day window)
- Adopted cadence: T-30 / T-14 / T-7 / T-1 / T+1 / T+7 / T+30 (edit if different)
- Operator (role):

- [ ] `get_expiring_soon` run with window ____ s; pages fetched: __; holders found: __
- [ ] Result list saved to: <internal location>
- [ ] New T-30 holders: renewal tasks opened and assigned to an active verifier
- [ ] T-7 holders: renewal readiness confirmed
- [ ] T-1 snapshot saved
- [ ] Previous snapshot re-checked with `get_kyc_state`: renewed __ / still expired __
- [ ] T+30 cases closed (left expired __ / revoked __)
- [ ] Any renewal or revocation tx hashes recorded
- [ ] No secrets or personal data in this record
```

---

## 9. Assumptions and validation record

**Assumptions**

- Holder notification happens off-chain, through channels this repository does not provide.
- The T-30 through T+30 cadence is a suggested default, aligned with the frontend's 30-day banner. Deployments with short-lived approvals (under 30 days) should scale the stages down.
- CLI flag names are the contract's parameter names (`within_seconds`, `before_day`, `max_buckets`) as reported by `stellar contract info interface`. Commands were not submitted to a network. `--send=no` is a stellar-cli 26 option, so older CLIs may need `--is-view` instead.

**Validation record**

| Item | Detail |
|---|---|
| Date | 2026-12-17 |
| Commit inspected | `8b4aea5` (`main`) |
| Sources checked | `approve`, `validate_expiry`, `is_approved`, `get_kyc_state`, `get_expiring_soon`, `compact_expiry_buckets`, and `write_record` in `contracts/kyc-registry/src/lib.rs`; the compliance-engine KYC denial reasons; `frontend/src/components/dashboard/KycExpiryPanel.tsx` (30-day window) |
| Tests | `cargo test -p kyc-registry`: 152 passed. The existing tests `test_get_expiring_soon_returns_only_approved_within_window`, `test_expiry_boundary_one_second_before_at_and_after`, `test_renew_finite_expiry_approval_with_zero_clears_expiry`, `test_revoked_subject_excluded_from_expiry_scan`, and `test_compact_expiry_buckets` cover the core behavior. The window edges (`expiry == now + window` included, one second more excluded, already-expired excluded) and `update_tier` on an expired holder were confirmed with temporary local tests that were not committed. |
| Date arithmetic | `1893456000` was confirmed as 2030-01-01T00:00:00Z with `date -u -r 1893456000` and `python3`. Window values were computed as days × 86400. |
| Not exercised | No network invocation. The `compact_expiry_buckets` resource cost on a long-running deployment was not measured. |
| Reviewer | _Pending: operations owner to confirm the cadence fits the deployment's approval durations._ |
