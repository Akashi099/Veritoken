# Frontend operations and review guide

Scope: issues #1251–#1254. These procedures describe the checked-in frontend,
not a guarantee about a particular deployment. Existing contract authorization
and transaction behavior are unchanged. Use the intended network and contract
IDs throughout; never use a UI role badge as proof of contract authority.

## Admin action confirmation matrix (#1251)

Owner for review: a maintainer of the compliance engine and KYC registry.
The required review below is an operator checklist. It does not claim that every
item is enforced by the current UI. All writes require reviewing the exact
transaction in the wallet before signing. Cancellation before signing must not
be treated as success; after submission, inspect the transaction result and
read back state before retrying.

| Action / contract entry point | Current frontend confirmation | Required operator review before signing | Expected result and recovery |
| --- | --- | --- | --- |
| Pause / compliance `pause` | Admin: “Pause All Transfers” dialog | Network, compliance contract ID, current pause state, incident scope; transfers consulting this engine will be blocked | Read back `get_rules().paused=true`. Recovery uses a separate authorized `unpause` transaction after incident review. |
| Unpause / compliance `unpause` | Admin: “Unpause Transfers” dialog | Network, contract ID, incident resolution, active rules and pending proposals; remaining restrictions still apply | Read back `paused=false`; this does not guarantee transfer eligibility. Re-pause requires another transaction. |
| Blocklist add / `add_to_blocklist` | Admin submits directly to wallet; no application dialog | Full target address, network, contract ID, reason, current blocklist status, transfer impact | Re-read target membership. Removal is a separate authorized transaction. |
| Blocklist remove / `remove_from_blocklist` | Admin submits directly to wallet; no application dialog | Full target address, reason for removal, network, contract ID; other restrictions remain | Re-read target membership. Re-add requires another transaction. The Admin list displays only the first 50 entries. |
| Immediate rules / `set_rules` | “Save Rules (Immediate)” dialog | Compare every old/new rule, units, pause flag, same-jurisdiction setting; explicitly acknowledge time-lock bypass | Rules change immediately upon successful execution. Reverting requires saving earlier values in a new transaction. A pending proposal is not cleared by `set_rules`; review it separately. |
| Delayed rules / `propose_rules` | “Propose Rule Change” when proposal mode is enabled and delay is positive | Full rules, description required by contract, delay, expected activation time, any existing proposal that will be replaced | Proposal alone does not change active rules. Inspect pending proposal; activation requires a separate call after the ledger timestamp reaches `activate_at`. |
| Activate / `activate_rules` | “Activate Pending Rules” dialog | Re-read pending rules and ledger activation time; compare against current active rules, including pause changes since proposal | Pending rules replace active rules and proposal is removed. Contract activation is permissionless after the delay; the UI wallet flow does not make it admin-only. |
| Admin role changes | No role-editing controls in `AdminPage.tsx` | Use the specific contract's authorized tooling; verify old/new full addresses and retain access to an authorized admin | Compliance uses `propose_admin` / `accept_admin`; KYC also exposes `add_admin` / `remove_admin`. Verify actual contract state after each step; do not infer authority from frontend role heuristics. |
| Verifier add/remove / KYC `add_verifier`, `remove_verifier` | No verifier-management controls in Admin | KYC contract ID, caller authority, full verifier address, intended grant/revocation; distinguish verifier membership from holder KYC approval | Read back `verifier_list_pub` or paginated `get_verifiers`. Removing a verifier does not itself revoke all previous approvals; `revoke_all_by_verifier` is a distinct operation requiring separate review. |

Important rule-form limitation: the Admin form writes `allowlist_mode=false`
and `max_holding_period=0` in addition to its editable fields. Review these
values before copying a configuration there. Its rule summary dialog does not
show every serialized field. The generic `ConfirmDialog` supports a network
indicator but Admin currently does not enable it. Verify network and contract
independently. These are recorded review gaps, not newly added UI enforcement.

