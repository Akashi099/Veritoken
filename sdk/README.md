# @veritoken/sdk

TypeScript SDK for the Veritoken smart contract suite on Stellar Soroban. It
wraps every contract in a typed client, resolves network configuration
(testnet / mainnet / futurenet / a local standalone node) from one place, and
gives you a typed error model and event parser instead of raw Soroban XDR.

This document is the getting-started guide and usage reference. For the full
public method / data-structure / error-code reference across all six
contracts, see [../docs/contract-api-reference.md](../docs/contract-api-reference.md).
For runnable, end-to-end examples (including this SDK vs. raw JS/Python), see
[../docs/examples/](../docs/examples/).

## Contents

- [Install](#install)
- [Getting started](#getting-started)
- [Quickstart data flow](#quickstart-data-flow)
- [Public SDK method index](#public-sdk-method-index)
- [Network configuration](#network-configuration)
- [Building clients: `createClients` / `ClientFactory`](#building-clients-createclients--clientfactory)
- [Contract-by-contract reference](#contract-by-contract-reference)
- [Working with token amounts (`bigint`)](#working-with-token-amounts-bigint)
- [Error handling](#error-handling)
- [Retries and timeouts](#retries-and-timeouts)
- [Fee, timeout, retry, and polling configuration](#fee-timeout-retry-and-polling-configuration)
- [Event parsing](#event-parsing)
- [Auth helpers](#auth-helpers)
- [Running the SDK tests](#running-the-sdk-tests)
- [Testing your integration](#testing-your-integration)
- [SDK fixture refresh checklist](#sdk-fixture-refresh-checklist)
- [SDK walkthroughs](#sdk-walkthroughs)
- [Adding a new contract client](#adding-a-new-contract-client)

## Install

The SDK lives in this monorepo as the `sdk/` workspace and isn't published to
a registry. Consume it via a workspace/path dependency, or `npm run
build:sdk` (root `package.json`) and reference `sdk/dist`.

```bash
npm install # from the repo root — installs all workspaces, including sdk
```

`@stellar/stellar-sdk` is a peer dependency — install it (`^12.0.0`) in the
consuming app.

## Getting started

The fastest path from zero to a read: pick a network, build the client(s) you
need, call a method.

```ts
import { createClients } from "@veritoken/sdk";

const { kycRegistry, rwaToken } = createClients({
  network: "testnet",
  contractIds: {
    kycRegistry: process.env.VITE_KYC_REGISTRY_ID,
    rwaToken: process.env.VITE_RWA_TOKEN_ID,
  },
});

const isApproved = await kycRegistry?.isApproved(address);
const balance = await rwaToken?.balance(address);
```

Writes take a `signTx: (xdr: string) => Promise<string>` callback — plug in
Freighter, another wallet, or a `Keypair.sign` helper for scripts:

```ts
import type { SignTx } from "@veritoken/sdk";

const signTx: SignTx = async (xdr) => {
  const { signedTxXdr } = await signTransaction(xdr, { networkPassphrase });
  return signedTxXdr;
};

await rwaToken?.transfer(fromAddress, toAddress, 100n, signTx);
```

Every write follows the same internal pipeline: build → simulate → assemble →
sign (via your `signTx`) → submit → poll for confirmation. You get back the
confirmed `GetSuccessfulTransactionResponse`, or the call throws. See
[Retries and timeouts](#retries-and-timeouts) for which stages are retried and
how long confirmation can take.

### Mainnet read-only example

To query public contract state on mainnet without a wallet, see
[docs/examples/sdk_mainnet_readonly_example.ts](../docs/examples/sdk_mainnet_readonly_example.ts).
It uses only read methods (no `signTx`), reads contract IDs from environment
variables, and contains no secrets or private keys. Run it with:

```bash
VERITOKEN_NETWORK=mainnet \
VERITOKEN_RWA_TOKEN_ID=C... \
npm run --workspace sdk exec -- tsx ../docs/examples/sdk_mainnet_readonly_example.ts
```

Replace the placeholder contract ID with a real mainnet contract ID you want
to inspect. The example is read-only and makes no state changes.

### Using a custom RPC endpoint

`createClients` also accepts an explicit `rpcUrl` and `networkPassphrase`, so
you can point at a custom or private Soroban RPC instead of a built-in network:

```ts
import { createClients } from "@veritoken/sdk";

const { rwaToken } = createClients({
  network: "my-custom-network", // any name; no built-in default to fall back to
  rpcUrl: "https://rpc.example.invalid", // placeholder — use your own endpoint
  networkPassphrase: "My Custom Network ; 2026", // placeholder passphrase
  contractIds: { rwaToken: process.env.VITE_RWA_TOKEN_ID },
});
```

Custom networks default `allowHttp` to `false`, so the RPC URL must use HTTPS.
For a plaintext local endpoint (the same exception `standalone` gets), pass
`allowHttp: true` or set `VERITOKEN_RPC_ALLOW_HTTP=true`. See
[Custom networks and RPC endpoints](#custom-networks-and-rpc-endpoints-451)
for the full rules.

## Network configuration

_Issue #394 — Multi-Network SDK Configuration Support_

The SDK ships defaults for four networks — `testnet`, `mainnet`, `futurenet`,
and `standalone` (a local quickstart node) — and resolves the network to use
from three layers, in priority order:

1. **Explicit overrides** passed to `resolveNetworkConfig` / `createClients`
2. **Environment variables** (Node `process.env`, including Vite's
   `VITE_`-prefixed equivalents so the same code works in the frontend build)
3. **Built-in defaults** for the four known networks

```ts
import { resolveNetworkConfig, createServer } from "@veritoken/sdk";

// Defaults to testnet unless VERITOKEN_NETWORK / STELLAR_NETWORK /
// VITE_STELLAR_NETWORK is set.
const config = resolveNetworkConfig();
const server = createServer(config);
```

Switch networks with no code changes by setting an env var, or by passing an
override explicitly:

```ts
// Explicit override — e.g. a script that always targets mainnet.
const server = createServer({ network: "mainnet" });

// Full control — e.g. a local standalone node with a custom RPC port.
const server = createServer({
  network: "standalone",
  rpcUrl: "http://localhost:8000/soroban/rpc",
});
```

| Field                | Overrides via `resolveNetworkConfig({...})` | Env vars consulted (first match wins) |
|-----------------------|----------------------------------------------|----------------------------------------|
| `network`             | `network`                                    | `VERITOKEN_NETWORK`, `STELLAR_NETWORK`, `VITE_STELLAR_NETWORK` |
| `rpcUrl`               | `rpcUrl`                                     | `VERITOKEN_RPC_URL`, `SOROBAN_RPC_URL`, `VITE_SOROBAN_RPC_URL` |
| `networkPassphrase`    | `networkPassphrase`                          | `VERITOKEN_NETWORK_PASSPHRASE`, `STELLAR_NETWORK_PASSPHRASE`, `VITE_STELLAR_NETWORK_PASSPHRASE` |
| `allowHttp`            | `allowHttp`                                  | `VERITOKEN_RPC_ALLOW_HTTP` (`"true"`/`"false"`) |

Validation runs on every call: an unknown network name without an explicit
`rpcUrl` + `networkPassphrase` pair, an empty `rpcUrl` / `networkPassphrase`,
or a plaintext-`http://` RPC URL on a network that doesn't expect one
(anything but `standalone`, unless `allowHttp: true` is set explicitly) all
throw `InvalidNetworkConfigError` with a message that says exactly what's
wrong — instead of failing later as an opaque RPC error.

```ts
import { isValidNetwork, KNOWN_NETWORKS } from "@veritoken/sdk";

isValidNetwork("testnet"); // true
isValidNetwork("devnet"); // false
KNOWN_NETWORKS; // ["testnet", "mainnet", "futurenet", "standalone"]
```

`createClients` / `ClientFactory` (below) accept the same `network` /
`rpcUrl` / `networkPassphrase` / `allowHttp` fields directly, so most
applications never need to call `resolveNetworkConfig` themselves.

### Custom networks and RPC endpoints (#451)

`network` isn't limited to the four built-in names — any string works, as
long as you supply both `rpcUrl` and `networkPassphrase` (there's no
built-in default to fall back to for a name the SDK doesn't recognize).
This covers a private Soroban node, a forked testnet, or per-environment CI
infrastructure without editing SDK call sites:

```ts
const server = createServer({
  network: "my-private-devnet",
  rpcUrl: "https://rpc.my-devnet.internal",
  networkPassphrase: "My Private Devnet ; 2026",
});
```

Custom networks default `allowHttp` to `false` (same safe-by-default rule
built-in networks other than `standalone` use) — pass `allowHttp: true` (or
set `VERITOKEN_RPC_ALLOW_HTTP=true`) for a plaintext local endpoint.
Env-var overrides work identically to built-in networks — set
`VERITOKEN_NETWORK=my-private-devnet` alongside `VERITOKEN_RPC_URL` and
`VERITOKEN_NETWORK_PASSPHRASE` (or the `SOROBAN_RPC_URL`/`STELLAR_NETWORK_PASSPHRASE`/
`VITE_`-prefixed equivalents) to switch entirely via environment, no code
changes required.

## Building clients: `createClients` / `ClientFactory`

_Issue #395 — Client factory and dependency-injection pattern_ (the
foundation the network config and generator below build on)

`createClients` builds every configured client from one config object,
sharing a single RPC server and network passphrase:

```ts
import { createClients } from "@veritoken/sdk";

const clients = createClients({
  network: "testnet",
  contractIds: { rwaToken: "C...", kycRegistry: "C..." },
});
// clients.rwaToken / clients.kycRegistry are set; the other four are
// `undefined` because no contract ID was given for them.
```

An entirely empty `contractIds: {}` (with no `overrides`) is accepted: it
returns `{}`, every client is `undefined`, and no RPC call is made.

`ClientFactory` wraps the same thing with typed, fail-fast accessors — useful
when a missing client should be a loud error instead of `undefined`. Its
constructor throws on an empty configuration, and `get()` throws
synchronously with an error naming the missing client:

```ts
import { ClientFactory } from "@veritoken/sdk";

const factory = new ClientFactory({ network: "testnet", contractIds: { rwaToken: "C..." } });
const rwa = factory.get("rwaToken"); // throws a clear error if not configured
factory.has("kycRegistry"); // false
```

Both accept `overrides` — the dependency-injection escape hatch for tests or
custom client subclasses:

```ts
const fakeKyc = { isApproved: async () => true } as unknown as KycRegistryClient;
const clients = createClients({
  contractIds: { kycRegistry: "C..." },
  overrides: { kycRegistry: fakeKyc },
});
```

### `createClients` vs `ClientFactory` — which to use

`createClients` is the direct path: call it, destructure the result, and you
have your clients. Missing clients come back as `undefined`, so the caller
decides what to do when a contract ID wasn't supplied.

`ClientFactory` wraps the same construction logic but enforces that every
client you ask for was actually configured. Its `get()` throws synchronously
with a clear error naming the missing key; `has()` checks without throwing.
Use it when an unconfigured client is a programming mistake that should fail
loudly at startup rather than silently produce `undefined` at the call site.

| | `createClients` | `ClientFactory` |
|---|---|---|
| **Returns** | Plain object — missing clients are `undefined` | Class with `get()` / `has()` accessors |
| **Empty `contractIds: {}`** | Accepted — returns `{}` | Rejected — throws at construction |
| **Unknown client key** | N/A (TypeScript catches it) | Throws at construction |
| **Unconfigured client access** | Returns `undefined` | `get()` throws synchronously |
| **Typical use** | One-off script, single-page app, destructure once | Service class, shared module, inject into DI container |

```ts
// createClients — straightforward one-off setup
const { kycRegistry, rwaToken } = createClients({
  network: "testnet",
  contractIds: { kycRegistry: "C...", rwaToken: "C..." },
});
// kycRegistry and rwaToken are set; complianceEngine etc. are undefined.

// ClientFactory — fail-fast shared setup
const factory = new ClientFactory({
  network: "testnet",
  contractIds: { kycRegistry: "C...", rwaToken: "C..." },
});
const kyc = factory.get("kycRegistry"); // typed KycRegistryClient, never undefined
factory.get("complianceEngine"); // throws: "complianceEngine was not configured"
```

See [docs/examples/sdk_client_factory_example.ts](../docs/examples/sdk_client_factory_example.ts)
for a complete runnable version of both patterns.

If a client is missing, points at the wrong network, or fails with a peer
dependency error, see the client factory troubleshooting section in
[docs/troubleshooting.md](../docs/troubleshooting.md).

### Rotating contract IDs

Contract IDs change when a contract is redeployed. Update the IDs in your
configuration (environment variables or the `contractIds` object passed to
`createClients` / `ClientFactory`), rebuild any clients that cached the old
IDs, and verify the new IDs before removing the old references. The full
procedure is in [docs/troubleshooting.md](../docs/troubleshooting.md).

## Contract-by-contract reference

Every client extends `BaseContractClient` and takes the same constructor
shape: `new XClient(contractId, server, networkPassphrase)`. Reads simulate
and decode without touching a wallet; writes build → simulate → sign (via
your `signTx` callback) → submit → confirm. Full method signatures live in
the source files linked below — this table is the map, not the territory.

| Client | Contract | Source | Highlights |
|---|---|---|---|
| `KycRegistryClient` | `kyc-registry` | [src/clients/KycRegistryClient.ts](src/clients/KycRegistryClient.ts) | `isApproved`, `getRecord`, `getTier`, `approve`/`reject`/`revoke`, verifier & admin management |
| `ComplianceEngineClient` | `compliance-engine` | [src/clients/ComplianceEngineClient.ts](src/clients/ComplianceEngineClient.ts) | `getRules`, `setRules`/`proposeRules`/`activateRules` (time-locked governance), blocklist, pause/unpause |
| `RwaTokenClient` | `rwa-token` | [src/clients/RwaTokenClient.ts](src/clients/RwaTokenClient.ts) | SEP-41 balance/transfer/allowance, `getTokenExport`, `checkKycStatus` |
| `InvoiceTokenClient` | `invoice-token` | [src/clients/InvoiceTokenClient.ts](src/clients/InvoiceTokenClient.ts) | `issue`, `settle`, `redeem`, invoice metadata |
| `PropertyTokenClient` | `property-token` | [src/clients/PropertyTokenClient.ts](src/clients/PropertyTokenClient.ts) | Fractional shares, `depositDividend`/`claimDividend`/`pendingDividend` |
| `CarbonTokenClient` | `carbon-credit-token` | [src/clients/CarbonTokenClient.ts](src/clients/CarbonTokenClient.ts) | `mint`, `retire` (returns a `RetirementReceipt`), retirement history |

### Signing requirements by method

The rule across all six clients is the same: **reads never need a wallet;
writes always do**. Reads call `server.simulateTransaction` using a stable
dummy source account and return the decoded value directly. Writes require a
`signTx: (xdr: string) => Promise<string>` callback — the wallet integration
point. Never pass a `signTx` callback to a read method; none of them accept
one.

The clearest signal in the TypeScript signatures: if `signTx` does not appear
in the parameter list, the method is a read.

#### `KycRegistryClient`

| Method | Signing? | Notes |
|---|---|---|
| `isApproved(addr)` | No | Simulated read |
| `getRecord(addr)` | No | Simulated read |
| `getTier(addr)` | No | Simulated read |
| `verifierCount()` | No | Simulated read |
| `getVerifiers(start, limit)` | No | Simulated read |
| `verifierListPub()` | No | Simulated read |
| `getAdmins()` | No | Simulated read |
| `health(opts?)` | No | Simulated read |
| `approve(verifier, subject, tier, expiry, jurisdiction, signTx)` | **Yes** | Verifier-signed; local pre-check runs first |
| `reject(verifier, subject, signTx)` | **Yes** | Verifier-signed |
| `revoke(verifier, subject, signTx)` | **Yes** | Verifier-signed |
| `updateTier(verifier, subject, newTier, signTx)` | **Yes** | Verifier-signed |
| `addVerifier(adminAddress, verifier, signTx)` | **Yes** | Admin-signed |
| `removeVerifier(adminAddress, verifier, signTx)` | **Yes** | Admin-signed |
| `addAdmin(callerAddress, newAdmin, signTx)` | **Yes** | Admin-signed |
| `removeAdmin(callerAddress, adminToRemove, signTx)` | **Yes** | Admin-signed |

#### `ComplianceEngineClient`

| Method | Signing? | Notes |
|---|---|---|
| `getRules()` | No | Simulated read |
| `isBlocklisted(addr)` | No | Simulated read |
| `isAllowlisted(addr)` | No | Simulated read |
| `canTransfer(from, to, amount)` | No | Simulated read |
| `evaluateTransfer(from, to, amount)` | No | Simulated read; returns typed `TransferDecision` |
| `holderCount()` | No | Simulated read |
| `getLockupStatus(addr)` | No | Simulated read |
| `blocklistCount()` | No | Simulated read |
| `getBlocklist(start, limit)` | No | Simulated read |
| `getTierPolicy(fromTier, toTier)` | No | Simulated read |
| `tierPolicyCount()` | No | Simulated read |
| `getRiskConfig()` | No | Simulated read |
| `getJurisdictionRiskScore(jurisdiction)` | No | Simulated read |
| `evaluateTransferRisk(fromJurisdiction, toJurisdiction)` | No | Simulated read |
| `health(opts?)` | No | Simulated read |
| `setRules(adminAddress, rules, signTx)` | **Yes** | Admin-signed |
| `addToBlocklist(adminAddress, addr, signTx)` | **Yes** | Admin-signed |
| `removeFromBlocklist(adminAddress, addr, signTx)` | **Yes** | Admin-signed |
| `addToAllowlist(adminAddress, addr, signTx)` | **Yes** | Admin-signed |
| `removeFromAllowlist(adminAddress, addr, signTx)` | **Yes** | Admin-signed |
| `pause(adminAddress, signTx)` | **Yes** | Admin-signed |
| `unpause(adminAddress, signTx)` | **Yes** | Admin-signed |
| `registerHolder(callerAddress, addr, signTx)` | **Yes** | Caller-signed |
| `unregisterHolder(callerAddress, addr, signTx)` | **Yes** | Caller-signed |
| `setTierPolicy(adminAddress, fromTier, toTier, policy, signTx)` | **Yes** | Admin-signed |
| `clearTierPolicy(adminAddress, fromTier, toTier, signTx)` | **Yes** | Admin-signed |
| `setRiskConfig(adminAddress, config, signTx)` | **Yes** | Admin-signed |
| `setJurisdictionRiskScore(adminAddress, jurisdiction, score, signTx)` | **Yes** | Admin-signed |
| `clearJurisdictionRiskScore(adminAddress, jurisdiction, signTx)` | **Yes** | Admin-signed |

#### `RwaTokenClient`

| Method | Signing? | Notes |
|---|---|---|
| `balance(addr)` | No | Simulated read |
| `totalSupply()` | No | Simulated read |
| `allowance(from, spender)` | No | Simulated read |
| `name()` | No | Simulated read |
| `symbol()` | No | Simulated read |
| `decimals()` | No | Simulated read |
| `assetType()` | No | Simulated read |
| `kycRegistry()` | No | Simulated read |
| `complianceEngine()` | No | Simulated read |
| `getComplianceMetadata(key)` | No | Simulated read |
| `getTokenExport()` | No | Simulated read |
| `getExternalUri()` | No | Simulated read |
| `checkKycStatus(addr)` | No | Simulated read |
| `health(opts?)` | No | Simulated read |
| `mint(adminAddress, to, amount, signTx)` | **Yes** | Admin-signed |
| `transfer(fromAddress, to, amount, signTx)` | **Yes** | Sender-signed |
| `transferFrom(spenderAddress, from, to, amount, signTx)` | **Yes** | Spender-signed |
| `approve(fromAddress, spender, amount, expirationLedger, signTx)` | **Yes** | Owner-signed |
| `burn(fromAddress, amount, signTx)` | **Yes** | Holder-signed |
| `burnFrom(spenderAddress, from, amount, signTx)` | **Yes** | Spender-signed |
| `setAdmin(callerAddress, newAdmin, signTx)` | **Yes** | Admin-signed |
| `setComplianceMetadata(adminAddress, key, value, signTx)` | **Yes** | Admin-signed |
| `setExternalUri(adminAddress, uri, signTx)` | **Yes** | Admin-signed |
| `syncKycStatus(callerAddress, addr, signTx)` | **Yes** | Caller-signed |

#### `InvoiceTokenClient`

| Method | Signing? | Notes |
|---|---|---|
| `getMeta()` | No | Simulated read |
| `balance(addr)` | No | Simulated read |
| `totalSupply()` | No | Simulated read |
| `isSettled()` | No | Simulated read |
| `allowance(from, spender)` | No | Simulated read |
| `name()` | No | Simulated read |
| `symbol()` | No | Simulated read |
| `decimals()` | No | Simulated read |
| `issue(adminAddress, to, amount, signTx)` | **Yes** | Admin-signed |
| `settle(adminAddress, signTx)` | **Yes** | Admin-signed |
| `redeem(fromAddress, amount, signTx)` | **Yes** | Holder-signed |
| `transfer(fromAddress, to, amount, signTx)` | **Yes** | Sender-signed |
| `transferFrom(spenderAddress, from, to, amount, signTx)` | **Yes** | Spender-signed |
| `approve(fromAddress, spender, amount, expirationLedger, signTx)` | **Yes** | Owner-signed |
| `updateMeta(adminAddress, meta, signTx)` | **Yes** | Admin-signed |

#### `PropertyTokenClient`

| Method | Signing? | Notes |
|---|---|---|
| `getMeta()` | No | Simulated read |
| `balance(addr)` | No | Simulated read |
| `totalShares()` | No | Simulated read |
| `pendingDividend(holder)` | No | Simulated read |
| `name()` | No | Simulated read |
| `symbol()` | No | Simulated read |
| `decimals()` | No | Simulated read |
| `mint(adminAddress, to, shares, signTx)` | **Yes** | Admin-signed |
| `transfer(fromAddress, to, shares, signTx)` | **Yes** | Sender-signed |
| `depositDividend(adminAddress, amount, distributionType, signTx)` | **Yes** | Admin-signed |
| `claimDividend(holderAddress, signTx)` | **Yes** | Holder-signed |

#### `CarbonTokenClient`

| Method | Signing? | Notes |
|---|---|---|
| `getMeta()` | No | Simulated read |
| `balance(addr)` | No | Simulated read |
| `totalSupply()` | No | Simulated read |
| `totalRetired()` | No | Simulated read |
| `retirementCount()` | No | Simulated read |
| `getReceipt(index)` | No | Simulated read |
| `getReceipts(start, limit)` | No | Simulated read |
| `name()` | No | Simulated read |
| `symbol()` | No | Simulated read |
| `decimals()` | No | Simulated read |
| `mint(adminAddress, to, amount, signTx)` | **Yes** | Admin-signed |
| `transfer(fromAddress, to, amount, signTx)` | **Yes** | Sender-signed |
| `retire(retireeAddress, amount, beneficiary, reason, signTx)` | **Yes** | Holder-signed; returns `RetirementReceipt` |
| `updateMeta(adminAddress, meta, signTx)` | **Yes** | Admin-signed |

### Public SDK method index

Every public method on the six client classes, mapped to its contract, its
purpose, and where an example or the source lives. Method names and
signatures are taken from the client sources under
[src/clients/](src/clients/) and cross-checked against the exports in
[src/index.ts](src/index.ts) and
[src/index.exports.test.ts](src/index.exports.test.ts). `signTx` in a
signature means the method is a write (see
[Signing requirements by method](#signing-requirements-by-method)).

Example locations: **README** links to a snippet in this document;
**example** links to a runnable file under
[../docs/examples/](../docs/examples/); **source** links to the client file
when no dedicated example exists. All examples use synthetic addresses and
amounts.

#### `KycRegistryClient` — contract `kyc-registry`

| Method | Purpose | Example |
|---|---|---|
| `isApproved(addr)` | Check whether an address is approved | [README](#smallest-read-only-call-per-client) |
| `getRecord(addr)` | Fetch the full KYC record for an address | [source](src/clients/KycRegistryClient.ts) |
| `getTier(addr)` | Read the KYC tier of an address | [source](src/clients/KycRegistryClient.ts) |
| `verifierCount()` | Count registered verifiers | [source](src/clients/KycRegistryClient.ts) |
| `getVerifiers(start, limit)` | Page through registered verifiers | [source](src/clients/KycRegistryClient.ts) |
| `verifierListPub()` | Read the public verifier list | [source](src/clients/KycRegistryClient.ts) |
| `getAdmins()` | List registry admins | [source](src/clients/KycRegistryClient.ts) |
| `health(opts?)` | Read-only health snapshot | [example](../docs/examples/sdk_health_check_example.ts) |
| `approve(verifier, subject, tier, expiry, jurisdiction, signTx)` | Approve a subject at a tier | [README](#error-handling) |
| `reject(verifier, subject, signTx)` | Reject a pending subject | [source](src/clients/KycRegistryClient.ts) |
| `revoke(verifier, subject, signTx)` | Revoke an existing approval | [source](src/clients/KycRegistryClient.ts) |
| `updateTier(verifier, subject, newTier, signTx)` | Change a subject's tier | [source](src/clients/KycRegistryClient.ts) |
| `addVerifier(adminAddress, verifier, signTx)` | Add a verifier (admin) | [source](src/clients/KycRegistryClient.ts) |
| `removeVerifier(adminAddress, verifier, signTx)` | Remove a verifier (admin) | [source](src/clients/KycRegistryClient.ts) |
| `addAdmin(callerAddress, newAdmin, signTx)` | Add an admin | [source](src/clients/KycRegistryClient.ts) |
| `removeAdmin(callerAddress, adminToRemove, signTx)` | Remove an admin | [source](src/clients/KycRegistryClient.ts) |

#### `ComplianceEngineClient` — contract `compliance-engine`

| Method | Purpose | Example |
|---|---|---|
| `getRules()` | Read the active compliance rules | [source](src/clients/ComplianceEngineClient.ts) |
| `isBlocklisted(addr)` | Check blocklist membership | [README](#smallest-read-only-call-per-client) |
| `isAllowlisted(addr)` | Check allowlist membership | [source](src/clients/ComplianceEngineClient.ts) |
| `canTransfer(from, to, amount)` | Boolean transfer eligibility check | [source](src/clients/ComplianceEngineClient.ts) |
| `evaluateTransfer(from, to, amount)` | Typed `TransferDecision` for a transfer | [source](src/clients/ComplianceEngineClient.ts) |
| `holderCount()` | Count registered holders | [source](src/clients/ComplianceEngineClient.ts) |
| `getLockupStatus(addr)` | Read lockup state for an address | [source](src/clients/ComplianceEngineClient.ts) |
| `blocklistCount()` | Count blocklisted addresses | [source](src/clients/ComplianceEngineClient.ts) |
| `getBlocklist(start, limit)` | Page through the blocklist | [source](src/clients/ComplianceEngineClient.ts) |
| `getTierPolicy(fromTier, toTier)` | Read a tier-pair policy | [source](src/clients/ComplianceEngineClient.ts) |
| `tierPolicyCount()` | Count configured tier policies | [source](src/clients/ComplianceEngineClient.ts) |
| `getRiskConfig()` | Read the risk configuration | [source](src/clients/ComplianceEngineClient.ts) |
| `getJurisdictionRiskScore(jurisdiction)` | Read a jurisdiction risk score | [source](src/clients/ComplianceEngineClient.ts) |
| `evaluateTransferRisk(fromJurisdiction, toJurisdiction)` | Risk evaluation for a jurisdiction pair | [source](src/clients/ComplianceEngineClient.ts) |
| `health(opts?)` | Read-only health snapshot | [example](../docs/examples/sdk_health_check_example.ts) |
| `setRules(adminAddress, rules, signTx)` | Replace the active rules (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `addToBlocklist(adminAddress, addr, signTx)` | Blocklist an address (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `removeFromBlocklist(adminAddress, addr, signTx)` | Unblocklist an address (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `addToAllowlist(adminAddress, addr, signTx)` | Allowlist an address (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `removeFromAllowlist(adminAddress, addr, signTx)` | Remove from allowlist (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `pause(adminAddress, signTx)` | Pause the engine (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `unpause(adminAddress, signTx)` | Unpause the engine (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `registerHolder(callerAddress, addr, signTx)` | Register a holder | [source](src/clients/ComplianceEngineClient.ts) |
| `unregisterHolder(callerAddress, addr, signTx)` | Unregister a holder | [source](src/clients/ComplianceEngineClient.ts) |
| `setTierPolicy(adminAddress, fromTier, toTier, policy, signTx)` | Set a tier-pair policy (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `clearTierPolicy(adminAddress, fromTier, toTier, signTx)` | Clear a tier-pair policy (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `setRiskConfig(adminAddress, config, signTx)` | Set the risk configuration (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `setJurisdictionRiskScore(adminAddress, jurisdiction, score, signTx)` | Set a jurisdiction risk score (admin) | [source](src/clients/ComplianceEngineClient.ts) |
| `clearJurisdictionRiskScore(adminAddress, jurisdiction, signTx)` | Clear a jurisdiction risk score (admin) | [source](src/clients/ComplianceEngineClient.ts) |

#### `RwaTokenClient` — contract `rwa-token`

| Method | Purpose | Example |
|---|---|---|
| `balance(addr)` | Token balance of an address | [README](#getting-started) |
| `totalSupply()` | Total token supply | [source](src/clients/RwaTokenClient.ts) |
| `allowance(from, spender)` | Remaining allowance | [source](src/clients/RwaTokenClient.ts) |
| `name()` | Token name | [source](src/clients/RwaTokenClient.ts) |
| `symbol()` | Token symbol | [source](src/clients/RwaTokenClient.ts) |
| `decimals()` | Token decimals | [source](src/clients/RwaTokenClient.ts) |
| `assetType()` | Asset type identifier | [source](src/clients/RwaTokenClient.ts) |
| `kycRegistry()` | Linked KYC registry contract ID | [source](src/clients/RwaTokenClient.ts) |
| `complianceEngine()` | Linked compliance engine contract ID | [source](src/clients/RwaTokenClient.ts) |
| `getComplianceMetadata(key)` | Read a compliance metadata entry | [source](src/clients/RwaTokenClient.ts) |
| `getTokenExport()` | Export token metadata | [source](src/clients/RwaTokenClient.ts) |
| `getExternalUri()` | Read the external metadata URI | [source](src/clients/RwaTokenClient.ts) |
| `checkKycStatus(addr)` | Check KYC status via the token | [source](src/clients/RwaTokenClient.ts) |
| `health(opts?)` | Read-only health snapshot | [example](../docs/examples/sdk_health_check_example.ts) |
| `mint(adminAddress, to, amount, signTx)` | Mint tokens (admin) | [source](src/clients/RwaTokenClient.ts) |
| `transfer(fromAddress, to, amount, signTx)` | Transfer tokens | [README](#getting-started) |
| `transferFrom(spenderAddress, from, to, amount, signTx)` | Transfer on an allowance | [source](src/clients/RwaTokenClient.ts) |
| `approve(fromAddress, spender, amount, expirationLedger, signTx)` | Set an allowance | [source](src/clients/RwaTokenClient.ts) |
| `burn(fromAddress, amount, signTx)` | Burn tokens | [source](src/clients/RwaTokenClient.ts) |
| `burnFrom(spenderAddress, from, amount, signTx)` | Burn on an allowance | [source](src/clients/RwaTokenClient.ts) |
| `setAdmin(callerAddress, newAdmin, signTx)` | Change the admin | [source](src/clients/RwaTokenClient.ts) |
| `setComplianceMetadata(adminAddress, key, value, signTx)` | Set compliance metadata (admin) | [source](src/clients/RwaTokenClient.ts) |
| `setExternalUri(adminAddress, uri, signTx)` | Set the external URI (admin) | [source](src/clients/RwaTokenClient.ts) |
| `syncKycStatus(callerAddress, addr, signTx)` | Sync KYC status into the token | [source](src/clients/RwaTokenClient.ts) |

#### `InvoiceTokenClient` — contract `invoice-token`

| Method | Purpose | Example |
|---|---|---|
| `getMeta()` | Read invoice metadata | [source](src/clients/InvoiceTokenClient.ts) |
| `balance(addr)` | Token balance of an address | [source](src/clients/InvoiceTokenClient.ts) |
| `totalSupply()` | Total token supply | [source](src/clients/InvoiceTokenClient.ts) |
| `isSettled()` | Whether the invoice is settled | [README](#smallest-read-only-call-per-client) |
| `allowance(from, spender)` | Remaining allowance | [source](src/clients/InvoiceTokenClient.ts) |
| `name()` | Token name | [source](src/clients/InvoiceTokenClient.ts) |
| `symbol()` | Token symbol | [source](src/clients/InvoiceTokenClient.ts) |
| `decimals()` | Token decimals | [source](src/clients/InvoiceTokenClient.ts) |
| `issue(adminAddress, to, amount, signTx)` | Issue invoice tokens (admin) | [source](src/clients/InvoiceTokenClient.ts) |
| `settle(adminAddress, signTx)` | Settle the invoice (admin) | [source](src/clients/InvoiceTokenClient.ts) |
| `redeem(fromAddress, amount, signTx)` | Redeem invoice tokens | [README](#retries-and-timeouts) |
| `transfer(fromAddress, to, amount, signTx)` | Transfer tokens | [source](src/clients/InvoiceTokenClient.ts) |
| `transferFrom(spenderAddress, from, to, amount, signTx)` | Transfer on an allowance | [source](src/clients/InvoiceTokenClient.ts) |
| `approve(fromAddress, spender, amount, expirationLedger, signTx)` | Set an allowance | [source](src/clients/InvoiceTokenClient.ts) |
| `updateMeta(adminAddress, meta, signTx)` | Update invoice metadata (admin) | [source](src/clients/InvoiceTokenClient.ts) |

#### `PropertyTokenClient` — contract `property-token`

| Method | Purpose | Example |
|---|---|---|
| `getMeta()` | Read property metadata | [source](src/clients/PropertyTokenClient.ts) |
| `balance(addr)` | Share balance of an address | [source](src/clients/PropertyTokenClient.ts) |
| `totalShares()` | Total issued shares | [source](src/clients/PropertyTokenClient.ts) |
| `pendingDividend(holder)` | Unclaimed dividend for a holder | [README](#smallest-read-only-call-per-client) |
| `name()` | Token name | [source](src/clients/PropertyTokenClient.ts) |
| `symbol()` | Token symbol | [source](src/clients/PropertyTokenClient.ts) |
| `decimals()` | Token decimals | [source](src/clients/PropertyTokenClient.ts) |
| `mint(adminAddress, to, shares, signTx)` | Mint shares (admin) | [source](src/clients/PropertyTokenClient.ts) |
| `transfer(fromAddress, to, shares, signTx)` | Transfer shares | [source](src/clients/PropertyTokenClient.ts) |
| `depositDividend(adminAddress, amount, distributionType, signTx)` | Deposit a dividend (admin) | [source](src/clients/PropertyTokenClient.ts) |
| `claimDividend(holderAddress, signTx)` | Claim a pending dividend | [source](src/clients/PropertyTokenClient.ts) |

#### `CarbonTokenClient` — contract `carbon-credit-token`

| Method | Purpose | Example |
|---|---|---|
| `getMeta()` | Read credit metadata | [source](src/clients/CarbonTokenClient.ts) |
| `balance(addr)` | Credit balance of an address | [source](src/clients/CarbonTokenClient.ts) |
| `totalSupply()` | Total credit supply | [source](src/clients/CarbonTokenClient.ts) |
| `totalRetired()` | Total retired credits | [README](#smallest-read-only-call-per-client) |
| `retirementCount()` | Number of retirement receipts | [source](src/clients/CarbonTokenClient.ts) |
| `getReceipt(index)` | Read one retirement receipt | [source](src/clients/CarbonTokenClient.ts) |
| `getReceipts(start, limit)` | Page through retirement receipts | [source](src/clients/CarbonTokenClient.ts) |
| `name()` | Token name | [source](src/clients/CarbonTokenClient.ts) |
| `symbol()` | Token symbol | [source](src/clients/CarbonTokenClient.ts) |
| `decimals()` | Token decimals | [source](src/clients/CarbonTokenClient.ts) |
| `mint(adminAddress, to, amount, signTx)` | Mint credits (admin) | [source](src/clients/CarbonTokenClient.ts) |
| `transfer(fromAddress, to, amount, signTx)` | Transfer credits | [source](src/clients/CarbonTokenClient.ts) |
| `retire(retireeAddress, amount, beneficiary, reason, signTx)` | Retire credits; returns `RetirementReceipt` | [source](src/clients/CarbonTokenClient.ts) |
| `updateMeta(adminAddress, meta, signTx)` | Update credit metadata (admin) | [source](src/clients/CarbonTokenClient.ts) |

#### Shared base methods

All six clients extend `BaseContractClient`
([src/clients/base.ts](src/clients/base.ts)) and inherit:

| Method | Purpose | Example |
|---|---|---|
| `getEvents(opts?)` | Fetch and parse contract events | [README](#event-parsing) |
| `formatError(err)` | Turn a thrown error into a readable message | [README](#error-handling) |

#### Validating this index

The index is documentation only — no executable behavior changed. To confirm
it still matches the source:

```bash
# 1. List public methods declared on each client class
grep -nE '^\s+(async )?[a-zA-Z]+\(' sdk/src/clients/*Client.ts

# 2. Confirm the clients and helpers are exported from the package entry point
npm run test:sdk -- src/index.exports.test.ts
```

Environment limits: step 1 is a static text scan (no network, no build
required); step 2 runs the SDK vitest suite locally and needs no RPC access.
No live-network behavior is claimed or verified by this index.

### Smallest read-only call per client

Each row is one representative read. All complete without a wallet.

| Client | Read call | Returns | Method reference |
|---|---|---|---|
| `KycRegistryClient` | `kyc.isApproved(address)` | `Promise<boolean>` | [isApproved](src/clients/KycRegistryClient.ts) |
| `ComplianceEngineClient` | `engine.isBlocklisted(address)` | `Promise<boolean>` | [isBlocklisted](src/clients/ComplianceEngineClient.ts) |
| `RwaTokenClient` | `rwa.balance(address)` | `Promise<bigint>` | [balance](src/clients/RwaTokenClient.ts) |
| `InvoiceTokenClient` | `invoice.isSettled()` | `Promise<boolean>` | [isSettled](src/clients/InvoiceTokenClient.ts) |
| `PropertyTokenClient` | `property.pendingDividend(holder)` | `Promise<bigint>` | [pendingDividend](src/clients/PropertyTokenClient.ts) |
| `CarbonTokenClient` | `carbon.totalRetired()` | `Promise<bigint>` | [totalRetired](src/clients/CarbonTokenClient.ts) |

```ts
import { KycRegistryClient, createServer, NETWORK_PASSPHRASES } from "@veritoken/sdk";

const server = createServer("testnet");
const kyc = new KycRegistryClient(contractId, server, NETWORK_PASSPHRASES.testnet);

await kyc.isApproved(address);                                              // no wallet needed
await kyc.approve(verifierAddress, subjectAddress, 1, 0n, "US", signTx);   // wallet required
```

In most applications you won't construct clients directly — use
`createClients` / `ClientFactory` above instead.

## Working with token amounts (`bigint`)

_Issue #1262 — SDK amount and precision conventions_

This section is the single source of truth for how the SDK represents,
scales, and formats numeric values. It applies to every client in this
package and to any helper that accepts or returns an amount.

### Representation: integers only

All on-chain amounts are **integers in the token's smallest unit** (base
units), typed as JavaScript `bigint`. That covers balances, supplies,
dividends, allowances, transfer/mint/burn amounts, and the `amount` fields in
[src/types.ts](src/types.ts). There is no floating-point or decimal type in
the SDK's public surface.

- **Arithmetic:** use `bigint` operators and `n` literals (`100n`). Mixing
  `bigint` with `number` throws a `TypeError` — that is intentional, it stops
  silent coercion.
- **Never** convert an amount to `number` for storage, comparison, or
  arithmetic. `Number` is exact only up to `Number.MAX_SAFE_INTEGER`
  (`9_007_199_254_740_991`, ~9e15); larger amounts round silently.
- **Decimals are metadata, not a type.** A token's `decimals()` read returns
  the number of decimal places used for *display* (commonly `6` or `7`). It
  does not change the integer representation of any amount.

### Token units and scaling

An amount is always expressed in base units. To convert between a
human-readable decimal string and base units, scale by `10 ** decimals`
using `bigint` arithmetic:

| Human-readable | `decimals()` | Base units (`bigint`) |
|---|---|---|
| `1` token | `6` | `1_000_000n` |
| `1.000000` token | `6` | `1_000_000n` |
| `0.000001` token | `6` | `1n` |
| `1` token | `7` (Stellar stroops) | `10_000_000n` |
| `12.5` tokens | `6` | `12_500_000n` |

```ts
// Synthetic example: 1_000_000n base units at 6 decimals = 1.000000 token.
const decimals = 6;
const baseUnits = 1_000_000n;
const scale = 10n ** BigInt(decimals); // 1_000_000n

// Base units -> human-readable decimal string (no Number involved).
function toDecimalString(amount: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const frac = (amount % scale).toString().padStart(decimals, "0");
  return decimals === 0 ? whole.toString() : `${whole}.${frac}`;
}

toDecimalString(baseUnits, decimals); // "1.000000"
```

Notes on units:

- **Stellar stroops** are the native XLM unit (`1 XLM = 10_000_000 stroops`,
  i.e. 7 decimals). They follow the same rule: keep them as `bigint` base
  units and scale only at the display boundary.
- **Rounding is the caller's decision.** The SDK never rounds, truncates, or
  rescales an amount. If a UI needs to round a decimal string, do it on the
  string (or with an explicit `bigint` remainder) and record the rounding
  rule where the value is shown.
- **Fractional input must be converted before the call.** A method taking
  `amount: bigint` will not accept `"1.5"` or `1.5`; parse the decimal string
  into base units first and reject input with more precision than
  `decimals()` allows rather than truncating it silently.

### Formatting responsibilities

Formatting is a **presentation concern** and lives outside the SDK's contract
clients:

- **SDK clients** return and accept raw `bigint` base units. They do not
  format, localize, or attach currency symbols.
- **Display helpers** (for example the frontend helper
  [`formatTokenAmount`](../frontend/src/lib/numericFormat.ts)) own decimal
  placement, grouping, and locale formatting. They must take the amount as
  `bigint` (or a decimal string) plus the token's `decimals()` — never via
  `Number`.
- **Raw display:** `amount.toString()` gives the unscaled integer, which is
  what you want for logs, receipts, and explorer links.
- **JSON:** `JSON.stringify` throws on `bigint` by default. Export amounts as
  strings with a replacer, and restore them with `BigInt(...)` on import:

```ts
const replacer = (_key: string, value: unknown) =>
  typeof value === "bigint" ? value.toString() : value;

const json = JSON.stringify({ balance: await rwa.balance(address) }, replacer);
// {"balance":"1000000000"}

const restored = BigInt(JSON.parse(json).balance); // 1000000000n
```

Avoid `Number(amount)`, `parseFloat(amount)` and `amount * 1.0` for amounts.
They can round silently.

### Validation record

This section is documentation only — it introduces no executable behavior.
It was checked against the client signatures in
[src/clients/](src/clients/) and the amount fields in
[src/types.ts](src/types.ts), and validated with:

```bash
npm run build:sdk   # type-checks the SDK sources referenced above
```

Link and anchor checks for this README are performed manually (no automated
doc-link script exists in this repository at the time of writing); the
relative links above were verified to resolve from `sdk/README.md`.
=======

## Error handling

Every contract emits numeric `#[contracterror]` codes. `errors.ts` gives you
a lookup table and two ways to turn a thrown error into something readable:

```ts
import { formatContractError, parseContractError } from "@veritoken/sdk";

try {
  await kyc.approve(verifier, subject, 1, 0n, "US", signTx);
} catch (err) {
  // "KYC tier is too low (KycTierInsufficient #5)" instead of "Error(Contract, #5)"
  console.error(formatContractError("kyc", err));
}
```

`parseContractError(contract, rawMessage)` returns the structured
`ContractError` (`{ code, name, message }`) or `null` if the message doesn't
match a known Soroban contract-error pattern. `ContractName` is one of
`"rwa" | "carbon" | "invoice" | "property" | "kyc" | "compliance"` — pass the
same short name a client was constructed with.

For a runnable example covering validation, RPC, wallet, submission, timeout,
and contract-rejection failures, see
[docs/examples/sdk_error_handling_example.ts](../docs/examples/sdk_error_handling_example.ts).
The accompanying guidance is in [docs/troubleshooting.md](../docs/troubleshooting.md).

## Retries and timeouts

Every client read and write goes through `TxPipeline`
([src/pipeline.ts](src/pipeline.ts)). Its behaviour is controlled by
`PipelineOptions`:

| Option | Default | Meaning |
|---|---|---|
| `maxRetries` | `3` | Extra attempts after a transient RPC failure (so up to 4 attempts in total) |
| `initialBackoffMs` | `400` | Delay before the first retry; doubles each retry, capped at 8 s |
| `confirmTimeoutMs` | `60_000` | How long to poll `getTransaction` after a successful submit |
| `pollIntervalMs` | `1_500` | Delay between confirmation polls |
| `timeoutSeconds` | `30` | Transaction validity window set on the transaction (`TransactionBuilder.setTimeout`); unrelated to polling |

The six built-in clients (and `createClients` / `ClientFactory`) always use
these defaults. To change them, construct a `TxPipeline` yourself
(`new TxPipeline(server, networkPassphrase, { confirmTimeoutMs: 120_000 })`)
or pass `PipelineOptions` as the fifth constructor argument of a
`BaseContractClient` subclass.

**What is retried.** A write attempt runs sequence → build → simulate →
assemble → sign → submit → poll. When an attempt fails, the pipeline retries
the **whole attempt** (re-simulating and calling your `signTx` again) only if
the error is not one of the typed errors below and its message matches
`isTransientError` (timeouts, `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`,
`ENOTFOUND`, socket hang-ups, `network`, `429`, `502`, `503`,
`TRY_AGAIN_LATER`). Any other error is thrown immediately. Reads retry only
the `simulateTransaction` call, using the same rules.

| Stage | Failure | Retried? | Surfaced as |
|---|---|---|---|
| Sequence fetch | `getAccount` fails | No | `SequenceError` |
| Simulation | RPC transport error | Yes, if transient | `TransientError` once retries run out |
| Simulation | Contract rejected the call | No | `SimulationError` |
| Signing | `signTx` throws or returns empty | No | `SigningError` |
| **Submission** | `sendTransaction` throws (transport) | Yes, if transient; the cached sequence is refreshed first | `TransientError` once retries run out |
| **Submission** | Network returns `status: "ERROR"` | No | `SubmissionError` |
| **Confirmation** | Still `NOT_FOUND` at the deadline | No | `TimeoutError` (`txHash`, `elapsedMs`) |
| **Confirmation** | Final status other than `SUCCESS` | No | `ConfirmError` (`txHash`, `finalStatus`) |
| **Confirmation** | `getTransaction` throws (transport) | Yes, if transient: the **entire write** is rebuilt, re-signed and resubmitted | `TransientError` once retries run out |

Things the SDK does **not** guarantee:

- **Submission and confirmation are separate steps.** Once `sendTransaction`
  accepts the transaction, the SDK only polls for its result. A
  `TimeoutError` means the SDK stopped waiting, not that the transaction
  failed: it may still have landed.
- **No de-duplication.** A retry after a transport error during submission
  or confirmation sends a *new* signed transaction. If the original actually
  reached the network, a non-idempotent call (for example `issue` or
  `transfer`) can be applied twice. Your `signTx` callback also runs again,
  so wallet users may be prompted more than once.
- **No overall time bound.** Polling checks the deadline before each sleep, so
  confirmation can take up to about `confirmTimeoutMs + pollIntervalMs` plus
  RPC latency. Each retry adds backoff plus a full new attempt, so the total
  duration of a `write` has no fixed upper limit.
- `TimeoutError` is not on the explicit no-retry list. It goes through the same
  message check, so a hash or elapsed time containing `429`, `502` or `503`
  can trigger a retry of the whole write.

**Handling errors.** The pipeline errors all extend `TxError` and carry a
machine-readable `kind` (`"sequence" | "simulation" | "signing" |
"submission" | "confirm" | "timeout" | "transient"`) plus the original
`cause`. When the message contains a Soroban contract error code
(`Error(Contract, #N)`), client methods rethrow it as a plain `Error` with a
readable message prepended (see [Error handling](#error-handling)). Other
errors keep their `TxError` subclass. Example: a confirmation timeout on
`redeem`:

```ts
import { TimeoutError, TransientError, TxError } from "@veritoken/sdk";

try {
  await invoice.redeem(holder, 1_000n, signTx);
} catch (err) {
  if (err instanceof TimeoutError) {
    // Submitted but unconfirmed after ~60 s. Check before resubmitting.
    const status = await server.getTransaction(err.txHash);
    if (status.status === "NOT_FOUND") showPending(err.txHash);
    else if (status.status === "SUCCESS") markRedeemed(err.txHash);
    else showFailed(err.txHash, status.status);
  } else if (err instanceof TransientError) {
    showRetryLater(err.message); // RPC still unreachable after maxRetries
  } else if (err instanceof TxError) {
    showError(err.kind, err.message);
  } else {
    // e.g. "Insufficient token balance (InsufficientBalance #9)"
    showError("contract", invoice.formatError(err));
  }
}
```

Typed error reference: the `TxError` hierarchy in
[src/pipeline.ts](src/pipeline.ts), contract error codes in
[src/errors.ts](src/errors.ts), and the per-contract **Errors** tables in
[../docs/contract-api-reference.md](../docs/contract-api-reference.md).

## Fee, timeout, retry, and polling configuration

_Issue #1265 — Document fee and timeout configuration_

Transaction fee, validity window, retry, and confirmation-polling behaviour
are controlled by `PipelineOptions` (defined in [src/pipeline.ts](src/pipeline.ts))
and the fee default in [src/transaction.ts](src/transaction.ts). The six
built-in clients, `createClients`, and `ClientFactory` all use the defaults
below unless you construct a `TxPipeline` or a client subclass yourself.

| Option | Default | Unit | Where it applies | Guidance |
|---|---|---|---|---|
| `fee` | `"100"` | stroops (string) | Base fee per transaction operation, set on the transaction builder in `src/transaction.ts` | 100 stroops is the Stellar base fee. Raise it only if the network is congested and you accept the higher cost; keep it as a string to avoid precision loss. |
| `timeoutSeconds` | `30` | seconds | Transaction validity window (`TransactionBuilder.setTimeout`) | How long the signed transaction remains valid on the network. Unrelated to confirmation polling. Increase for slow signers; decrease to reduce the window in which a stale transaction can land. |
| `maxRetries` | `3` | count | Extra attempts after a transient RPC failure (up to 4 attempts total) | Applies to transient transport errors only (see the retry table above). Raise for flaky networks; set to `0` to fail fast. |
| `initialBackoffMs` | `400` | milliseconds | Delay before the first retry; doubles each retry, capped at 8 s | Raise to reduce load on a struggling RPC; lower for faster recovery on reliable networks. |
| `confirmTimeoutMs` | `60_000` | milliseconds | How long to poll `getTransaction` after a successful submit | A `TimeoutError` means the SDK stopped waiting, not that the transaction failed. Raise for slow ledgers; lower for snappier failure reporting. |
| `pollIntervalMs` | `1_500` | milliseconds | Delay between confirmation polls | Lower for faster confirmation detection at the cost of more RPC calls; raise to reduce RPC load. |

Synthetic configuration snippet — construct a `TxPipeline` with non-default
values and pass it to a client:

```ts
import { TxPipeline, RwaTokenClient, createServer, NETWORK_PASSPHRASES } from "@veritoken/sdk";

const server = createServer("testnet");
const pipeline = new TxPipeline(server, NETWORK_PASSPHRASES.testnet, {
  fee: "200",              // stroops — raise only under congestion
  timeoutSeconds: 60,      // transaction validity window
  maxRetries: 5,           // extra attempts on transient RPC errors
  initialBackoffMs: 250,   // first retry delay; doubles each retry
  confirmTimeoutMs: 120_000,
  pollIntervalMs: 2_000,
});

const rwa = new RwaTokenClient(contractId, server, NETWORK_PASSPHRASES.testnet, pipeline);
```

Notes and limits:

- **Fee** is a string of stroops. It is not a `bigint` or `number` in the
  options object; keep it as a string.
- **`timeoutSeconds`** sets the transaction's validity window on the network.
  It does not bound how long the SDK polls for confirmation — that is
  `confirmTimeoutMs`.
- **Retries** apply only to transient transport errors (timeouts,
  `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `ENOTFOUND`, socket hang-ups,
  `network`, `429`, `502`, `503`, `TRY_AGAIN_LATER`). Contract rejections,
  signing failures, and `status: "ERROR"` submissions are not retried.
- **Polling** checks the deadline before each sleep, so confirmation can take
  up to about `confirmTimeoutMs + pollIntervalMs` plus RPC latency. There is
  no fixed upper bound on a write's total duration once retries are involved.
- **No de-duplication.** A retry after a transport error during submission or
  confirmation sends a new signed transaction and calls your `signTx` again.
  Non-idempotent calls can be applied twice if the original reached the
  network. See [Retries and timeouts](#retries-and-timeouts) for the full
  stage-by-stage table.

## Event parsing

_Issue #393 — Typed event parsing_

`parseEvents` decodes a batch of `rpc.Api.EventResponse` into `ParsedEvent`s
whose `data` is typed per event name (transfer, mint, burn, approve, freeze,
admin-transfer, KYC/compliance updates, ...). Unknown event names still
decode — `data` is just untyped.

```ts
import { parseEvents, filterByName } from "@veritoken/sdk";

const events = await server.getEvents({ ...opts });
const parsed = parseEvents(events.events);
const transfers = filterByName(parsed, "transfer"); // narrows to KnownParsedEvent<"transfer">
```

Every client also exposes a convenience `getEvents` — see
[src/clients/base.ts](src/clients/base.ts) (`GetContractEventsOptions`).

For a runnable example that filters and interprets KYC, compliance, invoice,
dividend, and retirement events, see
[docs/examples/sdk_typed_events_example.ts](../docs/examples/sdk_typed_events_example.ts).

## Health and analytics

_Issue #400 — SDK health helpers_

Three clients expose a `health()` method that collects operational signals
without a wallet or write access. All reads are simulated and safe to call
from monitoring scripts or dashboards.

```ts
import { createClients } from "@veritoken/sdk";

const { complianceEngine, kycRegistry, rwaToken } = createClients({
  network: "testnet",
  contractIds: {
    complianceEngine: process.env.VITE_COMPLIANCE_ENGINE_ID,
    kycRegistry: process.env.VITE_KYC_REGISTRY_ID,
    rwaToken: process.env.VITE_RWA_TOKEN_ID,
  },
});

const ceHealth = await complianceEngine?.health();
// {
//   reachable: true,
//   latestLedger: 12345,
//   recentEventCount: 7,
//   checkedAt: "2025-01-01T00:00:00.000Z",
//   paused: false,
//   holderCount: 42
// }

const kycHealth = await kycRegistry?.health();
// { ...base, verifierCount: 3 }

const tokenHealth = await rwaToken?.health();
// { ...base, totalSupply: 1000000n }
```

The base `ContractHealth` shape (from `checkHealth` in `health.ts`) is also
exported for use in custom monitoring scripts:

```ts
import { checkHealth } from "@veritoken/sdk";

const health = await checkHealth(server, contractId, { lookbackLedgers: 500 });
if (!health.reachable) console.error("Contract unreachable:", health.error);
```

Signals collected:
- `reachable` — RPC responded without a network error and with a well-formed payload
- `latestLedger` — current ledger sequence
- `recentEventCount` — events emitted in the last `lookbackLedgers` ledgers (default 1000)
- `checkedAt` — ISO timestamp of the check
- `error` — error message if `reachable` is false

Per-contract extensions: `paused` + `holderCount` (compliance), `verifierCount` (KYC), `totalSupply` (RWA token).

A successful HTTP response is not proof of a healthy endpoint. If
`getLatestLedger` returns no valid `sequence`, or `getEvents` returns no
`events` array, the result is `reachable: false` and `error` starts with
`MALFORMED_RPC_RESPONSE_PREFIX` (exported), so you can tell a bad payload apart
from a network failure:

```ts
import { checkHealth, MALFORMED_RPC_RESPONSE_PREFIX } from "@veritoken/sdk";

const h = await checkHealth(server, contractId);
if (h.error?.startsWith(MALFORMED_RPC_RESPONSE_PREFIX)) {
  // the node answered, but with data the SDK could not trust
}
```

A health result is a snapshot taken at `checkedAt`, not a guarantee that a
later transaction will succeed. See
[docs/examples/sdk_health_check_example.ts](../docs/examples/sdk_health_check_example.ts)
for a runnable read-only example that turns results into status labels, and
the frontend status page ([frontend/src/pages/StatusPage.tsx](../frontend/src/pages/StatusPage.tsx),
served at `/status`) for a broader dashboard.

## Auth helpers

_Issue #397 — Local pre-flight role checks_

Admin- and verifier-gated writes (`KycRegistryClient.approve`, `addVerifier`,
...) already run a local pre-check against the on-chain roster before
building a transaction, so a wrong-caller mistake fails immediately with a
clear `AuthError` instead of a slow simulate-then-fail round trip. On-chain
`require_auth()` enforcement is unchanged either way — this only saves a
round trip. See [src/auth.ts](src/auth.ts) if you're wiring up a similar
pattern for a new gated method.

## Running the SDK tests

The SDK test suite (`vitest run`) can be invoked two ways — both run the
same tests, so pick the one matching your working directory:

```bash
# From the repository root (npm workspace selector)
npm run test:sdk

# From inside the sdk/ directory (package-local command)
npm test
```

`npm run test:sdk` is the root-level convenience script in the repo-root
`package.json` — it runs `npm --workspace sdk run test`, mirroring the
existing `build:sdk` script. Run it from the repository root.
`npm test` is the package-local command, run from `sdk/`.

Type-check the SDK without emitting output:

```bash
# From the repository root
npm run --workspace sdk typecheck

# From inside the sdk/ directory
npm run typecheck
```

Validation evidence for documentation-only changes: run `npm run test:sdk`
and `npm run --workspace sdk typecheck` from the repository root. Both are
offline checks — they exercise the mock RPC fixtures and do not contact
testnet, mainnet, futurenet, or a standalone node. Any behaviour that depends
on a live network (real contract IDs, funded accounts, submitted
transactions) is **not** verified by these commands and must be exercised
separately against the target network.

## Testing your integration

[src/testing/mockRpc.ts](src/testing/mockRpc.ts) is a reusable mock
`rpc.Server` — `simulateTransaction` / `sendTransaction` / `getTransaction` /
`getAccount` / `getEvents` — so you can exercise a client's happy paths,
contract failures, and confirmation timeouts without a live network:

```ts
import { mockServer, simSuccess, simFailure } from "@veritoken/sdk/dist/testing/mockRpc.js";
// (imported directly from source — see the note below)

const server = mockServer({ simulateByMethod: { balance: simSuccess(encodeI128(100n)) } });
const client = new RwaTokenClient(contractId, server, passphrase);
expect(await client.balance(address)).toBe(100n);
```

`mockRpc.ts` is **not** re-exported from the package's main entry point — it
imports `vi` from vitest (a devDependency), and the main entry point is the
production runtime surface. Import it via a relative/subpath path from your
own test suite instead. See any `src/clients/*.test.ts` for the established
pattern (happy path, simulation error, malformed payload, network
rejection).

## SDK fixture refresh checklist

When a contract's public API, error codes, or event shapes change, the SDK's
mock fixtures and test expectations can drift out of date. Follow the
checklist in
[docs/sdk-fixture-refresh-checklist.md](../docs/sdk-fixture-refresh-checklist.md)
to review mock contract responses, contract addresses, and ledger/event
fixtures before merging contract changes. It covers which files to inspect
(`src/testing/mockRpc.ts`, `src/clients/*.test.ts`, `src/errors.ts`,
`src/factory.ts`), how to keep synthetic addresses and ledgers consistent,
and the validation commands to run afterwards.

## SDK walkthroughs

End-to-end, copy-pasteable walkthroughs for the most common SDK workflows.
Each uses synthetic addresses and placeholder contract IDs — never real keys
or personal data — and notes which steps require a wallet (`signTx`) versus
which are read-only.

- **KYC** — approval, status check, tier lookup, expiry check, and
  revocation: [docs/sdk-kyc-walkthrough.md](../docs/sdk-kyc-walkthrough.md)
- **Invoice** — create, issue, settle, redeem, and invoice read operations:
  [docs/sdk-invoice-walkthrough.md](../docs/sdk-invoice-walkthrough.md)
- **Carbon credit** — issue, retirement, receipt lookup, and supply read
  operations: [docs/sdk-carbon-credit-walkthrough.md](../docs/sdk-carbon-credit-walkthrough.md)

## Versioning and breaking changes

_Issue #399 — SemVer strategy_

`@veritoken/sdk` follows [Semantic Versioning 2.0.0](https://semver.org). The
full policy — what counts as a breaking change, how breaking changes are
communicated, and migration guides — is in [VERSIONING.md](VERSIONING.md).

In short:
- `PATCH` — bug fixes, no API change
- `MINOR` — new exports or methods, backward-compatible
- `MAJOR` — removed/renamed exports, changed signatures, dropped peer versions

Breaking changes are announced in `CHANGELOG.md` under a `### Breaking Changes`
section and documented with a migration note in `VERSIONING.md`.

## Adding a new contract client

_Issue #392 — Contract-specific client generators_

Every client (`KycRegistryClient`, `RwaTokenClient`, ...) follows the same
convention: extend `BaseContractClient`, take
`(contractId, server, networkPassphrase)` in the constructor, and call
`this.read()` / `this.write()` for every contract method — never
`buildContractTx` / `simulateRead` / `submitContractTx` directly (those stay
internal to `base.ts` so error enrichment and the tx pipeline are applied
consistently).

Scaffold a new client instead of copy-pasting an existing one:

```bash
npm run generate:client -- --name Escrow
# or: node scripts/generate-client.mjs --name Escrow
```

> **Generated output — don't hand-edit it.** `scripts/generate-client.mjs`
> (run via the `generate:client` script in `sdk/package.json`) generates
> `src/clients/<Name>Client.ts` and `src/clients/<Name>Client.test.ts`. If you
> need to change either file's scaffolded structure, update the generator and
> re-run `npm run generate:client -- --name <PascalCaseName>` rather than
> editing the generated files by hand. Before opening a PR, review the
> generated changes in your diff (`git diff`) to confirm they're what you
> intended.

This creates `src/clients/EscrowClient.ts` and `src/clients/EscrowClient.test.ts`
following the shared convention, and prints the remaining steps:

1. Add `"escrow"` to `ContractName` in [src/errors.ts](src/errors.ts) and give
   it an `ERROR_MAPS` entry (copy the shape of an existing contract's error
   list). The generated client's `super(...)` call intentionally doesn't
   type-check until this is done — that's the reminder.
2. Fill in the Read/Write API methods to match the contract's public
   functions, following the pattern of the other `*Client.ts` files.
3. Register the client in [src/factory.ts](src/factory.ts): add it to
   `ClientMap` and `CTORS`.
4. Export it from [src/index.ts](src/index.ts).
5. Replace the placeholder test with real coverage using
   [src/testing/mockRpc.ts](src/testing/mockRpc.ts) — see
   `PropertyTokenClient.test.ts` for the established pattern (read decode,
   write happy path, contract-error enrichment, malformed payload, network
   rejection).

The generator only scaffolds the two new files — it deliberately doesn't
edit `errors.ts` / `factory.ts` / `index.ts` for you. Those are small,
deliberate edits (a new error table, a new map entry, a new export) that are
easy to get wrong via text-insertion and easy to get right by hand with the
checklist above.

Run `npm run --workspace sdk generate:client -- --help` for the full CLI
reference (`--name`, `--key`, `--force`).
