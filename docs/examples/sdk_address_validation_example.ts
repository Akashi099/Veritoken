/**
 * SDK Address Validation Example
 *
 * Demonstrates how to validate Stellar addresses before constructing a
 * transaction. Covers:
 *   1. Valid Stellar account addresses (G...)
 *   2. Malformed strings (wrong length, invalid checksum, non-base32 characters)
 *   3. Unsupported address types (e.g. contract IDs where an account is expected)
 *
 * All addresses below are synthetic and were generated for documentation
 * purposes only. Do not reuse them as real accounts and never place secrets,
 * private keys, or seed phrases in example files.
 *
 * Run with:
 *   npx tsx docs/examples/sdk_address_validation_example.ts
 *
 * Environment limits:
 *   - This example performs purely local validation. It does not contact
 *     Horizon, Soroban RPC, or any network endpoint, so it can run offline.
 *   - It relies on `@stellar/stellar-sdk` (StrKey) being installed in the
 *     repository. If the dependency is missing, run `npm install` first.
 *   - No environment variables are required.
 */

import { StrKey } from "@stellar/stellar-sdk";

type AddressKind = "account" | "contract" | "muxed" | "unknown";

interface ValidationResult {
  input: string;
  kind: AddressKind;
  valid: boolean;
  reason: string;
}

/**
 * Classify and validate a candidate address string.
 *
 * StrKey exposes dedicated validators for each Stellar address type:
 *   - isValidEd25519PublicKey  -> account address (G...)
 *   - isValidContract          -> contract ID (C...)
 *   - isValidMed25519PublicKey -> muxed account address (M...)
 *
 * A transaction that expects an account address must reject contract IDs
 * and muxed addresses unless the caller explicitly supports them.
 */
function validateAddress(input: string): ValidationResult {
  const trimmed = input.trim();

  if (trimmed.length === 0) {
    return { input, kind: "unknown", valid: false, reason: "empty input" };
  }

  if (StrKey.isValidEd25519PublicKey(trimmed)) {
    return { input, kind: "account", valid: true, reason: "valid account address" };
  }

  if (StrKey.isValidContract(trimmed)) {
    return {
      input,
      kind: "contract",
      valid: false,
      reason: "contract ID is not an account address",
    };
  }

  if (StrKey.isValidMed25519PublicKey(trimmed)) {
    return {
      input,
      kind: "muxed",
      valid: false,
      reason: "muxed address is not supported where an account address is expected",
    };
  }

  // Fall back to a best-effort diagnosis for malformed input.
  const prefix = trimmed[0];
  if (prefix === "G" || prefix === "C" || prefix === "M") {
    if (trimmed.length !== 56) {
      return {
        input,
        kind: "unknown",
        valid: false,
        reason: `wrong length (expected 56 characters, got ${trimmed.length})`,
      };
    }
    return {
      input,
      kind: "unknown",
      valid: false,
      reason: "invalid checksum or non-base32 characters",
    };
  }

  return {
    input,
    kind: "unknown",
    valid: false,
    reason: "unrecognized address prefix (expected G, C, or M)",
  };
}

/**
 * Guard to call before building a transaction that requires an account address.
 * Throws on invalid input so callers fail fast before transaction construction.
 */
function assertAccountAddress(input: string): string {
  const result = validateAddress(input);
  if (!result.valid || result.kind !== "account") {
    throw new Error(`Invalid account address: ${result.reason}`);
  }
  return input.trim();
}

// ---------------------------------------------------------------------------
// Synthetic test cases
// ---------------------------------------------------------------------------

// Valid account address (synthetic, generated for this example).
const VALID_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

// Valid contract ID (synthetic) — unsupported where an account is expected.
const VALID_CONTRACT = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";

// Malformed: wrong length (truncated account address).
const WRONG_LENGTH = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

// Malformed: invalid checksum (last character altered).
const BAD_CHECKSUM = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHG";

// Malformed: non-base32 characters (contains '0' and '1', which are not base32).
const NON_BASE32 = "G0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1HF";

// Malformed: unrecognized prefix.
const BAD_PREFIX = "XAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const cases: string[] = [
  VALID_ACCOUNT,
  VALID_CONTRACT,
  WRONG_LENGTH,
  BAD_CHECKSUM,
  NON_BASE32,
  BAD_PREFIX,
];

function main(): void {
  console.log("SDK address validation example\n");
  console.log("Case results:");
  console.log("-".repeat(72));

  for (const candidate of cases) {
    const result = validateAddress(candidate);
    const status = result.valid ? "VALID  " : "INVALID";
    console.log(`${status} | kind=${result.kind.padEnd(8)} | ${result.reason}`);
    console.log(`        input: ${candidate}`);
  }

  console.log("-".repeat(72));
  console.log("\nPre-transaction guard:");

  try {
    const account = assertAccountAddress(VALID_ACCOUNT);
    console.log(`  accepted account address: ${account}`);
  } catch (err) {
    console.error(`  unexpected failure: ${(err as Error).message}`);
  }

  try {
    assertAccountAddress(VALID_CONTRACT);
    console.error("  expected contract ID to be rejected, but it was accepted");
  } catch (err) {
    console.log(`  rejected contract ID as expected: ${(err as Error).message}`);
  }

  console.log("\nDone. All validation was performed locally; no network calls were made.");
}

main();