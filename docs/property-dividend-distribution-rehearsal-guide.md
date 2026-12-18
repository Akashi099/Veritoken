# Property Dividend Distribution Rehearsal Guide

This guide walks through a complete test distribution cycle for the `property-token` contract: preflight checks, snapshot of balances, distributing dividends, holder claims, and post-distribution reconciliation. Run it end-to-end on testnet before conducting a live distribution.

Sources: `contracts/property-token/src/lib.rs` (`deposit_dividend`, `claim_dividend`, `claim_rent_yield`, `claim_capital_return`, `pending_dividend`, `unclaimed_balance`, `get_distribution`, `get_dividend_history`, `dust_reserve`, `dividend_pool`, `holder_count`, `is_holder`), `contracts/property-token/src/test.rs`, and `docs/property-dividends.md`.

---

## Assumptions

- All examples use synthetic property IDs, amounts, and addresses. No real property, holder identity, or financial figure appears here.
- Amounts are in stroops (the Stellar native unit). The property token contract does not track a specific currency denomination for dividends; the deposited amount is whatever the caller supplies.
- The rehearsal uses testnet. Steps that require a funded identity or deployed contracts are marked accordingly.
- The contract is the source of truth. If any step here disagrees with `contracts/property-token/src/lib.rs`, the contract is correct.

---

## Phase 1 — Preflight

Before depositing a dividend, verify that the contract is in the correct state.

### 1.1 Confirm the contract is not paused

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- is_compliance_paused
```

A paused compliance engine will block any `mint` or `transfer` calls, though `deposit_dividend` itself does not check the compliance engine. If you plan to mint shares or transfer them as part of setup, confirm the engine is not paused first.

### 1.2 Confirm total shares and minted shares

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- total_shares

stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- dividend_deposit_count
```

`total_shares` returns the authorized share count from `PropertyMeta`. `deposit_dividend` will fail with `NoShares` if `total_shares = 0`.

**Record before proceeding:**

```
total_shares:            _______________________________________________
dividend_deposit_count before rehearsal: _______________________________
```

### 1.3 Read the current dividend pool

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- dividend_pool
```

This shows any previously deposited but unclaimed amount. A non-zero value means previous distributions have unclaimed balances. Confirm whether these are intentional (pending holder claims) or unexpected before adding a new deposit.

### 1.4 Read the dust reserve

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- dust_reserve
```

The dust reserve accumulates SCALE_FACTOR truncation remainders. A growing dust reserve across distributions is normal. It is not claimable by holders; the admin can withdraw it with `collect_dust_reserve`.

### 1.5 Confirm holder count

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- holder_count
```

A `holder_count` of 0 means no shares are currently held. A deposit when no shares are minted still succeeds (total_shares from `PropertyMeta` is used in arithmetic), but no holder will have a non-zero entitlement.

**Preflight record:**

```
dividend_pool (stroops): _______________________________________________
dust_reserve (stroops):  _______________________________________________
holder_count:            _______________________________________________
Pre-rehearsal status:    ready | investigate ____________________________
```

---

## Phase 2 — Snapshot holder balances

Before depositing, record the balance of each holder whose entitlement will be verified in Phase 5. This creates a point-in-time reference.

```bash
# Repeat for each holder to verify
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- balance \
  --id <HOLDER_ADDRESS>

stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- pending_dividend \
  --holder <HOLDER_ADDRESS>
```

**Balance snapshot table:**

| Holder (redacted/synthetic) | Shares held | Pending dividend before distribution |
|---|---|---|
| Holder-A | ___ | ___ |
| Holder-B | ___ | ___ |
| Holder-C | ___ | ___ |
| Total | ___ | ___ |

Verify that the sum of all holder balances equals `minted_shares` (not `total_shares`; `total_shares` is the authorized ceiling, not the circulating amount).

---

## Phase 3 — Deposit dividend

Choose the distribution type that matches the source of the funds:

| Value | Type | Use for |
|---|---|---|
| `0` | `Rent` | Rental income distributions |
| `1` | `Capital` | Capital return distributions, e.g. sale proceeds |
| `2` | `Other` | Any other distribution type |

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $ADMIN_KEY \
  -- deposit_dividend \
  --amount <AMOUNT_IN_STROOPS> \
  --distribution_type <0|1|2>
```

