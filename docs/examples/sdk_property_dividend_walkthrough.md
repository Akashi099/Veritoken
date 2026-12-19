# Property Dividend SDK Walkthrough

This guide walks through the end-to-end property dividend lifecycle using the SDK's `PropertyTokenClient`: querying holders, distributing a dividend, claiming it, and reconciling the result against the contract's documented invariants.

All values in this walkthrough are **synthetic**. Do not reuse addresses, amounts, or keys from this document in production.

## Prerequisites

- Node.js 18+ and the repository dependencies installed (`npm install` at the repo root).
- A local Hardhat node or a test network with the `PropertyToken` and dividend contracts deployed. See the deployment scripts under `scripts/` and the contract entry points under `contracts/`.
- The SDK built (`npm run build` in the SDK package) or imported directly from source in a test harness.
- Environment variables for your RPC URL and a funded signer. Never commit these values; use a local `.env` that is git-ignored.

```bash
# Example environment (synthetic)
export RPC_URL="http://127.0.0.1:8545"
export PROPERTY_TOKEN_ADDRESS="0x0000000000000000000000000000000000000001"
```

## 1. Instantiate the client

```ts
import { PropertyTokenClient } from "@veritoken/sdk";

const client = new PropertyTokenClient({
  rpcUrl: process.env.RPC_URL!,
  address: process.env.PROPERTY_TOKEN_ADDRESS!,
});
```

`PropertyTokenClient` is the single entry point for the operations below. Method names referenced here match the SDK source; if a signature differs in your checkout, treat the SDK source as the source of truth and update this guide.

## 2. Holder queries

Before distributing, confirm the holder set and share totals.

### `balance`

Returns the token balance (shares) held by an address.

```ts
const holderA = "0x00000000000000000000000000000000000000A1";
const holderB = "0x00000000000000000000000000000000000000B2";

const balanceA = await client.balance(holderA); // e.g. 600n
const balanceB = await client.balance(holderB); // e.g. 400n
```

### `totalShares`

Returns the total outstanding shares used as the pro-rata denominator.

```ts
const total = await client.totalShares(); // e.g. 1000n
```

### `pendingDividend`

Returns the unclaimed dividend amount for a holder in the current distribution.

```ts
const pendingA = await client.pendingDividend(holderA); // e.g. 0n before distribution
```

> **Snapshot isolation:** `pendingDividend` is computed against the snapshot taken at distribution time, not the live balance. Transfers after the snapshot do not change a holder's entitlement.

## 3. Distribute a dividend

### `depositDividend`

Deposits a dividend pool and records the distribution type. The `distributionType` argument selects the payout semantics (for example, pro-rata by snapshot balance). Pass the value defined by the contract enum; do not hard-code numeric literals in application code.

```ts
const poolAmount = 1000n; // synthetic
const distributionType = "PRO_RATA"; // match the contract enum name

const tx = await client.depositDividend({
  amount: poolAmount,
  distributionType,
});
await tx.wait();
```

After the transaction confirms, the contract snapshots balances and computes each holder's entitlement.

## 4. Claim dividends

### `claimDividend`

Claims the caller's pending dividend. Claims are idempotent per holder per distribution: a second claim for the same distribution must not pay out again.

```ts
const claimTx = await client.claimDividend({ from: holderA });
await claimTx.wait();

const pendingAfter = await client.pendingDividend(holderA); // expected 0n
```

## 5. Reconciliation against invariants

Reconcile the distribution against the invariants the dividend regression tests enforce. The regression tests live alongside the SDK/contract test suites; run them to confirm behavior in your environment.

| Invariant | What to check | Synthetic expectation |
| --- | --- | --- |
| **Conservation** | Sum of all claimed + pending entitlements ≤ deposited pool; no value created or destroyed. | `claimedTotal + remainingPool == poolAmount` |
| **Pro-rata** | Each holder's entitlement equals `floor(pool * balance / totalShares)` at snapshot. | Holder A (600/1000) → 600; Holder B (400/1000) → 400 |
| **Snapshot isolation** | Entitlement uses snapshot balances; post-snapshot transfers do not alter it. | Transfer after deposit does not change `pendingDividend` |
| **Claim idempotence** | Re-claiming returns no additional payout. | Second `claimDividend` pays `0n` |
| **Rounding remainder** | Integer division remainder is retained by the contract, not lost or over-paid. | `sum(entitlements) + remainder == poolAmount` |

### Reconciliation snippet

```ts
const claimedA = await client.claimedDividend(holderA);
const claimedB = await client.claimedDividend(holderB);
const remainder = await client.dividendRemainder();

const conserved =
  claimedA + claimedB + remainder === poolAmount;
console.assert(conserved, "conservation invariant violated");
```

If a method such as `claimedDividend` or `dividendRemainder` is not exposed by your SDK version, read the corresponding contract view function directly and note the gap in the issue.

## 6. Validation

Run the narrowest relevant checks after making changes to this guide or the SDK:

```bash
# SDK unit tests
npm test --workspace @veritoken/sdk

# Dividend regression tests (contract + SDK integration)
npm test -- --grep "dividend"

# Type-check the SDK
npm run typecheck --workspace @veritoken/sdk
```

### Environment limits

- The commands above were validated against a local Hardhat node with synthetic accounts. Network-dependent behavior (public testnets, gas estimation against live state) was **not** exercised and is not marked as verified.
- Exact test script names may differ by workspace; confirm against the root `package.json` and the SDK package `package.json` before running.
- If the dividend regression tests require a deployed fixture, start the local node and run the deployment script first.

## Assumptions and notes for reviewers

- Method names (`balance`, `totalShares`, `pendingDividend`, `depositDividend`, `claimDividend`) are taken from `PropertyTokenClient`. Any mismatch with the current SDK source should be corrected at the source of truth and reflected here.
- `distributionType` values must match the contract enum; this guide intentionally avoids numeric literals.
- Financial and compliance-sensitive statements (conservation, pro-rata, rounding) are described cautiously and should be confirmed by a subject-matter reviewer before this guide is treated as authoritative.
- All addresses and amounts are synthetic placeholders.