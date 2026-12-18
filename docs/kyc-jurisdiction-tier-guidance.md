# Jurisdiction and Tier Guidance

This guide defines how the KYC registry's three tiers (Basic, Accredited, Institutional) and its jurisdiction field should be used. It also explains how a deployment declares which jurisdictions it supports. It is written for verifiers who write KYC records and for admins who configure the compliance engine and property tokens that read them.

> **This is technical guidance, not legal advice.** Veritoken stores a tier number and a two-letter jurisdiction code. It does not encode any country's investor-classification rules. Which real-world investors qualify for which tier, in which jurisdiction, is decided by the deploying organization and its compliance counsel. Record that decision in your [jurisdiction register](#7-jurisdiction-register-template) and have it reviewed before production use.

Related guides:

- [KYC approval lifecycle](kyc-approval-lifecycle.md): states, transitions, and roles
- [Tier-based compliance engine](tier-based-compliance.md): configuring tier policies
- [Contract API reference: KYC Registry](contract-api-reference.md#kyc-registry) and [Compliance Engine](contract-api-reference.md#compliance-engine)

---

## Table of Contents

1. [Tier values](#1-tier-values)
2. [How tiers are consumed](#2-how-tiers-are-consumed)
3. [What the contract enforces](#3-what-the-contract-enforces)
4. [Jurisdiction values](#4-jurisdiction-values)
5. [Declaring supported jurisdictions](#5-declaring-supported-jurisdictions)
6. [Verifier procedure at approval time](#6-verifier-procedure-at-approval-time)
7. [Jurisdiction register template](#7-jurisdiction-register-template)
8. [Changing a holder's tier or jurisdiction](#8-changing-a-holders-tier-or-jurisdiction)
9. [Corrections made alongside this guide](#9-corrections-made-alongside-this-guide)
10. [Assumptions and validation record](#10-assumptions-and-validation-record)

---

## 1. Tier values

| Tier | Label | Intended use | Label used in the frontend |
|---|---|---|---|
| `0` | Basic | Holders verified to the deployment's baseline KYC standard. This is the default for retail and individual holders. | `Basic` |
| `1` | Accredited | Holders who have additionally been verified as meeting the deployment's accredited or qualified-investor standard for their jurisdiction | `Accredited` |
| `2` | Institutional | Legal entities, such as banks, funds, and other institutional counterparties, verified to the deployment's institutional standard | `Institutional` |

These labels match the contract comments, [tier-based-compliance.md](tier-based-compliance.md#overview), the [glossary](glossary.md), and the frontend (`StatusCard.tsx`, `KycTimelinePage.tsx`, `contractSummary.ts`, `aiSummary.ts`). Any other number is displayed as `Tier N` and is outside the supported range.

**Tiers are ordinal.** Every consumer compares tiers numerically, so a higher tier satisfies any lower minimum. An Institutional holder (`2`) passes a "minimum tier 1" check. If your rules say a higher-tier holder must *not* access something a lower tier can, express that with a tier-policy `blocked` pair ([tier-based-compliance.md](tier-based-compliance.md#policy-model)). Do not try to express it through tier numbering.

**Assign the tier the evidence supports.** A verifier should write the highest tier the holder has been verified for under the deployment's documented criteria. If evidence for a higher tier is missing or stale, write the lower tier. Upgrade later with `update_tier` once the evidence is complete.

---

## 2. How tiers are consumed

| Consumer | What it reads | Rule |
|---|---|---|
| Compliance engine: tier policies | `get_tier(from)`, `get_tier(to)` | Looks up a `TierPolicy` for `(from_tier, to_tier)`, then falls back to `(MAX, to)`, `(from, MAX)`, and `(MAX, MAX)`. It checks `blocked`, `from_tier < min_from_tier`, `to_tier < min_to_tier`, and the per-pair amount cap. It only runs when at least one policy is set. |
| Property token | `get_tier(recipient)` via `token-helpers::get_kyc_tier` | Denies with `KycTierTooLow` when `tier < kyc_tier_required` |
| Frontend | `KycRecord.tier` | Display only (labels above) |

`get_tier` returns the stored tier whatever the holder's state is, and `0` for a missing holder. That is safe in the compliance engine because the KYC state check runs before the tier check: a holder who is not `Approved` is denied before the tier is consulted. See [Denial reason precedence](contract-api-reference.md#compliance-engine).

---

## 3. What the contract enforces

| Entry point | Tier check | Effect of a tier above 2 |
|---|---|---|
| `approve`, `approve_batch` | **None** | Stored as given. The holder is `Approved`. |
| `update_tier` | `new_tier` must be ≤ 2 | Fails with `InvalidTier` (13). No change is made. |
| `revoke` | Stored tier must be ≤ 2 | Fails with `InvalidRevokeTier` (16). The holder **stays Approved**. |
| `revoke_batch`, `reject`, `revoke_all_by_verifier` | None | Succeed normally |

**Operator rule: only ever pass `0`, `1`, or `2` as `--tier`.** Because `approve` does not check the tier, a typo such as `--tier 3` creates an approval that:

- shows as `Tier 3` in the frontend
- cannot be revoked with `revoke` (`InvalidRevokeTier`)
- matches no exact-pair tier policy keyed on 0–2, only wildcard policies
- passes every minimum-tier check, because 3 is greater than any configured minimum

**Recovering a record with tier > 2.** Use one of these options:

- Correct it in place with `update_tier`, passing 0–2. This works while the stored status is `Approved`, and afterwards `revoke` works again.
- Re-`approve` it with the correct tier.
- Remove the approval with `revoke_batch` (a one-entry list works) or `reject`.

Then confirm the outcome with `get_record` and `get_lifecycle_history`.

This gap is covered by the existing test `test_approve_stores_tier_above_max_and_revoke_rejects_it`. This guide documents it without changing contract behavior.

---

## 4. Jurisdiction values

`jurisdiction` is the holder's country code, written at approval time.

| Rule | Enforced by | Error |
|---|---|---|
| Exactly two characters | `approve`, `approve_batch` (`validate_jurisdiction`) | `InvalidJurisdiction` (5) |
| Each character is ASCII `A`–`Z` (uppercase) | Same | Same |
| The pair is a real, currently assigned ISO 3166-1 alpha-2 code | **Not enforced on-chain** | none |

Because the contract only checks shape, `XX` or `ZZ` are accepted. Verifiers must use the holder's real ISO 3166-1 alpha-2 code. Do not use the ISO user-assigned ranges (`AA`, `QM`–`QZ`, `XA`–`XZ`, `ZZ`) unless your register explicitly defines what they mean for your deployment.

Which jurisdiction to record (for example, residence, nationality, or place of incorporation) is a policy decision. Pick one basis per holder type, write it in your register, and apply it consistently. Compliance-engine controls compare these codes as exact strings.

---

## 5. Declaring supported jurisdictions

**The contracts have no built-in list of supported jurisdictions.** Any well-formed code can be written to a KYC record. A deployment defines "supported" through the controls below, and should record the result in its [jurisdiction register](#7-jurisdiction-register-template).

| Control | Where | Behavior | Use it to |
|---|---|---|---|
| Verifier procedure | Off-chain | Verifiers only approve holders from jurisdictions in the register | Prevent unsupported records from being written in the first place |
| Blocked jurisdictions | Compliance engine: `add_blocked_jurisdiction`, `remove_blocked_jurisdiction`, `get_blocked_jurisdictions` | Denies a transfer when either party's recorded jurisdiction is in the list (`FromJurisdictionBlocked` / `ToJurisdictionBlocked`) | Deny-list specific jurisdictions |
| Risk scoring | Compliance engine: `set_risk_config`, `set_jurisdiction_risk_score` | When `max_score > 0`, denies a transfer if either party's score exceeds `max_score` (`RiskScoreTooHigh`). Unscored jurisdictions use `default_score`. | Build an allowlist (see below) |
| Same-jurisdiction rule | Compliance engine: `require_same_jurisdiction` rule | Denies transfers between holders whose recorded jurisdictions differ (`SameJurisdictionRequired`) | Keep a token within a single market |

**Allowlist pattern with risk scoring.** To treat every jurisdiction outside your register as unsupported:

1. Choose a `max_score`, for example `50`.
2. Set `default_score` above it, for example `100`, so that any unscored jurisdiction is denied.
3. Give each supported jurisdiction a score of `50` or less with `set_jurisdiction_risk_score`.

`set_jurisdiction_risk_score` applies the same two-uppercase-letter check as the registry.

**Caution: blocked-jurisdiction entries are not format-checked.** `add_blocked_jurisdiction` stores whatever string it is given. A lowercase or misspelled entry (`us`, `USA`) will never match a stored record, so it silently blocks nothing. After every change, confirm with `get_blocked_jurisdictions` that each entry is two uppercase letters.

None of these compliance-engine controls changes the KYC record. A holder in a newly blocked jurisdiction stays `Approved` in the registry, and only their transfers are denied.

---

## 6. Verifier procedure at approval time

1. Confirm the holder's jurisdiction is listed as supported in the [register](#7-jurisdiction-register-template), and that the tier you intend to assign is offered there.
2. Confirm the evidence on file meets the register's criteria for that tier. If it does not, use the highest tier it does support.
3. Choose the expiry from the register's expiry policy for that tier and jurisdiction. Use `0` only where the register allows permanent approvals. See the [expiry checklist](kyc-expiry-reminder-checklist.md).
4. Submit with `--tier` set to `0`, `1`, or `2` and `--jurisdiction` set to the two uppercase letters. Example with placeholder values:

   ```bash
   stellar contract invoke \
     --source-account "verifier-identity" \
     --network testnet \
     --id "$KYC_ID" \
     -- approve \
     --verifier "G...VERIFIER_ADDRESS" \
     --subject "G...HOLDER_ADDRESS" \
     --tier 1 \
     --expiry 1893456000 \
     --jurisdiction GB
   ```

5. Read the record back with `get_record --addr "G...HOLDER_ADDRESS"`. Confirm `tier`, `jurisdiction`, and `expiry` are what you intended.

Keep the evidence itself off-chain. The registry stores only status, verifier, tier, expiry, and jurisdiction. Never put names, document numbers, or other personal data into any on-chain field or event.

---

## 7. Jurisdiction register template

Copy this table into your deployment's own operating records. It is not stored in this repository. The rows below are **synthetic placeholders** that show the format. They are not recommendations for any real jurisdiction.

| Jurisdiction (ISO alpha-2) | Status | Tiers offered | Tier criteria reference | Expiry policy | Compliance-engine controls | Approved by / date |
|---|---|---|---|---|---|---|
| `AA` _(example)_ | Supported | 0, 1, 2 | `<link to internal policy for AA>` | Tier 0: 12 months. Tiers 1–2: 12 months. | Risk score 20 | `<reviewer>` / `<YYYY-MM-DD>` |
| `ZZ` _(example)_ | Supported, Basic only | 0 | `<link>` | 6 months | Risk score 40. Tier policy blocks `0 → 2`. | `<reviewer>` / `<YYYY-MM-DD>` |
| `XA` _(example)_ | Not supported | none | none | none | In `get_blocked_jurisdictions` | `<reviewer>` / `<YYYY-MM-DD>` |

The example codes are taken from the ISO user-assigned ranges on purpose, so they can never be mistaken for real guidance.

Review the register whenever a jurisdiction's rules change, and at least as often as your [verifier roster review](kyc-verifier-roster-review.md).

---

## 8. Changing a holder's tier or jurisdiction

| Change | Call | Notes |
|---|---|---|
| Upgrade or downgrade tier | `update_tier` | Stored status must be `Approved`; an expired holder qualifies. `new_tier` must be 0–2. Keeps `expiry`, `jurisdiction`, and `verifier`. Records a `TierUpdate` history entry. Does **not** renew an expired approval. |
| Change jurisdiction | `approve` (renewal) | No method changes jurisdiction alone. Re-approving overwrites tier, expiry, jurisdiction, and verifier, so pass all four deliberately. Records an `Approve` history entry. This is covered by `test_jurisdiction_change_via_re_approve_is_recorded`. |
| Both | `approve` | Same as above |

A tier change takes effect on the holder's next transfer. No token-contract action is needed.

---

## 9. Corrections made alongside this guide

Checking existing documentation against the contract found a direct contradiction, which was fixed at the source:

- [mainnet-deployment.md](mainnet-deployment.md#onboarding-kyc-verifiers) listed tiers as `1` = Basic, `2` = Accredited, `3` = Institutional. It now reads `0` / `1` / `2`. Following the old text would have created Institutional approvals at tier 3 that `revoke` cannot remove ([§3](#3-what-the-contract-enforces)).
- The same section, plus [troubleshooting.md](troubleshooting.md) and [rollback-and-recovery.md](rollback-and-recovery.md), passed `--addr` to `approve` and `revoke`. The contract parameter is `subject`, so those examples now use `--subject`.

---

## 10. Assumptions and validation record

**Assumptions**

- Tier criteria and the list of supported jurisdictions are deployment-specific. This repository deliberately ships no default list.
- The ISO user-assigned code ranges cited in §4 follow ISO 3166-1. Confirm against the current standard if it matters for your register.
- CLI flag names are the contract parameter names as shown by `stellar contract info interface`. Commands were not submitted to a network.

**Validation record**

| Item | Detail |
|---|---|
| Date | 2026-12-17 |
| Commit inspected | `8b4aea5` (`main`) |
| Sources checked | `contracts/kyc-registry/src/lib.rs` (`approve`, `approve_batch`, `update_tier`, `revoke`, `validate_jurisdiction`); `contracts/compliance-engine/src/lib.rs` (KYC, jurisdiction, tier-policy, and risk evaluation; `set_jurisdiction_risk_score`; `add_blocked_jurisdiction`); `contracts/property-token/src/lib.rs` (`require_tier`); `contracts/token-helpers/src/lib.rs` (`get_kyc_tier`); frontend tier labels |
| Tests | `cargo test -p kyc-registry`: 152 passed. The tier > 2 behavior of `approve_batch`, `revoke_batch`, and `reject` was confirmed with temporary local tests that were not committed (see the [lifecycle validation record](kyc-approval-lifecycle.md#9-validation-record)). |
| Interface check | `stellar contract info interface --wasm target/wasm32v1-none/release/kyc_registry.wasm` confirms `approve(verifier, subject, tier, expiry, jurisdiction)` and `revoke(verifier, subject)` |
| Not exercised | No network invocation. Compliance-engine behavior is described from source. |
| Reviewer | _Pending: compliance or legal review of §1 and §7 wording before production use._ |
