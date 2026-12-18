#!/usr/bin/env bash
# Remove a KYC verifier address from the KYC registry.
# Usage: bash scripts/admin/remove-verifier.sh <verifier_address>
#
# Removal stops the verifier from approving, rejecting, or revoking. It does
# NOT revoke approvals the verifier already issued. See
# docs/verifier-key-revocation.md before removing a verifier.
#
# Example:
#   bash scripts/admin/remove-verifier.sh GBXXXXXX...

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/../../frontend/.env"
if [[ -f "$ENV_FILE" ]]; then
  set -a; source "$ENV_FILE"; set +a
fi

VERIFIER="${1:?Usage: remove-verifier.sh <verifier_address>}"
NETWORK="${VITE_STELLAR_NETWORK:-testnet}"
IDENTITY="${ADMIN_IDENTITY:-alice}"
ADMIN_ADDR="${ADMIN_ADDR:-$(stellar keys address "$IDENTITY")}"

echo "==> Removing verifier $VERIFIER from KYC registry..."
stellar contract invoke \
  --id "$VITE_KYC_REGISTRY_ID" \
  --network "$NETWORK" \
  --source-account "$IDENTITY" \
  -- remove_verifier \
  --caller "$ADMIN_ADDR" \
  --verifier "$VERIFIER"

echo "Done. Existing approvals by $VERIFIER remain active until revoked."
