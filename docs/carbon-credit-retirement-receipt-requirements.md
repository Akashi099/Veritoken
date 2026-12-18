# Carbon Credit Retirement Receipt Requirements

This document defines the fields, evidence, and pre-submission checks required to accompany a permanent retirement request on the `carbon-credit-token` contract. Retirement is irreversible: retired credits are removed from `total_supply` and cannot be re-minted or transferred. Every retirement must be supportable after the fact by the evidence recorded here.

Sources: `contracts/carbon-credit-token/src/lib.rs` (`RetirementReceipt`, `retire`, `retire_on_behalf`, `batch_retire`, `batch_retire_on_behalf`, `append_retirement_receipt`, `MAX_FIELD_BYTES`), `docs/carbon-credit-token.md`, `docs/contract-api-reference.md`.

---

## 1. The `RetirementReceipt` struct

Every retirement call writes an immutable `RetirementReceipt` to persistent storage at a zero-based global index. The struct fields are set at call time and cannot be amended.

```rust
pub struct RetirementReceipt {
    pub retiree:              Address,        // address that called retire / held the balance
    pub amount:               i128,           // credits burned (whole tokens = whole tCO2e)
    pub timestamp:            u64,            // ledger close time (Unix seconds)
    pub beneficiary:          String,         // free-text beneficiary name (≤ 128 bytes)
    pub retirement_reason:    String,         // free-text reason / memo (≤ 128 bytes)
    pub beneficiary_address:  Option<Address>,// on-chain beneficiary (KYC-required if set)
}
```

---

## 2. Field requirements

### `retiree`

The address whose balance is debited. Set automatically by the contract to the `retiree` argument; cannot be overridden by the caller.

| Requirement | Detail |
|-------------|--------|
| Must have sufficient balance | `retire` panics with `InsufficientBalance` if `balance(retiree) < amount` |
| Must be KYC-approved | `evaluate_transfer_compliance` is called with `(retiree, retiree, amount)`; a non-approved address is rejected with `KycNotApproved` |
| Authorization | `retiree.require_auth()` — the retiree must sign the transaction |

For `retire_on_behalf` and `batch_retire_on_behalf`, `retiree` holds the balance and signs; `on_behalf_of` / `beneficiary_address` is the party whose offset is being claimed.

### `amount`

| Requirement | Detail |
|-------------|--------|
| Unit | Whole tokens. `decimals() == 0` so `1` = 1 tCO2e. No fractional amounts are possible. |
| Minimum | `> 0` — zero or negative is rejected with `InvalidAmount` |
| Precision | Integer only. Round up to the nearest whole tonne if the claimed offset is fractional; note the rounding in `retirement_reason`. |
| Batch total | For `batch_retire` / `batch_retire_on_behalf`, the contract sums all amounts and checks the balance against the total before writing any receipts. |

### `beneficiary` (string field)

The free-text name or description of the entity whose carbon offset is being claimed. Stored verbatim in the receipt.

| Requirement | Detail |
|-------------|--------|
| Max length | 128 bytes (`MAX_FIELD_BYTES`). Exceeding this returns `FieldTooLong` |
| Required content | Enough to identify the beneficiary in an audit: full legal name or organization name |
| Encoding | UTF-8. Multi-byte characters count toward the 128-byte limit by byte length, not character count. |
| Sensitive data | Do not include personal identification numbers, passport numbers, or other PII beyond the name. |
| `retire` path | Caller supplies this; use the beneficiary's registered name or organization name. |
| `retire_on_behalf` path | The contract sets this field to an empty string and records the beneficiary via `beneficiary_address` instead. Supply a human-readable name in `reason` if the receipt needs to be human-readable without an address lookup. |
| Example | `"Acme Manufacturing GmbH"` |

### `retirement_reason` (string field)

The purpose or authorization basis for the retirement. Stored verbatim in the receipt as `retirement_reason`.

| Requirement | Detail |
|-------------|--------|
| Max length | 128 bytes (`MAX_FIELD_BYTES`). Exceeding this returns `FieldTooLong` |
| Required content | A statement that is specific enough for an auditor to match to the underlying obligation or commitment. |
| Encoding | UTF-8. Same byte-length counting as `beneficiary`. |
| Sensitive data | Do not include private contract terms, legal case references, or personal data. |
| Example | `"2026 annual corporate carbon offset — scope 1 emissions"` |
| Example (batch) | `"Q1 2026 offset — flight emissions programme"` |

**Suggested reason formats by use case:**

