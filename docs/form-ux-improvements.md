# Frontend Form UX Improvements

This document records the design decisions, implementation scope, and validation
evidence for four related frontend issues:

| Issue | Area | Change |
|---|---|---|
| UX-LBL-001 | All frontend forms | Plain-language form labels |
| UX-NUM-001 | Invoice, property, carbon forms | Units and precision hints on numeric fields |
| UX-TX-001  | Submit workflows | Transaction pending stage feedback |
| UX-ADDR-001 | Address inputs | Address validation help content |

---

## UX-LBL-001 — Plain-language form labels

### Problem

Several form field labels contained raw implementation jargon that was not
meaningful to a non-technical operator:

| Old label | Location |
|---|---|
| `Max Transfer Amount (0 = unlimited, in stroops)` | AdminPage compliance rules |
| `Min Holding Period (seconds, 0 = none)` | AdminPage compliance rules |
| `Max Holders (0 = unlimited)` | AdminPage compliance rules |
| `Min holding period (s)` | ComplianceConfigIOPage display |
| `Max holding period (s)` | ComplianceConfigIOPage display |
| `Paused` | ComplianceConfigIOPage display |

### Change

The label text is shortened to plain language. The technical detail (units,
zero-means-unlimited, seconds) moves to a `hint` prop on the `Field` component,
which renders it as `aria-describedby`-associated helper text below the input.
This preserves the same information without clutter in the visible label.

E2E test selectors that pin to exact label text (`"Amount (stroops)"`,
`"Amount to Redeem (stroops)"`, `"Amount (tonnes CO₂e)"`, `"Target address"`,
`"Beneficiary Name"`, `"Retirement Reason"`) were left unchanged, because
changing them would break the Playwright specs without benefiting operators.

**Files changed:** `AdminPage.tsx`, `ComplianceConfigIOPage.tsx`.

### Assumptions

- E2E spec label selectors are treated as a compatibility constraint.
- `KycPage` `"Jurisdiction"` label is kept; a hint explaining ISO 3166-1 alpha-2
  format is added.
- `BatchPage` `"Amount (stroops)"` label is kept per e2e pin; hint added.

---

## UX-NUM-001 — Units and precision hints on numeric fields

### Problem

Numeric inputs in the invoice, property, carbon, batch, and admin forms showed
no unit next to the field, so operators could not tell whether to enter stroops,
XLM, tonnes, shares, or seconds without reading external documentation.

### Change

A `hint` prop (rendered as `aria-describedby` helper text, existing `Field`
feature) is added to every numeric field across the five pages:

