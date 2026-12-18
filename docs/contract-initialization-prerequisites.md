# Contract Initialization Prerequisites

This guide lists every parameter each Veritoken contract needs when it is set
up, and the one-time steps that must happen before an asset contract can
actually be used. Read it before you edit a deployment config, run
`scripts/deploy.sh` against a new network, or deploy a contract by hand.

[Deployment automation](deployment-automation.md) covers how the tooling
deploys and verifies contracts. [Mainnet deployment](mainnet-deployment.md)
covers the production checklist. This page covers what each contract needs to
be **ready**. Method signatures are in the
[contract API reference](contract-api-reference.md).

## Deployment order

Each contract depends on the ones before it. This is the order in
`deployment/config.testnet.json` and `deployment/config.mainnet.example.json`:

```
kyc_registry ──► compliance_engine ──► invoice_token
                                   ├─► property_token
                                   ├─► carbon_credit_token
                                   └─► rwa_token        (disabled by default)
```

| Contract | Setup mode | Entry point | Can it run twice? |
|---|---|---|---|
| `kyc-registry` | `initialize` (a separate call after deploy) | `initialize(admin)` | No. Returns `AlreadyInitialized` |
| `compliance-engine` | `initialize` (a separate call after deploy) | `initialize(admin, kyc_registry, rule_change_delay)` | No. Returns `AlreadyInitialized` |
| `invoice-token` | Constructor (runs atomically at deploy) | `__constructor(admin, kyc_registry, compliance_engine, meta)` | Runs once at deploy. `initialize` always fails with `AlreadyInitialized` |
| `property-token` | Constructor | `__constructor(admin, kyc_registry, compliance_engine, meta)` | Same as above |
| `carbon-credit-token` | Constructor | `__constructor(admin, kyc_registry, compliance_engine, meta)` | Same as above |
| `rwa-token` | Constructor | `__constructor(admin, decimal, name, symbol, asset_type, kyc_registry, compliance_engine, compliance_metadata, max_supply)` | Same as above |

> **Setup window.** `kyc-registry` and `compliance-engine` are set up by a
> call that comes after deployment, not by a constructor. Until `initialize`
> runs, anyone can call it and become admin. The deployment tooling deploys and
> initializes in one run. It records "deployed" and "initialized" as separate
> checkpoint stages, so if a run stops between them, resume it promptly with
> `DEPLOY_RESUME=1`. If you do it by hand, call `initialize` straight away. Then confirm the admin: run `get_admins` on the registry, and check the
> engine through the deployment verification report.

## Parameters by contract

`${admin}` in the deployment configs means the deploying identity's address.
`${contract.<name>}` means a contract ID deployed earlier in the same run. Every
fixture value below is the synthetic testnet value from
`deployment/config.testnet.json`.

### `kyc-registry`: `initialize`

| Parameter | Type | Rule | Testnet fixture |
|---|---|---|---|
| `admin` | `Address` | Becomes the only entry in the admin list. It is **not** made a verifier. | `${admin}` |

### `compliance-engine`: `initialize`

| Parameter | Type | Rule | Testnet fixture |
|---|---|---|---|
| `admin` | `Address` | Single admin for rules, lists, and pause | `${admin}` |
| `kyc_registry` | `Address` | The registry the engine reads in `evaluate_transfer`. **It cannot be changed later**: there is no setter. Use the same registry the asset tokens use. | `${contract.kyc_registry}` |
| `rule_change_delay` | `u64` (seconds) | Wait between `propose_rules` and `activate_rules`. `set_rules` skips the wait. | `0` (testnet), `86400` (mainnet example) |

Initial rules after setup: `max_transfer_amount = 0`, `min_holding_period = 0`,
`max_holders = 0`, `require_same_jurisdiction = false`, `paused = false`,
`allowlist_mode = false`, `max_holding_period = 0`. A value of `0` turns the
limit off, so the engine starts with no transfer limits. KYC checks still apply.

### `invoice-token`: constructor

The constructor also creates the first invoice from `meta`.

| Parameter | Type | Rule enforced at setup | Error if broken | Testnet fixture |
|---|---|---|---|---|
| `admin` | `Address` | — | — | `${admin}` |
| `kyc_registry` | `Address` | Not checked. Must be the deployed registry. | — | `${contract.kyc_registry}` |
| `compliance_engine` | `Address` | Not checked. Must be the deployed engine. | — | `${contract.compliance_engine}` |
| `meta.invoice_id` | `String` | Not empty. Unique within the contract. | `InvalidMetadata` / `InvoiceAlreadyExists` | `VERITOKEN-TEST-001` |
| `meta.issuer`, `meta.debtor` | `String` | Free text, not checked. These are labels, not on-chain roles. | — | Synthetic names |
| `meta.face_value_usd` | `i128` (7 decimals) | `> 0`. Also caps total issued supply. | `InvalidMetadata` | `10000000` (1 USD) |
| `meta.discount_rate_bps` | `u32` | `≤ 10000` | `InvalidMetadata` | `0` |
| `meta.due_date` | `u64` (Unix seconds) | Not checked at setup. Transfers after this time fail with `PastDueDate`, so set it in the future. | — | `4102444800` (2100-01-01 UTC) |
| `meta.currency` | `String` | Exactly 3 uppercase ASCII letters | `InvalidMetadata` | `USD` |
| `meta.ipfs_doc_hash` | `String` | Empty, or 46–128 bytes starting with `Qm` (CIDv0) or `baf` (CIDv1) | `InvalidMetadata` | empty |
| `meta.transfer_fee_bps` | `u32` | `≤ 10000`. A fee is charged only if `fee_recipient` is also set. | `InvalidMetadata` | `0` |
| `meta.fee_recipient` | `Option<Address>` | Not checked at setup. At transfer time it must pass compliance unless exempt. | — | `null` |
| `meta.notification_webhook` | `String` | Empty, or 8–256 bytes starting with `https://` | `InvalidWebhook` | empty |