| Use case | Example reason string |
|----------|-----------------------|
| Annual corporate offset | `"2026 annual offset — scope 1 and 2 emissions, internal policy ref POL-2026-CC"` |
| Regulatory compliance retirement | `"Regulatory surrender under [scheme name], permit ref [REDACTED]"` |
| Voluntary individual offset | `"Personal travel offset — 2026 calendar year"` |
| On-behalf retirement for a client | `"Client offset — [client name], programme [name]"` |

Do not include private permit numbers, case numbers, or other confidential references verbatim. Use an internal reference code that links to off-chain records.

### `beneficiary_address` (optional on-chain address)

| Requirement | Detail |
|-------------|--------|
| Optional | `retire` and `batch_retire` always set this to `None`. |
| KYC required when set | `retire_on_behalf`, `batch_retire_on_behalf`, and `append_retirement_receipt` require the address to be KYC-approved. An unapproved address is rejected with `InvalidBeneficiaryAddress` (code 10). |
| Use | Provides a machine-queryable beneficiary index. `get_receipts_by_beneficiary(addr, start, count)` uses this field to return all receipts for a given beneficiary without scanning the global list. |
| When to set | Use `retire_on_behalf` or `batch_retire_on_behalf` when the beneficiary has an on-chain KYC record and you want per-beneficiary receipt queries to work. Use `retire` with a free-text `beneficiary` when the beneficiary does not have an on-chain address. |

---

## 3. Retirement entry points

| Method | Retiree signs | Beneficiary address on-chain | Max batch size |
|--------|--------------|------------------------------|----------------|
| `retire(retiree, amount, beneficiary, reason)` | Yes | No (`None`) | 1 |
| `retire_on_behalf(retiree, on_behalf_of, amount, reason)` | Yes | Yes (`on_behalf_of`) | 1 |
| `batch_retire(retiree, [(amount, beneficiary, reason), …])` | Yes | No | 10 |
| `batch_retire_on_behalf(retiree, [(beneficiary_addr, amount, memo), …])` | Yes | Yes (per entry) | 10 |
| `append_retirement_receipt(retiree, amount, beneficiary, reason, beneficiary_address?)` | Admin signs | Optional | 1 (admin only) |

`append_retirement_receipt` is an admin-only path for recording retirements that occurred off-chain or through a bridged registry. It does not debit any on-chain balance. Use it only when the underlying credit retirement has already occurred on the external registry and you are creating a corresponding on-chain record.

---

## 4. Pre-retirement checklist

Complete every item before submitting a retirement transaction.

### Retiree and balance

- [ ] `retiree` address is KYC-approved
- [ ] `balance(retiree) ≥ amount` — read current balance before signing
- [ ] Compliance engine is not paused
- [ ] `retiree` is not blocklisted

### Amount

- [ ] `amount > 0`
- [ ] `amount` is a whole integer (no fractional tCO2e)
- [ ] For batch: sum of all amounts ≤ `balance(retiree)`

### `beneficiary` string

- [ ] Length ≤ 128 bytes (count UTF-8 bytes, not characters)
- [ ] Contains the beneficiary's full legal name or organization name
- [ ] Contains no personal identification numbers or unnecessary PII
- [ ] Consistent with the obligation or commitment being discharged

### `retirement_reason` string

- [ ] Length ≤ 128 bytes
- [ ] Specific enough for an auditor to match to an underlying obligation
- [ ] Contains no confidential permit numbers or case references verbatim
- [ ] Uses an internal reference code for off-chain linkage where needed

### `beneficiary_address` (if using `retire_on_behalf`)

- [ ] `on_behalf_of` address is KYC-approved
- [ ] `on_behalf_of` address is the correct on-chain address for the intended beneficiary
- [ ] `on_behalf_of` is not blocklisted

### Network and contract

- [ ] Network (`testnet` / `mainnet`) matches the intended deployment
- [ ] Contract address (`VITE_CARBON_TOKEN_ID`) is the correct deployed instance
- [ ] `project_id` on-chain matches the project whose credits are being retired

---

## 5. Post-retirement evidence record

After the transaction is confirmed, record the following. Store this record alongside any off-chain retirement certificates or compliance documentation.

| Field | Value |
|-------|-------|
| Transaction hash | |
| Ledger number | |
| Ledger close timestamp (UTC) | |
| Receipt index (`retirement_count - 1` after the call) | |
| Receipt serial (`<project_id>-<index>`) | |
| `retiree` address | |
| `beneficiary` (string) or `beneficiary_address` (address) | |
| `retirement_reason` | |
| `amount` (tCO2e) | |
| `verify_receipt(index)` returned `valid: true`? | [ ] Yes [ ] Not checked |
| Off-chain certificate or compliance record reference | |

### Retrieving the receipt

