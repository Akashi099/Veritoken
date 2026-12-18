# Transfer-Denial Troubleshooting Matrix

Use this guide when a token transfer fails and you need to know **why** and
**what to do next**. It maps the compliance engine's deny reasons for the five
most common causes — sender KYC, receiver KYC, blocklist, holding period, and
pause — to a confirming query and an operator action.

Other deny reasons (allowlist, jurisdiction, amount cap, holder cap, tier
policy, risk score) are listed in the
[denial reason precedence](contract-api-reference.md#denial-reason-precedence)
section of the Contract API Reference. They are not covered row by row here.

> **Compliance note.** The actions below describe *how* to change on-chain
> state. Whether you *should* change it — re-approving a revoked holder,
> removing a blocklist entry, or lifting a pause — is a compliance decision
> for your organization. Get that decision recorded before you act.

---

## Prerequisites

The commands use the same shell variables as the
[Incident Response Runbook](incident-response.md#prerequisites):

```bash
export ADMIN_KEY=<your-admin-keypair-name>   # Stellar CLI identity
export NETWORK=testnet                        # or mainnet
export CE_ID=<compliance-engine-contract-id>
export KYC_ID=<kyc-registry-contract-id>
```

Every confirming command in this guide calls a read-only function. With
the Stellar CLI default, a read-only call is simulated and not submitted (see
[deployment-automation.md](deployment-automation.md)). Commands that change
state are marked **(writes)**.

Addresses such as `G...SENDER` are placeholders. Do not paste real holder
addresses or KYC data into tickets or chat; refer to holders by an internal
reference instead.

---

## Step 1 — Get the exact deny reason

Ask the compliance engine directly. `evaluate_transfer` runs the same
evaluation the asset tokens use and returns the **first** failing rule:

```bash
stellar contract invoke \
  --id "$CE_ID" \
  --source-account "$ADMIN_KEY" \
  --network "$NETWORK" \
  -- evaluate_transfer \
  --from G...SENDER \
  --to G...RECEIVER \
  --amount 1000
```

The result is `Allow`, or `Deny` with a `DenyReason` such as
`FromKycExpired`. Find the reason in the [matrix](#step-3--matrix) below.

Do not use `can_transfer` for this. It skips the KYC checks, so it can return
`true` for a transfer that the token will still reject.

If `evaluate_transfer` returns `Allow` but the token still rejects the
transfer, the failure comes from a token-level check rather than the
compliance engine. See [Checks outside the engine](#checks-outside-the-engine).

## Step 2 — If you only have a token error code

A failed transaction reports `Error(Contract, #N)`, where `N` comes from the
**token** contract, not the compliance engine. Each token collapses engine
deny reasons into its own codes. For example, `invoice-token` reports a pause
and a blocklist entry both as `11` `TransferBlocked`. Look the code up in
[Transfer denials across asset tokens](contract-error-catalog.md#transfer-denials-across-asset-tokens)
in the Contract Error-Code Catalog.

A token code never tells you *which* party or *which* rule failed, so run
Step 1 to get the precise reason. Do not decode `invoice`, `property`, or
`carbon` codes with the SDK's `formatContractError`: its tables for those
tokens do not match the contracts (see
[SDK and frontend message tables](contract-error-catalog.md#sdk-and-frontend-message-tables)).

---

## Step 3 — Matrix

### Pause

| Deny reason | Meaning | Confirm | Operator action |
|---|---|---|---|
| `CompliancePaused` | `paused` is `true` in the active rules. Every transfer is blocked, and so is every mint that the token checks against the engine. | `get_rules` → `paused: true`. `get_current_policy_version` shows when (`activation_timestamp`) and how (`change_kind`) it was set. | Treat this as an incident state, not a fault. Confirm with the incident owner that the cause is resolved ([Incident Response §1](incident-response.md#1-emergency-pause)). Check `get_pending_proposal` first: activating a pending proposal replaces the whole rule set, **including** `paused`. When cleared to resume, the admin runs `bash scripts/admin/unpause.sh` **(writes)**. |

### Blocklist

| Deny reason | Meaning | Confirm | Operator action |
|---|---|---|---|
| `FromBlocklisted` | The sender is on the compliance blocklist. | `is_blocklisted --addr G...SENDER` → `true` | A blocklist entry is a deliberate compliance decision. Do not remove it just to let a transfer through. Find the ticket that added it. If the entry was made in error and removal is approved, the admin runs `bash scripts/admin/remove-blocklist.sh G...SENDER` **(writes)**. |
| `ToBlocklisted` | The receiver is on the compliance blocklist. | `is_blocklisted --addr G...RECEIVER` → `true` | Same as above, for the receiver. Usually the right answer is to tell the sender that the destination cannot receive this asset. |

Policy-history records for blocklist changes do not include the address. Keep
the address-to-ticket link in your own records.

### Sender KYC

The engine reads the KYC state from the registry it was initialized with. To
confirm, run `get_kyc_state --addr G...SENDER` against `$KYC_ID`. Use
`get_record` for the full record and `get_lifecycle_history` for who changed it
and when.

| Deny reason | Meaning | Confirm | Operator action |
|---|---|---|---|
| `FromKycMissing` | No KYC record exists for the sender. | `get_kyc_state` → `Missing` | Route the holder to onboarding. A registered verifier approves them with `approve`. Also confirm that the engine and the token point at the same registry (`rwa-token` exposes `kyc_registry`; compare it with your deployment manifest). |
| `FromKycExpired` | The record is `Approved`, but ledger time has reached `expiry`. | `get_kyc_state` → `Expired`; `get_record` → `expiry` ≤ current ledger time | The verifier renews the approval with `approve` and a new future `expiry` (or `0` for no expiry) **(writes)**. Use `get_expiring_soon` to renew holders before they lapse. Expiry is compared against ledger close time, not wall-clock time. |
| `FromKycRevoked` | A verifier, or an admin bulk revocation, revoked the approval. | `get_kyc_state` → `Revoked`; the last `get_lifecycle_history` entry shows the `verifier` and `timestamp` | Do **not** re-approve without sign-off. A revocation may be the result of a compromised-verifier response ([Verifier-Key Revocation](verifier-key-revocation.md)). Re-approval, if authorized, is a new `approve` by a trusted verifier. |
| `FromKycRejected` | A verifier rejected the holder. | `get_kyc_state` → `Rejected` | The holder needs a new KYC review. Only a verifier can approve them after that review. |
| `FromKycPending` | The record has status `Pending`. | `get_kyc_state` → `Pending` | No entry point in the current `kyc-registry` stores a `Pending` record. If you see this, check which registry contract the engine was initialized with. |

### Receiver KYC

The receiver rows mirror the sender rows: `ToKycMissing`, `ToKycExpired`,
`ToKycRevoked`, `ToKycRejected`, `ToKycPending`. They have the same meaning,
confirming query, and action, applied to `G...RECEIVER`.

The sender is always checked first. If both parties have a KYC problem you will
see only the sender's reason. Fix it, then run Step 1 again.

### Holding period

| Deny reason | Meaning | Confirm | Operator action |
|---|---|---|---|
| `HoldingPeriodNotMet` | `min_holding_period` is set and the **sender** became a holder less than that many seconds ago. | `lockup_status --addr G...SENDER` → `locked: true`, `min_release_at`, `seconds_until_unlock` | Tell the holder the unlock time (`min_release_at`, in ledger time). Do not shorten the rule for one holder: the rule is global. Change it only through `propose_rules` → `activate_rules`. If `holder_since` looks later than the holder's real acquisition date, read the note below, then escalate. |
| `RecipientHoldingPeriodExceeded` | `max_holding_period` is set and the **receiver** has been a holder for at least that long. | `lockup_status --addr G...RECEIVER` → `max_release_at` ≤ current ledger time | The receiver cannot take in more of this asset under the current rules. This is a product or compliance decision, not a fault. |

Holding-period notes, from the contract source:

- The clock starts at `holder_since`, which the asset token sets by calling
  `register_holder`. `rwa-token` calls it only when the receiver's balance goes
  from zero to positive. `invoice-token`, `property-token`, and
  `carbon-credit-token` call it on **every** incoming transfer or mint, so each
  receipt restarts that address's clock.
- The minimum holding period applies only to registered holders. If
  `lockup_status` reports `is_holder: false`, the rule is not applied to that
  sender.

---

## Precedence

The engine stops at the first failing check. For the rows in this guide the
order is:

1. `CompliancePaused`
2. `FromBlocklisted`, then `ToBlocklisted`
3. (allowlist checks, when `allowlist_mode` is on)
4. Sender KYC (`FromKyc*`), then receiver KYC (`ToKyc*`)
5. (jurisdiction checks and amount cap)
6. `HoldingPeriodNotMet`, then `RecipientHoldingPeriodExceeded`
7. (holder cap, tier policy, risk score)

The full list is in
[Denial reason precedence](contract-api-reference.md#denial-reason-precedence).
After you resolve one reason, always run Step 1 again: a later check may also
fail.

## Checks outside the engine

Some tokens check things before or after they call the engine. These checks
can fail even when `evaluate_transfer` returns `Allow`, and they can mask the
engine's reason:

| Token | Order of checks on `transfer` |
|---|---|
| `rwa-token` | Frozen sender (`7`) → sender `is_approved` (`2`) → per recipient: amount ≤ 0 (`8`), frozen recipient (`7`), recipient `is_approved` (`2`) → engine. A paused engine with an unapproved sender therefore reports `2`, not `3`. |
| `invoice-token` | Invoice ID (`20` `InvalidMetadata`) → lifecycle status (`2` `AlreadySettled`, `16` `InvalidLifecycleTransition`) → due date (`12` `PastDueDate`) → negative amount (`5`) → sender KYC state (`8`) → receiver KYC state (`8`) → engine. |
| `property-token` | Self-transfer rejected → engine → receiver tier below `kyc_tier_required` (`6` `KycTierTooLow`) → amount and balance. |
| `carbon-credit-token` | Engine → balance. |

## Known limitations

These come from the current source. This guide does not change them.

- **Allowlist denials.** The token-side copies of `DenyReason` (in
  `contracts/token-helpers` and `contracts/rwa-token/src/compliance.rs`) do not
  include `FromNotAllowlisted` or `ToNotAllowlisted`. With `allowlist_mode`
  enabled, a token transfer that hits one of these reasons is expected to fail
  with a host or decoding error instead of a typed code. `rwa-token` is
  expected to report this as `ComplianceEngineUnavailable` (`18`). This was not exercised
  as part of this change; use Step 1 to see the real reason.
- **Mint checks.** `rwa-token` mints check the engine with `can_transfer`,
  using the token contract as the sender. That path does not evaluate KYC
  inside the engine; the token checks the recipient's KYC itself.

---

## Validation record

| Item | Evidence |
|---|---|
| Deny reasons, meanings, and precedence | Read from `evaluate_transfer_inner` in `contracts/compliance-engine/src/lib.rs`. Pinned by the `test_denial_matrix_*` tests in `contracts/compliance-engine/src/test.rs`. |
| KYC states | Read from `get_kyc_state` in `contracts/kyc-registry/src/lib.rs`. Covered by the sender and receiver KYC matrix tests. |
| Token check order | Read from each token's `transfer` function in `contracts/*/src/lib.rs`. Not executed. Per-token codes are maintained in the [Contract Error-Code Catalog](contract-error-catalog.md). |
| Command and argument names | Checked against the contract function signatures. Not run against a network. |
| Test command | `cargo test -p compliance-engine` |

**Environment limits:** no testnet or mainnet calls were made. Values shown
after `→` are contract field and variant names, not output captured from a
live network; the exact CLI formatting may differ.

**Review:** compliance and operational wording needs maintainer review before
this guide is used for production support.
