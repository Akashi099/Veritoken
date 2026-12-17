# Changelog

All notable changes to Veritoken will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

For the versioning policy that governs when each version number is bumped, see the [Versioning](CONTRIBUTING.md#versioning) section in CONTRIBUTING.md.

---

## [Unreleased]

### Added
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

### Fixed
- `docs/mainnet-deployment.md` listed KYC tiers as `1`/`2`/`3`; corrected to `0` = Basic, `1` = Accredited, `2` = Institutional to match the contract
- KYC `approve` / `revoke` CLI examples in `docs/mainnet-deployment.md`, `docs/troubleshooting.md`, and `docs/rollback-and-recovery.md` passed `--addr`; corrected to `--subject`
- `add_verifier` / `remove_verifier` examples in `docs/mainnet-deployment.md` were missing the required `--caller` argument
- `scripts/admin/add-verifier.sh` passed `--admin` instead of the contract's `--caller` parameter
- `docs/incident-response.md` §3 no longer advises looping `revoke_all_by_verifier` until `revoked: 0`; that call never advances past the first 50 index entries
- `docs/contract-api-reference.md` KYC Registry section: `lifecycle_count` renamed to the actual `get_lifecycle_count`; added `get_kyc_state`, `get_record_opt`, `verifier_log_count`; added error codes 9–17; corrected the `KycRecord.verifier` and `KycStatus::Pending` descriptions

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
