# Property Holder Export and Reconciliation Checklist

This checklist defines a repeatable process for comparing on-chain share balances with the off-chain dividend ledger. Run it after each distribution, before preparing a forced transfer or buyback, or whenever a holder disputes their entitlement.

Sources: `contracts/property-token/src/lib.rs` (`balance`, `holder_count`, `is_holder`, `pending_dividend`, `unclaimed_balance`, `dividend_pool`, `dust_reserve`, `get_distribution`, `get_distributions`, `get_dividend_history`), `contracts/property-token/src/test.rs`, and `docs/property-dividends.md`.

---

## Assumptions

- All examples use synthetic addresses and amounts. No real holder identity or financial figure appears here.
- Amounts are in stroops. The contract holds no information about fiat settlement; the relationship between stroops and a fiat amount is maintained in the off-chain dividend ledger.
- `get_holders()` reflects only the legacy `HolderList`, which is populated by `migrate_schema`. On a freshly deployed v2 contract it returns an empty list regardless of how many shares are held. Use `is_holder(addr)` and `balance(addr)` for per-address queries, and maintain your own holder address list off-chain.
- The contract is the source of truth for balances and entitlements. If the off-chain ledger disagrees with on-chain values, the on-chain values are authoritative.

---

## 1. Establish the holder address list

The contract does not provide a canonical enumeration of all current holders (see assumption above). Compile the holder address list by one of these methods:

1. **Event log indexing (preferred):** index `mint`, `transfer`, `buyback`, and `forced_transfer` events emitted by the contract to maintain a live set of addresses that have ever held shares.
2. **Known-holders registry:** maintain a managed list of addresses to which shares were minted, updated whenever `mint`, `transfer`, or `buyback` is called.
3. **Legacy migration (`migrate_schema`):** if `migrate_schema` to v2 has been run on this contract, `get_holders(start, limit)` returns the legacy list. This method only covers holders present before the migration.

For method 1 or 2, record the current list before starting the reconciliation:

```
Holder list source:  event-log | registry | legacy-migration-list
List extracted at ledger / timestamp: _________________________________
Total addresses in list: ______________________________________________
```

---

## 2. Export on-chain share balances

For each address in the holder list, query the on-chain balance:

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- balance \
  --id <HOLDER_ADDRESS>
```

Also query `is_holder` to confirm the address is currently tracked:

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- is_holder \
  --addr <HOLDER_ADDRESS>
```

An address with a non-zero balance should return `true` for `is_holder`. An address that transferred all shares should return `false` and a balance of 0.

**Balance export table:**

| Holder (synthetic/redacted) | `balance(addr)` | `is_holder(addr)` |
|---|---|---|
| Holder-A | ___ | true / false |
| Holder-B | ___ | true / false |
| … | … | … |
| **Sum** | **___** | |

---

## 3. Verify sum of balances equals minted shares

The sum of all individual balances should equal the total minted shares. The contract tracks `MintedShares` (shares actually issued, which may differ from `total_shares` the authorized ceiling).

```bash
# total_shares = authorized ceiling (from PropertyMeta)
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- total_shares

# holder_count = current number of addresses with non-zero IsHolder flag
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- holder_count
```

Expected relationship:

```
sum_of_balances ≤ total_shares
holder_count = count of addresses where is_holder(addr) == true
```

If `sum_of_balances > total_shares`, there is a contract state inconsistency that must be investigated immediately.

**Balance reconciliation record:**

```
sum_of_balances (from export table): _________________________________
total_shares (on-chain):             _________________________________
Discrepancy (should be 0 or negative): ______________________________
holder_count (on-chain):             _________________________________
Addresses with balance > 0 in export: ________________________________
Discrepancy in holder count:         _________________________________
```

---

## 4. Export dividend entitlements

For each holder, query their pending dividend and breakdown:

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

`unclaimed_balance` returns `{ total, rent, capital, other, distribution_count }`.

**Entitlement export table:**

| Holder | `pending_dividend` | `unclaimed_balance.rent` | `unclaimed_balance.capital` | `unclaimed_balance.other` |
|---|---|---|---|---|
| Holder-A | ___ | ___ | ___ | ___ |
| Holder-B | ___ | ___ | ___ | ___ |
| … | … | … | … | … |
| **Sum** | **___** | **___** | **___** | **___** |

---

## 5. Verify conservation identity

The contract maintains the following invariant at all times:

```
sum of pending_dividend(h) for all holders + dust_reserve == dividend_pool
```

Verify this using the values from steps 4 and the pool query:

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

**Conservation check:**

```
sum_pending_dividends (from table): ___________________________________
dust_reserve (on-chain):            ___________________________________
dividend_pool (on-chain):           ___________________________________

Verification: (sum_pending_dividends + dust_reserve) = dividend_pool
Calculated:  ___________  On-chain pool: _____________  Match: [ ]
```

