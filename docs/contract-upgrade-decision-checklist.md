# Contract Upgrade Decision Checklist

Use this checklist before every contract upgrade across any Veritoken contract
(`rwa-token`, `kyc-registry`, `compliance-engine`, `invoice-token`,
`property-token`, `carbon-credit-token`).

Work through every section in order. For each item mark **Pass**, **Finding**,
or **N/A**. Record findings with a severity (Critical / High / Medium / Low) and
a brief note. Do not proceed to deployment until all Critical and High findings
are resolved or explicitly accepted by a contract maintainer.

Soroban contracts are immutable — there is no in-place code replacement. An
"upgrade" means deploying a new contract instance, migrating state, and updating
the frontend and SDK to point at the new IDs. The rollback path is therefore a
fresh deployment, not a revert. See [rollback-and-recovery.md](rollback-and-recovery.md)
for the full procedure.

---

## 1. Motivation and scope

| Item | Status | Notes |
|---|---|---|
| The upgrade has a written rationale (bug fix, new feature, schema change, dependency bump). | | |
| The scope is bounded: only the contracts listed in this record are being upgraded. | | |
| A GitHub issue or PR exists that links to this checklist. | | |
| A subject-matter reviewer has been identified for compliance, security, and financial statements. | | |

---

## 2. Compatibility — ABI and existing callers

Soroban contract ABIs are encoded in WASM; existing SDK clients, frontends, and
integration tests are sensitive to function signature changes.

| Item | Status | Notes |
|---|---|---|
| Every public function that existed in the previous version is still present with the same name and parameter types (or removed intentionally with a documented migration path). | | |
| New parameters added to existing functions are either optional or have backward-compatible defaults. | | |
| Error code integers (`#[repr(u32)]`) for existing variants are unchanged. New variants are appended, never inserted. | | |
| `contracttype` structs that are stored on-chain have not had fields removed, reordered, or had their types changed. (Adding fields at the end of a struct is acceptable when the XDR layout is compatible.) | | |
| The SDK client files in `sdk/src/` have been regenerated or manually updated to match the new ABI. | | |
| `npm test` in `sdk/` passes against the new contract interface. | | |
| Frontend TypeScript types in `frontend/src/types/` are consistent with the new ABI. | | |

**Applies to:** all contracts.

---

## 3. Migration — state layout changes