Sources: [Admin page](../frontend/src/pages/AdminPage.tsx),
[confirmation dialog](../frontend/src/components/ConfirmDialog.tsx),
[role heuristics](../frontend/src/lib/roleStore.ts),
[compliance contract](../contracts/compliance-engine/src/lib.rs), and
[KYC contract](../contracts/kyc-registry/src/lib.rs).
For incident decisions, use the [incident runbook](incident-response.md).

## Configuration import feedback (#1252)

Owner for review: frontend and compliance maintainers.

1. **Validate:** select a version `1.0` export. Invalid JSON, missing rule keys,
   incompatible version, or malformed tier entries produce a parser error and
   no preview. Parsing is structural and incomplete: it is not contract
   validation. Verify numeric ranges, booleans, durations, tier values, risk
   scores, and metadata before use. `configToRules` also rejects rule amounts
   and durations that are not non-negative decimal strings when preparing the
   review. A preparation error does not apply anything.
2. **Preview:** compare the source network with the selected network, label,
   export timestamp, every rule, tier policies, and risk config. No live diff,
   authorization check, or transaction simulation is performed here. File
   exports exclude blocklisted addresses. Treat files from unknown sources as
   untrusted input even when they parse.
3. **Confirm review:** the button labeled “Review for … (no transaction)”
   opens a confirmation. Confirming converts values locally and shows a toast.
   It neither populates the Admin form nor calls an on-chain write helper.
   A connected wallet is currently required by the page guard, even though
   this step sends no transaction.
4. **Apply separately:** manually enter supported rule fields in Admin and
   review the matrix above. Tier policies and risk config require separate
   supported contract calls. Immediate save bypasses the rule delay; a proposal
   needs separate activation. `paused=true` affects transfers only after the
   corresponding rule write or activation succeeds on-chain.
5. **Rollback:** before a write, cancel or choose a different file; nothing
   on-chain needs reverting. After a write, compare live state with an earlier
   reviewed export and submit separate corrective transactions. There is no
   automatic rollback. Browser snapshots capture at most the first 50
   blocklisted addresses, and Restore loads only `snapshot.config` into the
   preview; it does not restore blocklist membership.

The library's separate `applyComplianceConfig` helper writes rules, then each
tier policy, then optional risk config in sequential transactions. This page
does not call it. Callers elsewhere must account for partial completion and
re-read state after a failure; the sequence is not atomic. A null risk config
or omitted tier policy is not a deletion instruction in that helper.

Sources: [Config I/O page](../frontend/src/pages/ComplianceConfigIOPage.tsx),
[format, parser, validation and write helper](../frontend/src/lib/complianceConfig.ts),
and [snapshots](../frontend/src/lib/snapshots.ts).

## Marketplace transaction-risk hints (#1253)

Owner for review: marketplace frontend maintainer, with domain review of copy.
Every listing displays these limitations alongside its existing readiness badge:

| Context | Evidence available / wording constraint |
| --- | --- |
| Jurisdiction | Listing data does not supply the asset jurisdiction. Say it is unavailable and direct the user to issuer documents and eligibility review; do not invent a country or imply legal permission. |
| KYC | “KYC required” is not a participant approval check. Both parties' current approval and expiry need separate verification. |
| Compliance | Pause is snapshot context. No pause badge does not prove eligibility, particularly when reads fail or data is old. Blocklist, holding periods, limits and other rules can still block transfers. |
| Liquidity | No order book, executable price, or buyer availability is measured. Supply and holder count do not establish liquidity. |

The page is read-only. “Ready” is a limited snapshot indicator, not transfer
approval or external listing permission. Existing readiness calculations are
preserved. Invoice, property, and carbon listings use placeholder supply/holder
values; these are not liquidity evidence. Hints are information, not legal or
investment advice. Refresh and review transaction-specific evidence separately.

Sources: [Marketplace page](../frontend/src/pages/MarketplacePage.tsx) and
[snapshot reads](../frontend/src/lib/readApi.ts). Snapshot reads can fall back
to `paused=false` when rules are unavailable; absence of a pause signal must
not be described as affirmative proof that transfers are allowed.

