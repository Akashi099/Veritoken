# Invoice Metadata Quality Checklist

This checklist verifies that an `InvoiceMeta` record meets the minimum field standards before an invoice is created on-chain. Run it when preparing a new `create_invoice` call, reviewing an `update_meta` proposal, or auditing an existing invoice retrieved from the contract.

Sources: `contracts/invoice-token/src/lib.rs` (`InvoiceMeta`, `validate_invoice_meta`, `validate_webhook`, `do_create_invoice`) and `docs/contract-api-reference.md`.

---

## Assumptions

- All examples use synthetic data. No real issuer name, debtor name, invoice number, or financial figure appears here.
- Amounts are expressed in the contract's fixed-point unit: `face_value_usd` is stored as `i128` with 7 decimal places, so 1 USD = `10_000_000` stroops. `50_000_000_000_000` = 5,000,000.0000000 USD.
- KYC and compliance requirements for holders are separate from metadata quality. This checklist covers only the metadata fields in `InvoiceMeta`.
- `discount_rate_bps` and `transfer_fee_bps` are both expressed in basis points (bps), where 1 bps = 0.01%. 100 bps = 1.00%. 10,000 bps = 100.00%.
- The contract is the source of truth. If any statement here disagrees with `contracts/invoice-token/src/lib.rs`, the contract is correct.

---

## 1. Invoice identifier (`invoice_id`)

| Check | Rule | Contract enforcement |
|---|---|---|
| Non-empty | `invoice_id` must not be an empty string | `do_create_invoice` panics with `InvalidMetadata` on empty string |
| Unique | No other invoice in this contract may have the same `invoice_id` | `do_create_invoice` panics with `InvoiceAlreadyExists` on duplicate |
| Human-readable | Use a stable identifier that can be matched to off-chain records. Synthetic examples: `"INV-2024-00123"`, `"AR-CLIENT-7"`. | Not enforced in contract; operator responsibility |
| No PII | Do not encode personal data in the identifier | Not enforced in contract; operator responsibility |

**Minimum standard met when:** `invoice_id` is a non-empty, non-duplicate string with no embedded personal data.

---

## 2. Issuer and debtor names (`issuer`, `debtor`)

| Check | Rule | Contract enforcement |
|---|---|---|
| Issuer non-empty | `issuer` should identify the party owed the invoice amount | Not validated by contract; stored as-is |
| Debtor non-empty | `debtor` should identify the obligor | Not validated by contract; stored as-is |
| No PII | Use legal entity names or redacted identifiers, not individual personal names | Not enforced in contract; operator responsibility |
| Consistent with off-chain records | Names should match the IPFS-anchored document if one is provided | Operator responsibility |

**Minimum standard met when:** both fields contain recognizable counterparty names and match off-chain documentation.

---

## 3. Face value (`face_value_usd`)

Face value sets the token supply cap. `issue()` will fail if the total minted supply would exceed `face_value_usd`. Settlement and redemption arithmetic also depends on this value.

| Check | Rule | Contract enforcement |
|---|---|---|
| Positive | Must be greater than 0 | `validate_invoice_meta` panics with `InvalidMetadata` when ≤ 0 |
| Correct unit | Expressed in stroops (7-decimal fixed-point). 1 USD = `10_000_000`. | No automatic conversion; operator must supply the correct integer |
| Matches document | Should agree with the face amount on the IPFS-anchored invoice document | Not enforced in contract; operator responsibility |
| No silent truncation | Use exact integer arithmetic. Do not compute from floating-point; round explicitly if needed. | Not enforced in contract; operator responsibility |

**Conversion examples:**

| USD amount | `face_value_usd` value |
|---|---|
| $1.00 | `10_000_000` |
| $10,000.00 | `100_000_000_000` |
| $50,000.00 | `500_000_000_000` |
| $1,000,000.00 | `10_000_000_000_000` |

