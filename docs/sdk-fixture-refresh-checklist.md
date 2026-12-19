# SDK Fixture Refresh Checklist

This checklist describes **when** and **how** to refresh SDK test fixtures after contract changes. It covers mock RPC responses, contract addresses, and ledger sequences used by the SDK unit tests, integration tests, and end-to-end tests.

> **Scope:** This document is a review and operating procedure. It does not change product behavior. Follow it whenever a contract change could make a fixture stale or misleading.

---

## 1. When to refresh fixtures (triggers)

Refresh the affected fixtures if a contract change touches any of the following. If more than one applies, treat the change as a full refresh.

| Trigger | Examples | Fixtures most likely affected |
| --- | --- | --- |
| **Method signature change** | Added/removed/renamed contract method, changed argument order or types, changed return type | `sdk/src/testing/mockRpc.ts` response builders, `sdk/src/testing/mockRpc.test.ts`, `tests/integration/fixtures/mock-soroban-rpc.ts` |
| **Event change** | New/renamed event topic, changed event data shape, changed emitted topics | `sdk/src/testing/mockRpc.ts` response builders, `tests/integration/fixtures/mock-soroban-rpc.ts` |
| **Error code change** | New/renamed/removed contract error code or error enum variant | `sdk/src/testing/mockRpc.ts` response builders, `sdk/src/testing/mockRpc.test.ts` |
| **Storage layout change** | New/renamed/removed ledger key, changed value encoding, changed TTL/expiry semantics | `sdk/src/testing/mockRpc.ts` response builders, `tests/integration/fixtures/mock-soroban-rpc.ts`, `tests/integration/fixtures/fixture-plans.ts` |
| **Contract address change** | Redeployed contract ID, new network passphrase, new contract alias | `tests/e2e/fixtures/contract-ids.ts`, `tests/integration/fixtures/fixture-plans.ts`, `sdk/src/testing/mockRpc.ts` mock server config |
| **Ledger sequence / state change** | Changed starting ledger, sequence increments, ledger close time assumptions | `sdk/src/testing/mockRpc.ts` mock server config, `tests/integration/fixtures/mock-soroban-rpc.ts`, `tests/integration/fixtures/fixture-plans.ts` |

If a contract change does **not** match any trigger above, no fixture refresh is required. Record that decision in the pull request description.

---

## 2. Fixture locations

These are the source-of-truth fixture files. Update them in place; do not duplicate fixture data elsewhere.

| Path | What it holds | Notes |
| --- | --- | --- |
| `sdk/src/testing/mockRpc.ts` | Mock RPC **response builders** and **mock server config** (ledger sequences, contract IDs, simulated responses) | Primary SDK unit-test fixture source. |
| `sdk/src/testing/mockRpc.test.ts` | Tests that assert the shape and behavior of the mock RPC builders | Update assertions when response shapes change. |
| `tests/integration/fixtures/mock-soroban-rpc.ts` | Integration-test mock Soroban RPC responses | Keep in sync with `sdk/src/testing/mockRpc.ts` where shapes overlap. |
| `tests/integration/fixtures/fixture-plans.ts` | Integration fixture plans (contract addresses, ledger sequences, scenario setup) | Update when addresses or ledger assumptions change. |
| `tests/e2e/fixtures/contract-ids.ts` | End-to-end contract IDs and related addresses | Update when contracts are redeployed. |

> **Assumption:** File paths above reflect the current repository layout. If a file has moved, update this checklist in the same pull request that moves it.

---

## 3. Step-by-step review and update procedure

### 3.1 Prepare

1. Identify the contract change (commit, PR, or contract release) and list which triggers from Section 1 apply.
2. Open each fixture file listed in Section 2 that is affected by those triggers.
3. Note the current values (method names, event topics, error codes, storage keys, contract IDs, ledger sequences) **before** editing, so the diff is reviewable.

### 3.2 Update mock responses

