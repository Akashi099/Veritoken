# Invoice Lifecycle Validation Worksheet

This worksheet checks the `invoice-token` lifecycle (`Created`, `Issued`,
`PartiallySettled`, `FullySettled`, `Redeemed`) against the contract source. It
uses a small set of synthetic invoices. Each row names the action, the expected
result, and the unit test that shows it. Use it when you:

- review a change to `contracts/invoice-token/src/lib.rs`,
- update invoice lifecycle wording in the README, the API reference, the SDK, or
  the frontend, or
- want to confirm what the contract does before you run an operation on a
  deployed invoice.

The method signatures and error codes come from the
[Invoice Token section of the contract API reference](contract-api-reference.md#invoice-token).
This worksheet does not repeat them. It records what the contract does and what
proves it.

## How to run it

All evidence runs offline in the Soroban test environment. You need no funded
identity, network, or Docker.

```bash
cargo test -p invoice-token --features testutils
```

To run only the tests added for this worksheet:

```bash
cargo test -p invoice-token --features testutils test_worksheet_
```

To re-check a row, run the test named in its **Evidence** column. Then read the
contract function named in its **Action** column in
`contracts/invoice-token/src/lib.rs`.

## Assumptions

- All invoices, IDs, names, and amounts here are synthetic. They match the test
  harness in `contracts/invoice-token/src/test.rs`. No real issuer, debtor, or
  KYC data appears.
- Amounts are in the contract's native units. `face_value_usd` is stored with 7
  decimals, so `1_000_000_000_000` is 100,000 USD. Token amounts passed to
  `issue`, `redeem`, and `burn` are raw `i128` units. The contract only requires
  that total issued supply stays at or below `face_value_usd`.
- Every holder in a passing row has an approved KYC record (tier 1,
  jurisdiction `US`, no expiry). The compliance engine uses its default rules:
  no limits and not paused.
- The test harness mocks every authorization (`env.mock_all_auths()`). Rows
  show lifecycle behaviour, not signer checks. Signer requirements are in the
  API reference.

## Representative invoices

| Invoice | Fixture | `face_value_usd` | Due date | Scenario it represents |
|---|---|---|---|---|
| `INV-001` | Constructor invoice from `setup()` | `1_000_000_000_000` (100,000 USD) | `1900000000` (2030-03-17 UTC) | Ordinary tokenized invoice: issued, settled in part or in full, then redeemed |
| `WS-INV-C` | `make_invoice("WS-INV-C")` via `create_invoice` | `500_000_000_000` (50,000 USD) | `1900000000` | A partial payment is recorded before any tokens are issued |
| `WS-INV-D` | `make_invoice("WS-INV-D")` via `create_invoice` | `500_000_000_000` (50,000 USD) | `1900000000` | The full payment is recorded before any tokens are issued |
| `WS-UNKNOWN` | Never created | — | — | Status read for an ID that does not exist |

## Transition worksheet

"Journal" means the per-invoice `get_journal` log. "Event" is the first topic of
the contract event that the action publishes.

| ID | From | Action | Preconditions | Expected result | Journal | Event | Evidence |
|---|---|---|---|---|---|---|---|
| WS-01 | `Created` | `issue(id, to, amount)` | `to` KYC-approved; supply + amount ≤ face value | `Issued` | +1 (`issued`) | `issued` | `test_issue_transitions_created_to_issued`, `test_journal_records_created_to_issued` |
| WS-02 | `Issued` | `issue` again | Same as WS-01 | Stays `Issued`; supply grows | No new entry | `issued` | `test_issue_transitions_created_to_issued`, `test_journal_second_issue_does_not_add_entry` |
| WS-03 | `Created` | `partial_settle(id, amount)` | 0 < amount < face value; no tokens issued | `PartiallySettled`; supply 0; `issue` now rejected | +1 (`partially_settled`) | `p_settld` | `test_worksheet_partial_settle_from_created` |
| WS-04 | `Created` | `settle(id)` | No tokens issued | `FullySettled`; `settlement_amount` = face value; supply 0 | +1 (`fully_settled`) | `settled` | `test_worksheet_settle_directly_from_created` |
| WS-05 | `Issued` | `partial_settle(id, amount)` | 0 < amount < face value | `PartiallySettled` | +1 (`partially_settled`) | `p_settld` | `test_partial_settle_transitions_to_partially_settled` |
| WS-06 | `Issued` | `partial_settle(id, face_value)` | Amount equals face value | `FullySettled` | +1 (`fully_settled`) | `p_settld` (not `settled`) | `test_partial_settle_exact_face_value_gives_fully_settled` |
| WS-07 | `Issued` | `settle(id)` | — | `FullySettled` | +1 (`fully_settled`) | `settled` | `test_settle_transitions_issued_to_fully_settled` |
| WS-08 | `PartiallySettled` | `settle(id)` | — | `FullySettled`; `settlement_amount` overwritten with face value | +1 (`fully_settled`) | `settled` | `test_settle_from_partially_settled_upgrades_to_fully_settled` |
| WS-09 | `FullySettled` | `burn(id, from, all)` | Burn takes supply to 0 | `Redeemed` | +1 (`redeemed`) | `burn` | `test_worksheet_burn_to_zero_after_settle_reaches_redeemed` |
| WS-10 | `PartiallySettled` | `burn_from(spender, id, from, all)` | Allowance covers amount; supply reaches 0 | `Redeemed` | +1 (`redeemed`) | `burn` | `test_worksheet_burn_from_to_zero_in_partially_settled_reaches_redeemed` |
| WS-11 | `Issued` | `burn(id, from, all)` | Supply reaches 0 before settlement | Stays `Issued` | No new entry | `burn` | `test_worksheet_burn_to_zero_while_issued_stays_issued` |
| WS-12 | `FullySettled` | `redeem(id, from, all)` | Supply reaches 0 | `Redeemed` | +1 (`redeemed`) | `redeemed` | `test_redeem_all_transitions_to_redeemed` |
| WS-13 | `FullySettled` | `redeem(id, from, part)` | Supply stays above 0 | Stays `FullySettled` | No new entry | `redeemed` | `test_partial_redeem_stays_in_fully_settled` |
| WS-14 | `Created` → `Redeemed` | `issue` → `partial_settle` → `settle` → `redeem` | Single holder | Four journal entries, in order | 4 entries | — | `test_journal_records_full_lifecycle` |
| WS-15 | `Created` / `Issued` | `batch_settle([(id, amount), …])` | At most 10 items are processed | Each item follows WS-03/05/06; failures return an error code per item and do not stop the batch | Per item | `p_settld` | `test_batch_settle_processes_multiple_invoices`, `test_batch_settle_continues_on_individual_failure`, `test_batch_settle_capped_at_10` |

Behaviour that is not a state change but matters for the same review:

| ID | State | Action | Expected result | Evidence |
|---|---|---|---|---|
| WS-16 | `PartiallySettled` | `transfer` | Allowed. Before balances change, the contract records the sender's redemption entitlement. | `test_transfer_allowed_during_partially_settled`, `test_partially_settled_transfer_then_redeem_conservation` |
| WS-17 | `PartiallySettled` | `redeem` above the holder's share | `OverSettlement` (17). The cap is `balance × settlement_amount ÷ total_supply`. Redeeming exactly the cap succeeds, and the state stays `PartiallySettled`. | `test_worksheet_redeem_above_pro_rata_cap_rejected` |
| WS-N01 | — | `invoice_status("WS-UNKNOWN")` | Returns `Created` even though the invoice does not exist; `get_meta` fails; journal is empty | `test_worksheet_unknown_invoice_id_reads_as_created` |

## Rejection worksheet

These actions must fail. When the error code is asserted, the row shows it.
After every row, the invoice state is unchanged.

| ID | State | Action | Expected error (code) | Evidence |
|---|---|---|---|---|
| WS-R01 | `Created` | `transfer` | `InvalidLifecycleTransition` (16) | `test_worksheet_rejections_before_settlement` |
| WS-R02 | `Created` | `redeem` | `NotSettled` (3) | `test_worksheet_rejections_before_settlement` |
| WS-R03 | `Issued` | `redeem` | `NotSettled` (3) | `test_worksheet_rejections_before_settlement` |
| WS-R04 | `Issued` | `issue` past the face value | `OverSettlement` (17) | `test_worksheet_rejections_before_settlement` |
| WS-R05 | `Issued` | `partial_settle(id, 0)` | `UnderSettlement` (18) | `test_worksheet_rejections_before_settlement` |
| WS-R06 | `PartiallySettled` | `issue` | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R07 | `PartiallySettled` | `partial_settle` again | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R08 | `PartiallySettled` | `update_meta` | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R09 | `FullySettled` | `settle` again | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R10 | `FullySettled` | `partial_settle` | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R11 | `FullySettled` | `transfer` | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R12 | `Redeemed` | `settle` | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R13 | `Redeemed` | `issue` | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R14 | `Redeemed` | `redeem` | `NotSettled` (3) | `test_worksheet_rejections_after_settlement` |
| WS-R15 | `Redeemed` | `transfer` | `AlreadySettled` (2) | `test_worksheet_rejections_after_settlement` |
| WS-R16 | `Created` | `issue` to a holder with no KYC record | Rejected (`KycNotApproved`, 8, in source) | `test_issue_requires_kyc` (error code not asserted) |
| WS-R17 | `Issued` | `transfer` after `due_date` | Rejected (`PastDueDate`, 12, in source) | `test_transfer_blocked_after_due_date` (error code not asserted) |
| WS-R18 | `FullySettled` | `redeem(id, from, 0)` | Rejected (`UnderSettlement`, 18, in source) | `test_redeem_zero_amount_rejected` (error code not asserted) |

## Lifecycle pause worksheet

`pause_lifecycle` is admin-only and covers every invoice in the contract.

| ID | State | Action while paused | Expected result | Evidence |
|---|---|---|---|---|
| WS-P01 | `Issued` | `settle` | `LifecyclePaused` (19); state unchanged | `test_worksheet_lifecycle_pause_error_codes` |
| WS-P02 | `Issued` | `partial_settle` | `LifecyclePaused` (19); state unchanged | `test_worksheet_lifecycle_pause_error_codes` |
| WS-P03 | `FullySettled` | `redeem` | `LifecyclePaused` (19); state unchanged | `test_worksheet_lifecycle_pause_error_codes` |
| WS-P04 | `Issued` | `transfer` | Allowed | `test_lifecycle_pause_scope_matrix`, `test_pause_lifecycle_does_not_block_transfer` |
| WS-P05 | `Issued` | `settle` after `unpause_lifecycle` | Allowed; moves to `FullySettled` | `test_lifecycle_pause_scope_matrix`, `test_unpause_lifecycle_resumes_settle` |

From source inspection, `batch_settle` items return code 19 while paused, and
`issue`, `burn`, and `burn_from` do not check the lifecycle pause. No dedicated
test asserts these three points.

## Observations for reviewer confirmation

This work records the following observations but does not change them. They
describe current behaviour. A maintainer should decide whether each one is
intended before anyone changes contract code.

1. **Settling before issuing is accepted (WS-03, WS-04).** `settle` from
   `Created` leaves the invoice in `FullySettled` with zero supply. No tokens
   can be issued after that, and nothing can be redeemed, so the invoice never
   reaches `Redeemed`. Operators should issue tokens before recording a
   settlement.
2. **`partial_settle` is single-use (WS-R07).** A second partial payment is
   rejected. The only way to record more payment is `settle`, which records the
   full face value. The contract does not accumulate several partial payments.
3. **`burn` and `burn_from` can close a settled invoice (WS-09, WS-10).** They
   move the invoice to `Redeemed` when supply reaches zero. Unlike `redeem`,
   they are not blocked by the lifecycle pause. They also skip the pro-rata
   cap and the redemption-dust accounting.
4. **A status read does not prove the invoice exists (WS-N01).** Use `get_meta`
   or `list_invoices` to confirm existence. From source inspection, `issue`,
   `settle`, and `partial_settle` on an unknown ID abort with a host panic
   (`invoice must exist`) rather than `InvoiceNotFound` (13). No test asserts
   this.
5. **Several existing rejection tests only assert `is_err()`.** Rows WS-R16 to
   WS-R18 name the error the source returns, but their tests do not assert the
   code.

## Documentation corrections made with this worksheet

The comparison against the source found these statements wrong. They were
corrected where they are defined, not repeated here:

- `docs/contract-api-reference.md`, Invoice Token section:
  - The lifecycle diagram now shows settlement from `Created` and the
    `PartiallySettled` → `Redeemed` path.
  - The terminology table no longer says `burn` never changes state, or that
    `partial_settle` can repeat or accumulate.
  - `redeem` is no longer called the only path to `Redeemed`.
  - The lifecycle pause scope now includes `partial_settle`, `batch_settle`, and
    transfers in `PartiallySettled`.
  - `JournalEntry` now lists `event_tag`.
  - The errors table now has every code, including the reserved 9 and 10.
  - The query and SEP-41 signatures now take `invoice_id` and use the
    contract's real argument order.
- `README.md`, Invoice lifecycle table: `create` is now `create_invoice`, and
  `burn` / `burn_from` are listed as entry points to `Redeemed`.

## Alternatives considered

- **A spreadsheet or CSV worksheet.** Not chosen. A Markdown table in `docs/`
  is reviewed in the same pull request as the code it describes and follows
  the existing documentation convention.
- **A scripted testnet replay.** Not chosen as the primary evidence. It needs a
  funded identity and a live network, so contributors could not reproduce it
  offline, and its results would depend on network state. The read-only checks
  below are optional for operators.
- **Changing the contract to reject settlement from `Created`.** Not done.
  That is a behaviour change outside this issue's scope. It is listed as
  observation 1 for a maintainer decision.

## Optional read-only checks on a deployed contract

These commands read state and do not change it. They were **not run** for the
validation record below. Replace the identity with your own. The testnet
fixture invoice ID comes from `deployment/config.testnet.json`.

```bash
stellar contract invoke \
  --id "$VITE_INVOICE_TOKEN_ID" \
  --network testnet \
  --source-account <identity> \
  -- invoice_status --invoice_id VERITOKEN-TEST-001

stellar contract invoke \
  --id "$VITE_INVOICE_TOKEN_ID" \
  --network testnet \
  --source-account <identity> \
  -- get_journal --invoice_id VERITOKEN-TEST-001
```

## Validation record

| Field | Value |
|---|---|
| Date | 2026-12-17 |
| Command | `cargo test -p invoice-token --features testutils` |
| Result | 132 passed, 0 failed (includes the 10 `test_worksheet_*` tests) |
| Lint | `cargo clippy -p invoice-token -p compliance-engine --all-targets --all-features -- -D warnings`: no findings |
| Toolchain | rustc 1.95.0, cargo 1.95.0, soroban-sdk 22 (workspace) |
| Environment limits | Soroban test environment only, with all authorizations mocked. Nothing was run against testnet, mainnet, or a local node. Signer enforcement and network behaviour are **not** verified by this record. |
| Pre-existing fixes | (1) `test_get_invoices_page_input_guards` named an `InvoiceError::InvalidPageSize` variant that does not exist, so the crate's tests did not compile. The test now expects `InvalidMetadata`, which the contract documents and returns for an invalid page size. (2) `clippy::len_zero` failures (`len() == 0` / `len() > 0`) in `invoice-token` and in its test dependency `compliance-engine` were replaced with the equivalent `is_empty()` checks. (3) `contracts/invoice-token/src/test.rs` was formatted with `rustfmt`. No contract behaviour changed. |
