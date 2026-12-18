# Network Mismatch Warning Copy

This document defines the user-facing copy for network mismatch warnings in the Veritoken frontend, specifies when each message should appear, and records the safe action the UI must offer for switching networks.

Sources: `frontend/src/components/NetworkIndicator.tsx`, `frontend/src/lib/networkStore.ts`, `frontend/src/lib/stellar.ts`, `docs/frontend-environment.md`, `docs/glossary.md` (Networks section).

---

## 1. Background

The frontend persists the selected network (`"testnet"` or `"mainnet"`) in `localStorage` under the key `veritoken-network` via Zustand's `persist` middleware. The initial value is set from `VITE_STELLAR_NETWORK` at build time. Because `localStorage` survives page reloads, a user's stored network can differ from the network the app was built for — or from the network their wallet is currently connected to.

A mismatch in either direction carries real risk:

- **Build-time vs. runtime mismatch:** The app was deployed pointing at `testnet` contract IDs (`VITE_*_ID`) but the user's stored preference is `mainnet` (or vice versa). Transactions will be built with the wrong passphrase and will fail — or worse, be submitted to the wrong network if the passphrase is not checked.
- **App-network vs. wallet-network mismatch:** The user's wallet (e.g. Freighter) is connected to a different network than the app store. The wallet will reject the transaction or sign it for the wrong network.

The `NetworkIndicator` component currently displays the selected network as a plain label. This document defines the additional warning copy and the safe action to accompany it.

---

## 2. Warning scenarios and copy

### Scenario A — App network differs from build-time default

**Trigger condition:** `useNetworkStore().network` differs from the value of `VITE_STELLAR_NETWORK` embedded at build time.

**Heading:**
> Network mismatch

**Body:**
> This app was configured for **{buildNetwork}** but your browser is set to **{activeNetwork}**. Contract IDs and RPC endpoints may not match. Transactions submitted on the wrong network will fail or be rejected by your wallet.

**Safe action label:**
> Switch to {buildNetwork}

**Safe action behavior:** Call `useNetworkStore.getState().setNetwork(buildNetwork)` and reload the page (or trigger a re-render that re-fetches contract state).

**Dismissible:** No. The mismatch must be resolved before any write operation proceeds.

---

### Scenario B — Wallet network differs from app network

**Trigger condition:** The network reported by the connected wallet differs from `useNetworkStore().network`. The Freighter wallet exposes `getNetwork()` which returns `"TESTNET"` or `"PUBLIC"` (mainnet). The app store uses lowercase `"testnet"` / `"mainnet"`.

**Heading:**
> Wallet on wrong network

**Body:**
> Your wallet is connected to **{walletNetwork}** but this app is using **{appNetwork}**. Switch your wallet to **{appNetwork}** before signing transactions. Signing on the wrong network produces an invalid transaction.

**Safe action label:**
> How to switch networks in your wallet

**Safe action behavior:** Show inline instructions or link to wallet documentation. Do not attempt to switch the wallet programmatically — wallet network selection requires user action in the wallet extension.

**Dismissible:** No. Display on every page until the wallet reports the correct network.

---

### Scenario C — Network is `mainnet` (persistent reminder)

**Trigger condition:** `useNetworkStore().network === "mainnet"`.

**Heading:**
> You are on Mainnet

**Body:**
> Transactions on Mainnet use real assets and cannot be reversed. Confirm the network before signing.

**Safe action label:**
> Switch to Testnet

**Safe action behavior:** Call `setNetwork("testnet")`.

**Dismissible:** Yes — once per session. Re-appears on page reload.

---

## 3. Copy strings reference

The table below collects every string for easy extraction into an i18n file or copy review.

| Key | String |
|-----|--------|
| `networkMismatch.heading` | `Network mismatch` |
| `networkMismatch.body` | `This app was configured for {buildNetwork} but your browser is set to {activeNetwork}. Contract IDs and RPC endpoints may not match. Transactions submitted on the wrong network will fail or be rejected by your wallet.` |
| `networkMismatch.action` | `Switch to {buildNetwork}` |
| `walletMismatch.heading` | `Wallet on wrong network` |
| `walletMismatch.body` | `Your wallet is connected to {walletNetwork} but this app is using {appNetwork}. Switch your wallet to {appNetwork} before signing transactions. Signing on the wrong network produces an invalid transaction.` |
| `walletMismatch.action` | `How to switch networks in your wallet` |
| `mainnetReminder.heading` | `You are on Mainnet` |
| `mainnetReminder.body` | `Transactions on Mainnet use real assets and cannot be reversed. Confirm the network before signing.` |
| `mainnetReminder.action` | `Switch to Testnet` |
| `networkLabel.mainnet` | `Mainnet` |
| `networkLabel.testnet` | `Testnet` |

