/**
 * Veritoken SDK — Error Handling Example
 *
 * Run with:
 *   npx tsx docs/examples/sdk_error_handling_example.ts
 *
 * Notes:
 * - This example is read-only and does not require a real secret key.
 * - Network-dependent paths (RPC, submission, confirmation) are illustrative
 *   unless an RPC endpoint is configured via the environment (e.g. RPC_URL).
 * - All contract IDs, addresses, and error payloads below are synthetic.
 *
 * It demonstrates handling for six categories of failure:
 *   1. validation        — bad input / malformed arguments
 *   2. rpc               — node/RPC transport or provider failures
 *   3. wallet            — signing / wallet interaction failures
 *   4. submission        — transaction broadcast failures
 *   5. timeout           — confirmation or request timeouts
 *   6. contract_rejection — contract-level revert / rejection
 */

import {
  // Typed error helpers
  parseContractError,
  formatContractError,
  lookupError,
  // Pipeline error classes
  TxError,
  SimulationError,
  SigningError,
  SubmissionError,
  ConfirmError,
  TimeoutError,
  TransientError,
  isTransientError,
} from '@veritoken/sdk';

// ---------------------------------------------------------------------------
// Synthetic fixtures (no real secrets, addresses, or contract IDs)
// ---------------------------------------------------------------------------

const SYNTHETIC_CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const SYNTHETIC_ADDRESS = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const SYNTHETIC_TX_HASH = '0x' + 'ab'.repeat(32);

// ---------------------------------------------------------------------------
// Error classification helper
// ---------------------------------------------------------------------------

type ErrorCategory =
  | 'validation'
  | 'rpc'
  | 'wallet'
  | 'submission'
  | 'timeout'
  | 'contract_rejection'
  | 'unknown';

interface Classification {
  category: ErrorCategory;
  recommendedAction: string;
  transient: boolean;
  message: string;
}

/**
 * Classify an unknown thrown error into one of the six categories and
 * recommend an action. This is intentionally defensive: it inspects both
 * SDK pipeline error classes and generic error shapes.
 */
function classifyError(err: unknown): Classification {
  const transient = isTransientError(err);

  if (err instanceof SigningError) {
    return {
      category: 'wallet',
      recommendedAction:
        'Check that the wallet is connected and unlocked, then re-request the signature.',
      transient,
      message: err.message,
    };
  }

  if (err instanceof SimulationError) {
    return {
      category: 'contract_rejection',
      recommendedAction:
        'Inspect the simulation failure and fix the contract call arguments before resubmitting.',
      transient,
      message: err.message,
    };
  }

  if (err instanceof SubmissionError) {
    return {
      category: 'submission',
      recommendedAction:
        'Verify the RPC endpoint and account sequence number, then retry the submission.',
      transient,
      message: err.message,
    };
  }

  if (err instanceof ConfirmError) {
    return {
      category: 'submission',
      recommendedAction:
        'Check the transaction status by hash before deciding whether to resubmit.',
      transient,
      message: err.message,
    };
  }

  if (err instanceof TimeoutError) {
    return {
      category: 'timeout',
      recommendedAction:
        'Wait and poll the transaction status; do not blindly resubmit until confirmed absent.',
      transient,
      message: err.message,
    };
  }

  if (err instanceof TxError) {
    return {
      category: 'validation',
      recommendedAction:
        'Validate the transaction inputs and arguments before building the transaction again.',
      transient,
      message: err.message,
    };
  }

  if (err instanceof TransientError) {
    return {
      category: 'rpc',
      recommendedAction:
        'Retry with backoff; the failure is likely transient (network or provider).',
      transient,
      message: err.message,
    };
  }

  // Fall back to inspecting the message for common shapes.
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();

  if (lower.includes('timeout') || lower.includes('timed out')) {
    return {
      category: 'timeout',
      recommendedAction:
        'Wait and poll the transaction status; do not blindly resubmit until confirmed absent.',
      transient,
      message,
    };
  }

  if (
    lower.includes('revert') ||
    lower.includes('rejected') ||
    lower.includes('contract error')
  ) {
    return {
      category: 'contract_rejection',
      recommendedAction:
        'Inspect the contract error and fix the call arguments before resubmitting.',
      transient,
      message,
    };
  }

  if (
    lower.includes('rpc') ||
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('econn')
  ) {
    return {
      category: 'rpc',
      recommendedAction:
        'Verify the RPC endpoint and connectivity, then retry with backoff.',
      transient,
      message,
    };
  }

  if (lower.includes('sign') || lower.includes('wallet')) {
    return {
      category: 'wallet',
      recommendedAction:
        'Check that the wallet is connected and unlocked, then re-request the signature.',
      transient,
      message,
    };
  }

  if (lower.includes('invalid') || lower.includes('validation')) {
    return {
      category: 'validation',
      recommendedAction:
        'Validate the inputs and arguments before retrying.',
      transient,
      message,
    };
  }

  return {
    category: 'unknown',
    recommendedAction:
      'Log the full error and escalate; no automatic retry is recommended.',
    transient,
    message,
  };
}