**Minimum standard met when:** `face_value_usd > 0` and the value correctly represents the invoice nominal amount in stroops.

---

## 4. Discount rate (`discount_rate_bps`)

The discount rate is used by `present_value()` to compute the discounted present value of the invoice:

```
pv = face_value_usd - (face_value_usd × discount_rate_bps × days_to_maturity) / (365 × 10_000)
```

This calculation is a read-only view; it does not affect balances or settlement.

| Check | Rule | Contract enforcement |
|---|---|---|
| In range | Must be 0–10,000 (0% to 100%) | `validate_invoice_meta` panics with `InvalidMetadata` when > 10,000 |
| Correctly expressed | 1.00% = `100`, 2.50% = `250`, 0.50% = `50` | No automatic conversion |
| Zero is valid | A zero rate means no discounting; `present_value()` returns `face_value_usd` | Allowed |

**Minimum standard met when:** `discount_rate_bps ≤ 10_000` and accurately reflects the agreed annualized discount rate.

---

## 5. Due date (`due_date`)

The due date blocks transfers once it has passed: `transfer()` and `transfer_from()` both panic with `PastDueDate` when `ledger.timestamp() > due_date`.

| Check | Rule | Contract enforcement |
|---|---|---|
| Future timestamp | Should be in the future relative to the expected issuance ledger time | Not validated at creation; enforced at transfer time |
| Unix timestamp in seconds | Expressed as seconds since 1970-01-01T00:00:00Z | No unit conversion in contract |
| Matches document | Should match the payment due date on the invoice document | Operator responsibility |
| Non-zero | A zero `due_date` means transfers would be blocked immediately after epoch | Not enforced; operator must supply a valid future value |

**Reference values:**

| Date | Unix timestamp |
|---|---|
| 2025-01-01 00:00:00 UTC | `1_735_689_600` |
| 2026-01-01 00:00:00 UTC | `1_767_225_600` |
| 2030-01-01 00:00:00 UTC | `1_893_456_000` |
| Year 2100 (sentinel / no expiry intent) | `4_102_444_800` |

**Minimum standard met when:** `due_date` is a valid future Unix timestamp in seconds that matches the invoice payment deadline.

---

## 6. Currency (`currency`)

| Check | Rule | Contract enforcement |
|---|---|---|
| ISO 4217 code | Must be a recognized currency code, e.g. `"USD"`, `"EUR"`, `"GBP"` | `validate_invoice_meta` calls `th::is_valid_currency`; panics with `InvalidMetadata` on invalid value |
| Uppercase | Standard ISO 4217 codes are uppercase three-letter codes | Enforced by the currency validator in `token-helpers` |
| Matches denomination of `face_value_usd` | If `face_value_usd` is denominated in USD, `currency` should be `"USD"` | Not cross-validated in contract; operator responsibility |

**Minimum standard met when:** `currency` is a valid ISO 4217 uppercase code that matches the denomination of `face_value_usd`.

---

## 7. IPFS document hash (`ipfs_doc_hash`)

The `ipfs_doc_hash` anchors the off-chain invoice document. An empty string is explicitly allowed for invoices that have no document anchor.

| Check | Rule | Contract enforcement |
|---|---|---|
| Empty or valid CID | Must be empty (`""`) or a valid IPFS CIDv0 or CIDv1 | `validate_invoice_meta` calls `th::is_valid_ipfs_hash`; panics with `InvalidMetadata` on invalid non-empty value |
| No URL prefix | Provide the bare CID, not a full IPFS gateway URL | Enforced by the hash validator |
| Immutable document | Only link to a document that will not change. The CID is content-addressed, so a changed document produces a different CID. | Operator responsibility |
| Redacted for sensitive data | The document anchored by the CID must not expose personal or confidential data beyond what participants need | Operator responsibility |

**Minimum standard met when:** `ipfs_doc_hash` is either an empty string or a valid IPFS CID pointing to a document that matches the invoice terms.

