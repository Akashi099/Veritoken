# KYC and carbon form review

This guide covers issues #1247–#1250. It documents existing defaults and the information to review before an operation. Deployment policy and external evidence remain the operator's responsibility.

## KYC approval defaults (#1249)

| Field | Current default | Operator review |
| --- | --- | --- |
| Tier | 0 — Basic | Choose Basic, Accredited Investor (1), or Institutional (2) from verified evidence and deployment policy. A default is not a recommendation or proof of eligibility. |
| Jurisdiction | Empty, required | Supply the deployment's jurisdiction code. The registry stores text; it does not enforce an ISO country-code scheme. No jurisdiction is inferred from the wallet. |
| Validity | 365 days | Confirm the renewal policy. The contract takes an absolute Unix timestamp in seconds, not a day count. Nonzero expiry must be strictly later than the ledger timestamp; 0 means no expiry. Do not assume a zero day count is converted to that sentinel. |
| Verifier | Connected wallet, shown above the form | The signing address must be an authorized verifier. A connected wallet alone does not establish permission. |

**Current limitation:** KycPage records approval and lookup actions locally and displays toasts; it does not call the KYC contract for these actions. Its validity field is not converted or submitted. Use the typed KycRegistryClient.approve API or the established administrative workflow for an actual approval, and verify the resulting record. Defaults are preserved to avoid silently changing approval policy.

## KYC expiry timeline (#1250)

- Active: record status is Approved and expiry is 0 or later than the current ledger timestamp.
- Nearing expiry: an active record within the operator's chosen renewal window. There is no new contract status or universal renewal window.
- Expired: nonzero expiry is less than or equal to the current ledger timestamp. The stored Approved status and its historical approval event can remain present.
- Revoked: the record is not approved, regardless of a future expiry. Rejected records are also not approved.

Expiry does not append a lifecycle transition. The timeline's summary is therefore labeled “Latest recorded transition”; do not treat an Approved or Tier Update pill as proof of current approval. Check get_record and is_approved. Dates shown by the frontend use the browser locale; on-chain comparison uses ledger Unix seconds. A value of 0 means “No expiry”, not January 1970.

The default timeline history fetcher reports that history is unavailable. Explanations do not imply that a live history client is connected. An injected history fetcher can provide transitions; an empty successful response and unavailable history are distinct states.

## Carbon issuance review (#1247)

Before presenting confirmation, CarbonPage reads get_meta and total_supply. If either read fails, no confirmation is offered and no mint is sent. Review:

1. Project name and ID, vintage year, standard, country, and verifier against the intended external registry evidence.
2. Full recipient address (an empty recipient field uses the connected wallet).
3. Whole token units and tCO2e: one unit equals one metric tonne; decimals() is 0.
4. Outstanding supply before and after issuance. The projected increase is the requested amount. This is a read-time estimate; other transactions may change supply before execution.
5. Contract and active network, signing authority, and the fact that issuance creates transferable units and has no undo action in this form.

Metadata does not independently prove an external environmental claim. Cancelling confirmation sends no mint. The values used for minting are captured with the reviewed amount and recipient.

## Carbon retirement review (#1248)

Confirmation shows whole units/tCO2e, full retiree address, beneficiary name, reason, and contract/network. The beneficiary string is receipt metadata, not a token recipient or beneficiary address. This page calls retire, not retire_on_behalf.

Retirement burns units permanently: balance and outstanding supply decrease, total_retired increases, and an immutable receipt is appended. There is no undo operation for those burned units. The contract can still mint new units separately under its issuance rules.

After a successful retirement, open Receipts and locate the receipt using retiree, amount, beneficiary, reason, and timestamp. Receipt indices are zero-based and assigned on-chain; do not predict the index from a pre-submission count. Use the card's Verify on-chain action (verify_receipt(index)); the verification serial is <project_id>-<index>. Keep the contract ID and network with the index because indices are local to each contract. See [carbon units and receipt lookup](carbon-credit-token.md).

## Validation record and manual checklist

Changes were reviewed by reading KycPage.tsx, KycTimelinePage.tsx, CarbonPage.tsx, ConfirmDialog.tsx, the frontend KYC/carbon adapters, SDK ProjectMeta, the KYC registry expiry comparison, and carbon-credit-token.md. No shell commands, package scripts, builds, tests, or live transactions were run, as requested. No external registry or network behavior is claimed as verified. Focused test cases are supplied in frontend/src/pages/__tests__/CarbonConfirmation.test.tsx but have not been executed.

For a later review in an already running local UI, use synthetic records and a non-production deployment:

| Scenario | Expected review result |
| --- | --- |
| Approved, expiry 0 | Guidance explains active/no expiry; no epoch date. |
| Approved, expiry later than ledger time | Active; a chosen renewal window can trigger an operational reminder only. |
| Approved, expiry equal to or before ledger time | Expired, even if latest transition says Approved. |
| Revoked, expiry in future | Not approved; future expiry does not restore approval. |
| Default KYC form | Basic, blank jurisdiction, 365 days; connected signer and local-only limitation explained. |
| Issue 5 units at supply 100 | Confirmation shows project/vintage, full recipient, 5 tCO2e and 100 → 105; mint occurs only after confirmation. |
| Metadata or supply read failure | Error shown; no issuance confirmation or mint. |
| Cancel issuance or retirement | Dialog closes without a write. |
| Retirement with blank beneficiary/reason | Confirmation says Not specified and still explains permanent burn and lookup. |
| Retirement with synthetic beneficiary/reason | Exact values shown; beneficiary is explicitly metadata. |

A maintainer familiar with deployment compliance policy should review the jurisdiction, tier, validity, and environmental-claim wording before release. This review remains pending; no reviewer approval is implied. The alternative of changing KYC defaults or wiring its write path was deferred because that would change policy or transaction behavior beyond these explanation/default-review issues.