// ---------------------------------------------------------------------------
// Mock SignTx that throws a synthetic signing error (no real secret key)
// ---------------------------------------------------------------------------

async function mockSignTx(_tx: unknown): Promise<never> {
  throw new SigningError('Synthetic signing failure: wallet rejected the request');
}

// ---------------------------------------------------------------------------
// Scenario demonstrations
// ---------------------------------------------------------------------------

function demoValidation(): void {
  console.log('\n[1] Validation error');
  try {
    // Simulate a malformed transaction input.
    throw new TxError('Invalid transaction: missing required argument "amount"');
  } catch (err) {
    report(err);
  }
}

function demoRpc(): void {
  console.log('\n[2] RPC error');
  try {
    // Simulate a transient provider/network failure.
    throw new TransientError('RPC request failed: ECONNRESET');
  } catch (err) {
    report(err);
  }
}

async function demoWallet(): Promise<void> {
  console.log('\n[3] Wallet / signing error');
  try {
    await mockSignTx({ contractId: SYNTHETIC_CONTRACT_ID, from: SYNTHETIC_ADDRESS });
  } catch (err) {
    report(err);
  }
}

function demoSubmission(): void {
  console.log('\n[4] Submission error');
  try {
    // Simulate a broadcast failure.
    throw new SubmissionError(
      `Failed to submit transaction ${SYNTHETIC_TX_HASH}: bad sequence number`,
    );
  } catch (err) {
    report(err);
  }
}

function demoTimeout(): void {
  console.log('\n[5] Timeout error');
  try {
    // Simulate a confirmation timeout.
    throw new TimeoutError(
      `Timed out waiting for confirmation of ${SYNTHETIC_TX_HASH}`,
    );
  } catch (err) {
    report(err);
  }
}

function demoContractRejection(): void {
  console.log('\n[6] Contract rejection');
  try {
    // Simulate a contract-level revert surfaced via simulation.
    throw new SimulationError(
      'Contract rejected call: revert "insufficient balance"',
    );
  } catch (err) {
    report(err);
  }
}

// ---------------------------------------------------------------------------
// Reporting helpers using the SDK's typed error helpers
// ---------------------------------------------------------------------------

function report(err: unknown): void {
  const classification = classifyError(err);

  // Use the SDK's typed helpers where applicable.
  const parsed = parseContractError(err);
  const formatted = formatContractError(err);
  const lookedUp = lookupError(err);

  console.log(`  category:            ${classification.category}`);
  console.log(`  transient:           ${classification.transient}`);
  console.log(`  message:             ${classification.message}`);
  console.log(`  recommended action:  ${classification.recommendedAction}`);
  console.log(`  parseContractError:  ${safeStringify(parsed)}`);
  console.log(`  formatContractError: ${formatted}`);
  console.log(`  lookupError:         ${safeStringify(lookedUp)}`);
}

function safeStringify(value: unknown): string {
  try {
    return typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log('Veritoken SDK error-handling example');
  console.log('(All values are synthetic; network paths are illustrative.)');

  demoValidation();
  demoRpc();
  await demoWallet();
  demoSubmission();
  demoTimeout();
  demoContractRejection();

  console.log('\nDone.');
}

main().catch((err) => {
  console.error('Unexpected error in example:', err);
  process.exitCode = 1;
});