# Language-Specific Integration Examples

These examples show how to interact with Veritoken contracts from languages
outside the primary Rust/TypeScript stack. Each example covers the same three
workflows so you can compare them side-by-side:

1. **Read contract metadata** — fetch compliance rules and token metadata
   without signing a transaction.
2. **Check KYC state** — query whether an address is approved and at what tier.
3. **Submit a transfer** — build, sign, and submit a token transfer transaction.

## How the examples map to the TypeScript SDK

The TypeScript SDK in `sdk/src/clients/` wraps these same operations. The table
below shows the direct correspondence:

| Workflow | TypeScript SDK call | Raw contract function |
|---|---|---|
| Read compliance rules | `ComplianceEngineClient.getRules()` | `compliance-engine::get_rules` |
| Read invoice metadata | `InvoiceTokenClient.getMeta()` | `invoice-token::get_meta` |
| Check KYC approved | `KycRegistryClient.isApproved(addr)` | `kyc-registry::is_approved` |
| Get KYC record | `KycRegistryClient.getRecord(addr)` | `kyc-registry::get_record` |
| Transfer tokens | `RwaTokenClient.buildTransferXdr(...)` | `rwa-token::transfer` |

The TypeScript SDK uses simulation for reads and returns operation XDR for
writes; the examples below follow the same pattern in each language.

## Available examples

| File | Language | Runtime |
|---|---|---|
| [`carbon_receipt.py`](carbon_receipt.py) | Python 3.10+ | `python docs/examples/carbon_receipt.py 0` (repository root) |
| [`python_example.py`](python_example.py) | Python 3.10+ | `python python_example.py` |
| [`javascript_example.js`](javascript_example.js) | JavaScript (Node.js) | `node javascript_example.js` |
| [`kyc_read_example.mjs`](kyc_read_example.mjs) | JavaScript (Node.js, `@veritoken/sdk`) | `node docs/examples/kyc_read_example.mjs` (repository root) |
| [`sdk_client_factory_example.ts`](sdk_client_factory_example.ts) | TypeScript (`@veritoken/sdk`) | `npx tsx docs/examples/sdk_client_factory_example.ts` |
| [`sdk_health_check_example.ts`](sdk_health_check_example.ts) | TypeScript (`@veritoken/sdk`) | `npx tsx docs/examples/sdk_health_check_example.ts` |
| [`sdk_address_validation_example.ts`](sdk_address_validation_example.ts) | TypeScript (`@veritoken/sdk`) | `npx tsx docs/examples/sdk_address_validation_example.ts` |
| [`sdk_compliance_walkthrough.ts`](sdk_compliance_walkthrough.ts) | TypeScript (`@veritoken/sdk`) | `npx tsx docs/examples/sdk_compliance_walkthrough.ts` |
| [`sdk_property_dividend_walkthrough.ts`](sdk_property_dividend_walkthrough.ts) | TypeScript (`@veritoken/sdk`) | `npx tsx docs/examples/sdk_property_dividend_walkthrough.ts` |

## SDK walkthroughs

Step-by-step SDK walkthroughs cover the full lifecycle of each product area,
using the TypeScript SDK and synthetic values:

| Walkthrough | Covers |
|---|---|
| [KYC SDK walkthrough](kyc_sdk_walkthrough.md) | Approval, status check, tier lookup, expiry check, and revocation |
| [Invoice SDK walkthrough](invoice_sdk_walkthrough.md) | Create, issue, settle, redeem, and invoice read operations |
| [Carbon credit SDK walkthrough](carbon_credit_sdk_walkthrough.md) | Issue, retirement, receipt lookup, and supply read operations |

When contracts change, the mock contract responses, addresses, and ledgers used
by SDK tests must be reviewed and refreshed. Follow the
[SDK fixture refresh checklist](../sdk-fixture-refresh-checklist.md) before
merging contract changes that affect SDK tests.

The TypeScript example additionally shows the SDK's client factory and
dependency-injection pattern (`createClients` / `ClientFactory`) — composing
several contract clients from one config object, and swapping in a mock
client for tests without touching a real or simulated RPC endpoint.

## SDK address validation example

[`sdk_address_validation_example.ts`](sdk_address_validation_example.ts)
demonstrates the SDK's address validation helpers before any transaction is
constructed. It runs entirely offline (no RPC endpoint, wallet secret, or
funded account) and prints a pass/fail line for each synthetic case:

