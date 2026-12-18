# Carbon Credit Issuance Review Template

Use this template before calling `mint` on a `carbon-credit-token` deployment. It records the project, vintage, methodology, verification evidence, beneficiary, and mint authority required to establish a defensible audit trail for each issuance batch.

Complete every section. Mark items you cannot confirm as `[ ] BLOCKED — <reason>` and resolve them before proceeding. Do not submit the mint transaction until all required fields are confirmed.

Sources: `contracts/carbon-credit-token/src/lib.rs` (`ProjectMeta`, `mint`, `__constructor`, `validate_project_type`, `is_valid_vintage_year`), `docs/carbon-credit-token.md`, `docs/contract-api-reference.md`.

---

## Review header

| Field | Value |
|-------|-------|
| Review date | |
| Reviewer name / role | |
| Contract address (`VITE_CARBON_TOKEN_ID`) | |
| Network | `testnet` / `mainnet` |
| Proposed mint amount (tokens = tCO2e) | |
| Recipient address (`to`) | |

---

## Part 1 — Project identity

Confirm that the on-chain `ProjectMeta` matches the external registry record and verification documents.

Read the current metadata with `getMeta()` (SDK) or `get_meta` (contract) and fill in the values below.

### 1.1 On-chain `ProjectMeta` values

| Field | On-chain value | Expected / confirmed value | Match? |
|-------|---------------|---------------------------|--------|
| `project_id` | | | [ ] Yes [ ] No |
| `project_name` | | | [ ] Yes [ ] No |
| `standard` | | | [ ] Yes [ ] No |
| `vintage_year` | | | [ ] Yes [ ] No |
| `project_type` | | | [ ] Yes [ ] No |
| `country` | | | [ ] Yes [ ] No |
| `verifier` | | | [ ] Yes [ ] No |
| `ipfs_cert_hash` | | | [ ] Yes [ ] No |
| `registry_url` | | | [ ] Yes [ ] No |
| `registry_project_id` | | | [ ] Yes [ ] No |

If any row shows **No**, stop and raise a metadata discrepancy. Do not mint until the discrepancy is resolved by calling `update_meta` (admin-only) and completing a new review.

### 1.2 `standard` accepted values

The contract does not enforce a controlled vocabulary for `standard`, but the following values are in use across deployed projects. Use an exact match to an established registry name.

| Value | Registry |
|-------|---------|
| `"VCS"` | Verra Verified Carbon Standard |
| `"Gold Standard"` | Gold Standard for the Global Goals |
| `"CDM"` | Clean Development Mechanism (UNFCCC) |
| `"ACR"` | American Carbon Registry |

If the project is registered under a different standard, record the full registry name exactly as it appears on the verification certificate and note it here:

> Standard name used: _______________

### 1.3 `project_type` accepted values

The contract enforces a strict vocabulary via `validate_project_type`. Only these three values are accepted (lowercase, exact):

| Value | Meaning |
|-------|---------|
| `"forestry"` | Avoided deforestation, reforestation, or improved forest management |
| `"renewable"` | Renewable energy generation displacing fossil-fuel generation |
| `"methane_capture"` | Methane capture from landfill, agricultural, or industrial sources |

Any other value causes `invalid project_type` at construction or `update_meta`. Confirm the on-chain value matches one of the above.

### 1.4 `vintage_year` range

The contract enforces `is_valid_vintage_year`: accepted range is **1990–2050** inclusive. Confirm the on-chain year falls within this range and matches the year stated on the verification certificate.

---

## Part 2 — Verification evidence

This section records the off-chain evidence that the credits being minted represent real, additional, and independently verified carbon reductions or removals.

### 2.1 Verification certificate

| Item | Detail |
|------|--------|
| Certificate document name / reference | |
| Issuing verification body | |
| Certificate date | |
| Quantity certified (tCO2e) | |
| Vintage period covered | |
| IPFS CID of certificate (`ipfs_cert_hash` on chain) | |
| CID resolves and content matches the above? | [ ] Yes [ ] No [ ] Not checked (testnet only) |

**Note:** `is_valid_ipfs_hash` in the contract validates that `ipfs_cert_hash` is a well-formed CIDv0 or CIDv1. It does not check that the CID resolves or that the content is correct. That check is the reviewer's responsibility and is marked above.

### 2.2 Registry listing

| Item | Detail |
|------|--------|
| Registry name (matches `standard` field) | |
| Registry project ID (matches `registry_project_id` on chain) | |
| Registry URL (matches `registry_url` on chain) | |
| Project status on registry at time of review | |
| Units available / serialized on registry | |
| Registry record checked by | |
| Date checked | |

**Caution:** Registry status and unit availability can change after a review is completed. Confirm registry status immediately before submitting the mint transaction, not only at review time.

### 2.3 Additionality and permanence (attestation)

The reviewer attests that, to the best of their knowledge based on the documents reviewed:

- [ ] The project meets additionality requirements under the stated standard
- [ ] Permanence risk (reversal buffer or insurance) is documented in the verification certificate or project design document
- [ ] The units proposed for minting have not previously been retired, cancelled, or transferred on any registry

