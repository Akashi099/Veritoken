# Contract Error-Code Catalog

This catalog lists every numeric error code that the Veritoken contracts can
return, with the scenario that raises it, the most likely cause, and the
recommended operator response. Use it when a wallet, the frontend, a script, or
a support ticket reports an error such as `Error(Contract, #7)`.

For method signatures and data structures, see the
[Contract API Reference](contract-api-reference.md). For incident procedures
(pause, key rotation, compromised verifier), see the
[Incident Response Runbook](incident-response.md).

---

## How to read a contract error

1. **Find the contract that raised it.** A code is only meaningful together
   with the contract that raised it: `#7` is `AccountFrozen` in `rwa-token` but
   `CompliancePaused` in `property-token`. Start with the contract ID you
   invoked. If the failure happened inside a cross-contract call, the
   diagnostic events in the simulation or transaction result show which
   contract raised it.
2. **Look up the code** in the section for that contract below.
3. **For transfer denials, find the underlying rule.** Asset tokens collapse
   many compliance-engine outcomes into one or two codes (see
   [Transfer denials across asset tokens](#transfer-denials-across-asset-tokens)).
   To see which rule actually fired, simulate the compliance engine's
   read-only `evaluate_transfer` with the same parties and amount:

   ```bash
   stellar contract invoke \
     --id "$CE_ID" \
     --source "$ADMIN_KEY" \
     --network "$NETWORK" \
     -- evaluate_transfer \
     --from "G...SENDER" \
     --to "G...RECIPIENT" \
     --amount 100
   # Returns "Allow" or a Deny(<DenyReason>) value such as Deny(ToBlocklisted)
   ```

   `evaluate_transfer` reads state only, so the CLI simulates it and does not
   submit a transaction.

**Errors not covered here.** A failed `require_auth` (wrong or missing signer),
an exhausted resource budget, an archived contract entry, or an unstructured
`expect(...)` panic is reported by the Soroban host with a different error type
(for example `Error(Auth, ...)` or `Error(WasmVm, ...)`), not as
`Error(Contract, #N)`. For those, start with
[docs/troubleshooting.md](troubleshooting.md).

The shell variables (`$CE_ID`, `$KYC_ID`, `$ADMIN_KEY`, `$NETWORK`, and so on)
follow the [Incident Response Runbook prerequisites](incident-response.md#prerequisites).

---

## Transfer denials across asset tokens

Every asset token asks the compliance engine to evaluate a movement before
changing balances. The engine returns a `DenyReason`, and each token maps that
reason to its own error code. The table shows the code an operator will see for
each class of denial.

| Engine `DenyReason` class | `rwa-token` | `invoice-token` | `property-token` | `carbon-credit-token` `mint`, `transfer` | `carbon-credit-token` retirement calls |
|---|---|---|---|---|---|
| KYC state (`*KycMissing`, `*KycExpired`, `*KycRevoked`, `*KycRejected`, `*KycPending`) | 2 `KycNotApproved` | 8 `KycNotApproved` | 5 `KycNotApproved` | 3 `KycNotApproved` | 3 `KycNotApproved` |
| `CompliancePaused` | 3 `TransferBlocked` | 11 `TransferBlocked` | 7 `CompliancePaused` | 4 `CompliancePaused` | 6 `TransferBlocked` |
| `FromBlocklisted`, `ToBlocklisted` | 3 `TransferBlocked` | 11 `TransferBlocked` | 8 `Blocklisted` | 5 `Blocklisted` | 6 `TransferBlocked` (5 `Blocklisted` in `batch_retire_on_behalf`) |
| Any other rule: allowlist, blocked jurisdiction, same-jurisdiction, amount cap, holding periods, holder cap, tier policy, risk score | 3 `TransferBlocked` | 11 `TransferBlocked` | 9 `TransferBlocked` | 6 `TransferBlocked` | 6 `TransferBlocked` |

Details that change which code appears:

- `rwa-token` and `invoice-token` check each party's KYC state directly before
  calling the engine, so a KYC problem usually surfaces as `KycNotApproved`
  even when the engine would also deny.
- `rwa-token` `mint` consults the engine only when the recipient's balance is
  zero (a new holder). It uses `can_transfer`, which returns a plain
  allow/deny, so every engine denial on mint is `TransferBlocked` (3).
- `property-token` `forced_transfer` checks the pause flag and the recipient's
  blocklist entry directly: `CompliancePaused` (7) or `Blocklisted` (8).
- Retirement calls are `retire`, `retire_on_behalf`, `batch_retire`, and
  `batch_retire_on_behalf`.
- The engine checks rules in a fixed order and returns the **first** failing
  rule: pause, blocklist, allowlist, KYC, blocked jurisdictions,
  same-jurisdiction, amount cap, minimum holding period, maximum holding
  period, holder cap, tier policy, then risk score. While the engine is paused,
  every evaluated movement reports the pause, whatever else is wrong.

---

## kyc-registry (`KycError`)

| Code | Name | Scenario (where raised) | Likely cause | Recommended operator response |
|---|---|---|---|---|
| 1 | `AlreadyInitialized` | `initialize` on a registry that already has an admin list | A deployment step was re-run against an existing contract ID | No change is needed if the registry is already configured. Confirm the contract ID in the deployment manifest; do not redeploy to clear the error. |
| 2 | `NotVerifier` | `approve`, `approve_batch`, `revoke`, `revoke_batch`, `update_tier` | The signing address is not in the verifier list, or was removed | Check `get_verifiers`. If the address should be a verifier, an admin adds it with `add-verifier.sh`. If it was removed on purpose (for example after a [compromised verifier response](incident-response.md#3-compromised-verifier-response)), do not re-add it. |
| 3 | `NotApproved` | `update_tier` when the subject's record is not `Approved` | The subject was revoked, or is still pending | Re-run the full `approve` flow with the new tier instead of `update_tier`. |
| 4 | `NoRecord` | `update_tier`, `get_full_record` | No KYC record exists for the address | Confirm the address (typos, wrong network). Approve the subject first if appropriate. |
| 5 | `InvalidJurisdiction` | `approve`, `approve_batch` | Jurisdiction is not exactly two uppercase letters `A`–`Z` (for example `us`, `USA`, or empty) | Resubmit with an uppercase ISO 3166-1 alpha-2 code such as `US` or `DE`. |
| 6 | `NotAdmin` | Admin-only calls: `add_verifier`, `remove_verifier`, `add_admin`, `remove_admin`, `propose_admin`, `migrate_schema`, and others | The `caller` argument is not in the admin list | Re-run with an address from `get_admins`, signed by that identity. |
| 7 | `EmptyAdminList` | `remove_admin` when only one admin remains | Removing the last admin would lock the registry | Add the replacement admin first (`add_admin`, or `propose_admin` then `accept_admin`), then remove the old one. |
| 8 | `NotAuthorized` | `get_full_record` when the requester is neither the subject nor an admin | A support tool queried full KYC data with the wrong identity | Query as the subject or an admin. This restriction protects KYC data; do not work around it. |
| 9 | `AlreadyAtSchemaVersion` | `migrate_schema` with the current version as target | The migration was already applied | Read `schema_version`. No action needed if it matches the intended version. |
| 10 | `MigrationVersionNotSequential` | `migrate_schema` with a target other than current + 1 | A version was skipped | Apply migrations one version at a time. |
| 11 | `BatchTooLarge` | `approve_batch`, `revoke_batch` with more than 20 entries | Batch exceeds `MAX_KYC_BATCH` (20) | Split into batches of 20 or fewer. |
| 12 | `AdminAlreadyExists` | `add_admin`, `propose_admin`, `accept_admin` for an address that is already an admin | Duplicate admin request | No action needed. Confirm with `get_admins`. |
| 13 | `InvalidTier` | `update_tier` with a tier above 2 | Tier outside Basic (0) / Accredited (1) / Institutional (2) | Resubmit with 0, 1, or 2. |
| 14 | `InvalidExpiry` | `approve`, `approve_batch` with a non-zero expiry at or before the current ledger time | Expiry given in milliseconds, or already in the past | Use a future Unix timestamp in **seconds**, or `0` for no expiry. |
| 15 | `EmptyBatch` | `approve_batch` with an empty list | Script built an empty batch | Skip the call or include at least one subject. |
| 16 | `InvalidRevokeTier` | `revoke` when the stored record has a tier above 2 | `approve` does not range-check the tier, so an out-of-range tier can be stored | Escalate to a maintainer. Re-approving the subject with a valid tier and then revoking makes the subject briefly approved; if that is unacceptable, first add the address to the compliance-engine blocklist (record it in the [change log](compliance-change-log-template.md)). |
| 17 | `DuplicateHistoryEntry` | Internal history writes during `approve`, `revoke`, `update_tier`, and similar | A history slot that should be empty is already occupied; not expected in normal operation | Do not retry in a loop. Keep the transaction hash and simulation output and report it to maintainers as a possible defect. |

---

## compliance-engine (`ComplianceError`)

Transfer denials from this contract are returned as `TransferDecision` values,
not error codes. The codes below come from configuration and governance calls.

| Code | Name | Scenario (where raised) | Likely cause | Recommended operator response |
|---|---|---|---|---|
| 1 | `AlreadyInitialized` | `initialize` on an initialized engine | A deployment step was re-run | Confirm the contract ID in the deployment manifest. No change is needed. |
| 2 | `MinHoldingPeriodExceeds365Days` | `set_rules`, `propose_rules` with `min_holding_period` above 31,536,000 s | Period given in milliseconds, or longer than one year | Express the period in seconds, at most 365 days. |
| 3 | `NegativeMaxTransferAmount` | `set_rules`, `propose_rules` with `max_transfer_amount` below 0 | Sign error, or `-1` used to mean "unlimited" | Use `0` for unlimited. |
| 4 | `MaxHoldersBelowCurrentCount` | `set_rules`, `propose_rules` with `max_holders` greater than 0 but below `holder_count()` | Cap chosen without checking the live holder count | Read `holder_count`, then choose a cap at or above it, or `0` for no cap. `activate_rules` does not re-check this, so re-check before activating a proposal made long ago. |
| 5 | `NoRulesPending` | `activate_rules` with no pending proposal | Proposal already activated, or never proposed | Check `get_pending_proposal` and `get_rules`. |
| 6 | `TooEarlyToActivate` | `activate_rules` before the proposal's `activate_at` | The time-lock (`rule_change_delay`) has not elapsed | Wait until ledger time passes `activate_at` from `get_pending_proposal`. Use `set_rules` only for an approved emergency change. |
| 7 | `InvalidRiskScore` | `set_jurisdiction_risk_score` | Score above 100, **or** jurisdiction not exactly two uppercase letters | Use a score from 0 to 100 and an uppercase ISO 3166-1 alpha-2 code. |
| 8 | `InvalidRiskConfig` | `set_risk_config` | `max_score` or `default_score` above 100 | Use values from 0 to 100. |
| 9 | `AlreadyAtSchemaVersion` | `migrate_schema` with the current version as target | Migration already applied | Read `schema_version`. No action needed if it matches. |
| 10 | `MigrationVersionNotSequential` | `migrate_schema` with a target other than current + 1 | A version was skipped | Apply migrations one version at a time. |
| 11 | `BlocklistedAddressOnAllowlist` | `add_to_allowlist` for a blocklisted address | Conflicting compliance instructions | Confirm which list is correct with the compliance owner. Remove the blocklist entry first only with recorded approval (see the [change log template](compliance-change-log-template.md)). |
| 12 | `NegativeTierTransferAmount` | `set_tier_policy` with a negative `max_transfer_amount` | Sign error, or `-1` used to mean "unlimited" | Use `0` for no tier-specific cap. |
| 13 | `EmptyDescription` | `propose_rules`, `migrate_schema` with an empty description | Description omitted | Resubmit with a description that names the change and its approval reference. |
| 14 | `InvalidHolderSince` | `update_holder_since` with a timestamp of 0 or less | Missing or unset timestamp in a data-migration script | Supply a positive Unix timestamp in seconds. |
| 15 | `InvalidTierPolicy` | `set_tier_policy` with `min_from_tier` or `min_to_tier` above 100 | Out-of-range tier threshold | Use tier thresholds that match KYC tiers (0–2). |
| 16 | `EmptyEvaluationReason` | `deny_transfer` with an empty reason | Reason omitted | Resubmit with a non-empty reason. Do not include personal data in it; the reason is public on-chain. |
| 17 | `EmptyGovernanceComment` | `append_policy_record` with an empty comment | Comment omitted | Resubmit with a non-empty comment, for example a change-log ID. The comment is public on-chain. |

---

## rwa-token (`RwaError`)

| Code | Name | Scenario (where raised) | Likely cause | Recommended operator response |
|---|---|---|---|---|
| 1 | `AlreadyInitialized` | Legacy `initialize` entry point | `initialize` always fails; this token is configured by its constructor at deploy time | Do not call `initialize`. Check configuration with the read-only getters. |
| 2 | `KycNotApproved` | `transfer`, `transfer_from`, batch transfers, `mint`, `burn`, `burn_from` | Sender or recipient KYC is missing, pending, expired, revoked, or rejected | Run `check-kyc.sh` on both parties. A verifier re-approves if appropriate; do not bypass. |
| 3 | `TransferBlocked` | Transfers, and `mint` to a new holder | Compliance engine denied the movement (pause, blocklist, jurisdiction, limits, holding period, tier, risk, allowlist) | Simulate `evaluate_transfer` on the engine to find the rule (see [How to read a contract error](#how-to-read-a-contract-error)). |
| 4 | `InsufficientBalance` | Transfers, batch transfers, `burn`, `burn_from` | Balance lower than the amount (in base units) | Check `balance` and `decimals`; resubmit with a correct amount. |
| 5 | `AllowanceExpired` | `approve` with a positive amount and an `expiration_ledger` below the current ledger sequence | A timestamp or stale ledger number was used as `expiration_ledger` | Use the current ledger sequence plus the desired number of ledgers. Spending an allowance that has expired returns code 6, not 5. |
| 6 | `InsufficientAllowance` | `transfer_from`, `burn_from`, `batch_transfer_from` | Allowance too small, or expired (an expired allowance reads as 0) | Check `allowance`; the owner re-approves with a future `expiration_ledger`. |
| 7 | `AccountFrozen` | Transfers (either party), `burn`, `burn_from` | The account is individually frozen on this token | Check `is_frozen`. Unfreeze only with the approval recorded for the original freeze. |
| 8 | `NegativeAmount` | Transfer legs, `mint`, `burn`, `burn_from` with amount ≤ 0; constructor with negative `max_supply` | Zero or negative amount | Resubmit with a positive amount. |
| 9 | `BatchTooLarge` | Batch transfers with more than 10 recipients | Batch over the limit | Split into batches of 10 or fewer. |
| 10 | `RecoveryNotConfigured` | Recovery calls before `configure_recovery` | Recovery was never configured | An admin runs `configure_recovery` before using recovery. |
| 11 | `NotRecoveryMember` | Recovery calls from a non-member | Wrong signer | Sign with a configured recovery member. |
| 12 | `RecoveryAlreadyActive` | `propose_recovery` while a proposal is active | Duplicate proposal | Approve or cancel the active proposal first. |
| 13 | `AlreadyApproved` | `approve_recovery` by a member who already approved | Duplicate approval | No action needed. |
| 14 | `NoActiveRecovery` | `approve_recovery`, `execute_recovery`, `cancel_recovery` with no proposal | Proposal already executed, cancelled, or never created | Check recovery state before acting. |
| 15 | `InvalidRecoveryConfig` | `configure_recovery`, `propose_recovery` | Threshold below 1 or above the member count | Use a threshold from 1 to the number of members. |
| 16 | `ExceedsMaxSupply` | `mint` | Mint would exceed `max_supply` | Check `total_supply` and `max_supply`; mint a smaller amount. |
| 17 | `InvalidNonce` | Nonce-protected admin calls: `propose_admin`, `update_kyc_registry`, `update_compliance_engine`, `assign_role`, `revoke_role`, `set_compliance_metadata`, `migrate`, `migrate_schema` | Stale nonce, often because two operators submitted at once | Read `admin_nonce` and resubmit with that value. Agree on one operator at a time. |
| 18 | `ComplianceEngineUnavailable` | Any call that reaches the compliance engine | Wrong engine address, engine not initialized, or engine call trapped | Read `compliance_engine` and simulate `get_rules` on that ID. Fix the address with `update_compliance_engine` only through an approved change. |
| 19 | `KycRegistryUnavailable` | KYC checks on transfers, mint, and burn | Wrong registry address, or registry call trapped | Read `kyc_registry` and simulate a read on that ID. |
| 20 | `UnauthorizedRole` | `mint`, `set_compliance_metadata`, and other role-gated calls | `caller` is neither the admin nor the holder of the required role | Use the admin or the assigned role holder. |
| 21 | `BatchAmountOverflow` | Batch transfers | Sum of entries does not fit in `i128` | Fix the batch amounts. This usually indicates a scripting error. |
| 22 | `HolderLimitExceeded` | Transfers and batch transfers that add new holders | Transfer plan would exceed `max_holders` | Check `holder_count` and the engine's `max_holders`. Raise the cap only through an approved rule change. |
| 23 | `MigrationVersionConflict` | `migrate`, `migrate_schema` with the current version | Migration already applied | Read the version getters. No action needed if it matches. |
| 24 | `MigrationVersionNotSequential` | `migrate_schema` with a target other than current + 1 | A version was skipped | Apply migrations one at a time. |
| 25 | `RecoveryExpired` | `approve_recovery`, `execute_recovery` after the proposal's expiry ledger | Proposal not completed in time | Cancel and propose again if recovery is still needed. |
| 26 | `InsufficientApprovals` | `execute_recovery` | Approvals below the threshold | Collect more member approvals. |
| 27 | `ProposerCannotApprove` | `approve_recovery` by the proposer | Proposer tried to self-approve | Another member approves. |
| 28 | `RecoveryCooldown` | `execute_recovery` | Cooldown since the last recovery has not elapsed | Wait for the cooldown period. |
| 29 | `NotInitialized` | Admin-gated calls, or calls that need the engine address | Admin or compliance engine not set | Verify the deployment with `verify-deployment.sh`. |
| 30 | `InvalidAssetType` | Constructor | `asset_type` is not `invoice`, `property`, or `carbon_credit` | Fix the deployment config and redeploy. |
| 31 | `EmptyBatch` | Batch transfers with no recipients | Script built an empty batch | Skip the call or include recipients. |
| 32 | `NoPendingAdmin` | `accept_admin` with no proposal | Proposal missing or already accepted | Run `propose_admin` from the current admin first. |
| 33 | `AlreadyAdmin` | `propose_admin` with the current admin | Duplicate proposal | No action needed. |
| 34 | `InvalidMetadata` | Constructor and metadata writes | A required metadata field is empty or blank | Supply non-blank values. |

---

## invoice-token (`InvoiceError`)

| Code | Name | Scenario (where raised) | Likely cause | Recommended operator response |
|---|---|---|---|---|
| 1 | `AlreadyInitialized` | `initialize` on an initialized contract | A deployment step was re-run | Confirm the contract ID. No change is needed. |
| 2 | `AlreadySettled` | `transfer`, `transfer_from` once the invoice is `FullySettled` or `Redeemed`; `issue`, `settle`, `partial_settle`, `update_meta` on a settled invoice | Invoice lifecycle has moved past the requested action | Check the invoice status. Transfers are intentionally closed after settlement. |
| 3 | `NotSettled` | `redeem` before the invoice is `FullySettled` | Redemption attempted too early | Record settlement first (`settle`), then redeem. |
| 4 | `InsufficientBalance` | `transfer`, `transfer_from`, `redeem`, `burn`, `burn_from` | Holder balance below the amount | Check the holder's balance for that invoice. |
| 5 | `NegativeAmount` | `transfer`, `transfer_from`, `approve` with a negative amount | Sign error in a script | Resubmit with a non-negative amount. |
| 6 | `InsufficientAllowance` | `transfer_from`, `burn_from` | Allowance below the amount | The owner approves a larger allowance. |
| 7 | `AllowanceExpired` | `transfer_from`, `burn_from` | Allowance `expiration_ledger` is below the current ledger | The owner re-approves with a future expiration ledger. |
| 8 | `KycNotApproved` | `issue`, `transfer`, `transfer_from`, `redeem`, `burn`, `burn_from`, `set_fee_recipient` | A party's KYC is not `Approved` | Run `check-kyc.sh` on each party. |
| 9 | `CompliancePaused` | **Declared but not raised by the current source** | — | A compliance pause surfaces as code 11 on this token. See [Transfer denials across asset tokens](#transfer-denials-across-asset-tokens). |
| 10 | `Blocklisted` | **Declared but not raised by the current source** | — | A blocklist denial surfaces as code 11 on this token. |
| 11 | `TransferBlocked` | `transfer`, `transfer_from`, `redeem`, `burn`, `burn_from`, `set_fee_recipient` | Compliance engine denied the movement, including a pause or a blocklist entry | Check `get_rules` for `paused: true`, then simulate `evaluate_transfer` to find the rule. |
| 12 | `PastDueDate` | `transfer`, `transfer_from` after the invoice `due_date` | Secondary trading is closed after the due date | Expected behavior. Continue with the settlement flow. |
| 13 | `InvoiceNotFound` | `set_webhook`, `append_journal_entry`, partial-settlement paths | Wrong `invoice_id` | Check the ID with `list_invoices`. |
| 14 | `InvoiceAlreadyExists` | `create_invoice` | Duplicate `invoice_id` | Use a new unique ID, or work with the existing invoice. |
| 15 | `InvalidWebhook` | `create_invoice`, `update_meta`, `set_webhook` | Webhook not `https://`, or length outside 8–256 characters | Supply an `https://` URL of valid length, or leave it empty. |
| 16 | `InvalidLifecycleTransition` | `transfer`, `transfer_from` while the invoice is still `Created` | Tokens have not been issued yet | Run `issue` first. |
| 17 | `OverSettlement` | `issue`, `partial_settle`, `redeem` | Amount exceeds the permitted ceiling (for example face value) | Recompute the amount against face value and amounts already settled. |
| 18 | `UnderSettlement` | `settle`, `partial_settle`, `redeem` | Amount is zero or negative | Resubmit with a positive amount. |
| 19 | `LifecyclePaused` | `settle`, `partial_settle`, `redeem` while `pause_lifecycle` is active | Invoice lifecycle pause is on (separate from the compliance pause) | Check `lifecycle_paused`. Run `unpause_lifecycle` only when the reason for the pause is resolved. |
| 20 | `InvalidMetadata` | Invoice create/update validation (ISIN, currency, blank fields, empty `invoice_id`); `set_fee_recipient` without a positive fee; invalid paging arguments | Malformed metadata or arguments | Fix the field named in the request. ISIN is 12 uppercase alphanumerics; currency is 3 uppercase letters. |
| 21 | `EmptyEventTag` | `append_journal_entry` with an empty tag | Tag omitted | Resubmit with a non-empty tag. |

---

## property-token (`PropertyError`)

| Code | Name | Scenario (where raised) | Likely cause | Recommended operator response |
|---|---|---|---|---|
| 1 | `AlreadyInitialized` | `initialize` on an initialized contract | A deployment step was re-run | Confirm the contract ID. No change is needed. |
| 2 | `NegativeShares` | `mint`, `transfer`, `buyback`, `forced_transfer` with shares ≤ 0 | Zero or negative amount | Resubmit with a positive share amount. |
| 3 | `InsufficientShares` | `transfer`, `buyback`, `forced_transfer` | Sender holds fewer shares than requested | Check `balance`. |
| 4 | `NoShares` | `deposit_dividend` when total shares is 0 | No shares are outstanding, so there is no one to pay | Mint shares before depositing dividends. |
| 5 | `KycNotApproved` | `mint`, `transfer`, `transfer_from`, `buyback`, `forced_transfer` | A party's KYC is not `Approved` | Run `check-kyc.sh` on each party. |
| 6 | `KycTierTooLow` | `mint`, `transfer`, `transfer_from`, `forced_transfer` | Recipient's KYC tier is below `kyc_tier_required` in the property metadata | A verifier reviews whether the recipient qualifies for a higher tier. Do not lower `kyc_tier_required` without compliance approval. |
| 7 | `CompliancePaused` | `mint`, `transfer`, `transfer_from`, `forced_transfer` | Compliance engine is paused | Check `get_rules`. Follow the [Incident Response Runbook](incident-response.md#1-emergency-pause) before unpausing. |
| 8 | `Blocklisted` | `mint`, `transfer`, `transfer_from`, `forced_transfer` | A party is on the compliance-engine blocklist | Check `is_blocklisted`. Removal requires a recorded, approved change. |
| 9 | `TransferBlocked` | `mint`, `transfer`, `transfer_from` | Another compliance rule denied the movement | Simulate `evaluate_transfer` to find the rule. |
| 10 | `InvalidMetadata` | Property metadata validation on create and `update_meta` (blank required fields, property type, `ipfs_title_hash`) | Malformed metadata | Fix the field and resubmit. |
| 11 | `InvalidDividendAmount` | `deposit_dividend` with amount ≤ 0; `claim_dividend` with nothing unclaimed | Zero deposit, or nothing accrued for the holder | For claims, check the holder's unclaimed amount before claiming. |
| 12 | `InvalidDistributionType` | `deposit_dividend` | Type is not 0 (Rent), 1 (Capital), or 2 (Other) | Resubmit with 0, 1, or 2. |
| 13 | `DividendMathOverflow` | Dividend accrual arithmetic | Amounts too large for checked math | Use smaller amounts and report to maintainers with the inputs. |
| 14 | `InsufficientDividendPool` | `withdraw_dividend_pool` | Withdrawal exceeds the pool balance | Check the pool balance and withdraw less. |
| 15 | `NotAdmin` | **Declared but not raised by the current source** | — | Admin checks on this token fail with a host authorization error instead. |
| 16 | `MigrationVersionNotSequential` | `migrate_schema` with a target other than current + 1 | A version was skipped | Apply migrations one at a time. |
| 17 | `AlreadyAtSchemaVersion` | `migrate_schema` with the current version | Migration already applied | No action needed if it matches. |

---

## carbon-credit-token (`CarbonError`)

| Code | Name | Scenario (where raised) | Likely cause | Recommended operator response |
|---|---|---|---|---|
| 1 | `AlreadyInitialized` | Constructor or `initialize` on an initialized contract | A deployment step was re-run | Confirm the contract ID. No change is needed. |
| 2 | `InsufficientBalance` | `transfer`, `retire`, `retire_on_behalf`, `batch_retire`, `batch_retire_on_behalf` | Balance below the amount (1 token = 1 tonne CO2e, `decimals() == 0`) | Check `balance`. |
| 3 | `KycNotApproved` | `mint`, `transfer`, `retire`, `retire_on_behalf`, `batch_retire`, `batch_retire_on_behalf` | A party's KYC is not `Approved` | Run `check-kyc.sh` on each party. |
| 4 | `CompliancePaused` | `mint`, `transfer` | Compliance engine is paused | Check `get_rules`. Retirement calls report a pause as code 6 instead. |
| 5 | `Blocklisted` | `mint`, `transfer`, `batch_retire_on_behalf` | A party is on the blocklist | Check `is_blocklisted`. Removal requires a recorded, approved change. |
| 6 | `TransferBlocked` | `mint`, `transfer`, and all retirement calls | Another compliance rule denied the movement; on retirement calls this also covers a pause and (except `batch_retire_on_behalf`) a blocklist entry | Check `get_rules` for `paused: true`, then simulate `evaluate_transfer`. |
| 7 | `BatchTooLarge` | `batch_retire`, `batch_retire_on_behalf` with more than 10 entries | Batch over the limit | Split into batches of 10 or fewer. |
| 8 | `InvalidAmount` | `transfer`, retirement calls, `append_retirement_receipt` | Amount is zero or negative | Resubmit with a positive amount. |
| 9 | `FieldTooLong` | Metadata and receipt string validation | A string field is longer than 128 bytes | Shorten the field. Multi-byte characters count as several bytes. |
| 10 | `InvalidBeneficiaryAddress` | `retire_on_behalf`, `append_retirement_receipt` with a beneficiary address | The beneficiary address is not KYC-approved | Approve the beneficiary first, or omit the optional beneficiary address. |

---

## SDK and frontend message tables

The TypeScript SDK ([`sdk/src/errors.ts`](../sdk/src/errors.ts)) turns codes
into display messages, and the frontend re-exports the same table
([`frontend/src/lib/contractErrors.ts`](../frontend/src/lib/contractErrors.ts)).
As of this catalog, that table **does not fully match the contracts**:

| SDK table | Status against the contract enum |
|---|---|
| `rwa` | Codes 1–33 match. Code 34 (`InvalidMetadata`) is missing and decodes as `UnknownContractError`. |
| `kyc` | Codes 1–10 match. Codes 11–17 are missing. |
| `compliance` | Codes 1–10 match. Codes 11–17 are missing. |
| `carbon` | Names and numbers do not match (for example, SDK code 1 is `NotInitialized`; contract code 1 is `AlreadyInitialized`). |
| `invoice` | Names and numbers do not match for most codes (for example, SDK code 4 is `KycNotApproved`; contract code 4 is `InsufficientBalance`). |
| `property` | Names and numbers do not match for most codes (for example, SDK code 5 is `KycTierInsufficient`; contract code 5 is `KycNotApproved`). |

Until the SDK table is corrected, decode `carbon`, `invoice`, and `property`
errors by number from this catalog, not from the SDK or frontend message.
Correcting the SDK table changes SDK behavior and is tracked separately from
this catalog.

---

## Keeping this catalog accurate

The source of truth is each contract's `#[contracterror]` enum. When a variant
is added, renamed, or renumbered, update the matching table here in the same
pull request.

**Reproducible check.** From the repository root, this command prints any
difference between the source enums and the code/name pairs in this catalog. No
output means they match:

```bash
diff \
  <(for f in contracts/*/src/lib.rs; do
      awk '/#\[contracterror\]/{f=1} f&&/pub enum/{e=$3}
           f&&/= [0-9]+,/{gsub(/[ ,]/,""); split($0,p,"="); print e" "p[2]" "p[1]}
           f&&/^}/{f=0}' "$f"; done | sort) \
  <(awk '/^## .*\(`[A-Za-z]+Error`\)/{match($0,/`[A-Za-z]+Error`/); e=substr($0,RSTART+1,RLENGTH-2)}
         e!="" && /^\| [0-9]+ \| `/{split($0,c,"|"); n=c[2]; m=c[3]; gsub(/[ `]/,"",n); gsub(/[ `]/,"",m); print e" "n" "m}' \
      docs/contract-error-catalog.md | sort)
```

**Validation record.**

| Item | Value |
|---|---|
| Source revision reviewed | `main` at `8b4aea5` |
| Variants in source | 116 (`RwaError` 34, `InvoiceError` 21, `KycError` 17, `ComplianceError` 17, `PropertyError` 17, `CarbonError` 10) |
| Enum-to-catalog check | The command above, run from the repository root: no output |
| "Where raised" columns | Derived by reading every `panic_with_error!` call site in `contracts/*/src` (test files excluded) |
| Network behavior | Not exercised. Scenarios are derived from source; no testnet or mainnet calls were made for this catalog. |
| Environment limit | At this revision, the `property-token`, `carbon-credit-token`, and `invoice-token` unit-test targets do not compile, so their error paths were confirmed by reading source rather than by running tests. |

**Assumptions.**

- The catalog describes the contracts as built from this repository. A fork
  that adds or renumbers variants must update its own copy.
- "Likely cause" lists the most common operational causes, not every possible
  one. When a cause is unclear, simulate the failing call and inspect its
  diagnostic events before changing on-chain state.
- Recommended responses never include bypassing KYC or compliance controls.
  Any change to rules, blocklists, or KYC state should follow the approval and
  record-keeping practice in the
  [jurisdiction and blocklist change log template](compliance-change-log-template.md).