## Status-page maintenance copy (#1254)

Owner for review: operations and frontend maintainers. Use the copy below for
operator notices. Stale, offline, and unknown are communication states, not
new `HealthStatus` enum values or automatic maintenance detection.

| State | Evidence / mapping | Approved draft copy |
| --- | --- | --- |
| Healthy | `ok`; configured probes succeeded | “Operational — the latest contract response checks succeeded. This does not verify transaction eligibility or all service functions.” |
| Degraded | `degraded`; mixed probe results | “Degraded — some contract checks did not succeed. Review individual results before retrying an affected action.” |
| Misconfigured | `misconfigured`; missing/malformed ID or a simulation error | “Configuration needs review — check the selected network, contract IDs, and initialization. A simulation error does not establish a network outage.” |
| Stale | Earlier report retained after refresh failure, or operator establishes data is older than expected | “Status may be out of date. Last successful report: [UTC timestamp]. Refresh to retry; current availability is unconfirmed.” |
| Offline / unreachable | `unreachable` means a failed RPC probe, not independently confirmed downtime | “Unable to reach the service from this client. Check connectivity and RPC availability. This check alone does not confirm an outage.” Use “Offline” only after independent operator confirmation. |
| Unknown | No completed report, or check failed without usable current evidence | “Current status unknown. Checks have not completed successfully. Retry and review diagnostics before assuming availability.” |

For planned maintenance, publish only confirmed details:

> Scheduled maintenance: [service/network], [start UTC] to [end UTC].
> Expected impact: [confirmed affected actions]. Next update: [UTC timestamp].
> Current availability is shown by the latest checks; maintenance completion
> will be confirmed after verification.

Do not claim that funds are safe, transactions completed, or all services are
restored based solely on a response probe. Replace every bracketed field before
publishing. The status page refreshes every 60 seconds while open, subject to
browser scheduling and request duration. It has no automatic stale threshold,
offline detection, or maintenance scheduler. Its current labels remain
Operational, Degraded, Misconfigured and Unreachable.

Sources: [Status page](../frontend/src/pages/StatusPage.tsx) and
[probe definitions and status aggregation](../frontend/src/lib/deploymentHealth.ts).

## Validation record and review procedure

Performed: static source inspection on 2026-12-18 of the linked pages, helper
functions, dialog, role store, and contract entry points. Procedure: trace each
UI action to its handler and contract method; compare labels with actual writes;
check relative document links against repository paths. No npm, build, lint,
test, browser, wallet, or network validation was run, per the task constraint.
No transaction result is claimed as verified.

Pending manual review (use a disposable local/test deployment and synthetic
identities if later authorized):

- Admin: compare each matrix row with the visible flow; cancel dialogs and
  wallet prompts, confirm no write occurred, then separately check successful
  and rejected transactions and read back state. Include early activation,
  replaced proposals, incorrect authority and blocklist pagination.
- Import: check malformed JSON, unsupported version, missing rules, malformed
  tier policy, invalid numeric rule, a different source network, and
  `paused=true`. Confirm review sends no transaction and does not populate
  Admin; confirm Restore does not change the blocklist. Parser acceptance alone
  must never be recorded as successful contract validation.
- Marketplace: inspect deployed and placeholder listings, each readiness
  filter, paused and unavailable compliance data, and a failed refresh that
  retains earlier listings. Verify all four context hints remain visible and
  no text promises transfer success or liquidity.
- Status: review all four existing enum labels, initial checking, refresh
  errors with and without an earlier report, and the notice templates above.
  Verify a failed refresh identifies any retained report as earlier evidence.

Maintainer/domain review remains pending; no reviewer was contacted as part of
this edit. Before release, record reviewer, date, inspected version, scenarios
actually exercised, and any unresolved gaps. A broader transaction wizard,
automatic rollback, new status model, and readiness algorithm changes were
considered out of scope: copy corrections and this operating artifact address
the requested guidance without changing write behavior.