The `--source` must be the contract admin. The call will fail with `InvalidDividendAmount` if `amount ≤ 0` or with `InvalidDistributionType` if `distribution_type > 2`.

**Distribution record:**

```
Distribution index (before call): _____________________________________
Amount deposited (stroops):        _____________________________________
Distribution type:                 Rent (0) | Capital (1) | Other (2)
Transaction hash / ledger:         _____________________________________
```

### 3.1 Verify the distribution checkpoint was written

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- get_distribution \
  --id <DISTRIBUTION_INDEX>
```

Where `<DISTRIBUTION_INDEX>` is the value of `dividend_deposit_count` before the call. The returned `DistributionCheckpoint` should show:

- `amount` matches the deposited value
- `allocated_amount + (new_dust_reserve − old_dust_reserve) == amount` (conservation identity)
- `distribution_type` matches the type passed
- `total_shares` matches the value from preflight

---

## Phase 4 — Verify per-holder entitlement

For each holder recorded in the snapshot, calculate the expected entitlement and compare it against `pending_dividend`:

```
expected_entitlement = floor(holder_balance × amount / total_shares)
```

**Note:** the contract uses `SCALE_FACTOR = 10_000_000` to reduce truncation error. The effective formula is:

```
per_share_scaled = floor(amount × 10_000_000 / total_shares)
holder_entitlement = floor(holder_balance × per_share_scaled / 10_000_000)
```

For small amounts and large `total_shares`, `holder_entitlement` may be 0 for holders with very few shares (truncation to zero). This is expected behavior and does not represent lost funds — the remainder goes to `dust_reserve`.

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- pending_dividend \
  --holder <HOLDER_ADDRESS>

stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- unclaimed_balance \
  --holder <HOLDER_ADDRESS>
```

`unclaimed_balance` returns the full breakdown: `total`, `rent`, `capital`, `other`, and `distribution_count`.

**Entitlement verification table:**

| Holder | Shares | Expected entitlement | `pending_dividend` returned | Match |
|---|---|---|---|---|
| Holder-A | ___ | ___ | ___ | [ ] |
| Holder-B | ___ | ___ | ___ | [ ] |
| Holder-C | ___ | ___ | ___ | [ ] |

---

## Phase 5 — Holder claims

Each holder calls `claim_dividend` (or the typed variants `claim_rent_yield` / `claim_capital_return`) to receive their entitlement. Each claim requires the holder to sign the transaction (`holder.require_auth()`).

```bash
# Full claim — all types combined
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source <HOLDER_KEY> \
  -- claim_dividend \
  --holder <HOLDER_ADDRESS>

# Rent only
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source <HOLDER_KEY> \
  -- claim_rent_yield \
  --holder <HOLDER_ADDRESS>

# Capital only
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source <HOLDER_KEY> \
  -- claim_capital_return \
  --holder <HOLDER_ADDRESS>
```

`claim_dividend` returns the amount claimed in stroops and fails with `InvalidDividendAmount` when the holder has nothing owed. `claim_rent_yield` and `claim_capital_return` return 0 when nothing is owed rather than failing.

**Claim log:**

| Holder | Method called | Returned amount | Transaction hash |
|---|---|---|---|
| Holder-A | claim_dividend | ___ | ___ |
| Holder-B | claim_rent_yield | ___ | ___ |
| Holder-C | claim_capital_return | ___ | ___ |

---

## Phase 6 — Reconciliation

After all expected holders have claimed, verify the accounting invariants.

### 6.1 Confirm all entitlements are cleared

```bash
# Should return 0 for every holder who has claimed
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- pending_dividend \
  --holder <HOLDER_ADDRESS>
```