- **Valid** — a well-formed Stellar public key (`G...`) and contract ID (`C...`).
- **Malformed** — wrong length, invalid checksum, or non-base32 characters.
- **Unsupported** — valid Stellar addresses that are not accepted for the
  target role (for example, a secret seed `S...` or a muxed `M...` address
  where a plain `G...` account is required).

Run from the repository root:

```bash
npm install
npm run build:sdk
npx tsx docs/examples/sdk_address_validation_example.ts
```

The example exits `0` when every case produces the expected result and `1`
otherwise. All addresses in the example are synthetic test vectors; never
paste real keys or seed phrases into examples or issues.

## SDK compliance walkthrough

[`sdk_compliance_walkthrough.ts`](sdk_compliance_walkthrough.ts) walks through
the compliance surface in order: reading pause state, reading and updating the
blocklist, reading transfer rules, and calling the `can_transfer` check before
building a transfer. Reads use simulation; writes return operation XDR and are
only submitted when you explicitly opt in.

```bash
export VITE_COMPLIANCE_ENGINE_ID=C...   # placeholder: your compliance-engine contract ID
export VITE_RWA_TOKEN_ID=C...           # placeholder: your rwa-token contract ID
export STELLAR_NETWORK=testnet          # optional; testnet is the default
npx tsx docs/examples/sdk_compliance_walkthrough.ts
```

