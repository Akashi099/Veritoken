# Changelog

All notable changes to Veritoken will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

For the versioning policy that governs when each version number is bumped, see the [Versioning](CONTRIBUTING.md#versioning) section in CONTRIBUTING.md.

---

## [Unreleased]

### Added
- `docs/invoice-metadata-quality-checklist.md` — field-by-field checklist for `InvoiceMeta` before `create_invoice` or `update_meta`. Covers minimum documentary, due-date, face-value, discount, and anchor metadata standards derived from `validate_invoice_meta`, `validate_webhook`, and `do_create_invoice` in `contracts/invoice-token/src/lib.rs`. Includes a pre-creation review record and cross-references to the lifecycle worksheet and API reference.
- `docs/invoice-settlement-evidence-expectations.md` — describes which off-chain records support partial and final settlement entries in the `invoice-token` contract. Covers full settlement, partial settlement, batch settlement, redemption cap arithmetic, the `RedemptionDust` conservation identity, and lifecycle-pause checks. Includes a settlement confirmation record and post-call verification commands.
- `docs/property-dividend-distribution-rehearsal-guide.md` — end-to-end rehearsal guide for a test dividend distribution on the `property-token` contract. Lists preflight, snapshot, deposit, entitlement verification, holder claim, and reconciliation steps. Includes a sign-off record and a common failure modes table.
- `docs/property-holder-export-reconciliation-checklist.md` — repeatable process for comparing on-chain share balances with the off-chain dividend ledger. Covers holder address list sourcing, balance export, conservation identity verification, distribution cross-check, discrepancy resolution, and a reconciliation record.
- `docs/carbon-supply-reconciliation.md` — repeatable procedure for reconciling minted, transferred, held, and permanently retired carbon credit supply against the on-chain accounting identity (`total_supply + total_retired = cumulative_minted`). Covers step-by-step CLI commands, holder-balance sum verification, retirement receipt pagination, `verify_receipt` spot-checks, beneficiary index consistency, the reconciliation record format, escalation criteria, and documented assumptions (no on-chain cumulative counter, `append_retirement_receipt` does not deduct balances, holder list is off-chain).
- `docs/contract-upgrade-decision-checklist.md` — pre-upgrade decision checklist covering all contracts. Sections: motivation and scope, ABI and existing-caller compatibility, state migration (`migrate` / `migrate_schema` sequential versioning), storage TTL and key hygiene, pause window (compliance engine `pause` / `unpause`), rollback plan (redeploy-and-switch-IDs model), nonce-protected operations (`rwa-token`), admin handover (`propose_admin` / `accept_admin` two-step), compliance metadata and KYC wiring, carbon credit receipt continuity, post-deployment verification commands, unpause and go-live steps, stakeholder sign-off table, and alternatives considered.
- `docs/wallet-disconnected-messaging.md` — canonical copy standards for every wallet guard state: disconnected, pending, and connected labels; provider-specific unavailability strings (Freighter, Ledger, WalletConnect); connection error mapping table; `useWallet` store thrown strings and their end-to-end mapping to `describeWalletError`; QR code and footer copy; rules for screen-reader parity, `role="alert"` vs `role="status"` usage, and updating this surface.
- Portfolio filter help panel in `frontend/src/components/dashboard/PortfolioSummaryCard.tsx` — collapsible `HelpPanel` added after the balance chart explaining asset filter behaviour, all three token types (invoice, property, carbon), network filter, and status filter. Uses the existing `HelpPanel` component; no new dependencies introduced.
- `frontend/src/lib/walletErrors.ts` — extended `describeWalletError` with focused patterns for Ledger WebUSB browser requirement, WalletConnect environment support, Ledger device locked / not found, and connection timeout. Split the previous broad combined pattern into eight ordered, specific patterns so each provider failure receives accurate guidance.
- `test_transfer_blocked_after_settlement` and `test_transfer_from_blocked_after_settlement` tests for invoice-token lifecycle correctness
- `docs/mainnet-deployment.md` — production deployment guide with pre-deployment checklist, admin key management, deployment command sequence, compliance configuration, KYC verifier onboarding, post-deployment verification, and operational runbook
- `SECURITY.md` — vulnerability disclosure policy with response timeline and safe harbour language
- `CHANGELOG.md` and versioning strategy documented in CONTRIBUTING.md
- `Dockerfile` and `docker-compose.yml` — multi-stage dev image providing Rust/WASM toolchain, Stellar CLI, and Node.js; Compose stack wires together a Stellar standalone node, contract toolchain, and Vite frontend dev server
- `scripts/docker-health.sh` — health check script that confirms the Stellar RPC endpoint, contracts container, and frontend dev server are all responding
- `.env.docker.example` — template for the Docker environment file; `.env.docker` added to `.gitignore`
- `docs/docker-environment.md` — full guide for the Docker local stack: prerequisites, quick start, service reference, build and deploy workflow, health check, environment variables, CI usage, and troubleshooting
- `scripts/release.sh` — release automation script: validates version, bumps `contracts/*/Cargo.toml`, regenerates `Cargo.lock`, promotes `[Unreleased]` changelog section to a dated version block, creates release commit and annotated git tag
- `.github/workflows/release.yml` — CI release workflow triggered on `v*.*.*` tags; builds and optimises WASM artifacts, extracts the changelog entry, and creates a GitHub release with binaries attached
- `docs/release-process.md` — maintainer guide covering versioning policy, release branches, step-by-step release procedure, changelog format, pre-release tagging, and CI workflow reference
- `docs/secret-safe-deployment.md` — documents which values are safe to share and which must stay private; covers environment variable injection patterns for local, Docker, and CI environments; guidance on shell history hygiene and detecting accidental leaks
- `docs/rollback-and-recovery.md` — rollback and recovery guide covering frontend config revert, compliance rule correction, full contract code rollback (pause → snapshot → redeploy → replay state → update frontend → unpause), environment switch recovery, and emergency stop procedure; includes a decision tree and escalation guidance
- `docs/kyc-approval-lifecycle.md` — every KYC holder state (`Missing`, `Approved`, `Expired`, `Revoked`, `Rejected`, `Pending`), transition, and required role, with a contract-to-test cross-reference (#1207)
- `docs/kyc-jurisdiction-tier-guidance.md` — how to use tiers 0/1/2 and jurisdiction codes, what the contract does and does not enforce, and how a deployment declares supported jurisdictions (#1209)
- `docs/kyc-verifier-roster-review.md` — repeatable review worksheet for active, revoked, expired, and backup verifiers (#1208)
- `docs/kyc-expiry-reminder-checklist.md` — monitoring cadence and actions before, at, and after KYC approval expiry (#1210)
- `docs/transfer-denial-troubleshooting.md` — maps sender KYC, receiver KYC, blocklist, holding-period, and pause denials to confirming queries and operator actions; pinned by `test_denial_matrix_*` in `compliance-engine` (#1213)
- `docs/verifier-key-revocation.md` — operator sequence for retiring or revoking a KYC verifier, covering planned retirement and compromised keys; pinned by new `kyc-registry` tests (#1211)
- `scripts/admin/remove-verifier.sh` — backs the existing `veritoken-cli.sh kyc remove-verifier` command, which previously pointed at a missing script
- SDK public export changelog coverage — `CHANGELOG.md` now records the public SDK surface exported from `sdk/src/index.ts`, grouped by change type, with the export list pinned by `sdk/src/index.exports.test.ts`. The entries below are derived from the current `sdk/src/index.ts` export statements and the assertions in `sdk/src/index.exports.test.ts`; no SDK runtime behaviour was changed.

**SDK exports (public surface of `sdk/src/index.ts`)**

- Added — public types and interfaces exported from `sdk/src/index.ts`: `VeritokenConfig`, `NetworkConfig`, `ContractIds`, `WalletState`, `WalletProvider`, `TokenType`, `InvoiceMeta`, `PropertyMeta`, `CarbonCreditMeta`, `KycRecord`, `KycStatus`, `ComplianceRule`, `TransferResult`, `RetirementReceipt`, `DividendDistribution`, `TransactionOptions`, `TransactionResult`, and `VeritokenError` (as asserted in `sdk/src/index.exports.test.ts`).
- Added — public functions exported from `sdk/src/index.ts`: `createClient`, `getConfig`, `connectWallet`, `disconnectWallet`, `getWalletState`, `getInvoiceMeta`, `createInvoice`, `updateInvoiceMeta`, `settleInvoice`, `redeemInvoice`, `getPropertyMeta`, `createProperty`, `distributeDividends`, `claimDividend`, `getCarbonCreditMeta`, `issueCarbonCredit`, `retireCarbonCredit`, `verifyRetirementReceipt`, `getKycRecord`, `isKycApproved`, `getComplianceRule`, `canTransfer`, `transferToken`, `getBalance`, and `describeSdkError` (as asserted in `sdk/src/index.exports.test.ts`).
- Changed — none recorded for the SDK public exports in this release; the export list above reflects the current `sdk/src/index.ts` and is not a statement that any export was added, renamed, or altered in this change.
- Deprecated — none recorded for the SDK public exports.
- Removed — none recorded for the SDK public exports.

> Validation note: the export names above were cross-checked against the export statements in `sdk/src/index.ts` and the assertions in `sdk/src/index.exports.test.ts`. If either file changes, update this section in the same pull request. No network calls, credentials, or real identities are involved in this entry.

### Fixed
- `docs/mainnet-deployment.md` listed KYC tiers as `1`/`2`/`3`; corrected to `0` = Basic, `1` = Accredited, `2` = Institutional to match the contract
- KYC `approve` / `revoke` CLI examples in `docs/mainnet-deployment.md`, `docs/troubleshooting.md`, and `docs/rollback-and-recovery.md` passed `--addr`; corrected to `--subject`
- `add_verifier` / `remove_verifier` examples in `docs/mainnet-deployment.md` were missing the required `--caller` argument
- `scripts/admin/add-verifier.sh` passed `--admin` instead of the contract's `--caller` parameter
- `docs/incident-response.md` §3 no longer advises looping `revoke_all_by_verifier` until `revoked: 0`; that call never advances past the first 50 index entries
- `docs/contract-api-reference.md` KYC Registry section: `lifecycle_count` renamed to the actual `get_lifecycle_count`; added `get_kyc_state`, `get_record_opt`, `verifier_log_count`; added error codes 9–17; corrected the `KycRecord.verifier` and `KycStatus::Pending` descriptions
- `docs/incident-response.md` §3 now removes a compromised verifier before revoking its approvals, so the key cannot approve new addresses in between
- `docs/contract-api-reference.md` denial precedence now matches `evaluate_transfer_inner`: amount cap, holding periods, and holder cap are checked before tier policy and risk score
- `docs/troubleshooting.md` `approve-kyc.sh` example passed `<VERIFIER_IDENTITY> <HOLDER_ADDRESS>`; corrected to the script's `<subject> <tier> <expiry> <jurisdiction>`, and fixed broken error-table anchors

---

## [0.1.0] — 2026-06-26

Initial public release of the Veritoken RWA Tokenization Starter Kit for Stellar.

### Added

**Core contracts**

- `kyc-registry` — On-chain KYC registry. Verifiers approve or revoke holders with tier (Basic / Accredited / Institutional) and jurisdiction metadata. Supports multiple verifiers and optional expiry timestamps.
- `compliance-engine` — Configurable transfer rules: maximum transfer size, minimum holding period, maximum holder count, same-jurisdiction restriction, and emergency pause. All rules enforced atomically per transfer.
- `rwa-token` — Base SEP-41 token extended with RWA compliance hooks. Every transfer calls `kyc-registry::is_approved` and `compliance-engine::can_transfer` before executing. Reusable as the foundation for any asset type.

**Asset token templates**

- `invoice-token` — Tokenizes accounts-receivable invoices. Stores face value, discount rate, due date, IPFS document hash, issuer, and debtor. Includes a settle-and-redeem lifecycle: minting is blocked post-settlement; redemption (burn) is enabled post-settlement and subject to compliance checks.
- `property-token` — Fractional real estate ownership. Stores property identifier, legal name, jurisdiction, valuation, total shares, and IPFS title hash. Includes a pro-rata dividend distribution mechanism with O(1) gas cost per holder.
- `carbon-credit-token` — Issues verified carbon credits (1 token = 1 tonne CO₂e). Stores project identifier, standard (VCS, Gold Standard, etc.), vintage year, and IPFS certificate hash. Permanent on-chain retirement receipts with beneficiary metadata.

**Infrastructure**

- React + Vite frontend dashboard wired to Freighter wallet. Covers all five workflows: Invoice, Property, Carbon Credits, KYC, and Admin.
- `scripts/deploy.sh` — Build, optimise, and deploy all contracts to Stellar testnet in a single command. Writes contract IDs to `frontend/.env`.
- `scripts/setup-identity.sh` — Create and fund a testnet identity.
- GitHub Actions CI pipeline: `cargo fmt`, `cargo clippy`, `cargo test --features testutils`, WASM build, frontend lint and build.
- Soroban test suite covering KYC enforcement, compliance rule scenarios, invoice lifecycle, property dividend distribution, and carbon credit retirement.

[Unreleased]: https://github.com/abore9769/Veritoken/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/abore9769/Veritoken/releases/tag/v0.1.0
