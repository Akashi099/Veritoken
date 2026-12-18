# Wallet-Disconnected Messaging Standards

This document defines the canonical copy for every wallet guard state across
the Veritoken frontend. It covers the three wallet connection states, every
provider-specific unavailability message, connection error strings, and the
rules for adding or changing any copy in this surface.

The goal is that every wallet guard in the application explains **why access is
blocked** and **exactly what the user must do to restore the session** — without
exposing library internals, raw XDR, or error codes from the Stellar SDK.

---

## Component map

| Component | File | Responsibility |
|---|---|---|
| `WalletGuard` | `frontend/src/components/WalletGuard.tsx` | Top-level gate; renders `WalletSelectorModal` when disconnected; shows connection error below the modal |
| `WalletStatus` | `frontend/src/components/WalletStatus.tsx` | Text badge for the three connection states; uses `WALLET_STATUS_LABELS` |
| `WalletSelectorModal` | `frontend/src/components/WalletSelectorModal.tsx` | Provider cards with availability status; QR code panel for WalletConnect |
| `describeWalletError` | `frontend/src/lib/walletErrors.ts` | Maps raw library errors to user-safe one-line guidance |
| `useWallet` store | `frontend/src/lib/wallet.ts` | Throws typed error strings on connect failure; `autoReconnect` silently suppresses errors |

---

## Canonical copy by state

### 1. Disconnected (no wallet ever connected, or disconnected)

Rendered by `WalletStatus` via `WALLET_STATUS_LABELS.disconnected`.

**Label (screen-reader and visible):**

> Wallet not connected

**Context copy (shown above the selector modal in `WalletGuard`):**

> Wallet not connected

This is the `WalletStatus` component with `visibleLabel` and
`status="disconnected"`. No additional explanation is needed here because the
`WalletSelectorModal` immediately below explains the action required.

---

### 2. Pending (connection in progress or QR code awaiting scan)

Rendered by `WalletStatus` via `WALLET_STATUS_LABELS.pending`.

**Label:**

> Connecting wallet…

This state covers:
- Any provider while `connectingType !== null` (the Connect button was clicked).
- WalletConnect while `wcUri !== null` (QR code is displayed, waiting for scan).

No additional copy is needed; the provider card itself shows `aria-busy` and
the button text changes to "Connecting…".

---

### 3. Connected

Rendered by `WalletStatus` via `WALLET_STATUS_LABELS.connected`.

**Label:**

> Wallet connected

The status dot (decorative, `aria-hidden="true"`) supplements the label
visually. The label is always present for screen readers regardless of
`visibleLabel`.

---

## Provider-specific unavailability copy

Shown as a `role="status"` block inside the provider card when
`isAvailable() === false`. These strings live in `WalletSelectorModal.tsx`
inside the `ProviderCard` component.

| Provider | Copy |
|---|---|
| Freighter | Extension not detected |
| Ledger | Requires Chrome / Edge / Brave |
| WalletConnect | Unavailable |

**Rules for this copy:**

- Keep it under 40 characters. It sits under the provider description in a
  small-font `0.75rem` block with limited horizontal space.
- Do not include a question mark or apologetic language ("Sorry,…").
- Do not include a URL or install link in the status block; the footer of the
  modal already contains "Don't have a wallet? Install Freighter" for that.
- If a provider gains a new unavailability reason (e.g. Ledger gains a USB
  permission error), add it as a new string keyed on the reason, not by
  replacing the current fallback.

---

## Connection error copy

Displayed in `WalletGuard` as a `role="alert"` paragraph below the selector
modal when `selectProvider()` throws. The raw error is logged to the console
for developers; only the return value of `describeWalletError(err)` is shown to
the user.

All canonical strings and their trigger patterns are defined in
`frontend/src/lib/walletErrors.ts`. Current mapping:

| Trigger pattern (case-insensitive regex) | User-facing string |
|---|---|
| `not installed`, `requires a (Chromium\|browser)`, `not supported in this environment` | This wallet isn't available in your browser. Install or enable the wallet extension, then try again. |
| `Stellar app` | Open the Stellar app on your Ledger device, then try again. |
| `reject`, `declin`, `denied`, `cancel` | The connection request was declined or cancelled. Approve the request in your wallet to continue. |
| `expired` | Your wallet session expired. Please reconnect your wallet. |
| *(default)* | Could not connect to your wallet. Make sure it is unlocked and try again. |

**Rules for connection error copy:**

- One sentence. State the cause briefly and give a single concrete action.
- Use plain language. "Your wallet" not "the provider", "wallet extension" not
  "the browser extension API".
- Do not expose internal values: no contract IDs, no XDR snippets, no library
  names (Freighter API, WebUSB transport), no HTTP status codes.
