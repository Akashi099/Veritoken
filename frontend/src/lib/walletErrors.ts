/**
 * Maps wallet connection failures to short, user-safe guidance.
 *
 * The raw error is not shown to the user: library and transport messages can
 * contain internal details. Callers should log the original error for
 * developers before displaying the result of this function.
 *
 * Pattern order matters: more specific patterns are tested first so a message
 * that matches multiple patterns is classified by the most precise one.
 *
 * See docs/wallet-disconnected-messaging.md for the full copy standards and
 * rules for adding new patterns.
 */
export function describeWalletError(err: unknown): string {
  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";

  // Freighter not installed.
  // Matches the string thrown by useWallet.selectProvider("freighter").
  if (/not installed/i.test(msg)) {
    return "Freighter is not installed. Visit freighter.app to add the browser extension, then try again.";
  }

  // Ledger: WebUSB not supported, or requires a specific browser.
  // Matches the string thrown by useWallet.selectProvider("ledger") and any
  // WebUSB-level transport errors from the Ledger library.
  if (/WebUSB|requires a browser with WebUSB|requires (Chrome|Edge|Brave|Opera)/i.test(msg)) {
    return "Ledger requires a browser with WebUSB support. Use Chrome, Edge, Brave, or Opera, then reconnect your Ledger.";
  }

  // WalletConnect: not available in this environment (e.g. server-side render
  // or a browser without required APIs).
  if (/not supported in this environment/i.test(msg)) {
    return "WalletConnect is not available in this browser. Try Freighter or Ledger instead.";
  }

  // Wallet or extension detected but unavailable (generic install/enable path).
  if (/requires a (Chromium|browser)/i.test(msg)) {
    return "This wallet isn't available in your browser. Install or enable the wallet extension, then try again.";
  }

  // Ledger app not open or wrong app on the device.
  if (/Stellar app/i.test(msg)) {
    return "Open the Stellar app on your Ledger device, then try again.";
  }

  // Ledger device locked or not connected via USB.
  if (/locked|device not found|no device/i.test(msg)) {
    return "Ledger device not found. Unlock your device, plug it in, and open the Stellar app.";
  }

  // User dismissed or refused the request in the wallet or device picker.
  if (/reject|declin|denied|cancel/i.test(msg)) {
    return "The connection request was declined or cancelled. Approve the request in your wallet to continue.";
  }

  // Session expired (WalletConnect session timeout or Freighter idle lock).
  if (/expired/i.test(msg)) {
    return "Your wallet session expired. Please reconnect your wallet.";
  }

  // Network or RPC timeout during the connection handshake.
  if (/timeout|timed out/i.test(msg)) {
    return "The connection timed out. Check your network and try again.";
  }

  return "Could not connect to your wallet. Make sure it is unlocked and try again.";
}