Placeholders (`{buildNetwork}`, `{activeNetwork}`, `{walletNetwork}`, `{appNetwork}`) must be substituted at render time with the display form of the network name — use `networkLabel.mainnet` or `networkLabel.testnet` from the table above, not the raw store values (`"mainnet"` / `"testnet"`).

---

## 4. Network name display mapping

| Store value (`Network` type) | Display label | Wallet string (Freighter) |
|------------------------------|---------------|--------------------------|
| `"testnet"` | `Testnet` | `"TESTNET"` |
| `"mainnet"` | `Mainnet` | `"PUBLIC"` |

When comparing wallet-reported network to the app store value, normalize both sides: lowercase the wallet string and map `"public"` → `"mainnet"`.

---

## 5. Placement and visibility

| Warning | Placement | Blocking? |
|---------|-----------|-----------|
| Scenario A (build vs. runtime) | Full-width banner at the top of every page, above all content | Yes — disable all write controls until dismissed by switching |
| Scenario B (wallet vs. app) | Full-width banner below the wallet status bar | Yes — disable sign/submit buttons |
| Scenario C (mainnet reminder) | Inline notice below the `NetworkIndicator` label | No — dismissible; write controls remain enabled |

The `NetworkIndicator` component (`frontend/src/components/NetworkIndicator.tsx`) is the existing mount point for the network label. The warning banners should be rendered adjacent to or wrapping this component, or in the `Layout` component (`frontend/src/components/Layout.tsx`) so they appear on every page.

---

## 6. Existing component reference

The current `NetworkIndicator` renders a plain text label:

```tsx
// frontend/src/components/NetworkIndicator.tsx
export function NetworkIndicator() {
  const network = useNetworkStore((s) => s.network);
  const label = network === "mainnet" ? "Mainnet" : "Testnet";
  return (
    <p data-testid="active-network" …>
      <span style={{ fontWeight: 600 }}>Network:</span> {label}
    </p>
  );
}
```

The `data-testid="active-network"` attribute is used by existing tests. Any extension of this component must preserve that attribute and its value so existing tests continue to pass.

The network store exposes `setNetwork(network: Network)` for the safe-action switch. The build-time default is available as `import.meta.env.VITE_STELLAR_NETWORK` (note: this is a build-time constant, not reactive).

---

## 7. Assumptions recorded

- Scenario A requires the build-time `VITE_STELLAR_NETWORK` value to be accessible at runtime as `import.meta.env.VITE_STELLAR_NETWORK`. Vite embeds this at build time; it is not a runtime variable.
- Scenario B requires reading the wallet's current network. The specific API depends on the wallet provider. Freighter exposes `window.freighter.getNetwork()` returning `"TESTNET"` or `"PUBLIC"`. Other wallets may differ. Wallet-network detection logic should be added to `frontend/src/lib/walletProvider.ts` and kept separate from the copy defined here.
- The `localStorage` key `veritoken-network` is defined in `networkStore.ts` as the `STORAGE_KEY` constant. If it changes, the page-reload clearing logic must be updated.
- This document defines copy and trigger conditions only. It does not implement the React components. Implementation should follow the existing patterns in `frontend/src/components/ConflictWarningBanner.tsx` and `frontend/src/components/DraftBanner.tsx` for banner layout.

---

## 8. Alternative approaches evaluated

**Single generic "wrong network" message** — rejected. The two mismatch scenarios (build vs. runtime, and wallet vs. app) have different root causes and different safe actions. Collapsing them into one message would give users an action that does not resolve their actual problem.

**Auto-switch wallet network** — rejected. Wallet network selection is a security boundary. Switching it programmatically without explicit user action would be unexpected and potentially dangerous. The safe action for Scenario B is an instruction, not an automatic switch.

**i18n file as the primary artifact** — not done here. The repository has no existing i18n infrastructure; adding one is a separate decision. The copy table in §3 is formatted so it can be lifted directly into any i18n system (react-i18next, Lingui, plain constants) without rework.

---

## 9. See also

- `frontend/src/components/NetworkIndicator.tsx` — existing network label component
- `frontend/src/lib/networkStore.ts` — `Network` type, `setNetwork`, `STORAGE_KEY`
- `frontend/src/lib/stellar.ts` — `getNetwork`, `getRpcUrl`, `getNetworkPassphrase`
- [frontend-environment.md](frontend-environment.md) — `VITE_STELLAR_NETWORK` and related variables
- [glossary.md — Networks](glossary.md#networks) — Testnet, Mainnet, and custom network definitions
- `frontend/src/components/ConflictWarningBanner.tsx` — existing banner pattern to follow
