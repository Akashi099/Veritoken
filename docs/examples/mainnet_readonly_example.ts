/**
 * Mainnet read-only setup example
 *
 * This example demonstrates how to query public contract state on mainnet
 * using only read calls. No wallet, secret key, signing, or funded account
 * is required.
 *
 * IMPORTANT: Network-dependent behavior is NOT verified by this example
 * unless it is actually exercised against a live network. The contract IDs
 * below are synthetic placeholders read from environment variables; replace
 * them with real, publicly known contract IDs before running against mainnet.
 *
 * Required environment variables (use synthetic/placeholder values in docs):
 *   VITE_KYC_REGISTRY_ID
 *   VITE_COMPLIANCE_ENGINE_ID
 *   VITE_RWA_TOKEN_ID
 *
 * Example usage:
 *   VITE_KYC_REGISTRY_ID=C... \
 *   VITE_COMPLIANCE_ENGINE_ID=C... \
 *   VITE_RWA_TOKEN_ID=C... \
 *   npx ts-node docs/examples/mainnet_readonly_example.ts
 */

import { createClients } from "@veritoken/sdk";

// Synthetic placeholder address used only to demonstrate read calls.
// Replace with a real public address when exercising against mainnet.
const SAMPLE_ADDRESS = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

async function main(): Promise<void> {
  const kycRegistryId = process.env.VITE_KYC_REGISTRY_ID;
  const complianceEngineId = process.env.VITE_COMPLIANCE_ENGINE_ID;
  const rwaTokenId = process.env.VITE_RWA_TOKEN_ID;

  if (!kycRegistryId || !complianceEngineId || !rwaTokenId) {
    throw new Error(
      "Missing required environment variables: VITE_KYC_REGISTRY_ID, " +
        "VITE_COMPLIANCE_ENGINE_ID, VITE_RWA_TOKEN_ID"
    );
  }

  // Read-only client setup for mainnet. No signer or secret key is provided.
  const { kycRegistry, complianceEngine, rwaToken } = createClients({
    network: "mainnet",
    contracts: {
      kycRegistry: kycRegistryId,
      complianceEngine: complianceEngineId,
      rwaToken: rwaTokenId,
    },
  });

  // Read: check whether an address is approved in the KYC registry.
  const isApproved = await kycRegistry.isApproved(SAMPLE_ADDRESS);
  console.log("isApproved:", isApproved);

  // Read: fetch the current compliance rules.
  const rules = await complianceEngine.getRules();
  console.log("compliance rules:", rules);

  // Read: fetch the RWA token balance for an address.
  const balance = await rwaToken.balance(SAMPLE_ADDRESS);
  console.log("balance:", balance);
}

main().catch((error) => {
  console.error("Mainnet read-only example failed:", error);
  process.exitCode = 1;
});