```
# SDK (TypeScript)
const receipt = await carbonClient.getReceipt(index);
const verification = await carbonClient.verifyReceipt(index);

# Stellar CLI
stellar contract invoke --id <CONTRACT_ID> --network <NETWORK> -- get_receipt --index <N>
stellar contract invoke --id <CONTRACT_ID> --network <NETWORK> -- verify_receipt --index <N>
```

`verify_receipt` returns a `ReceiptVerification` with `valid: bool`, `serial: String` (format `<project_id>-<index>`), `retiree`, `amount`, `timestamp`, and `project_id`. A `valid: false` result means the index is out of range; it does not mean the retirement failed.

For Python-based lookups, see [`docs/examples/carbon_receipt.py`](examples/carbon_receipt.py) and [`docs/examples/README.md`](examples/README.md).

---

## 6. `append_retirement_receipt` — additional requirements

This admin-only method records a retirement that did not burn on-chain tokens. Use it only in the following situations:

- Bridging a registry-issued retirement that occurred on an external system
- Correcting an omission where a valid retirement was confirmed on-chain but its receipt was not written (e.g. due to a failed transaction that was subsequently confirmed through a different path)

Additional requirements beyond the standard checklist:

- [ ] The underlying credit retirement has already occurred on the external registry (do not use this to pre-record a retirement that has not yet happened)
- [ ] `amount` matches the quantity on the external registry retirement certificate
- [ ] `retiree` is the address that held or holds the obligation — it does not need a current on-chain balance because no balance is debited
- [ ] If `beneficiary_address` is provided, that address must be KYC-approved (`InvalidBeneficiaryAddress` if not)
- [ ] The reason string references the external registry transaction or certificate ID using an internal reference code
- [ ] An admin reviews and approves this call before it is submitted

---

## 7. Field length verification

Before submitting, verify byte lengths locally if the `beneficiary` or `retirement_reason` strings are near the 128-byte limit:

```python
# Python
beneficiary = "Acme Manufacturing GmbH"
print(len(beneficiary.encode("utf-8")))  # must be ≤ 128

# JavaScript / TypeScript
const beneficiary = "Acme Manufacturing GmbH";
console.log(new TextEncoder().encode(beneficiary).length);  // must be ≤ 128
```

The contract counts bytes (`soroban_sdk::String::len()` returns byte length). A string that is 128 bytes is accepted; 129 bytes is rejected with `FieldTooLong` (code 9).

---

## 8. Synthetic examples

These examples use fabricated values. Do not use them in production.

### Single retirement (`retire`)

```
retiree:            GABC...XYZ  (KYC-approved, balance ≥ 25)
amount:             25
beneficiary:        "Acme Manufacturing GmbH"
retirement_reason:  "2026 annual offset — scope 1 emissions, ref INT-2026-001"
```

Receipt written at index `N`:
```
serial:             "PROJ-2024-FOREST-001-N"
valid:              true
timestamp:          <ledger close time>
```

### On-behalf retirement (`retire_on_behalf`)

```
retiree:            GABC...XYZ  (KYC-approved, holds balance)
on_behalf_of:       GDEF...UVW  (KYC-approved)
amount:             10
reason:             "Client offset — Q1 2026 flight programme, ref CLT-0042"
```

Receipt written with `beneficiary_address = GDEF...UVW`. Query later:
```
getReceiptsByBeneficiary(GDEF...UVW, 0, 100)
```

---

## 9. Assumptions recorded

- `MAX_FIELD_BYTES = 128` is defined as a Rust constant in `contracts/carbon-credit-token/src/lib.rs`. If it changes in a future version, the byte-length rules in §2 and §7 must be updated.
- `timestamp` in the receipt is `env.ledger().timestamp()`, which is the ledger close time in Unix seconds. It is not the wall-clock time of transaction submission.
- `append_retirement_receipt` does not debit any balance. The contract trusts the admin to call it only when the underlying retirement has occurred. This is not enforced on-chain.
- `verify_receipt` returning `valid: false` means the index does not exist in storage; it does not indicate a failed or reversed retirement.

---

## 10. See also

- [carbon-credit-token.md](carbon-credit-token.md) — unit semantics, supply lifecycle, full receipt lookup reference
- [carbon-credit-issuance-review-template.md](carbon-credit-issuance-review-template.md) — pre-mint review process
- [contract-api-reference.md — Carbon Credit Token](contract-api-reference.md#carbon-credit-token) — `retire`, `retire_on_behalf`, `get_receipt`, `verify_receipt` signatures
- [glossary.md — Retirement receipt](glossary.md) — beneficiary definition
- [`docs/examples/carbon_receipt.py`](examples/carbon_receipt.py) — Python receipt lookup example
- `contracts/carbon-credit-token/src/lib.rs` — `RetirementReceipt`, `retire`, `retire_on_behalf`, `append_retirement_receipt`
