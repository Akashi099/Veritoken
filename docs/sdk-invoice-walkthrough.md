# Invoice SDK Walkthrough

This guide walks through the full invoice lifecycle using `InvoiceTokenClient` from the Veritoken SDK: **create**, **issue**, **settle**, **redeem**, and **invoice read** operations.

All examples use synthetic invoice metadata and amounts. Never commit real customer data, private keys, seed phrases, or production addresses to examples or test fixtures.

## Prerequisites

- Node.js and npm installed.
- Repository dependencies installed (`npm install` at the repo root).
- A configured RPC endpoint and a funded signer for the target network (use a local/dev network for walkthroughs).
- The SDK built or importable from `sdk/src`.

> Network-dependent steps (issuing, settling, redeeming) are **not** verified by the unit test command below. Only run them against a network you control, and record the environment you used when reporting results.

## Source of Truth

Method names, parameter order, and return shapes in this guide mirror:

- `sdk/src/clients/InvoiceTokenClient.ts`
- `sdk/src/clients/InvoiceTokenClient.test.ts`

If this guide and the source disagree, treat the source as authoritative and update this document.

## Lifecycle Overview

```
createInvoice / updateMeta  ->  issue  ->  settle  ->  redeem
        (draft)                 (issued)  (settled)  (redeemed)
```

Read operations (`getMeta`, `balance`, `totalSupply`, `isSettled`, `allowance`) can be called at any point to inspect state.

## 1. Create an Invoice

Create a draft invoice with synthetic metadata, then optionally update its metadata before issuing.

```ts
import { InvoiceTokenClient } from "../sdk/src/clients/InvoiceTokenClient";

const client = new InvoiceTokenClient(/* signer or provider config */);

// Synthetic metadata — replace with your own test values only.
const metadata = {
  invoiceNumber: "INV-0001",
  issuer: "Example Supplier Co.",
  payer: "Example Buyer Co.",
  amount: "1000",          // synthetic amount, in the token's base unit
  currency: "USD",
  dueDate: "2030-01-01",
};

const invoiceId = await client.createInvoice(metadata);

// Update metadata while the invoice is still a draft.
await client.updateMeta(invoiceId, {
  ...metadata,
  notes: "Synthetic walkthrough invoice",
});
```

**Cautions**

- `createInvoice` and `updateMeta` are only valid while the invoice is in the draft state. Calling `updateMeta` after `issue` should be treated as an error condition.
- Keep `amount` and `currency` consistent with the token's configured decimals/units.

## 2. Issue the Invoice

Issuing moves the invoice from draft to issued, making it available for settlement.

```ts
await client.issue(invoiceId);
```

**Cautions**

- Confirm the signer has the required role/permission to issue.
- Issuing is a state transition; verify with `isSettled` and `getMeta` afterward.

## 3. Settle the Invoice

Settlement records payment against the issued invoice.

```ts
await client.settle(invoiceId);
```

**Cautions**

- Settlement is a financial workflow step. Verify amounts and counterparties against synthetic test data before running on any shared network.
- After settling, `isSettled(invoiceId)` should return `true`.

## 4. Redeem the Invoice

Redeeming finalizes the invoice after settlement.

```ts
await client.redeem(invoiceId);
```

**Cautions**

- Redeem only after a successful `settle`. Check `isSettled` first if your flow is not strictly sequential.
- Redemption is terminal; do not attempt further state transitions afterward.

## 5. Invoice Read Operations

Use these read methods to inspect state at any stage:

```ts
// Metadata for an invoice
const meta = await client.getMeta(invoiceId);

// Token balance for an address
const bal = await client.balance(address);

// Total supply of invoice tokens
const supply = await client.totalSupply();

// Whether an invoice has been settled
const settled = await client.isSettled(invoiceId);

// Allowance for an owner/spender pair
const allowed = await client.allowance(owner, spender);
```

**Cautions**

- Read methods are safe to call repeatedly and do not change state.
- `balance` and `allowance` take address arguments; use synthetic or well-known test addresses in examples.

## State Transitions Summary

| Operation        | From     | To       | Notes                                  |
|------------------|----------|----------|----------------------------------------|
| `createInvoice`  | —        | draft    | Creates invoice with metadata          |
| `updateMeta`     | draft    | draft    | Metadata edits only while draft        |
| `issue`          | draft    | issued   | Requires issue permission              |
| `settle`         | issued   | settled  | Financial step; verify amounts         |
| `redeem`         | settled  | redeemed | Terminal state                         |

## Validation

Run the focused invoice client tests to validate the client surface referenced in this guide:

```bash
npx vitest run sdk/src/clients/InvoiceTokenClient.test.ts
```

Record the exact command and environment (Node version, network, commit SHA) when reporting validation evidence. Unit tests do **not** exercise live network issue/settle/redeem flows; note that limitation explicitly in any review or PR summary.

## Assumptions and Review Notes

- Method names and parameter order were taken from `sdk/src/clients/InvoiceTokenClient.ts`; confirm against the current source before relying on this guide.
- Amounts and metadata are synthetic placeholders; substitute only test values.
- Domain-sensitive wording (financial/compliance) should be confirmed by a subject-matter reviewer before publishing.