By default the walkthrough runs in read-only mode and prints the current pause
state, blocklist entries, transfer rules, and the `can_transfer` result for a
synthetic sender/receiver pair. Set `VERITOKEN_EXAMPLE_SUBMIT=1` to build and
submit the write operations (requires a funded signer configured through the
SDK's standard signer environment variables). A `can_transfer: false` result
is a normal answer from the contract, not an error; it means the transfer
would be rejected under the current rules.

## SDK property dividend walkthrough

[`sdk_property_dividend_walkthrough.ts`](sdk_property_dividend_walkthrough.ts)
walks through the property dividend lifecycle: querying holders, distributing
a dividend, claiming a payout, and reconciling claimed versus distributed
amounts. Amounts follow the SDK's integer base-unit conventions — see
[SDK amount and precision conventions](../../sdk/README.md#amount-and-precision-conventions)
before adapting the example to real values.

```bash
export VITE_RWA_TOKEN_ID=C...           # placeholder: your rwa-token contract ID
export STELLAR_NETWORK=testnet          # optional; testnet is the default
npx tsx docs/examples/sdk_property_dividend_walkthrough.ts
```

The walkthrough defaults to read-only queries (holder list and reconciliation
totals). Set `VERITOKEN_EXAMPLE_SUBMIT=1` to build and submit the distribution
and claim operations. Reconciliation output is informational and does not
replace on-chain records or external accounting review.

## Validation commands

Each SDK example is type-checked and linted as part of the repository checks.
The narrowest commands used to validate the examples in this directory are:

```bash
# Type-check the SDK examples (from the repository root)
npx tsc --noEmit -p sdk/tsconfig.json

# Lint the examples directory
npx eslint docs/examples

# Run the offline address validation example (no network required)
npx tsx docs/examples/sdk_address_validation_example.ts
```

The compliance and property dividend walkthroughs require a reachable Soroban
RPC endpoint and deployed contract IDs; they were validated in read-only mode
against testnet. Network-dependent write paths (`VERITOKEN_EXAMPLE_SUBMIT=1`)
were not exercised as part of documentation validation and should be verified
against your own deployment.

## Minimal KYC status read (JavaScript)

[`kyc_read_example.mjs`](kyc_read_example.mjs) is the shortest path to a
KYC check: one read-only `KycRegistryClient.isApproved(addr)` call through the
SDK's `createClients` factory. It needs no wallet secret, signing, funded
account, or transaction submission, so it is a safe first step before you
build a full approval or transfer workflow. From the repository root:

```bash
npm install          # links the sdk workspace as @veritoken/sdk
npm run build:sdk    # the example imports the built sdk/dist

export VITE_KYC_REGISTRY_ID=C...    # placeholder: your kyc-registry contract ID
export KYC_SUBJECT_ADDRESS=G...     # placeholder: the address to check
export STELLAR_NETWORK=testnet      # optional; testnet is the default
node docs/examples/kyc_read_example.mjs
```

The network is resolved by the SDK's `resolveNetworkConfig`, so the usual
`VERITOKEN_NETWORK` / `STELLAR_NETWORK` and `VERITOKEN_RPC_URL` /
`SOROBAN_RPC_URL` variables apply (see the
[SDK network configuration](../../sdk/README.md#network-configuration)).

Expected output for an approved subject:

```
Network:  testnet (https://soroban-testnet.stellar.org)
Registry: C...
Subject:  G...
is_approved: true — the subject has a current, unexpired approval.
```

**A `false` result is not an error.** `is_approved: false` means the RPC call
succeeded and the registry answered: the subject was never approved, was
rejected or revoked, or its approval has expired. The script exits `0`. If the
RPC endpoint is unreachable, the contract ID is wrong, or simulation fails,
the script prints `KYC status could not be read …` and exits `1`. Treat that
as "status unknown", never as "not approved".

## Mainnet read-only setup (TypeScript)

[`mainnet_readonly_example.ts`](mainnet_readonly_example.ts) queries public
contract state on Stellar mainnet without signing anything. It needs no wallet
secret, seed phrase, funded source account, or transaction submission — only
contract IDs and a read-only RPC endpoint — so it is safe to run against
mainnet for inspection and smoke checks. From the repository root:

```bash
npm install          # links the sdk workspace as @veritoken/sdk
npm run build:sdk    # the example imports the built sdk/dist

export STELLAR_NETWORK=mainnet
export VERITOKEN_RPC_URL=https://soroban-rpc.mainnet.stellar.gateway.fm  # placeholder: your mainnet RPC endpoint
export VITE_KYC_REGISTRY_ID=C...      # placeholder: your kyc-registry contract ID
export VITE_COMPLIANCE_ENGINE_ID=C... # placeholder: your compliance-engine contract ID
export KYC_SUBJECT_ADDRESS=G...       # placeholder: the address to check
npx tsx docs/examples/mainnet_readonly_example.ts
```

The example resolves the network through the SDK's `resolveNetworkConfig`, so
the usual `VERITOKEN_NETWORK` / `STELLAR_NETWORK` and `VERITOKEN_RPC_URL` /
`SOROBAN_RPC_URL` variables apply. See the
[SDK network configuration](../../sdk/README.md#network-configuration) for
mainnet RPC details and defaults.

Network limitations: mainnet reads depend on a reachable public RPC endpoint
and on the contract IDs being deployed on mainnet. The example only simulates
read calls; it does not verify that a contract is audited, that an address is
eligible for any workflow, or that on-chain state is current beyond the RPC
response. If the RPC endpoint is unreachable or simulation fails, the script
exits non-zero and reports the error rather than returning a default value.

## Carbon retirement receipt lookup

Install the same Python dependency as the other Python example: `stellar-sdk>=10.0.0`.
The focused [carbon receipt example](carbon_receipt.py) needs only a deployed
carbon contract ID; no wallet secret, signing, funded source account, or transaction
submission is required. From the repository root:

```bash
export VITE_CARBON_TOKEN_ID=C...  # replace with your deployed contract ID
export STELLAR_NETWORK=testnet
python docs/examples/carbon_receipt.py 0
```

Optionally set `STELLAR_RPC_URL` for your RPC endpoint. The index is zero-based.
The example simulates `get_receipts(index, 1)` and decodes its XDR response. An
empty vector is represented as Python `None` and printed as
`No retirement receipt found at index 0 (empty page).` RPC and contract errors
remain errors rather than being reported as missing receipts. Amounts are whole
tonnes of CO2e, with no fractional-token scaling. On-chain receipts are audit
data, not a substitute for external project, registry, or retirement verification.
See [carbon receipt semantics](../carbon-credit-token.md#receipt-lookup-and-verification).

## Prerequisites

Both examples require deployed contract IDs. Run `bash scripts/deploy.sh` first
and copy the IDs from `frontend/.env` into the environment variables at the top
of each file.

## Contract addresses

All examples read contract IDs from environment variables:

```
VITE_KYC_REGISTRY_ID      — kyc-registry contract ID
VITE_COMPLIANCE_ENGINE_ID — compliance-engine contract ID
VITE_INVOICE_TOKEN_ID     — invoice-token contract ID
VITE_RWA_TOKEN_ID         — rwa-token contract ID
```

Export them in your shell before running:

```bash
export VITE_KYC_REGISTRY_ID=C...
export VITE_COMPLIANCE_ENGINE_ID=C...
export VITE_INVOICE_TOKEN_ID=C...
export VITE_RWA_TOKEN_ID=C...
```

Or copy `frontend/.env` values and `source` the file after prefixing with
`export`.

---

Looking for community-built integrations or more advanced usage patterns?
See [docs/community-showcase.md](../community-showcase.md).