### `property-token`: constructor

| Parameter | Type | Rule enforced at setup | Error if broken | Testnet fixture |
|---|---|---|---|---|
| `admin`, `kyc_registry`, `compliance_engine` | `Address` | Same as invoice-token | — | as above |
| `meta.property_id` | `String` | Not empty and not only spaces | `InvalidMetadata` | `VERITOKEN-TEST-PROPERTY-001` |
| `meta.legal_name` | `String` | 1–200 bytes, not only spaces | `InvalidMetadata` | Synthetic name |
| `meta.jurisdiction` | `String` | 1–200 bytes, not only spaces | `InvalidMetadata` | `US` |
| `meta.address` | `String` | Not only spaces. Keep it at or under 200 bytes (see the notes below). | `InvalidMetadata` | `Testnet fixture only` |
| `meta.property_type` | `String` | `residential`, `commercial`, or `land` | `InvalidMetadata` | `residential` |
| `meta.ipfs_title_hash` | `String` | Same CID rule as `ipfs_doc_hash` | `InvalidMetadata` | empty |
| `meta.total_shares` | `i128` | Not checked at setup. It is the most `mint` can ever issue, so it must be `> 0` before anything can be minted. | — | `1000000` |
| `meta.total_valuation_usd` | `i128` | Not checked at setup | — | `10000000` |
| `meta.kyc_tier_required` | `u32` | Not checked at setup. Recipients of `mint`, `transfer`, `transfer_from`, and `forced_transfer` need a KYC tier at or above it (`KycTierTooLow`). KYC tiers are 0–2, so a value above 2 blocks every recipient. | — | `1` |

### `carbon-credit-token`: constructor

| Parameter | Type | Rule enforced at setup | Error if broken | Testnet fixture |
|---|---|---|---|---|
| `admin`, `kyc_registry`, `compliance_engine` | `Address` | Same as invoice-token | — | as above |
| `meta.project_id` | `String` | Not empty | Panic: `project_id must not be empty` | `VERITOKEN-TEST-CARBON-001` |
| `meta.project_type` | `String` | `forestry`, `renewable`, or `methane_capture` | Panic: `invalid project_type` | `forestry` |
| `meta.vintage_year` | `u32` | 1990–2050 | Panic: `invalid vintage year` | `2024` |
| `meta.country` | `String` | Not empty | Panic: `country cannot be empty` | `US` |
| `meta.verifier` | `String` | Not empty. A label for the external carbon verifier, not a KYC verifier. | Panic: `verifier cannot be empty` | Synthetic label |
| `meta.standard`, `meta.project_name`, `meta.ipfs_cert_hash`, `meta.registry_url`, `meta.registry_project_id` | `String` | Not checked at setup | — | See config |

These carbon checks stop with a plain panic message, not a numbered
`CarbonError`, so the deploy fails with a host error.

### `rwa-token`: constructor

`rwa-token` has `"enabled": false` in the testnet config. Set it to `true` only
if you need the generic token.

| Parameter | Type | Rule enforced at setup | Error if broken | Testnet fixture |
|---|---|---|---|---|
| `admin` | `Address` | — | — | `${admin}` |
| `decimal` | `u32` | Not checked | — | `7` |
| `name`, `symbol` | `String` | Not empty or only whitespace | `InvalidMetadata` | `Veritoken Test RWA`, `VT-RWA` |
| `asset_type` | `String` | `invoice`, `property`, or `carbon_credit` | `InvalidAssetType` | `property` |
| `kyc_registry`, `compliance_engine` | `Address` | Not checked | — | as above |
| `compliance_metadata` | `Option<ComplianceMetadata>` | Stored as given. Not checked at setup. | — | `null` |
| `max_supply` | `i128` | `≥ 0`. `0` means no cap. | `NegativeAmount` | `0` |

## One-time setup before an asset contract is usable

A successful deployment does not mean the contracts are ready to use. These
steps must also be done, in this order. The table says which are required.

