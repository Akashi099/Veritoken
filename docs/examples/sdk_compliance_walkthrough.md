# Compliance SDK Walkthrough

This guide walks through the compliance surface exposed by the Veritoken SDK: pause state, blocklist management, transfer rules, and pre-transfer (`evaluateTransfer`) checks. It is intended for contributors and integrators who need a reproducible, end-to-end example of how the compliance layer behaves before, during, and after a transfer.

> **Scope note:** This walkthrough documents the *existing* SDK behavior. It does not introduce new compliance logic. If you find a mismatch between this guide and the contract or SDK source, treat the source of truth (`contracts/` and `sdk/`) as authoritative and open an issue to correct the documentation.

## Prerequisites

- Node.js 18+ and a package manager compatible with the repository's lockfile.
- A local or test-network deployment of the compliance contracts (see `README.md` and `docs/` for deployment instructions).
- The SDK built locally:

```bash
npm install
npm run build
```

- Environment variables for your RPC endpoint and signer. Use **synthetic or test-only** values. Never commit real keys, seed phrases, or production addresses.

```bash
# Example only — replace with your own test values
export RPC_URL="http://127.0.0.1:8545"
export PRIVATE_KEY="0x<test-only-private-key>"
```

## Synthetic Fixtures Used in This Guide

All addresses and amounts below are synthetic and for illustration only. They are not real accounts and carry no value.

| Name | Value | Purpose |
| --- | --- | --- |
| `issuer` | `0x00000000000000000000000000000000000000A1` | Admin/issuer signer |
| `alice` | `0x00000000000000000000000000000000000000B2` | Compliant holder |
| `bob` | `0x00000000000000000000000000000000000000C3` | Recipient |
| `blocked` | `0x00000000000000000000000000000000000000D4` | Address added to blocklist |
| `amount` | `1000n` (base units) | Transfer amount |

## Clients Referenced

The walkthrough uses two SDK clients. Method names below match the SDK source; verify against your installed version if you are on a different release.

- **`ComplianceEngineClient`** — compliance rules, pause state, blocklist, and transfer evaluation.
  - `getRules()`
  - `setRules(rules)`
  - `pause()`
  - `unpause()`
  - `isBlocklisted(address)`
  - `addToBlocklist(address)`
  - `removeFromBlocklist(address)`
  - `evaluateTransfer(from, to, amount)`
- **`RwaTokenClient`** — token transfers and balance queries.
  - `transfer(to, amount)`
  - `balanceOf(address)`

## Walkthrough

### 1. Connect the clients

```ts
import { ComplianceEngineClient, RwaTokenClient } from "@veritoken/sdk";

const compliance = new ComplianceEngineClient({
  rpcUrl: process.env.RPC_URL!,
  privateKey: process.env.PRIVATE_KEY!,
  complianceAddress: "<deployed-compliance-address>",
});

const token = new RwaTokenClient({
  rpcUrl: process.env.RPC_URL!,
  privateKey: process.env.PRIVATE_KEY!,
  tokenAddress: "<deployed-token-address>",
});
```

### 2. Inspect the current rules and pause state

`getRules()` returns the active rule set, including the `paused` flag. Always read state before mutating it.

```ts
const rules = await compliance.getRules();
console.log("paused:", rules.paused);
console.log("rules:", rules);
```

Expected: `rules.paused` is a boolean reflecting the on-chain pause state. Record the initial value so you can restore it after the walkthrough.

### 3. Pause and unpause

Pausing blocks transfers at the compliance layer. Use `pause()` / `unpause()` with the issuer signer.

```ts
await compliance.pause();
const pausedRules = await compliance.getRules();
console.log("paused after pause():", pausedRules.paused); // true

await compliance.unpause();
const resumedRules = await compliance.getRules();
console.log("paused after unpause():", resumedRules.paused); // false
```

> **Note:** Pause state is global to the compliance engine. Do not run this against a shared environment without coordinating with other users.

