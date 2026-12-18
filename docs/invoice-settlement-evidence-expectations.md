# Invoice Settlement Evidence Expectations

This document describes which off-chain records support partial and final settlement entries in the `invoice-token` contract. Use it when preparing a `partial_settle` or `settle` call, reviewing a completed settlement, or responding to a holder inquiry about their redemption entitlement.

Sources: `contracts/invoice-token/src/lib.rs` (`partial_settle`, `settle`, `batch_settle`, `redeem`), `contracts/invoice-token/src/test.rs`, and `docs/contract-api-reference.md`.

---

## Assumptions

- All examples use synthetic data. No real payment references, bank account details, counterparty names, or financial figures appear here.
- Amounts follow the same 7-decimal fixed-point unit used by the contract (`face_value_usd`, `settlement_amount`). 1 USD = `10_000_000` stroops.
- Settlement on-chain records a payment acknowledgment. It does not transfer funds — the actual cash or stablecoin movement happens off-chain (or in a separate transaction). Settlement data confirms that the off-chain event occurred and unlocks holder redemption.
- The contract is the source of truth for state. If any statement here disagrees with `contracts/invoice-token/src/lib.rs`, the contract is correct.

---

## 1. What settlement does on-chain

### Full settlement — `settle(invoice_id)`

`settle()` accepts an invoice in `Created`, `Issued`, or `PartiallySettled` state and transitions it to `FullySettled`. It sets `SettlementAmount = face_value_usd` and initializes `RedemptionDust = face_value_usd`. After this call:

- Transfers are blocked (`AlreadySettled`).
- Holders may redeem up to their full balance.
- A `JournalEntry` with `event_tag = "fully_settled"` is appended.

### Partial settlement — `partial_settle(invoice_id, settlement_amount)`

`partial_settle()` accepts an invoice in `Created` or `Issued` state and transitions it to `PartiallySettled` (or directly to `FullySettled` when `settlement_amount == face_value_usd`). It sets `SettlementAmount = settlement_amount` and `RedemptionDust = settlement_amount`. After this call:

- Transfers remain allowed in `PartiallySettled` state.
- Each holder's maximum redemption is capped at their pro-rata share of `settlement_amount`:
  ```
  max_redeemable = floor(balance × settlement_amount / total_supply)
  ```
- A holder who transfers during `PartiallySettled` has their entitlement cap snapshotted in `SettledEntitlement` before the transfer.
- A `JournalEntry` with `event_tag = "partially_settled"` is appended.
- A second `partial_settle` call is rejected with `AlreadySettled`; call `settle()` to upgrade to `FullySettled`.

### Batch settlement — `batch_settle(settlements: Vec<(String, i128)>)`

Runs `partial_settle` logic for up to 10 invoices in one admin call. Per-item failures are recorded in the returned `Vec<BatchSettleResult>` and do not abort the remaining items.

---

## 2. Off-chain records for a full settlement

A full settlement call should be supported by the following records. Retain them before submitting the `settle()` transaction.

| Record | Contents | Minimum requirement |
|---|---|---|
| Payment confirmation | Proof that the debtor has paid the full invoice amount. This may be a bank transfer reference, stablecoin transaction hash, escrow release receipt, or equivalent. | Reference number or transaction ID; payer and payee entity names (or redacted codes); amount in the invoice currency; date |
| Invoice identification | The `invoice_id` stored on-chain, linking this payment to the specific invoice | Must match the on-chain `invoice_id` exactly |
| Amount reconciliation | Confirmation that the payment amount equals `face_value_usd` expressed in the invoice currency. Record both the raw stroop value and the human-readable equivalent (e.g. `1_000_000_000_000 = 100,000.0000000 USD`). | Both values documented; no discrepancy |
| Authorized operator | The Stellar address that will sign the `settle()` call, confirmed as the current admin of the contract | Address must be the contract admin; confirm with `stellar contract invoke -- get_admin` or the equivalent read |
| Pre-call status check | The on-chain status of the invoice immediately before submitting, confirming it is in `Created`, `Issued`, or `PartiallySettled` | Run `stellar contract invoke -- invoice_status --invoice_id <id>` and record the result |

**Settlement confirmation record:**

```
Invoice ID:              _______________________________________________
Payment reference:       _______________________________________________
Payment date:            _______________________________________________
Currency:                _______________________________________________
Amount paid (human):     _______________________________________________
Amount paid (stroops):   _______________________________________________
face_value_usd (stroops):_______________________________________________
Discrepancy:             none | _______________________________________________
Operator address:        _______________________________________________
Pre-call status:         Created | Issued | PartiallySettled
Settling admin confirmed: [ ]
Transaction submitted (ledger / hash): ________________________________
Post-call status (confirmed FullySettled): [ ]
```

---

## 3. Off-chain records for a partial settlement

A partial settlement requires the same categories of evidence as a full settlement, plus two additional items to document the partial nature of the payment.

| Additional record | Contents | Minimum requirement |
|---|---|---|
| Partial payment amount | The amount actually received, in both human-readable form and stroops | Must be `> 0` and `≤ face_value_usd`; must be `< face_value_usd` for a genuinely partial settlement |
| Outstanding amount | The portion of the invoice that remains unpaid: `face_value_usd − settlement_amount` | Document both human-readable and stroop values |
| Remaining path | Whether a future `settle()` call is planned, or whether the invoice will remain `PartiallySettled` permanently | Explicit statement; avoids ambiguity for holders checking redemption caps |
| Holder notice | If holders are holding tokens and may wish to redeem their partial share, a notification is recommended | Not enforced on-chain; operator responsibility |