---

## 8. Transfer fee (`transfer_fee_bps`, `fee_recipient`)

The transfer fee is deducted from the transferred amount: `fee = amount × transfer_fee_bps / 10_000`. The net received by the recipient is `amount − fee`. The fee is only collected when both `transfer_fee_bps > 0` and `fee_recipient` is a `Some(Address)`. If `fee_recipient` is `None`, no fee is collected even when `transfer_fee_bps > 0`.

| Check | Rule | Contract enforcement |
|---|---|---|
| In range | Must be 0–10,000 (0% to 100%) | `validate_invoice_meta` panics with `InvalidMetadata` when > 10,000 |
| Consistent pair | If a fee is intended, both `transfer_fee_bps > 0` and `fee_recipient = Some(addr)` must be set | Not cross-validated at creation; a non-zero fee with `None` recipient collects nothing |
| Fee recipient KYC | The fee recipient address must hold an active KYC approval | Compliance check runs per-transfer for the fee recipient unless `FeeRecipientExempt` is set |
| Zero is valid | A zero fee disables fee collection regardless of `fee_recipient` | Allowed |

**Minimum standard met when:** `transfer_fee_bps ≤ 10_000`, and if a fee is intended, `fee_recipient` is a compliant address with active KYC.

---

## 9. Notification webhook (`notification_webhook`)

| Check | Rule | Contract enforcement |
|---|---|---|
| Empty or HTTPS | Must be empty (`""`) or a valid `https://` URL | `validate_webhook` panics with `InvalidWebhook` when non-empty and not `https://` |
| Length | If non-empty, must be 8–256 bytes | Enforced by `validate_webhook` |
| No secrets in URL | Do not embed tokens, API keys, or passwords in the URL | Not enforced in contract; operator responsibility |
| Reachable endpoint | The endpoint should accept POST requests at settlement time | Not validated on-chain; operator responsibility |

**Minimum standard met when:** `notification_webhook` is either an empty string or a valid `https://` URL of 8–256 bytes with no embedded secrets.

---

## Pre-creation review record

Before calling `create_invoice` or submitting an `update_meta`, complete this record and retain it. Use synthetic or redacted values for any sensitive fields.

```
Invoice ID:            _______________________________________________
Reviewed by:           _______________________________________________
Review date:           _______________________________________________
Environment:           testnet | mainnet

Field review:
  invoice_id           non-empty:  [ ]   unique:  [ ]   no PII:  [ ]
  issuer               non-empty:  [ ]
  debtor               non-empty:  [ ]
  face_value_usd       > 0:        [ ]   correct stroops:  [ ]
  discount_rate_bps    0–10000:    [ ]
  due_date             future ts:  [ ]   matches doc:  [ ]
  currency             valid ISO:  [ ]   matches denom:  [ ]
  ipfs_doc_hash        empty or valid CID:  [ ]
  transfer_fee_bps     0–10000:    [ ]
  fee_recipient        consistent with fee_bps:  [ ]   KYC approved:  [ ]
  notification_webhook empty or valid https:  [ ]

Validation command (offline, no funded identity required):
  cargo test -p invoice-token --features testutils

Result of offline validation:   PASS | FAIL
Notes:
```

---

## Alternative approach considered

A runtime validation endpoint on the contract was considered (a read-only `validate_meta` function). This was not chosen because all validation logic already runs atomically inside `create_invoice` and `update_meta`. An offline checklist is sufficient to catch problems before submitting, with no code change needed.

---

## Related documents

- [Contract API Reference — Invoice Token](contract-api-reference.md#invoice-token) for entry-point signatures and error codes
- [Invoice Lifecycle Validation Worksheet](invoice-lifecycle-validation-worksheet.md) for state-transition behaviour
- [Docs — Storage Patterns](storage-patterns.md) for how `InvoiceMeta` is persisted and TTL bumped
