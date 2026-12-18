# Property Share Metadata Standards

This document specifies the required fields, accepted values, validation rules, and source-document requirements for fractional ownership metadata in the `property-token` contract. It is the reference for operators preparing a deployment, verifying an existing deployment, or reviewing a metadata update.

Sources: `contracts/property-token/src/lib.rs` (`PropertyMeta`, `validate_property_meta`, `validate_property_type`, `require_non_blank`), `contracts/token-helpers/src/lib.rs` (`is_valid_legal_entity`, `is_valid_ipfs_hash`), and `docs/contract-api-reference.md`.

---

## 1. The `PropertyMeta` struct

`PropertyMeta` is set at deploy time via `__constructor` and can be updated later with `update_meta`. Two fields — `property_id` and `total_shares` — are immutable after construction; `update_meta` panics if either changes.

```rust
pub struct PropertyMeta {
    pub property_id:           String,  // unique identifier for this property
    pub legal_name:            String,  // registered legal name of the property entity
    pub jurisdiction:          String,  // jurisdiction of registration
    pub address:               String,  // physical or registered address
    pub total_valuation_usd:   i128,    // total appraised value in USD (see §3)
    pub total_shares:          i128,    // total authorized share count (immutable after deploy)
    pub property_type:         String,  // "residential" | "commercial" | "land"
    pub ipfs_title_hash:       String,  // CID of the off-chain title document
    pub kyc_tier_required:     u32,     // minimum KYC tier for all shareholders
}
```

---

## 2. Field-by-field specification

### `property_id`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Immutable | Yes — cannot be changed after deploy |
| Validation | Must be non-blank and non-whitespace-only |
| Max length | No contract-enforced maximum; keep under 64 characters for readability |
| Format | Operator-defined identifier. Use a stable, registry-issued ID where available (e.g. land registry reference, internal property code). Do not embed PII. |
| Example | `"PROP-UK-2024-001"` |

### `legal_name`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Validation | Must pass `is_valid_legal_entity` (non-blank; contract rejects if the helper returns false). Must also be non-blank and non-whitespace-only. |
| Max length | Determined by `is_valid_legal_entity` in `token-helpers`; keep under 128 characters |
| Format | Registered legal name of the entity that owns or manages the property. Use the exact name as it appears in official incorporation or title documents. |
| Example | `"Acme Property Holdings Ltd"` |

**Note:** `legal_name` is checked by both `require_non_blank` and `is_valid_legal_entity`. Both must pass. Using a name that differs from official documents creates a discrepancy that a legal reviewer will flag.

### `jurisdiction`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Validation | Must pass `is_valid_legal_entity` (same helper reused). Must also be non-blank and non-whitespace-only. |
| Format | Jurisdiction of registration. Use the ISO 3166-1 alpha-2 country code or the name of the relevant sub-national jurisdiction if more specific. Must be recognizable to a legal reviewer and consistent with the title document. |
| Example | `"GB"` or `"England and Wales"` |

### `address`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Validation | Must be non-blank and non-whitespace-only |
| Format | Physical street address or registered office address. Use a format recognizable to a legal reviewer. Redact unit numbers or personal details if applicable. |
| Example | `"12 High Street, London, EC1A 1BB, UK"` |

### `total_valuation_usd`

| Attribute | Rule |
|-----------|------|
| Required | Yes (set at construction) |
| Units | Whole USD — not cents, not stroops. `1_000_000` means USD 1,000,000. |
| Precision | Integer only. No fractional dollars are stored on-chain. Round to the nearest whole dollar. |
| Source | An independent appraisal or valuation report. Record the report reference in the supporting documents attached to `ipfs_title_hash`. |
| Mutable | Yes — `update_meta` can change this field (the contract does not lock it). Re-appraisal should be accompanied by an updated `ipfs_title_hash`. |
| Example | `5_000_000` for USD 5,000,000 |

**Assumption recorded:** The contract stores an integer and no decimal point conversion is applied. Any UI displaying this value should label it as `USD` and format it with standard thousands separators. Do not divide by any scale factor — `total_valuation_usd` is already in whole dollars.

### `total_shares`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Immutable | Yes — cannot be changed after deploy. `update_meta` panics if `new_meta.total_shares != current.total_shares`. |
| Units | Whole shares. `decimals()` returns `0`, so one on-chain unit equals one share. There are no fractional shares. |
| Minimum | Must be positive; the contract panics if shares minted exceed this cap. |
| Relationship to valuation | Each share represents `total_valuation_usd / total_shares` USD of the property at the time of appraisal. This implied per-share value is not stored on-chain; compute it off-chain if needed. |
| Example | `10_000` for 10,000 shares |

**Relationship to `MintedShares`:** `total_shares` is the authorized ceiling. `MintedShares` (tracked separately in instance storage) is the number actually issued. `mint` panics if `minted + shares > total_shares`.

### `property_type`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Accepted values | `"residential"`, `"commercial"`, `"land"` |
| Validation | Contract rejects any other value with `InvalidMetadata (10)`. An empty string is also rejected. |
| Case-sensitive | Yes — lowercase only |
| Example | `"commercial"` |

### `ipfs_title_hash`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Validation | Must pass `is_valid_ipfs_hash` (CIDv0 or CIDv1). The contract rejects malformed CIDs with `InvalidMetadata (10)`. |
| Format | IPFS Content Identifier (CID) pointing to the off-chain title document package. CIDv0 starts with `Qm`; CIDv1 starts with `b` (base32). |
| Content | Should point to a document package that includes: title deed or land registry extract, appraisal report, ownership structure diagram, and any encumbrances or liens on the property. Use redacted versions if the originals contain personal data. |
| Example (CIDv0) | `"QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG"` |
| Example (CIDv1) | `"bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"` |