**Partial settlement confirmation record:**

```
Invoice ID:              _______________________________________________
Payment reference:       _______________________________________________
Payment date:            _______________________________________________
Currency:                _______________________________________________
Amount received (human): _______________________________________________
Amount received (stroops):______________________________________________
face_value_usd (stroops):_______________________________________________
Outstanding (stroops):   _______________________________________________
Outstanding (human):     _______________________________________________
Further settlement planned: yes | no | unknown
Operator address:        _______________________________________________
Pre-call status:         Created | Issued
Transaction submitted (ledger / hash): ________________________________
Post-call status confirmed: PartiallySettled | FullySettled (at face value)
```

---

## 4. Verifying settlement state after the call

Run these queries immediately after a settlement transaction to confirm the expected state transition occurred.

```bash
# Confirm the invoice is now in the expected state
stellar contract invoke \
  --id $INVOICE_TOKEN_ID \
  --source $READ_KEY \
  -- invoice_status \
  --invoice_id "INV-EXAMPLE-001"

# Confirm the settlement amount recorded on-chain
stellar contract invoke \
  --id $INVOICE_TOKEN_ID \
  --source $READ_KEY \
  -- settlement_amount \
  --invoice_id "INV-EXAMPLE-001"

# Read the audit journal — the final entry should show the transition
stellar contract invoke \
  --id $INVOICE_TOKEN_ID \
  --source $READ_KEY \
  -- get_journal \
  --invoice_id "INV-EXAMPLE-001"
```

**Expected output for a full settlement:**
- `invoice_status` → `FullySettled` (integer `3`)
- `settlement_amount` → matches `face_value_usd` exactly
- Last journal entry: `event_tag = "fully_settled"`, `to_status = FullySettled`

**Expected output for a partial settlement:**
- `invoice_status` → `PartiallySettled` (integer `2`) or `FullySettled` (integer `3`) if `settlement_amount == face_value_usd`
- `settlement_amount` → matches the value passed to `partial_settle`
- Last journal entry: `event_tag = "partially_settled"` or `"fully_settled"`

---

## 5. Partial settlement and holder redemption caps

When an invoice is in `PartiallySettled` state, each holder's maximum redeemable amount is calculated from on-chain values:

```
max_redeemable = floor(balance × settlement_amount / total_supply)
```

For example: 1,000 tokens issued, settlement = 50% of face value. A holder with 400 tokens can redeem at most `floor(400 × 500_000_000_000 / 1_000) = 200_000_000_000` tokens.

**Important:** A holder who transfers shares during `PartiallySettled` has their entitlement locked in a `SettledEntitlement` key at the moment of transfer. The locked value is the minimum of the computed entitlement before and after any transfers. This prevents over-redemption by a seller who moves most of their tokens away and then attempts to redeem their original share.

To read a holder's locked entitlement, query on-chain or examine `collect_redemption_dust` for the remaining unredeemed pool.

---

## 6. Redemption dust

`collect_redemption_dust(invoice_id)` returns the remaining unredeemed portion of `settlement_amount`. It is initialized to `settlement_amount` on settlement and decremented by each successful `redeem()` call. This is an admin-only read.

The conservation identity holds at all times:

```
total redeemed so far + collect_redemption_dust() == settlement_amount
```

Use this to reconcile partial redemptions: if holders claim they cannot redeem their expected share, compare `collect_redemption_dust()` against expected outstanding entitlements.

---

## 7. Batch settlement evidence

A `batch_settle` call covering multiple invoices requires the same per-invoice evidence as individual settlements. Retain a record for each invoice in the batch.

The returned `Vec<BatchSettleResult>` lists one entry per input invoice. Check each entry:
- `error = None` → settlement succeeded for that invoice
- `error = Some(2)` → `AlreadySettled` — that invoice was already settled; no state changed
- `error = Some(13)` → `InvoiceNotFound` — no invoice with that ID exists in this contract

Always verify on-chain state for the successful entries before treating the batch as complete.

---

## 8. Lifecycle pause check before settling

`settle()`, `partial_settle()`, and `batch_settle()` are blocked when the lifecycle pause is active. Check before submitting:

```bash
stellar contract invoke \
  --id $INVOICE_TOKEN_ID \
  --source $READ_KEY \
  -- lifecycle_paused
```

If the result is `true`, the settlement will fail with `LifecyclePaused`. Contact the admin to unpause before retrying.

---

## Alternative approach considered

Storing payment references or bank confirmations on-chain was considered. This was not chosen because the contract is not a document store; appending arbitrary payment data via `append_journal_entry` would bloat storage and add no executable behavior. The existing journal records state transitions; off-chain evidence is kept by the operator and referenced by the on-chain `ipfs_doc_hash` anchor when available.

---

## Related documents

- [Contract API Reference — Invoice Token](contract-api-reference.md#invoice-token) for entry-point signatures, error codes, and the settlement lifecycle diagram
- [Invoice Lifecycle Validation Worksheet](invoice-lifecycle-validation-worksheet.md) for state-transition behaviour and test evidence
- [Invoice Metadata Quality Checklist](invoice-metadata-quality-checklist.md) for field-by-field validation before invoice creation
