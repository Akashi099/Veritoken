# Carbon Credit SDK Walkthrough

This guide walks through the `CarbonTokenClient` lifecycle for carbon credit tokens: issuing (minting) credits, retiring credits, looking up retirement receipts, and reading supply and balance data. It is intended for contributors and integrators who want a reproducible, end-to-end example using the SDK.

> **Compliance note:** Carbon credit issuance and retirement are domain-sensitive workflows. The examples below use synthetic project and receipt data only. They are not legal, tax, or regulatory advice. Before operating against a live network, confirm that your project registration, retirement claims, and beneficiary disclosures satisfy the requirements of the relevant registry, verifier, and jurisdiction. See [carbon-credit-token.md](./carbon-credit-token.md) and [carbon-credit-retirement-receipt-requirements.md](./carbon-credit-retirement-receipt-requirements.md) for the underlying contract and receipt requirements.

## Prerequisites

- Node.js and npm installed (see the repository `package.json` for supported versions).
- Dependencies installed from the repository root:

  ```bash
  npm install
  ```

- A configured Stellar network and contract IDs for the carbon credit token and retirement receipt contracts. Configuration is read from the SDK's existing environment/config setup; do not commit secrets, private keys, or seed phrases. Use a funded testnet account or a local network for walkthroughs.

The examples below assume a `CarbonTokenClient` instance has already been constructed using the SDK's standard configuration. Replace placeholder values (project IDs, amounts, addresses) with your own synthetic or test values.

## 1. Issue (Mint) Credits

Issuing credits mints a quantity of a registered carbon credit project to a recipient address. The project must already be registered and the caller must hold the required role/permission for issuance.

```ts
import { CarbonTokenClient } from "../sdk/src/clients/CarbonTokenClient";

// Synthetic example values — replace with your own test data.
const projectId = "SYNTH-PROJECT-001";
const recipient = "G...SYNTHETIC_RECIPIENT_ADDRESS";
const amount = 1000n; // smallest unit as defined by the token contract

const issueResult = await client.issue({
  projectId,
  recipient,
  amount,
});
```

Notes:

- `amount` uses the token's smallest unit. Confirm the decimals/unit convention in [carbon-credit-token.md](./carbon-credit-token.md) before converting from tonnes.
- Issuance is a state-changing operation. In production, it should be performed only by an authorized issuer account and after the project has passed the required verification steps.

## 2. Retire Credits

Retirement permanently removes credits from circulation and records a retirement receipt. The `retire` call takes the retiree, amount, beneficiary, reason, and a transaction-signing callback (`signTx`).

```ts
const retireResult = await client.retire({
  retiree: "G...SYNTHETIC_RETIREE_ADDRESS",
  amount: 250n,
  beneficiary: "Synthetic Beneficiary Ltd.",
  reason: "Voluntary offset — synthetic example",
  signTx: async (tx) => {
    // Sign the transaction using your configured signer.
    // Never hard-code or log private keys or seed phrases.
    return signer.signTransaction(tx);
  },
});
```

Notes:

- `retiree` is the account on whose behalf the retirement is recorded; `beneficiary` is the party credited with the retirement claim. Keep these distinct and accurate — see the receipt requirements document for how beneficiary data is stored and disclosed.
- `reason` should be a short, factual description. Avoid including personal data or sensitive business information.
- `signTx` is supplied by the caller so the SDK does not manage key material. Implement it with your own signer (hardware wallet, custodial service, or test keypair for local runs).
- Retirement is irreversible. Double-check `amount`, `retiree`, and `beneficiary` before signing.

## 3. Look Up Retirement Receipts

After retirement, receipts can be retrieved individually or in bulk, and the total retirement count can be read.

```ts
// Fetch a single receipt by its ID (returned by retire or known ahead of time).
const receipt = await client.getReceipt(receiptId);

// Fetch multiple receipts, e.g. for a retiree or project.
const receipts = await client.getReceipts({
  retiree: "G...SYNTHETIC_RETIREE_ADDRESS",
});

// Total number of retirements recorded.
const count = await client.retirementCount();
```

Notes:

- Receipt IDs and query parameters follow the contract's receipt schema. See [carbon-credit-retirement-receipt-requirements.md](./carbon-credit-retirement-receipt-requirements.md) for field definitions and required disclosures.
- `getReceipts` returns a collection; handle empty results and pagination/limits according to the client's documented behavior.
- Receipt data may include beneficiary information. Treat it as potentially public on-chain data and avoid embedding personal data in synthetic examples or test fixtures.

## 4. Read Supply and Balance

Supply and balance reads are view-only and do not require signing.

```ts
// Total credits issued (minted) for the token.
const totalSupply = await client.totalSupply();

// Total credits retired across the token.
const totalRetired = await client.totalRetired();

// Balance held by a specific address.
const balance = await client.balance("G...SYNTHETIC_HOLDER_ADDRESS");
```

Notes:

- `totalSupply` and `totalRetired` are token-wide aggregates; `balance` is per-address.
- These reads are safe to call without a signer and are useful for reconciliation and monitoring.
- Values are returned in the token's smallest unit; apply the documented decimals before displaying tonnes.

## End-to-End Sequence

A typical lifecycle in one flow:

1. `issue` — mint credits to a recipient.
2. `balance` — confirm the recipient's balance increased.
3. `retire` — retire a portion with retiree, beneficiary, reason, and `signTx`.
4. `getReceipt` / `getReceipts` — retrieve the resulting receipt(s).
5. `retirementCount` — confirm the retirement count incremented.
6. `totalSupply` / `totalRetired` — reconcile token-wide supply and retired totals.

## Validation

Run the focused carbon client tests to verify the client behavior described above:

```bash
npx vitest run sdk/src/clients/CarbonTokenClient.test.ts
```

Record the exact command and any environment limits (for example, tests that require a local network or mocked RPC) in your pull request or issue summary. Do not mark network-dependent behavior as verified unless it was actually exercised.

## Assumptions and Environment Limits

- Examples assume a constructed `CarbonTokenClient` and a configured signer; construction and network configuration are covered by the SDK's existing setup and are not repeated here.
- All addresses, project IDs, amounts, and beneficiary names are synthetic placeholders.
- On-chain behavior (finality, fees, contract state) depends on the target network; local or mocked runs may not reflect mainnet conditions.
- Method names and parameter order follow `sdk/src/clients/CarbonTokenClient.ts`. If the client interface changes, update this walkthrough alongside the source.

## Related Documents

- [carbon-credit-token.md](./carbon-credit-token.md) — token model, units, and issuance/retirement semantics.
- [carbon-credit-retirement-receipt-requirements.md](./carbon-credit-retirement-receipt-requirements.md) — receipt fields and disclosure requirements.
- `sdk/src/clients/CarbonTokenClient.ts` — source of truth for method names and parameter order.
- `sdk/src/clients/CarbonTokenClient.test.ts` — focused tests for the client.