- Match a new error pattern with a focused regex added to `walletErrors.ts`,
  not by broadening an existing pattern. Broad patterns can swallow unrelated
  errors and give the wrong guidance.
- Always add a corresponding test in
  `frontend/src/components/__tests__/walletErrors.test.ts` (or the equivalent
  test file) when a new pattern is added.

---

## `useWallet` store error strings

The `useWallet` store throws from `selectProvider()` with these exact strings
(defined in `frontend/src/lib/wallet.ts`). They are caught by `WalletGuard`
and passed to `describeWalletError` before display.

| Provider type | Thrown string |
|---|---|
| `freighter` | `Freighter is not installed. Install it from freighter.app.` |
| `ledger` | `Ledger via WebUSB requires a browser with WebUSB support (Chrome, Edge, Brave, or Opera).` |
| `walletconnect` | `WalletConnect is not supported in this environment.` |

These strings match the patterns in `walletErrors.ts` (`not installed` →
Freighter, `requires a … browser` → Ledger, `not supported` → WalletConnect),
so the mapping is consistent end-to-end.

The `autoReconnect()` path swallows all errors silently — the user is shown the
connect prompt instead. This is intentional: an auto-reconnect failure is not
actionable by the user at startup, and surfacing it would cause a confusing
error on every page load for users who have not yet connected.

---

## QR code / WalletConnect instructions

Shown in `WalletConnectQrPanel` when `walletConnectUri` is non-null.

**Instruction text (above the QR image):**

> Scan with your Stellar mobile wallet

**QR image alt text:**

> WalletConnect QR code — scan with your mobile Stellar wallet

**Copy URI button:**

- Default: `Copy URI`
- After copying (1.5 s): `Copied!`

**Generating placeholder (while QR is rendering):**

> Generating QR…

**Screen-reader-only label for placeholder:**

> Generating QR code…

---

## Footer copy

Shown at the bottom of `WalletSelectorModal` for users who have no wallet.

> Don't have a wallet? [Install Freighter](https://freighter.app) for the best desktop experience.

The link opens in a new tab with `rel="noopener noreferrer"`. The anchor text
"Install Freighter" is the action; "for the best desktop experience" is optional
context and may be shortened on small viewports. Do not remove the link; it is
the primary install path for new users.

---

## Rules for updating this surface

1. **Change copy here first.** This document is the source of truth. Update the
   canonical copy table above, then apply the change to the component or
   `walletErrors.ts`.

2. **Screen-reader parity.** Every visible state label must also be available to
   screen readers. `WalletStatus` uses a `.sr-only` class when `visibleLabel` is
   false; never change a status to colour-only or icon-only without ensuring the
   `.sr-only` text is present.

3. **`role="alert"` for errors, `role="status"` for state changes.** Connection
   errors (after a failed attempt) use `role="alert"` so assistive technology
   announces them immediately. State transitions (connecting, connected,
   disconnected) use `role="status"` / `aria-live="polite"` so they are
   announced at the next idle moment without interrupting.

4. **No private data in copy.** Wallet addresses, contract IDs, network
   passphrases, and XDR are never surfaced in user-visible error strings.

5. **Coordinate with `WALLET_STATUS_LABELS`.** Any copy that refers to wallet
   state names ("Wallet connected", "Wallet not connected", "Connecting
   wallet…") must use or match the values in
   `frontend/src/components/WalletStatus.tsx` → `WALLET_STATUS_LABELS`. Do not
   introduce synonyms ("Wallet disconnected", "Not connected") that diverge from
   the canonical labels.

6. **Subject-matter review before changing financial or compliance language.**
   Copy on pages that gate access to retirement, settlement, or redemption flows
   must be reviewed by a contributor familiar with those workflows before
   merging. This includes any new `WalletGuard` message prop that describes why
   a feature is KYC-gated.

---

## Validation record

The copy in this document was derived from reading the following source files at
the time of authoring. Network-dependent behavior (actual wallet extension
detection, QR scan timing) was not exercised; the mapping from code to copy was
verified by static inspection only.

| File | What was checked |
|---|---|
| `frontend/src/components/WalletGuard.tsx` | State machine, error display location, `role="alert"` and `role="status"` usage |
| `frontend/src/components/WalletStatus.tsx` | `WALLET_STATUS_LABELS` values and `sr-only` logic |
| `frontend/src/components/WalletSelectorModal.tsx` | Provider card unavailability strings, QR panel copy, footer link |
| `frontend/src/lib/wallet.ts` | `selectProvider` thrown strings, `autoReconnect` silent-failure behavior |
| `frontend/src/lib/walletErrors.ts` | Regex patterns and mapped strings |
