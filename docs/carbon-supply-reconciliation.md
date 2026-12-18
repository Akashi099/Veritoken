# Carbon Supply Reconciliation Procedure

This document defines the repeatable procedure for reconciling the circulating
supply of the `carbon-credit-token` contract over a defined reporting period.
The goal is to confirm that minted, transferred, held, and permanently retired
units are internally consistent and that the on-chain accounting identity holds.

For the unit convention (1 token = 1 tCO2e, `decimals() == 0`) see
[carbon-credit-token.md](carbon-credit-token.md).  
For rolling back a misconfigured contract state, see
[rollback-and-recovery.md](rollback-and-recovery.md).  
For the full contract entry points and error codes, see
[contract-api-reference.md](contract-api-reference.md).

---

## Accounting identity

The core invariant that must hold at the **end of every reporting period**:

```
cumulative_minted = total_supply + total_retired
```

Where:

- **cumulative_minted** — the sum of all `mint` amounts ever accepted by the
  contract.  Derived as `total_supply + total_retired` because the contract
  does not store a separate cumulative counter; every minted unit is either
  still in circulation (`total_supply`) or permanently retired (`total_retired`).
- **total_supply** — read from `total_supply()`: units currently held across all
  balances.  Decreases on `retire`, `batch_retire`, `retire_on_behalf`, and
  `batch_retire_on_behalf`; increases on `mint`.  Transfer does not change it.
- **total_retired** — read from `total_retired()`: units permanently burned.
  Strictly increases; never decreases.

A reconciliation passes when `total_supply + total_retired` is consistent with
the sum of all individual holder balances and the total retirement receipt amounts.
It fails if any discrepancy is found.

---

## Prerequisites

```bash
export ADMIN_KEY=<your-admin-keypair-name>   # registered in Stellar CLI
export NETWORK=testnet                        # or mainnet
export CARBON_ID=<carbon-credit-token-contract-id>
```

The reconciliation commands are read-only (`simulate_transaction` / `--send no`
equivalents).  No funds move and no admin key signature is required for the read
phase.  `ADMIN_KEY` is only needed if you use the optional admin calls at the
end.

---

## Step 1 — Read the contract-level counters

Run all three reads and record the output before examining individual balances
or receipts.

```bash
# Total circulating supply
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- total_supply

# Total permanently retired (monotonically increasing)
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- total_retired

# Number of retirement receipts written
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- retirement_count
```

Record the three values:

| Variable | Contract call | Recorded value |
|---|---|---|
| `S` — total_supply | `total_supply()` | |
| `R` — total_retired | `total_retired()` | |
| `N` — retirement_count | `retirement_count()` | |

The accounting identity expressed in terms of these variables is:

```
S + R  =  cumulative_minted
```

---

## Step 2 — Verify the accounting identity holds

Confirm:

```
total_supply + total_retired = cumulative_minted
```

Since the contract has no `cumulative_minted()` call, derive it from the
holder-balance sum (Step 3) and the receipt sum (Step 4).  After completing
those steps, fill in the check table:

| Check | Expected | Actual | Pass / Fail |
|---|---|---|---|
| `total_supply` == sum of all holder balances | — | — | |
| `total_retired` == sum of all receipt amounts | — | — | |
| `retirement_count` == number of receipt entries | `N` | — | |

A pass on all three rows confirms the invariant.

---

## Step 3 — Verify the holder balance sum

There is no on-chain `get_all_holders` call.  Enumerate known holder addresses
from your off-chain registry (or from `mint` / `transfer` event history) and
sum their balances.

```bash
# Balance for one holder (repeat for each known address)
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- balance \
  --id "G...HOLDER_ADDRESS"
```

**Sum rule:**

```
sum(balance(addr) for addr in all_known_holders)  =  total_supply
```

If the sum is less than `total_supply`, there are holder addresses missing from
your registry.  Review `mint` and `transfer` event history to find them.  
If the sum is greater than `total_supply`, a double-count or stale address is
present — re-derive the holder list from on-chain events only.

**Note:** The contract does not expose a holder list.  Maintaining the external
holder registry is a reconciliation prerequisite.  The compliance engine's
`holder_count()` can be used as a quick sanity check that the number of
non-zero-balance addresses is consistent with expectations, but it does not
replace a full balance sum.

---

## Step 4 — Verify the retirement receipt sum

Paginate through all receipts using `get_receipts` and sum the `amount` field.

```bash
# Page 0: receipts at indices 0–99
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- get_receipts \
  --start 0 \
  --limit 100
```

Repeat with `--start 100`, `--start 200`, etc. until the returned vector is
empty (indicates you have read past `retirement_count`).

**Sum rule:**

```
sum(receipt.amount for receipt in get_receipts(0..N))  =  total_retired
```

If the sum does not match `total_retired`, the most likely cause is a gap in
pagination (missed a page boundary) or an `append_retirement_receipt` call
whose amount was not reflected in a balance deduction.  Recount with fresh
pagination before escalating.

---

## Step 5 — Spot-check receipts with `verify_receipt`

For a representative sample of receipt indices (at minimum: index 0, the last
index `N-1`, and any indices flagged during the amount sum), call
`verify_receipt`:

```bash
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- verify_receipt \
  --index 0
```

Expected response fields and their pass criteria:

| Field | Pass criterion |
|---|---|
| `valid` | `true` |
| `amount` | Positive integer matching the stored receipt |
| `timestamp` | Non-zero Unix timestamp |
| `serial` | `<project_id>-<index>` (e.g. `VCS-1234-0`) |
| `retiree` | Known Stellar address in the holder registry |

A receipt where `valid = false` requires investigation.  Call `get_receipt` for
the same index and compare the raw fields:

```bash
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- get_receipt \
  --index <index>
```

The only way `verify_receipt` returns `valid = false` for an in-range index is
if `amount == 0` or `timestamp == 0`.  The contract rejects `retire` calls with
`amount <= 0` (`CarbonError::InvalidAmount`), so an `amount = 0` receipt can
only come from a direct `append_retirement_receipt` call with `amount = 0`
(also rejected) or a data integrity issue.  Escalate if found.

---

## Step 6 — Check beneficiary index consistency (optional, for audit-grade runs)

For each beneficiary address that appears in the receipt set (via
`beneficiary_address` field), confirm that `get_receipts_by_beneficiary` returns
the same receipts as a manual filter of the global receipt list:

```bash
stellar contract invoke \
  --id "$CARBON_ID" \
  --network "$NETWORK" \
  -- get_receipts_by_beneficiary \
  --beneficiary "G...BENEFICIARY_ADDRESS" \
  --start 0 \
  --count 100
```

The returned receipts must be a subset of the global receipt list and their
amounts must be included in the `total_retired` sum from Step 4.  Duplicates in
the per-beneficiary index would cause a double-count; the duplicate guard in
`index_beneficiary_receipt` prevents this, but a spot-check on a known
multi-retirement beneficiary confirms the guard is operating correctly.

---

## Step 7 — Record the reconciliation result

Create a file `snapshot/carbon-reconciliation-<date>.json` with the following
structure (use synthetic values in examples; never include real keys or personal
data):

```json
{
  "contract_id": "CCARBONEXAMPLEID000000000000000000000000000000000000000000",
  "network": "testnet",
  "reporting_period_start": "2026-01-01T00:00:00Z",
  "reporting_period_end": "2026-12-31T23:59:59Z",
  "reconciliation_date": "2027-01-05",
  "total_supply": 42000,
  "total_retired": 18000,
  "cumulative_minted_derived": 60000,
  "retirement_count": 37,
  "holder_balance_sum": 42000,
  "receipt_amount_sum": 18000,
  "checks": {
    "supply_matches_holder_sum": true,
    "retired_matches_receipt_sum": true,
    "count_matches_receipt_entries": true
  },
  "discrepancies": [],
  "performed_by": "REDACTED",
  "environment_notes": "Read-only simulation; no transactions submitted. Ledger sequence at time of read not recorded (network-dependent).",
  "review_requested_from": "carbon-contract-maintainer"
}
```

Replace every value with real figures.  Use `REDACTED` or a role name for
`performed_by`; do not include the admin key name or any private information.

---

## Step 8 — Escalation criteria

Pause all transfers and escalate to a contract maintainer if any of the
following are true after recounting:

- `total_supply + total_retired` does not equal the holder balance sum plus the
  receipt amount sum.
- Any receipt has `valid = false` for a reason other than an index out of range.
- `retirement_count` does not match the number of receipt entries paginated.
- A beneficiary index returns receipts not present in the global receipt list.

To pause:

```bash
stellar contract invoke \
  --id "$CE_ID" \
  --source "$ADMIN_KEY" \
  --network "$NETWORK" \
  -- pause
```

Where `CE_ID` is the linked compliance engine contract ID.  Pausing blocks all
`mint`, `transfer`, and `retire` operations on the token.  See
[rollback-and-recovery.md](rollback-and-recovery.md) for the full pause and
recovery sequence.

---

## Assumptions and limitations recorded for reproducibility

- **No cumulative mint counter on-chain.** `cumulative_minted` is derived as
  `total_supply + total_retired`.  An alternative derivation from `mint` event
  history was considered but rejected: event history is network-dependent and
  may not be available for all ledger ranges on testnet.  The on-chain
  derivation is authoritative and reproducible without archive access.

- **Holder list is off-chain.** The contract does not expose a paginated holder
  list.  The balance-sum check in Step 3 depends on an external holder registry
  maintained by the operator.  An incomplete registry will cause the sum to fall
  short of `total_supply` without indicating a contract bug.

- **`append_retirement_receipt` does not deduct a balance.** This admin-only
  entry point writes a receipt and increments `total_retired` without touching
  `total_supply` or any holder balance.  It is used to record off-chain
  retirements on-chain.  Reconciliation must account for this: if
  `append_retirement_receipt` was called, `total_retired` will exceed the sum of
  `retire` / `batch_retire` amounts, which is expected and correct.  Document any
  such calls in the reconciliation record.

- **Network-dependent behavior not verified.** Ledger timestamps and sequence
  numbers are network-specific.  Commands that read state are marked as not
  network-verified in this procedure; only the data shape and invariants are
  asserted here.

- **Subject-matter review required before financial reporting.** The accounting
  identity described here is an on-chain data consistency check.  It does not
  constitute a legal or regulatory carbon retirement audit.  A qualified reviewer
  must confirm that the off-chain project credentials, registry records, and
  jurisdiction-specific retirement standards are satisfied before the figures in
  the reconciliation record are used in a compliance or financial report.