| Item | Status | Notes |
|---|---|---|
| If `DataKey` variants were added, removed, or renamed, all affected storage paths are enumerated and a migration plan exists. | | |
| `migrate()` or `migrate_schema()` is called as the first admin transaction after deployment of the new contract, before any user transactions. | | |
| `migrate_schema()` increments the numeric schema version by exactly one (`to_version == current + 1`). The contract enforces this; the deployment script must pass the correct value. | | |
| A `MigrationRecord` or `SchemaVersionRecord` is written on-chain and confirmed via `get_migration_record()` / `get_schema_migration_record()` after deployment. | | |
| State that must be carried forward (balances, KYC approvals, compliance rules, retirement receipts) has been exported via the snapshot commands in [rollback-and-recovery.md — Step 2](rollback-and-recovery.md#step-2--snapshot-all-state) before the new contract is deployed. | | |
| The replay script has been tested on a testnet fork or standalone node before running on mainnet. | | |

**Applies to:** `rwa-token` (uses `migrate` and `migrate_schema`). For other
contracts that do not expose migration entry points, mark migration items N/A
and document that no schema change occurred.

---

## 4. Storage — TTL and key hygiene

| Item | Status | Notes |
|---|---|---|
| Every new persistent storage key has a `THRESHOLD` / `BUMP` extend-TTL call in both its write path and its read path. | | |
| New instance-storage keys are bumped at the top of every entry-point that reads them. | | |
| No existing `THRESHOLD` or `BUMP` constant has been reduced without a documented rationale (reducing TTL below the remaining ledger life of existing keys causes silent data loss). | | |
| No raw string keys have been introduced; all storage uses the typed `DataKey` enum. | | |
| The [storage-layout.md](storage-layout.md) table has been updated to reflect added, removed, or renamed keys. | | |

---

## 5. Pause — safe window for the upgrade

Contracts use the compliance engine's `pause` / `unpause` to freeze transfers
while the upgrade is in progress.

| Item | Status | Notes |
|---|---|---|
| The compliance engine linked to each upgraded token contract is paused before the new contract is deployed. Command: `stellar contract invoke --id "$CE_ID" -- pause`. | | |
| All token contracts that share the compliance engine are accounted for — pausing one engine pauses all tokens wired to it. | | |
| Stakeholders (token holders, integrators, frontend users) have been notified of the maintenance window and expected duration. | | |
| The pause is confirmed via `get_rules` before proceeding: `paused` field must be `true`. | | |
| A maximum pause duration has been agreed and communicated. If deployment takes longer, escalate before the window expires rather than leaving users blocked without warning. | | |

---

## 6. Rollback plan

Because contracts are immutable, the rollback plan is to point the frontend back
at the previous contract IDs, which remain live on-chain.

| Item | Status | Notes |
|---|---|---|
| The previous contract IDs are recorded in a secure out-of-repo document and are confirmed reachable on the target network. | | |
| `frontend/.env` can be restored to the previous IDs within 5 minutes (the values are documented and accessible to whoever holds the deployment keys). | | |
| The compliance engine on the **previous** contracts is unpaused as the first rollback step if the upgrade is abandoned mid-way. | | |
| The rollback trigger criteria are defined: specific symptoms or time limits after which the team switches back rather than continuing to debug. | | |
| [rollback-and-recovery.md — Section 3](rollback-and-recovery.md#3-contract-code-rollback) has been read and the state-replay steps are understood. | | |

---

## 7. Nonce-protected operations (rwa-token)

The `rwa-token` contract uses a replay-protection nonce for admin operations
(`propose_admin`, `accept_admin`, `assign_role`, `revoke_role`,
`update_kyc_registry`, `update_compliance_engine`, `set_compliance_metadata`,
`migrate`, `migrate_schema`).

| Item | Status | Notes |
|---|---|---|
| The current admin nonce has been read via `admin_nonce()` and recorded before any upgrade transaction is submitted. | | |
| Every nonce-protected call in the deployment script passes `nonce` as the value returned by `admin_nonce()` at that moment (the nonce increments by 1 on each successful call). | | |
| The deployment script submits nonce-protected calls sequentially, not in parallel, so each call sees the correct incremented nonce. | | |
| `execute_recovery()` bumps the nonce by 1 on success; if a recovery was executed close to the upgrade, the nonce read in the step above accounts for it. | | |

**Applies to:** `rwa-token` only. Mark N/A for other contracts.

---

## 8. Admin handover and key hygiene

| Item | Status | Notes |
|---|---|---|
| The admin key used for the upgrade is the same key registered as admin in the new contract's constructor (`__constructor` sets admin atomically at deploy time). | | |
| `propose_admin` / `accept_admin` two-step handover is used if the admin address is changing as part of the upgrade. A single `set_admin` call is deprecated and must not be used. | | |
| The admin key for mainnet deployments is stored on a hardware wallet (Ledger) or HSM — never a hot key or `.env` file. | | |
| Any pending admin proposal (`read_pending_admin`) is resolved (accepted or cleared) before the upgrade begins, so the new contract starts with a clean admin state. | | |

---

## 9. Compliance metadata and KYC wiring

| Item | Status | Notes |
|---|---|---|
| The KYC registry address passed to the new contract's constructor matches the live, correctly-configured registry on the target network. | | |
| The compliance engine address passed to the new contract's constructor is the same engine (or a correctly-configured replacement) as used by the previous contract. | | |
| If a new compliance engine is deployed as part of this upgrade, its `initialize()` has been called with the correct KYC registry and rules before the token contract is deployed. | | |
| Compliance metadata fields (`legal_entity`, `governing_law`, `isin`, `prospectus_hash`) carried forward from the previous contract have been replayed via `set_compliance_metadata()` and confirmed with `get_all_compliance_metadata()`. | | |
| No placeholder values (`"PLACEHOLDER"`, empty strings where the contract rejects them) appear in any constructor argument. | | |

---

## 10. Carbon credit token — retirement receipt continuity

This section applies only when upgrading `carbon-credit-token`.

| Item | Status | Notes |
|---|---|---|
| All retirement receipts from the previous contract have been exported via `get_receipts(0, 100)` pagination and stored in `snapshot/carbon-receipts-<date>.json`. | | |
| `total_retired` and `retirement_count` from the previous contract are recorded before deployment. | | |
| Receipts are replayed into the new contract using `append_retirement_receipt()` for each historic retirement, with the original `retiree`, `amount`, `beneficiary`, `reason`, and `beneficiary_address`. | | |
| After replay, `total_retired` and `retirement_count` on the new contract match the exported figures. | | |
| The supply reconciliation procedure ([carbon-supply-reconciliation.md](carbon-supply-reconciliation.md)) is run against the new contract and passes before the compliance engine is unpaused. | | |

---

## 11. Post-deployment verification

Run these after the new contract is deployed and state is replayed, before unpausing.

```bash
# Confirm the contract is reachable and returns the expected version
stellar contract invoke \
  --id "$NEW_CONTRACT_ID" \
  --network "$NETWORK" \
  -- version

# Confirm the admin is set correctly
stellar contract invoke \
  --id "$NEW_CONTRACT_ID" \
  --network "$NETWORK" \
  -- admin_nonce     # rwa-token only; confirms admin storage is live

# Confirm KYC registry and compliance engine are wired correctly
stellar contract invoke \
  --id "$NEW_CONTRACT_ID" \
  --network "$NETWORK" \
  -- kyc_registry

stellar contract invoke \
  --id "$NEW_CONTRACT_ID" \
  --network "$NETWORK" \
  -- compliance_engine

# Confirm the WASM hash matches the artifact built from the release commit
stellar contract info hash \
  --network "$NETWORK" \
  --id "$NEW_CONTRACT_ID"
# Compare with: sha256sum target/wasm32v1-none/release/<contract>.wasm
```

| Check | Expected | Actual | Pass / Fail |
|---|---|---|---|
| `version()` returns the new semver string | | | |
| `kyc_registry()` matches the intended registry address | | | |
| `compliance_engine()` matches the intended engine address | | | |
| WASM hash matches the locally built artifact | | | |
| `frontend/.env` updated with new contract IDs | | | |
| `npm run build` in `frontend/` passes | | | |

---

## 12. Unpause and go-live

| Item | Status | Notes |
|---|---|---|
| All post-deployment verification checks above have passed. | | |
| Stakeholder notification of go-live has been sent. | | |
| Compliance engine is unpaused: `stellar contract invoke --id "$CE_ID" -- unpause`. | | |
| A live transfer or mint is simulated end-to-end through the frontend to confirm the UI works against the new contract IDs. | | |
| This checklist is committed to the repository or attached to the deployment PR as evidence of review. | | |

---

## 13. Stakeholder sign-off

Record the name or role (not personal identifiers) of whoever reviewed each
sensitive area.

| Area | Reviewer role | Date | Notes |
|---|---|---|---|
| ABI compatibility | | | |
| State migration correctness | | | |
| Security / authorization model | | | |
| Compliance metadata and KYC wiring | | | |
| Financial / regulatory statements | | | |

---

## Alternative approaches considered

**In-place WASM upgrade via Soroban's `upload_contract_wasm` and
`update_current_contract_wasm`:** The Soroban host does provide a mechanism to
replace a contract's WASM in place, but Veritoken does not currently expose this
path as a public entry point. The deploy-and-replay approach was retained because
it produces a clean audit trail (new contract ID, known-good constructor state,
explicit state replay), is reversible by switching IDs back, and avoids the
additional authorization surface of a live WASM-replace entry point. This
decision should be revisited when the contract suite reaches a stable v1.0 and
the operational cost of ID changes outweighs the safety benefits of full
redeployment.

**Single-step admin transfer via deprecated `set_admin`:** Deprecated since
`0.2.0`. The two-step `propose_admin` / `accept_admin` pattern is required for
all upgrades because it prevents an accidental transfer to a wrong address with
no recovery path. Any script that uses `set_admin` must be updated before it can
be used in an upgrade.