A non-zero value means the holder has unclaimed funds. This is expected if the holder chose not to claim during the rehearsal.

### 6.2 Check dividend pool against dust reserve

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- dividend_pool

stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- dust_reserve
```

After all active holders claim:

```
expected pool remainder = sum of pending_dividend(h) for all holders + dust_reserve
```

If `dividend_pool > dust_reserve` after all holders have claimed, some holders have not yet claimed. This is not an error.

If `dividend_pool < dust_reserve`, there is a discrepancy that should be investigated before proceeding to mainnet.

### 6.3 Check the distribution history

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- get_dividend_history \
  --start 0 \
  --limit 10
```

Verify the new entry appears with the correct `amount`, `distribution_type`, and `timestamp`.

**Reconciliation record:**

```
Distributions run this rehearsal: ____________________________________
Total deposited (stroops):         ____________________________________
Total claimed (stroops):           ____________________________________
Remaining unclaimed (by holders):  ____________________________________
dust_reserve after claims:         ____________________________________
dividend_pool after claims:        ____________________________________
Conservation check (pool = unclaimed + dust): [ ] passed | [ ] failed
Notes:                             ____________________________________
```

---

## Phase 7 — Dust reserve management (optional)

If the dust reserve has grown to a significant amount, the admin can withdraw it:

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $ADMIN_KEY \
  -- collect_dust_reserve \
  --to <DESTINATION_ADDRESS>
```

This transfers the entire dust reserve to `to`, resets `DustReserve` to 0, and emits a `dust_clm` event. The call returns 0 without error when the reserve is already 0.

---

## Phase 8 — Rehearsal completion sign-off

```
Rehearsal date:                  _______________________________________________
Environment:                     testnet
Contract ID:                     _______________________________________________
Admin address (redacted):        _______________________________________________
Phases completed:                1 2 3 4 5 6 (circle)
Phase 7 (dust withdrawal):       yes | no | not applicable
All entitlement checks passed:   [ ]
Conservation identity confirmed: [ ]
Issues found:                    none | _______________________________________________
Ready for mainnet distribution:  [ ]
```

---

## Common failure modes

| Symptom | Likely cause | Resolution |
|---|---|---|
| `deposit_dividend` fails with `NoShares` | `total_shares` from `PropertyMeta` is 0 | Confirm the contract is initialized correctly; re-deploy if needed |
| `deposit_dividend` fails with `InvalidDividendAmount` | Amount ≤ 0 | Supply a positive amount in stroops |
| `deposit_dividend` fails with `InvalidDistributionType` | Type value > 2 | Use 0 (Rent), 1 (Capital), or 2 (Other) |
| `claim_dividend` fails with `InvalidDividendAmount` | Holder has nothing owed | Confirm the deposit was processed and the holder held shares at deposit time |
| `claim_dividend` fails with `InsufficientDividendPool` | Pool has less than the entitlement | The pool may have been drained; investigate before attempting again |
| Holder's `pending_dividend` is 0 after deposit | Holder held no shares when deposit occurred | Accrual uses the holder's balance at deposit time; a holder minted after the deposit has zero entitlement for that distribution |
| `pending_dividend` lower than expected | Fixed-point truncation for very small amounts or large `total_shares` | Expected behavior; remainder is in `dust_reserve` |

---

## Alternative approach considered

A fully scripted rehearsal (a shell script that calls each step and asserts expected values) was considered. This was not chosen because the shell environment and deployed contract IDs differ between contributors. A documented procedure with explicit record fields is reproducible without tooling assumptions and is easier to review.

---

## Related documents

- [Property Dividends](property-dividends.md) for the accrual model, distribution types, and claim lifecycle
- [Contract API Reference — Property Token](contract-api-reference.md#property-token) for entry-point signatures, the `DistributionCheckpoint` structure, and the dust rounding policy
- [Property Holder Export and Reconciliation Checklist](property-holder-export-reconciliation-checklist.md) for comparing on-chain balances with the dividend ledger
