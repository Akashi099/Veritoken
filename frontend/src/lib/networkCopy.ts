/**
 * Network mismatch warning copy.
 *
 * Canonical strings for all three network-warning scenarios. Use these
 * constants in components rather than inlining strings so copy updates
 * stay in one place.
 *
 * Placeholder substitution: replace `{buildNetwork}`, `{activeNetwork}`,
 * `{walletNetwork}`, and `{appNetwork}` at render time using the
 * `networkLabel` map below — not the raw store values ("testnet"/"mainnet").
 *
 * See docs/network-mismatch-warning.md for trigger conditions, placement
 * rules, and design rationale.
 */

import type { Network } from "./networkStore";

// ── Display labels ────────────────────────────────────────────────────────────

/** Human-readable label for each Network store value. */
export const networkLabel: Record<Network, string> = {
  testnet: "Testnet",
  mainnet: "Mainnet",
};

// ── Scenario A: build-time network vs. runtime stored network ─────────────────

export const networkMismatch = {
  heading: "Network mismatch",
  body: (buildNetwork: string, activeNetwork: string) =>
    `This app was configured for ${buildNetwork} but your browser is set to ${activeNetwork}. ` +
    `Contract IDs and RPC endpoints may not match. ` +
    `Transactions submitted on the wrong network will fail or be rejected by your wallet.`,
  action: (buildNetwork: string) => `Switch to ${buildNetwork}`,
} as const;

// ── Scenario B: wallet network vs. app store network ─────────────────────────

export const walletMismatch = {
  heading: "Wallet on wrong network",
  body: (walletNetwork: string, appNetwork: string) =>
    `Your wallet is connected to ${walletNetwork} but this app is using ${appNetwork}. ` +
    `Switch your wallet to ${appNetwork} before signing transactions. ` +
    `Signing on the wrong network produces an invalid transaction.`,
  action: "How to switch networks in your wallet",
} as const;

// ── Scenario C: mainnet persistent reminder ───────────────────────────────────

export const mainnetReminder = {
  heading: "You are on Mainnet",
  body: "Transactions on Mainnet use real assets and cannot be reversed. Confirm the network before signing.",
  action: "Switch to Testnet",
} as const;

// ── Wallet network normalization ──────────────────────────────────────────────

/**
 * Map a wallet-reported network string to the app's Network type.
 *
 * Freighter reports "TESTNET" or "PUBLIC" (mainnet). Other wallets may differ.
 * Returns `null` when the wallet string cannot be mapped to a known network.
 */
export function walletNetworkToAppNetwork(walletNetwork: string): Network | null {
  const normalized = walletNetwork.toLowerCase();
  if (normalized === "testnet") return "testnet";
  if (normalized === "public" || normalized === "mainnet") return "mainnet";
  return null;
}