| Page | Field | Hint added |
|---|---|---|
| InvoicePage | Amount (stroops) — issue | Stroop definition, 1 token = 1 stroop of face value |
| InvoicePage | Amount to Redeem (stroops) | Stroop definition, exchange rate note |
| PropertyPage | Shares to Mint | Re-uses `propertyShareHint()` (existing #1069 implementation) |
| PropertyPage | Dividend Amount (stroops) | Stroop definition, pro-rata note |
| CarbonPage | Credits to Mint (tonnes CO₂e) | 1 token = 1 tonne, no decimals |
| CarbonPage | Amount (tonnes CO₂e) — transfer | 1 token = 1 tonne, no decimals |
| CarbonPage | Amount to Retire (tonnes CO₂e) | Retirement permanence + 1 token = 1 tonne |
| AdminPage | Max Transfer Amount | Stroop definition + 0 = unlimited |
| AdminPage | Min Holding Period | Seconds definition + 0 = disabled + example |
| AdminPage | Max Holders | 0 = no limit |
| BatchPage | Amount (stroops) | Stroop definition, no decimals |
| KycPage | Jurisdiction | ISO 3166-1 alpha-2 format requirement |
| BatchPage | Jurisdiction | ISO 3166-1 alpha-2 format requirement |

### Contract API cross-check

Unit choices are verified against `docs/contract-api-reference.md`:

- Invoice token: `decimals() → 7`; amount fields are stroops. ✓
- Property token: `decimals() → 0`; share count is whole tokens. ✓
- Carbon token: `decimals() → 0`; amount is whole tonnes CO₂e. ✓
- Compliance rules: `max_transfer_amount: i128` in stroops per contract source. ✓
- Compliance rules: `min_holding_period: u64` in seconds per contract source. ✓

### Assumptions

- The `Field` `hint` prop is already accessible via `aria-describedby` (verified
  in `src/components/__tests__/ui.test.tsx` and `snapshots.test.tsx`).
- No new HTML structure is introduced — only text values passed to an existing prop.

---

## UX-TX-001 — Transaction pending stage feedback

### Problem

Submit workflows (InvoicePage, PropertyPage, CarbonPage) provided only a spinner
and a button label change (`"Minting…"`) during a transaction. The four distinct
stages — wallet signature, network submission, on-chain confirmation, and
timeout — were invisible, leaving operators with no feedback during the
typically 10–30 second confirmation window.

### Design

A new hook `useTxStages` (`src/lib/useTxStages.ts`) tracks four stages:

```
idle → signing → submitting → confirming → idle (success)
                                         ↘ timeout
                 ↘ error (at any stage)
```

The hook exposes:
- `stage: TxStage` — current stage string
- `error: Error | null` — set on failure
- `set(stage)` — manual transition
- `setError(err)` — transition to error
- `reset()` — back to idle
- `wrapSign(signTx)` — wraps the wallet callback to auto-advance signing → submitting
- `inFlight: boolean` — convenience flag

A companion component `TxStatusBanner` (`src/components/TxStatusBanner.tsx`)
renders a colour-coded strip:

| Stage | Role | aria-live | Colour |
|---|---|---|---|
| signing / submitting / confirming | `status` | `polite` | blue/accent |
| timeout | `alert` | `assertive` | amber |
| error | `alert` | `assertive` | red |

The banner renders `null` when stage is `idle`.

### Integration

`wrapSign(signTx)` is used in every contract write call. The host page sets
`confirming` after the contract client resolves, then `idle` on success or
`setError(err)` on failure. The existing `loading` boolean state and spinner
are kept for button disabling — the stage banner is additive.

**Files changed:** `InvoicePage.tsx`, `PropertyPage.tsx`, `CarbonPage.tsx`.
**Files added:** `src/lib/useTxStages.ts`, `src/components/TxStatusBanner.tsx`.

### Scope exclusions

- The pipeline (`sdk/src/pipeline.ts`) is not modified — no stage callback is
  added to `TxPipeline.write`. The hook drives stage transitions from the page
  level using `wrapSign`, which is a smaller and more reversible change.
- Automatic timeout detection is not implemented; the banner shows `timeout`
  only if the page sets it explicitly. The `TimeoutError` from the SDK will
  cause `setError()` to be called, which surfaces the error message directly.

### Alternative considered

Injecting a stage callback into `TxPipeline.write` (SDK-level). Rejected because
it would require a SDK interface change, a version bump, and cross-package
coordination. The page-level hook achieves the same user-visible result with no
SDK change.

---

## UX-ADDR-001 — Address validation help content

### Problem

Address inputs across the application showed only "Invalid Stellar address"
after the user typed something wrong, with no explanation of the expected format,
how to find their address, or why the value was rejected.

### Change

**`AddressInput` component (`src/components/AddressInput.tsx`):**
- Accepts two new optional props: `helpText?: string` and `error?: string | null`.
- `helpText` renders as muted helper text linked to the input via `aria-describedby`.
- `error` renders as `role="alert"` text linked via `aria-describedby`.
- Both can coexist in `aria-describedby` (space-separated IDs).
- `aria-invalid="true"` is set on the input when `error` is non-null.
- Exports a new constant `STELLAR_ADDRESS_HELP` with a plain-language explanation
  of the Stellar public address format.

**`STELLAR_ADDRESS_HELP` text:**
> "A Stellar public address is 56 characters long and starts with G, followed by
> 55 letters A–Z or digits 2–7. Example: GAAZI4TCR3TY… Do not enter a secret key
> (starts with S) or a contract ID (starts with C)."

This text does not include any real key material — the example is truncated.

**Pages updated:**

| Page | Input | Change |
|---|---|---|
| KycPage | Address lookup input | `aria-describedby` wired to new help `<div>` |
| KycPage | Subject Address (approve form) | Already had hint; unchanged |
| KycTimelinePage | Investor address | `hint={STELLAR_ADDRESS_HELP}` |
| AttestationPage | Subject address (query) | `helpText={STELLAR_ADDRESS_HELP}` |
| AttestationPage | Subject Address (record form) | `helpText={STELLAR_ADDRESS_HELP}` |
| ComplianceExceptionPage | Subject Address | `hint={STELLAR_ADDRESS_HELP}` |
| AdminPage | Add address to blocklist | `helpText={STELLAR_ADDRESS_HELP}` |
| userPage.tsx | Add address to blocklist | `helpText={STELLAR_ADDRESS_HELP}` |

### Assumptions

- Existing KycPage `Subject Address` hint text (`"Enter the investor's Stellar
  public address: 56 characters, starting with G…"`) already satisfies the
  requirement and is kept as-is to avoid breaking the KycPage test that asserts
  on its content.
- The `useAddressValidation` error message `"Invalid Stellar address"` is kept
  unchanged — it is the second part of the user-visible help, complementing the
  proactive help text.
- No network calls or real key material are involved in any of these changes.

---

## Validation evidence

### Commands

```powershell
# From repository root (Windows/PowerShell)
cd frontend
npm run test -- --reporter=verbose 2>&1
```

### Environment limits

The test suite runs against JSDOM (no real Stellar network). Network-dependent
behaviour (actual transaction submission, on-chain confirmation timing) is not
verified here — that is covered by the E2E suite (`tests/e2e/`) which requires
Docker and a live standalone node.

### Sensitive data

No secrets, private keys, seed phrases, real addresses, or personal data appear
in this document or in any test fixture added as part of these changes. All
Stellar addresses used in tests are from existing fixtures or generated by
`Keypair.random()`.

---

## Review notes

- **Compliance / financial accuracy:** Unit descriptions (stroops, tCO₂e,
  seconds, ISO 3166-1 alpha-2) are taken directly from `docs/contract-api-reference.md`
  and the Soroban contract source. A subject-matter reviewer should confirm the
  stroop-to-currency mapping statement in the invoice issue hint is accurate for
  their deployment's configured face value.
- **No unrelated behaviour changed:** Existing contract calls, validation logic,
  routing, and event feeds are unmodified. The only changes are imports, hint
  text additions, `TxStatusBanner` renders, and `wrapSign` wiring.
- **Discoverable from README:** This document is under `docs/` alongside the
  contract API reference. The CHANGELOG `[Unreleased]` section should be updated
  when these changes are merged.