If any item cannot be confirmed, mark it blocked and do not proceed.

---

## Part 3 — Mint authority

### 3.1 Admin address confirmation

| Item | Detail |
|------|--------|
| Admin address that will sign the `mint` call | |
| Address confirmed as the current contract admin? | [ ] Yes — read from `get_admin` or deployment manifest |
| Admin KYC status | [ ] Approved [ ] Not checked |
| Network matches the contract deployment? | [ ] Yes [ ] No |

`mint` requires `th::require_admin`. If the signing address is not the current admin the transaction will fail. Confirm the admin address from the deployment manifest at `deployment/config.testnet.json` or `deployment/config.mainnet.example.json` before signing.

### 3.2 Recipient address confirmation

| Item | Detail |
|------|--------|
| Recipient address (`to`) | |
| KYC status | [ ] Approved |
| KYC tier | |
| Compliance status (not blocklisted, not paused) | [ ] Confirmed |

`mint` calls `evaluate_transfer_compliance` with `(to, to, amount)`. If the recipient is not KYC-approved, is blocklisted, or the compliance engine is paused, the transaction fails. Verify all three conditions before minting.

---

## Part 4 — Mint parameters

### 4.1 Amount

| Item | Detail |
|------|--------|
| Proposed `amount` (whole tokens = tCO2e) | |
| Supported by certified quantity in §2.1? | [ ] Yes [ ] No |
| Does amount plus current `total_supply` stay within registry-issued units? | [ ] Yes — check `totalSupply()` before minting |

`decimals()` returns `0`. Every unit minted is one whole tCO2e. There are no fractional token units; the `amount` field must be a positive integer.

### 4.2 Supply check

Before minting, read the current on-chain supply:

```
# SDK (TypeScript)
const supply = await carbonClient.totalSupply();

# Stellar CLI
stellar contract invoke --id <CONTRACT_ID> --network <NETWORK> -- total_supply
```

Confirm: `supply + proposed_amount ≤ certified_quantity` from §2.1.

| Item | Value |
|------|-------|
| Current `total_supply` at time of review | |
| Proposed `amount` | |
| Sum | |
| Certified quantity from registry | |
| Sum ≤ certified quantity? | [ ] Yes [ ] No |

---

## Part 5 — Pre-mint checklist

Complete every item immediately before submitting the mint transaction.

- [ ] All Part 1 `ProjectMeta` fields match the registry record and verification certificate
- [ ] `ipfs_cert_hash` is a valid, resolving CID pointing to the correct certificate
- [ ] Registry listing is active and units are available (checked today)
- [ ] No duplicate minting: the units in this batch have not previously been minted or retired on any chain
- [ ] Recipient is KYC-approved and not blocklisted
- [ ] Compliance engine is not paused
- [ ] Signing address is the current contract admin
- [ ] `supply + amount ≤ certified_quantity`
- [ ] Network is the correct environment (`testnet` or `mainnet`) for this operation
- [ ] No secrets, private keys, or personal KYC data appear in this review document or in any field of `ProjectMeta`

---

## Part 6 — Post-mint record

Complete this section after the transaction is confirmed.

| Item | Detail |
|------|--------|
| Transaction hash | |
| Ledger number | |
| Confirmed `amount` minted | |
| New `total_supply` after mint | |
| Mint event observed in event feed? | [ ] Yes [ ] Not checked |
| Review document stored at | |

---

## Assumptions recorded

- `is_valid_vintage_year` is defined in `token-helpers` as the range 1990–2050 inclusive. If the range changes in a future version of `token-helpers`, this template's §1.4 must be updated.
- The contract does not enforce a controlled vocabulary for `standard` or `verifier`. Consistency with known registry names is a reviewer responsibility, not a contract guarantee.
- CID resolution is not verified on-chain. A malformed CID is rejected; an unreachable or incorrect CID is not.
- Registry status can change between review and mint submission. The registry check in §2.2 must be repeated immediately before the mint transaction is signed.

---

## Alternative approaches evaluated

**Store verified quantity on-chain** — not done. The contract tracks `total_supply` and `total_retired` only. The certified quantity is an off-chain registry fact. Duplicating it on-chain without a trust-minimized oracle would add complexity and create a stale-data risk. This template bridges that gap with a reviewer attestation.

**Automate registry checks via API** — not done. Registry APIs vary by standard and may require authentication. This template records the check as a manual step so it works for all supported standards without additional infrastructure.

---

## See also

- [carbon-credit-token.md](carbon-credit-token.md) — unit semantics, supply lifecycle, receipt lookup
- [contract-api-reference.md — Carbon Credit Token](contract-api-reference.md#carbon-credit-token) — `mint`, `get_meta`, `update_meta` signatures
- [carbon-credit-retirement-receipt-requirements.md](carbon-credit-retirement-receipt-requirements.md) — fields and evidence for retirement requests
- [glossary.md — Retirement receipt](glossary.md) — beneficiary definition
- `contracts/carbon-credit-token/src/lib.rs` — `ProjectMeta`, `mint`, `validate_project_type`