1. In `sdk/src/testing/mockRpc.ts`, update the response builders to match the new contract method signatures, event shapes, error codes, and storage layouts.
2. Update the mock server config (contract IDs, ledger sequences, simulated ledger state) to match the new contract deployment assumptions.
3. Mirror the same shape changes in `tests/integration/fixtures/mock-soroban-rpc.ts`. If the two files intentionally differ, add a comment explaining why.
4. Update assertions in `sdk/src/testing/mockRpc.test.ts` to match the new response shapes. Do not weaken assertions to make tests pass; assert the new contract behavior.

### 3.3 Update contract addresses

1. In `tests/e2e/fixtures/contract-ids.ts`, replace stale contract IDs with the new synthetic or testnet IDs.
2. In `tests/integration/fixtures/fixture-plans.ts`, update any contract addresses referenced by fixture plans.
3. In `sdk/src/testing/mockRpc.ts` mock server config, update contract IDs used by unit-test mocks.
4. Confirm no fixture still references a retired contract ID. Search the fixture directories for the old value.

### 3.4 Update ledger sequences

1. In `sdk/src/testing/mockRpc.ts` mock server config, update starting ledger sequences and increments if the contract change alters ledger assumptions.
2. In `tests/integration/fixtures/mock-soroban-rpc.ts` and `tests/integration/fixtures/fixture-plans.ts`, update ledger sequences and close-time assumptions to match.
3. Keep ledger sequences deterministic and documented; avoid values that depend on wall-clock time unless the fixture explicitly models time.

### 3.5 Review for consistency

1. Cross-check fixture values against the contract source of truth (contract IDL, contract source, or deployment record). Resolve mismatches at the source of truth rather than patching fixtures to hide them.
2. Confirm naming matches the contract (method names, event topics, error codes, storage keys) — no renamed aliases left behind.
3. Confirm no fixture contains real secrets, private keys, seed phrases, real identities, or personal/KYC data.

---

## 4. Synthetic and redacted value rules

- Use **synthetic** contract IDs, addresses, and ledger sequences in fixtures. Do not copy production or mainnet values.
- Never include private keys, seed phrases, API keys, or credentials in fixtures, test output, or validation evidence.
- Do not include real identities, personal data, or KYC data. Use placeholder values (e.g., `G...` synthetic public keys, `test-contract-1` aliases).
- If a fixture must reference a real testnet contract, record the network and deployment date in a comment, and confirm the value is not sensitive.
- Redact any value that cannot be confirmed synthetic before committing.

---

## 5. Validation commands

Run the narrowest relevant checks after updating fixtures. Run all of them for a full refresh.

```bash
# SDK unit tests (mock RPC builders and assertions)
npm test --workspace sdk

# SDK typecheck
npm run typecheck --workspace sdk

# Integration fixture checks (run the integration test suite that consumes the fixtures)
npm test --workspace tests -- --testPathPattern=integration

# End-to-end fixture checks (run the e2e suite that consumes contract-ids.ts)
npm test --workspace tests -- --testPathPattern=e2e
```

> **Note:** The exact workspace names and test runner flags depend on the repository's `package.json` scripts. If a command above does not match the current scripts, use the equivalent script from `package.json` and update this checklist in the same pull request.

---

## 6. Assumptions and validation evidence

Record the following in the pull request or issue comment when completing a refresh:

- **Triggers applied:** which rows from Section 1 motivated the refresh.
- **Files changed:** list of fixture files updated.
- **Source of truth:** contract commit/PR/release used to verify values.
- **Commands run:** exact validation commands from Section 5 and their results (pass/fail).
- **Environment limits:** note any checks that could not be run (e.g., network-dependent integration/e2e tests not exercised locally, missing testnet access). Do **not** mark network-dependent behavior as verified unless it was actually exercised.
- **Synthetic value confirmation:** confirm all new addresses, IDs, and sequences are synthetic or redacted.
- **Reviewer:** name of the contributor familiar with the affected area who reviewed the change.

---

## 7. Review and ownership

- Request review from a contributor familiar with the affected SDK tests and contract area.
- Apply only review notes that directly improve accuracy or completeness.
- Keep this checklist referenced from the SDK testing documentation and the relevant README so contributors can find it.
- If a fixture location, command, or trigger changes, update this checklist in the same pull request.