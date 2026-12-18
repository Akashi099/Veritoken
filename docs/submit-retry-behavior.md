# Submit Retry Behavior

This document describes how Veritoken handles failed transaction submissions —
which failures the pipeline retries automatically, which require a fresh state
review, and what the user sees at each stage.

---

## Table of Contents

1. [Overview](#1-overview)
2. [Two Retry Layers](#2-two-retry-layers)
3. [SDK Pipeline — Transient RPC Retries](#3-sdk-pipeline--transient-rpc-retries)
4. [Fee-Bump Pipeline — Fee Escalation Retries](#4-fee-bump-pipeline--fee-escalation-retries)
5. [What the UI Shows](#5-what-the-ui-shows)
6. [Failure Categories and What to Do](#6-failure-categories-and-what-to-do)
7. [Safe to Retry vs. Requires Fresh Review](#7-safe-to-retry-vs-requires-fresh-review)
8. [Validation Record](#8-validation-record)

---

## 1. Overview

Every on-chain write in the Veritoken frontend goes through two retry layers
before reaching the user as a hard failure:

1. **SDK pipeline** (`sdk/src/pipeline.ts`) — retries on transient RPC
   transport errors (network timeouts, rate limits, gateway failures).
2. **Fee-bump pipeline** (`frontend/src/lib/feeBump.ts`) — retries with
   progressively higher fees when a submission times out or the initial fee
   is too low.

Both layers are silent to the user unless a retry is actually needed; the UI
only surfaces retry progress when it is happening.

---

## 2. Two Retry Layers

| Layer | Location | Trigger | Max attempts | Back-off |
|---|---|---|---|---|
| SDK transient retry | `sdk/src/pipeline.ts` — `withRetry()` | Transient RPC transport error | 1 initial + 3 retries = **4 total** | 400 ms, doubling to 8 s max |
| Fee-bump escalation | `frontend/src/lib/feeBump.ts` — `submitWithFeeBump()` | `TimeoutError` or `TransientError` | 1 initial + 4 retries = **5 total** | 500 ms × 2^N |

The fee-bump layer wraps the SDK pipeline's inner transaction in a
`TransactionBuilder.buildFeeBumpTransaction` envelope so the fee payer account
can escalate the fee independently of the inner Soroban transaction.

---

## 3. SDK Pipeline — Transient RPC Retries

**Source:** `sdk/src/pipeline.ts`, `TxPipeline.withRetry()`

### Which errors trigger a retry

The SDK retries only on recognisably transient transport failures, matched
against `TRANSIENT_PATTERNS` in `pipeline.ts`:

| Pattern | Example |
|---|---|
| `timeout` | RPC server did not respond |
| `ECONNRESET` / `ECONNREFUSED` / `ETIMEDOUT` | TCP connection dropped |
| `ENOTFOUND` | DNS resolution failed |
| `socket hang up` | Abrupt connection close |
| `network` | Generic network-layer failure |
| HTTP `429` | Rate-limited by RPC provider |
| HTTP `502` / `503` | Bad gateway / service unavailable |
| `TRY_AGAIN_LATER` | RPC server explicitly defers |

### Which errors are **not** retried

| Error class | Meaning | Action |
|---|---|---|
| `SimulationError` | Contract logic rejected the call | Fix the input or state |
| `SubmissionError` | Network hard-rejected the transaction | Check the error code |
| `ConfirmError` | Transaction landed but status ≠ SUCCESS | Inspect the result |
| `SigningError` | Wallet declined or returned empty XDR | Re-sign manually |
| `SequenceError` | Could not fetch or advance account sequence | Check account funding |

Contract errors (e.g. `KycNotApproved`, `TransferBlocked`) surface as
`SimulationError` and are never retried — the error will not resolve itself on
a second attempt without a state change.

### Back-off schedule

```
Attempt 1  — immediate
Attempt 2  — wait  400 ms
Attempt 3  — wait  800 ms
Attempt 4  — wait 1 600 ms (capped at 8 000 ms per step)
```

After 4 total attempts the pipeline throws `TransientError`, which the
fee-bump layer treats as retryable (see §4).

### Sequence cache behaviour on retries

- After a successful write the sequence is **advanced** in the cache so the
  next call in the same process does not race with ledger propagation.
- After a transient transport error the sequence is **invalidated** so the
  next retry fetches a fresh value from RPC rather than reusing a potentially
  stale number.
- After a `SubmissionError` (hard network rejection) the sequence is **not**
  invalidated — the transaction consumed the sequence, so the next attempt
  must use the next number.

---

## 4. Fee-Bump Pipeline — Fee Escalation Retries

**Source:** `frontend/src/lib/feeBump.ts`, `submitWithFeeBump()`

The fee-bump pipeline is used when the frontend submits a Soroban transaction
through the `useSubmitWithFeeBump` React hook. It wraps every inner transaction
in a fee-bump envelope so the fee payer (the `feeBumpSource` Keypair) controls
the effective fee independently.

### Fee schedule

| Attempt | Fee (stroops) | Notes |
|---|---|---|
| 1 | 1 000 (initial) | `BASE_FEE × 10` |
| 2 | 2 000 | Doubled |
| 3 | 4 000 | Doubled |
| 4 | 8 000 | Doubled |
| 5 | 16 000 | Doubled; stops if next would exceed 100 000 |
| — | 100 000 (cap) | `FeeBumpExhaustedError` thrown if cap is reached |

Default values are in `DEFAULT_FEE_BUMP_CONFIG`:
```
initialFeeStroops : 1 000
maxFeeStroops     : 100 000
maxRetries        : 4
backoffMs         : 500
```

### Retry trigger

A fee-bump retry is attempted when the previous submission returns
`TimeoutError` or `TransientError`. Non-retryable errors (contract logic,
signing failures, hard network rejections) propagate immediately without
escalating the fee.

### Exhaustion

When all retries are consumed or the next doubled fee would exceed
`maxFeeStroops`, the pipeline throws `FeeBumpExhaustedError`, which carries:

- `innerHash` — hash of the original Soroban inner transaction
- `attempts` — total attempts made
- `lastFeeStroops` — fee used on the last attempt
- `lastError` — the underlying error from the final attempt

---

## 5. What the UI Shows

The `useSubmitWithFeeBump` hook (`frontend/src/lib/useSubmitWithFeeBump.ts`)
exposes a `status` value that cycles through:

```
idle → signing → submitting → retrying(N) → success | failed
```

Page components use `feeBumpStatusLabel(status)` to render the current phase
as a button label or status line:

| Status | Label shown |
|---|---|
| `idle` | "Submit" |
| `signing` | "Signing…" |
| `submitting` | "Submitting…" |
| `retrying(N)` | "Retrying (attempt N)…" |
| `success` | "Success" |
| `failed` | "Failed" |

On success, the `TransactionSuccessSummary` component
(`frontend/src/components/TransactionSuccessSummary.tsx`) renders an inline
panel with the operation label, transaction hash (with copy control and
optional block-explorer link), affected asset, and a next-action CTA.

On failure, the existing toast surfaces the error message from the thrown
error. The form input is **preserved** on failure so the user can fix the
problem and retry without re-entering data.

---

## 6. Failure Categories and What to Do

### Contract logic error (`SimulationError`)

The Soroban contract rejected the call. The error message contains the
numeric contract error code (e.g. `Error(Contract, #2)`).

**Not retried.** Fix the input or on-chain state first:
- KYC not approved → run `bash scripts/admin/approve-kyc.sh`
- Transfer blocked → check compliance rules with `get_rules`
- Invoice not settled → settle before redeeming

See [contract-api-reference.md](./contract-api-reference.md) for the full
error code tables and [troubleshooting.md](./troubleshooting.md) §6 for
per-error fixes.

### Wallet declined (`SigningError`)

The user rejected the signing popup, or the Freighter extension returned an
empty XDR.

**Not retried.** The user must re-initiate the action. The form is preserved.

### Network timeout / transient failure (`TransientError` / `TimeoutError`)

The RPC endpoint did not respond in time, or a transient transport error
occurred.

**Retried automatically** up to 3 times (SDK layer) + 4 more times with fee
escalation (fee-bump layer). If all retries fail, the error message will
include the number of attempts made and the last fee tried.

If retries are consistently exhausted:
1. Check [https://status.stellar.org](https://status.stellar.org) for network
   issues.
2. Try a different RPC endpoint by setting `VITE_STELLAR_RPC_URL` in
   `frontend/.env`.
3. Check that `VITE_NETWORK_PASSPHRASE` matches the target network.

### Hard submission rejection (`SubmissionError`)

The network received and rejected the transaction (e.g. bad sequence, fee
below minimum, account not found).

**Not retried.** The sequence cache is not invalidated because the submission
consumed the sequence number. Common causes:

| Rejection reason | Fix |
|---|---|
| `txBAD_SEQ` | Another transaction from the same account was submitted concurrently. Wait for ledger propagation and retry. |
| `txINSUFFICIENT_FEE` | Base fee on the network surged. Increase `initialFeeStroops` in `FeeBumpConfig`. |
| `txNO_ACCOUNT` | The fee-bump source account does not exist on the network. Fund it via Friendbot or a funded transfer. |
| `txINSUFFICIENT_BALANCE` | The source account has insufficient XLM for the fee. Add XLM. |

### Confirmation failure (`ConfirmError`)

The transaction was submitted and found on the ledger, but its final status
is not `SUCCESS` (e.g. `FAILED` with an application-level error).

**Not retried.** This means the transaction reached consensus but the contract
execution failed. Inspect the `resultMetaXdr` for the diagnostic event that
contains the numeric contract error code.

---

## 7. Safe to Retry vs. Requires Fresh Review

| Failure type | Safe to retry immediately? | Notes |
|---|---|---|
| Transient RPC error (`TransientError`) | **Yes** — pipeline retries automatically | No user action needed unless all retries exhaust |
| Timeout (`TimeoutError`) | **Yes** — fee-bump escalates automatically | Check the tx hash to confirm it did not land before retrying |
| Wallet declined (`SigningError`) | **Yes** — re-initiate from the same form; input is preserved | Ensure Freighter is unlocked |
| Hard rejection (`SubmissionError`) with `txBAD_SEQ` | **Yes** — after a short wait for ledger propagation | Do not retry immediately; wait ~5 s |
| Hard rejection with other codes | **No** — fix the underlying condition first | See §6 |
| Contract logic error (`SimulationError`) | **No** — fix input or on-chain state first | The error will recur unchanged on retry |
| Confirmation failure (`ConfirmError`) | **No** — investigate the result XDR | Resubmitting may double-spend or double-apply |

**Important:** Before retrying a timed-out submission, verify that the original
transaction did not land by querying its hash:

```bash
stellar transaction inspect --network testnet --hash <TX_HASH>
```

If the transaction has status `SUCCESS`, the operation completed and no retry
is needed. Retrying a successful transaction may cause a duplicate submission,
which will be rejected with `txBAD_SEQ` but wastes fees.

---

## 8. Validation Record

**Procedure used:** Code review of `sdk/src/pipeline.ts` and
`frontend/src/lib/feeBump.ts`. Values recorded directly from the source of
truth — no live network calls were made to verify retry counts or fee
schedules.

**Environment limits:** The retry counts, fee schedule, and back-off timings
described in this document match the current constants in the codebase as of
the date this file was added. If those values are changed in source, update
this document in the same commit.

**Files that must stay in sync with this document:**

| File | Relevant constants |
|---|---|
| `sdk/src/pipeline.ts` | `PIPELINE_DEFAULTS.maxRetries`, `PIPELINE_DEFAULTS.initialBackoffMs`, `MAX_BACKOFF_MS`, `TRANSIENT_PATTERNS` |
| `frontend/src/lib/feeBump.ts` | `DEFAULT_FEE_BUMP_CONFIG` (`initialFeeStroops`, `maxFeeStroops`, `maxRetries`, `backoffMs`) |
| `frontend/src/lib/useSubmitWithFeeBump.ts` | `FeeBumpStatus` type, `feeBumpStatusLabel()` |

**Assumptions recorded:**

1. The fee-bump source Keypair is distinct from the inner transaction signer.
   The fee-bump pipeline signs the outer envelope with `feeBumpSource`; the
   inner transaction must already be signed before `submitWithFeeBump` is
   called.
2. `contracts.invoice.issue()` (and equivalent methods on other contract
   clients) returns an object compatible with `FeeBumpResult` or
   `WriteResult` — specifically, it has a `hash` property. This is assumed
   from the SDK contract client pattern; confirm in `sdk/src/clients/` if the
   return type changes.
3. The Stellar testnet block-explorer URL used in `TransactionSuccessSummary`
   is `https://stellar.expert/explorer/testnet`. Mainnet deployments should
   override `explorerBase` to `https://stellar.expert/explorer/public`.

**Reviewer note:** The retry behavior described here is defensive and conservative.
Before adjusting `maxRetries` or `maxFeeStroops` for a mainnet deployment,
confirm with the operator that the fee cap is appropriate for current network
base fee conditions. Overly aggressive fee escalation can result in
unexpectedly high transaction costs.