### 4. Blocklist management

The blocklist is checked during transfer evaluation. Add and remove synthetic addresses to observe the effect.

```ts
const blocked = "0x00000000000000000000000000000000000000D4";

console.log("before add:", await compliance.isBlocklisted(blocked)); // false
await compliance.addToBlocklist(blocked);
console.log("after add:", await compliance.isBlocklisted(blocked)); // true

await compliance.removeFromBlocklist(blocked);
console.log("after remove:", await compliance.isBlocklisted(blocked)); // false
```

### 5. Transfer rules

`setRules(rules)` updates the rule configuration. The exact rule shape is defined by the contract; inspect `getRules()` output first and modify only the fields you intend to change.

```ts
const current = await compliance.getRules();

// Example: update a single field while preserving the rest.
const updated = { ...current, /* set the field(s) you intend to change */ };
await compliance.setRules(updated);

const after = await compliance.getRules();
console.log("rules updated:", after);
```

> **Caution:** `setRules` is a privileged operation. In production, rule changes should go through your governance or admin process. This walkthrough uses a test signer only.

### 6. Pre-transfer check with `evaluateTransfer`

Before calling `token.transfer`, evaluate the transfer to learn whether it would be allowed and why.

```ts
const alice = "0x00000000000000000000000000000000000000B2";
const bob = "0x00000000000000000000000000000000000000C3";
const amount = 1000n;

const result = await compliance.evaluateTransfer(alice, bob, amount);
console.log("evaluateTransfer:", result);
```

Interpret the result according to the SDK's return shape (for example, an allowed boolean and a reason code). If the transfer is not allowed, do not proceed.

### 7. Execute the transfer (only if allowed)

```ts
if (result.allowed) {
  const tx = await token.transfer(bob, amount);
  console.log("transfer tx:", tx);
} else {
  console.log("transfer blocked:", result.reason);
}
```

### 8. Verify balances

```ts
console.log("alice balance:", await token.balanceOf(alice));
console.log("bob balance:", await token.balanceOf(bob));
```

### 9. Restore state

Return the environment to its initial state: remove any blocklist entries you added, restore rules, and ensure the engine is unpaused if it was unpaused at the start.

```ts
await compliance.removeFromBlocklist(blocked);
await compliance.setRules(initialRules);
if (!initialRules.paused) {
  await compliance.unpause();
}
```

## Validation

Run the narrowest relevant checks after making changes to this guide or the SDK examples it references.

```bash
# Type-check and build the SDK
npm run build

# Run SDK tests (if present in your checkout)
npm test --workspace sdk
```

### Environment limits

- **Network-dependent behavior was not exercised in this documentation change.** The commands above are recorded as the intended validation procedure; they require a running RPC endpoint and deployed contracts.
- Results of `evaluateTransfer`, `getRules`, and balance queries depend on the deployed contract state and the signer's permissions. Values shown in comments are illustrative.
- If your checkout does not include a local chain or test deployment, only the build and type-check steps are expected to pass.

## Assumptions Recorded

- Method names (`getRules`, `setRules`, `pause`, `unpause`, `isBlocklisted`, `addToBlocklist`, `removeFromBlocklist`, `evaluateTransfer`, `transfer`, `balanceOf`) reflect the SDK surface at the time of writing. Confirm against `sdk/` source for your version.
- The `evaluateTransfer` return shape is assumed to include an `allowed` boolean and a `reason` field; adjust the example if your SDK version differs.
- All addresses and amounts are synthetic and carry no value.

## Related Documents

- `README.md` — repository overview and setup.
- `docs/` — deployment and contract documentation.
- `sdk/` — SDK source and client definitions.

## Review Notes

This guide touches compliance-sensitive language. A subject-matter reviewer familiar with the compliance contracts should confirm that the pause, blocklist, and rule statements are cautious and technically correct before merging.