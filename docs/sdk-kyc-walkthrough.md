# KYC SDK Walkthrough

This guide walks through the full lifecycle of a KYC record using `KycRegistryClient` from the Veritoken SDK: approval, status check, tier lookup, expiry check, and revocation.

All examples use **synthetic addresses and IDs**. Never commit real identities, private keys, seed phrases, or production KYC data.

## Prerequisites

- Node.js 18+ and the repository dependencies installed (`npm install`).
- A configured SDK client connected to a supported network (see the SDK README for network configuration).
- A signer/verifier account that is authorized to approve or revoke records on the target `KycRegistry` contract.

### Network and signing assumptions

- The examples below assume the client is constructed with a connected signer for write operations (`approve`, `revoke`, `reject`) and a read-only provider is sufficient for view calls (`isApproved`, `getRecord`, `getTier`).
- `signTx` is used to submit the transaction produced by the client. The exact signing flow depends on your signer configuration; the snippets show the call shape only.
- Addresses in this guide are placeholders (`0x...`). Replace them with values valid for your network.
- Timestamps are Unix seconds. Choose an expiry in the future for active records.

## 1. Approval

Approve a subject for a given tier, expiry, and jurisdiction. The client method signature is:

```ts
approve(
  verifier: string,
  subject: string,
  tier: number,
  expiry: number,
  jurisdiction: string,
  signTx: (tx: unknown) => Promise<unknown>,
)
```

Example:

```ts
import { KycRegistryClient } from '@veritoken/sdk';

const client = new KycRegistryClient(/* provider or signer config */);

const verifier = '0x00000000000000000000000000000000000000A1';
const subject = '0x00000000000000000000000000000000000000B2';
const tier = 2;
const expiry = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365; // +1 year
const jurisdiction = 'US';

await client.approve(verifier, subject, tier, expiry, jurisdiction, signTx);
```

Notes:

- `verifier` must be an authorized verifier on the registry.
- `tier` is the numeric KYC tier assigned to the subject.
- `expiry` is a Unix timestamp in seconds.
- `jurisdiction` is a short jurisdiction code (for example `US`).
- `signTx` submits the prepared transaction using your configured signer.

## 2. Status check

Check whether a subject is currently approved:

```ts
const approved = await client.isApproved(subject);
console.log('approved:', approved);
```

Fetch the full record for inspection:

```ts
const record = await client.getRecord(subject);
console.log(record);
```

`getRecord` returns the stored record fields, including tier, expiry, jurisdiction, and status. Use it when you need more than a boolean.

## 3. Tier lookup

Look up the tier assigned to a subject:

```ts
const tier = await client.getTier(subject);
console.log('tier:', tier);
```

## 4. Expiry check

Expiry is stored on the record. Read it via `getRecord` and compare against the current time:

```ts
const record = await client.getRecord(subject);
const now = Math.floor(Date.now() / 1000);
const isExpired = record.expiry <= now;
console.log('expiry:', record.expiry, 'expired:', isExpired);
```

Notes:

- Treat a record as expired when `expiry <= now`.
- An expired record should not be treated as an active approval even if `isApproved` returns true for the stored status; always check expiry alongside status in your application logic.

## 5. Revocation

Revoke an existing approval:

```ts
await client.revoke(subject, signTx);
```

Reject a pending or invalid submission (as exposed by the client):

```ts
await client.reject(subject, signTx);
```

Notes:

- `revoke` and `reject` are write operations and require a connected signer.
- After revocation, `isApproved(subject)` should return `false`.

## Validation

Run the focused KYC client tests:

```bash
npx vitest run sdk/src/clients/KycRegistryClient.test.ts
```

Record the exact command and any environment limits (for example, tests that require a live network) in your pull request.

## Assumptions and review notes

- Method names and parameter order above follow `sdk/src/clients/KycRegistryClient.ts`. If the client changes, update this guide in the same change.
- Network-dependent behavior is not verified by this document; only the local test command above is exercised.
- Compliance-sensitive wording (tiers, jurisdictions, expiry semantics) should be confirmed by a subject-matter reviewer before publishing.