**On pinning:** The contract stores the CID only. Ensuring the referenced content remains retrievable is the operator's responsibility. Consider pinning to multiple IPFS nodes or a pinning service. The contract cannot verify that the CID resolves.

### `kyc_tier_required`

| Attribute | Rule |
|-----------|------|
| Required | Yes |
| Type | `u32` |
| Accepted values | `0` (Basic), `1` (Accredited), `2` (Institutional) |
| Enforcement | `mint`, `transfer`, and `transfer_from` call `require_tier`, which checks the recipient's KYC tier against this value. A recipient whose tier is below `kyc_tier_required` is denied with `KycTierTooLow (6)`. |
| Mutable | Yes — `update_meta` can change this. Increasing the tier retroactively does not revoke existing holders, but blocks new mints or transfers to holders below the new threshold. |
| Example | `1` for Accredited-only shareholders |

---

## 3. Validation summary

The table below maps every contract check to its error code and the fields it covers.

| Check | Fields | Error code | Error name |
|-------|--------|------------|------------|
| `validate_property_type` | `property_type` | 10 | `InvalidMetadata` |
| `require_non_blank` (empty string) | `property_id`, `legal_name`, `jurisdiction`, `address` | 10 | `InvalidMetadata` |
| `require_non_blank` (all-whitespace) | same | 10 | `InvalidMetadata` |
| `is_valid_legal_entity` | `legal_name`, `jurisdiction` | 10 | `InvalidMetadata` |
| `is_valid_ipfs_hash` | `ipfs_title_hash` | 10 | `InvalidMetadata` |
| `property_id` unchanged | `property_id` | panic (not a contract error) | Cannot change `property_id` |
| `total_shares` unchanged | `total_shares` | panic | Cannot change `total_shares` |

---

## 4. Source documents checklist

Before deploying or calling `update_meta`, verify that the following documents are prepared and stored at the IPFS CID recorded in `ipfs_title_hash`.

- [ ] Title deed or land registry extract (redacted if it contains personal data)
- [ ] Independent appraisal report supporting `total_valuation_usd` (report date and appraiser name visible)
- [ ] Ownership structure diagram or certificate of incorporation for the entity named in `legal_name`
- [ ] List of known encumbrances, charges, or liens (or a statement that none exist)
- [ ] Jurisdiction confirmation matching `jurisdiction` field (e.g. Companies House record, land registry jurisdiction header)

If any document is unavailable at deploy time, record the gap in the deployment notes and schedule a `update_meta` call once it is resolved.

---

## 5. Per-share value and dividend units

The contract uses a fixed-point scale factor of 10^7 (`SCALE_FACTOR`) internally for dividend arithmetic. This scale factor is an internal accounting detail and does not appear in `PropertyMeta`.

| Concept | Unit | Notes |
|---------|------|-------|
| Share balance | Whole shares (`decimals() == 0`) | One on-chain unit = one share |
| `total_valuation_usd` | Whole USD | No scale factor applied |
| Dividend amounts (`deposit_dividend`) | Stroops | XLM or USDC stroops passed by the admin |
| Per-share entitlement (internal) | Stroops × SCALE_FACTOR | Divided by SCALE_FACTOR at claim time |
| Claimed dividend | Stroops | Returned by `claim_dividend` |

UI implementations should display share balances as integers (no decimal point), valuation as whole USD, and dividend amounts in the natural unit of the payment asset (XLM or USDC).

---

## 6. Deployment review checklist

Use this checklist when reviewing a `property-token` deployment or a proposed `update_meta` call.

- [ ] `property_id` is stable, registry-issued where available, and contains no PII
- [ ] `legal_name` matches the name on the title deed and incorporation documents
- [ ] `jurisdiction` is consistent with the legal documents and the KYC registry jurisdiction for the administering entity
- [ ] `address` matches the property address on the title deed
- [ ] `total_valuation_usd` is supported by an independent appraisal dated within the past 12 months (or the deployment notes explain the basis)
- [ ] `total_shares` is set to the correct authorized cap; it cannot be changed after deploy
- [ ] `property_type` is one of `"residential"`, `"commercial"`, or `"land"`
- [ ] `ipfs_title_hash` is a valid CID and resolves to the correct document package
- [ ] `kyc_tier_required` is consistent with the target investor class (0 = general, 1 = accredited, 2 = institutional)
- [ ] No personal data, secret keys, or private credentials appear in any metadata field or the linked IPFS document

---

## 7. Alternative approaches evaluated

**Store valuation in cents** — rejected. The contract uses `i128` with no built-in scale, and "whole dollars" is unambiguous for real estate valuations where sub-dollar precision is not meaningful. Converting to cents would require all integrations to divide by 100, adding friction for no gain.

**Add ISO 3166-1 alpha-2 enforcement for `jurisdiction`** — not done in this document. The `jurisdiction` field on `PropertyMeta` is free-text validated only by `is_valid_legal_entity`, not by the same alpha-2 parser used for KYC records. Recording this gap here: a future `update_meta` schema version may tighten the validation; for now, operators should use ISO alpha-2 codes for consistency with the KYC registry.

---

## 8. See also

- [contract-api-reference.md — Property Token](contract-api-reference.md#property-token) — full method signatures and error codes
- [property-dividends.md](property-dividends.md) — how `total_shares` and `deposit_dividend` interact
- [tier-based-compliance.md](tier-based-compliance.md) — `kyc_tier_required` and tier policy interaction
- [glossary.md](glossary.md) — dividend index, distribution type, dust reserve
- `contracts/property-token/src/lib.rs` — `PropertyMeta`, `validate_property_meta`, `validate_property_type`
- `contracts/token-helpers/src/lib.rs` — `is_valid_legal_entity`, `is_valid_ipfs_hash`