If the calculated sum does not equal `dividend_pool`, record the discrepancy and do not proceed to distribution until the discrepancy is explained or resolved. Known valid causes of a small mismatch include accumulated dust from multiple distributions; in that case `dividend_pool = sum_pending_dividends + dust_reserve` will hold exactly.

---

## 6. Cross-check against the off-chain dividend ledger

The off-chain dividend ledger records what amounts were deposited and to which distribution. Compare it against the on-chain distribution history.

```bash
stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- dividend_deposit_count

stellar contract invoke \
  --id $PROPERTY_TOKEN_ID \
  --source $READ_KEY \
  -- get_distributions \
  --start 0 \
  --limit 50
```

For each `DistributionCheckpoint` returned, verify:

| Field | Expected source |
|---|---|
| `id` | Matches the sequential index (0, 1, 2, …) |
| `amount` | Matches the off-chain ledger entry for this distribution |
| `distribution_type` | Matches the recorded type in the off-chain ledger |
| `total_shares` | Matches the on-chain `total_shares` at the time of that distribution (should not change unless `buyback` or admin changes were made) |
| `allocated_amount + dust_per_distribution == amount` | Conservation at distribution level |
| `timestamp` | Within expected date range for the distribution |

**Distribution cross-check table:**

| Distribution index | On-chain `amount` | Ledger `amount` | Type match | Match |
|---|---|---|---|---|
| 0 | ___ | ___ | [ ] | [ ] |
| 1 | ___ | ___ | [ ] | [ ] |
| … | … | … | … | … |

---

## 7. Identify and resolve discrepancies

**Balance discrepancy (on-chain balance ≠ off-chain register):**

The on-chain value is authoritative. Update the off-chain register to match. If the discrepancy is unexpected, audit recent `transfer`, `buyback`, and `forced_transfer` events.

**Holder count discrepancy (more holders in ledger than `holder_count`):**

A holder counted in the off-chain register may have transferred all shares. Verify with `is_holder(addr)` and `balance(addr)`. If `balance > 0` but `is_holder = false`, the holder may have been missed by the O(1) tracking after a migration. Run `force_migrate_holder_checkpoint` for that address.

**Entitlement discrepancy (pending_dividend does not match ledger expectation):**

This is most often caused by transfers that happened after a distribution but before the holder claimed. The `SettledEntitlement` mechanism applies only during `PartiallySettled` state on the invoice-token; the property-token uses snapshot semantics via `accrue`. Verify the holder's balance at the time of each distribution by reviewing transfer events.

**Conservation identity fails:**

Stop all distribution activity. Query `get_distribution(id)` for each index and sum `allocated_amount` and `remainder` fields. The sum `allocated_amount + remainder` must equal `amount` for each distribution. If a checkpoint shows `allocated_amount + remainder ≠ amount`, escalate to the contract developer.

---

## 8. Reconciliation record

Complete after every reconciliation pass:

```
Reconciliation date:                  _______________________________________________
Environment:                          testnet | mainnet
Contract ID:                          _______________________________________________
Holder list source:                   event-log | registry | legacy-migration-list
Number of holders checked:            _______________________________________________
Sum of on-chain balances:             _______________________________________________
total_shares (on-chain):              _______________________________________________
Balance discrepancy:                  none | _______________________________________________
Holder count match:                   [ ] passed | [ ] discrepancy: ___________________
Sum of pending dividends:             _______________________________________________
dividend_pool (on-chain):             _______________________________________________
dust_reserve (on-chain):              _______________________________________________
Conservation identity check:          [ ] passed | [ ] failed
Off-chain ledger cross-check:         [ ] passed | [ ] discrepancies: __________________
Discrepancies requiring follow-up:    none | _______________________________________________
Signed off by:                        _______________________________________________
```

---

## Alternative approach considered

An on-chain `get_all_holders()` function that returns every holder was considered. This was not chosen because the contract intentionally uses O(1) `IsHolder`/`HolderCount` tracking for performance, and an unbounded enumeration would require storing and iterating a potentially large list. The event-log indexing approach is the production-grade solution; this checklist documents it as the standard procedure.

---

## Related documents

- [Property Dividends](property-dividends.md) for the accrual model, distribution types, and claim lifecycle
- [Property Dividend Distribution Rehearsal Guide](property-dividend-distribution-rehearsal-guide.md) for the step-by-step rehearsal workflow
- [Contract API Reference — Property Token](contract-api-reference.md#property-token) for entry-point signatures, the `DistributionCheckpoint` structure, and the dust rounding policy
- [Storage Patterns](storage-patterns.md) for `IsHolder`, `HolderCount`, and `HolderDividendCheckpoint` storage tier details