| Step | Required? | Action | Why | Command or script |
|---|---|---|---|---|
| 1 | Required | Add at least one KYC verifier | The verifier list starts empty, and only verifiers can approve subjects | `bash scripts/admin/add-verifier.sh <verifier_address>` (`add_verifier(caller, verifier)`) |
| 2 | Required | Approve KYC for each first recipient: invoice `issue` targets, property and carbon `mint` targets, and any invoice `fee_recipient` | `issue` and `mint` reject recipients without approved KYC | `bash scripts/admin/approve-kyc.sh <subject> <tier> <expiry> <jurisdiction>`. Jurisdiction is 2 uppercase letters. Expiry is `0` (none) or a future Unix time. |
| 3 | Required for property | Approve recipients at or above `kyc_tier_required` | Property `mint` and transfers check the tier | Same as step 2 with the right tier |
| 4 | Optional | Set compliance rules other than the defaults | The defaults set no limits | `propose_rules`, then `activate_rules` after `rule_change_delay`, or `bash scripts/admin/set-rules.sh` |
| 5 | Optional | Add blocklist, allowlist, or blocked jurisdictions | If you set `allowlist_mode = true`, every holder must be allowlisted first | `bash scripts/admin/add-blocklist.sh <address>` and the compliance engine methods |
| 6 | Optional | Create more invoices | The constructor creates only the first invoice | `create_invoice(meta)`, with the same rules as the constructor `meta` |
| 7 | Optional | Set the invoice fee recipient role | Only accepted when some invoice has `transfer_fee_bps > 0`, and the address is KYC-approved and passes compliance | `set_fee_recipient(addr)` |
| 8 | Recommended before real assets | Move admin away from the deploying key | Every contract starts with the deployer as admin | [Role separation: handover procedure](role-separation.md#handover-procedure) |
| 9 | Done by the tooling | Write contract IDs to the frontend environment | The frontend reads `VITE_*` IDs | `scripts/deploy.sh` writes `frontend/.env`. See [frontend environment](frontend-environment.md). |

### Things that span contracts

- **One compliance engine serves every asset token.** It has a single holder
  count, so `max_holders` counts holders across all tokens that use it. A
  `pause` halts transfers on all of them.
- **The KYC registry must match.** Asset tokens check KYC directly with their
  own `kyc_registry`, and also through the engine, which uses the registry it
  was set up with. Keep them the same.
- **Funding.** The deploying identity must be funded on the target network.
  On testnet, `bash scripts/setup-identity.sh <name>` creates and funds one.
  Unit tests need no funded identity.

## Readiness checklist

Each check is a read-only call. Replace `<identity>` with any configured
identity. Reads are simulated and change no state.

```bash
NET=testnet; SRC=<identity>

# KYC registry: intended admins, and at least one verifier
stellar contract invoke --id "$VITE_KYC_REGISTRY_ID" --network $NET --source-account $SRC -- get_admins
stellar contract invoke --id "$VITE_KYC_REGISTRY_ID" --network $NET --source-account $SRC -- verifier_count

# Compliance engine: active rules, and paused == false
stellar contract invoke --id "$VITE_COMPLIANCE_ENGINE_ID" --network $NET --source-account $SRC -- get_rules

# Asset tokens: metadata stored as intended
stellar contract invoke --id "$VITE_INVOICE_TOKEN_ID" --network $NET --source-account $SRC -- get_meta --invoice_id VERITOKEN-TEST-001
stellar contract invoke --id "$VITE_PROPERTY_TOKEN_ID" --network $NET --source-account $SRC -- get_meta
stellar contract invoke --id "$VITE_CARBON_TOKEN_ID" --network $NET --source-account $SRC -- get_meta

# KYC state of a first recipient
bash scripts/admin/check-kyc.sh <recipient_address>
```

An asset contract is ready when:

- [ ] `get_admins` returns only the intended KYC admin or admins.
- [ ] `verifier_count` is at least 1.
- [ ] `get_rules` shows the intended rule set, with `paused: false`.
- [ ] Each asset token's `get_meta` matches the approved metadata. There are no
      placeholder values on mainnet (see the
      [security checklist](security-checklist.md#finding-placeholder-metadata-on-mainnet)).
- [ ] Every first recipient shows an approved KYC record with an unexpired
      expiry, at the tier the asset requires.
- [ ] The deployment verification report passes (see
      [deployment automation](deployment-automation.md)).

## Notes for maintainer review

These came from reading the source. Nothing here was changed:

- `property-token` checks `property_id` and `address` with a fixed 200-byte
  buffer. A value longer than 200 bytes stops the constructor with a host
  panic instead of `InvalidMetadata`. Keep these fields at or under 200 bytes.
- The security checklist says the `__constructor` pattern removes the setup
  window. That is true for the asset tokens. `kyc-registry` and
  `compliance-engine` still use a separate `initialize` call, as the setup
  window note above describes.

## Validation record

| Field | Value |
|---|---|
| Date | 2026-12-17 |
| Method | Compared each `initialize` and `__constructor` in `contracts/*/src/lib.rs` and the checks they call (including `contracts/token-helpers/src/lib.rs`) against `deployment/config.testnet.json` and `deployment/config.mainnet.example.json`. Checked the setup scripts in `scripts/admin/`. |
| Executed | None. The readiness commands are for operators and were **not** run against a network for this record. |
| Environment limits | Source review only. Network behaviour, funding, and CLI output formats are not verified here. |
