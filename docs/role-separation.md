# Role Separation Recommendations

This guide maps six operational roles onto the authorization checks in the
Veritoken contracts: issuer, admin, compliance operator, KYC verifier, pauser,
and upgrader. It recommends how to give each role to a separate account. Read
it before you move a deployment beyond local development, and whenever you
rotate keys.

Each statement about who may call a method comes from
`contracts/*/src/lib.rs`. Where this guide recommends something rather than
describing it, it says so. Signatures are in the
[contract API reference](contract-api-reference.md). Key custody and multisig
guidance is in the [security checklist](security-checklist.md#admin-key-hygiene).

## What the contracts enforce today

Veritoken has no general role registry. Authority comes from five kinds of
on-chain check:

| Authority | Where it is stored | How a call is authorized |
|---|---|---|
| KYC registry admins | `kyc-registry` admin **list** (more than one allowed) | The method takes a `caller` argument. `caller.require_auth()` must pass, and `caller` must be in the list. |
| KYC verifiers | `kyc-registry` verifier list | The method takes a `verifier` argument. `verifier.require_auth()` must pass, and `verifier` must be in the list. |
| Compliance engine admin | `compliance-engine`, one address | The stored admin must sign. |
| Asset token admin | `invoice-token`, `property-token`, `carbon-credit-token`: one address each | The stored admin must sign (`token_helpers::require_admin`). |
| `rwa-token` admin and delegated roles | `rwa-token`: one admin plus one holder each for `governance`, `compliance`, `liquidity`, and `registry` | The method takes a `caller` argument. The caller must sign and must be the admin or the holder of the required role. The admin can call every role-protected method. |

Holders sign their own `transfer`, `approve`, `burn`, `redeem`, `retire`, and
dividend claims. Those methods are not operator roles and are not covered here.

### Default state after deployment

`scripts/deploy.sh` (through `scripts/deployment/orchestrator.py`) passes the
deploying identity's address as `admin` to every contract. After a fresh
deployment:

- **One key holds every admin authority**: KYC registry admin, compliance
  engine admin, and admin of each asset token.
- **The verifier list is empty.** The KYC admin is not a verifier until it is
  added with `add_verifier`.
- **No `rwa-token` roles are assigned**, and `rwa-token` is disabled in
  `deployment/config.testnet.json`.

This is fine for local development and testnet fixtures. For any deployment
that holds real assets, it is the main thing this guide recommends changing.

## Role map

| Role | What it covers in Veritoken | On-chain authority (contract: methods) | Can it be its own account on-chain? |
|---|---|---|---|
| **Issuer** | Creating assets, minting, and recording settlement and payouts | `invoice-token`: `create_invoice`, `issue`, `settle`, `partial_settle`, `batch_settle`, `update_meta`, `set_webhook`, `append_journal_entry`, `collect_redemption_dust`, `set_fee_recipient`, `set_fee_recipient_exempt`. `property-token`: `mint`, `buyback`, `deposit_dividend`, `collect_dust_reserve`, `update_meta`. `carbon-credit-token`: `mint`, `update_meta`, `append_retirement_receipt`. `rwa-token`: `mint` | Only on `rwa-token`, through the `liquidity` role. On the other asset tokens the issuer **is** the token admin. |
| **Admin** | Contract administration and handing over control | Every contract: `propose_admin`, `accept_admin`. Asset tokens: `update_kyc_registry`, `update_compliance_engine` (`registry` role on `rwa-token`). `kyc-registry`: `add_admin`, `remove_admin`, `add_verifier`, `remove_verifier`, `revoke_all_by_verifier`, `compact_expiry_buckets`, `migrate_schema`. `rwa-token`: `assign_role`, `revoke_role`, `configure_recovery`, `cancel_recovery`, `set_external_uri`, `migrate`, `migrate_schema` | Yes, per contract: each contract has its own admin. |
| **Compliance operator** | Transfer policy and enforcement actions | `compliance-engine`: `propose_rules`, `set_rules`, blocklist and allowlist add/remove, `add_blocked_jurisdiction`, `remove_blocked_jurisdiction`, `set_tier_policy`, `clear_tier_policy`, `set_risk_config`, `set_jurisdiction_risk_score`, `clear_jurisdiction_risk_score`, `deny_transfer`, `append_policy_record`, `migrate_schema`. `property-token`: `forced_transfer`. `rwa-token`: `freeze`, `unfreeze`, `set_compliance_metadata` | Only as the compliance engine admin, or the `compliance` role on `rwa-token`. `forced_transfer` belongs to the property token admin. |
| **KYC verifier** | Identity decisions about individual subjects | `kyc-registry`: `approve`, `approve_batch`, `reject`, `revoke`, `revoke_batch`, `update_tier` | Yes. Verifiers are separate from KYC admins. |
| **Pauser** | Emergency stop | `compliance-engine`: `pause`, `unpause`. These halt transfers on **every** token that uses the engine, and also property and carbon minting and invoice redemption, which call the engine. `invoice-token`: `pause_lifecycle`, `unpause_lifecycle` (settlement and redemption only) | No. There is no dedicated pauser role. Pausing needs the compliance engine admin or the invoice token admin. |
| **Upgrader** | Replacing contract code | None. No contract has an in-place WASM upgrade entry point. An upgrade is a redeploy plus a state replay ([incident runbook §4](incident-response.md#4-contract-upgrade-process)). The `migrate` and `migrate_schema` methods only record version metadata and are admin-only. | Not as an on-chain role. Upgrading means deploying new contracts, so it needs a funded deployer account and the admin of each new contract. |

The scripts in `scripts/admin/` sign with a single `ADMIN_IDENTITY`. That
includes `pause.sh`, `unpause.sh`, and `pauser.sh`, which is byte-for-byte the
same as `pause.sh`. The scripts do not create separate roles. To act as a
specific role, point `ADMIN_IDENTITY` at that role's identity.

## Recommendations

These are recommendations, not contract requirements. Each one can be done
with the existing entry points.

1. **Move admin away from the deploying key, one contract at a time.** Give
   the KYC registry, the compliance engine, and each asset token its own
   admin account. Then a single compromised key cannot change identity
   decisions, transfer policy, and issuance all at once.
2. **Keep verifiers out of the KYC admin list.** An admin can add any address,
   including itself, as a verifier. On-chain, this separation therefore relies
   on procedure. Watch for `add_vrf` events, and check `verifier_list_pub`
   against your approved roster. Use one verifier account per verifying
   organisation, so that `revoke_all_by_verifier` can remove one source of
   approvals cleanly.
3. **Keep the issuer apart from the compliance engine admin.** If the account
   that mints and settles can also unpause, remove blocklist entries, or relax
   rules, nothing on-chain stops it from bypassing transfer policy for its own
   assets.
4. **Plan pause access before an incident.** Pausing needs the compliance
   engine admin's signature, and the invoice token admin's signature for
   `pause_lifecycle`. Agree in advance who can produce those signatures
   quickly. If the admin is a multisig account, as the security checklist
   recommends, choose signer weights so that the on-call team can meet the
   threshold within your response target.
5. **Treat the upgrader as a procedure, not a key.** Keep the deploying
   identity separate from day-to-day admins. After handover it should hold no
   admin authority (see the verification steps below). It only needs funds
   when a redeploy is planned.
6. **On `rwa-token`, give the four roles to four different accounts.** Use
   separate holders for `governance`, `compliance`, `liquidity`, and
   `registry`. Recovery committee members should not also hold those roles.
   The admin keeps every power regardless of role assignments, so the admin
   key needs the strictest custody.
7. **Keep one KYC registry for the whole deployment.** The compliance engine's
   registry address is fixed at `initialize` and cannot be changed. Asset
   tokens can change theirs with `update_kyc_registry`. If a token admin
   points a token at a different registry, the token's own KYC check and the
   engine's check read different records. Only change a token's registry as
   part of a planned migration.

### Pairs that should not share an account

| Do not combine | Reason |
|---|---|
| KYC verifier + KYC registry admin | An admin could add, approve, and hide verifiers with no second party involved. |
| Issuer (asset token admin) + compliance engine admin | The issuer could relax or pause-and-unpause the policy that constrains its own assets. |
| Deploying identity + any admin after handover | Deployment keys are often stored on CI or developer machines (see [secret-safe deployment](secret-safe-deployment.md)). |
| `rwa-token` `liquidity` + `compliance` | One account could mint and also unfreeze or relabel holders. |

### Example assignment

This example uses placeholder identity names, not real accounts.

| Identity | Holds |
|---|---|
| `kyc-admin` | Sole KYC registry admin after the deployer is removed |
| `verifier-org-a`, `verifier-org-b` | KYC verifiers, one per verifying organisation |
| `compliance-admin` (multisig) | Compliance engine admin: rules, lists, pause |
| `invoice-issuer` | `invoice-token` admin |
| `property-issuer` | `property-token` admin |
| `carbon-issuer` | `carbon-credit-token` admin |
| `deployer` | Deploys only; holds no admin authority after handover |

## Handover procedure

Run these steps from the current admin's identity. `<NEW_ADMIN>` is the
address of the account that receives the role. Each contract below has a
different signature, so they are listed separately.

```bash
# Compliance engine, invoice-token, property-token, carbon-credit-token
stellar contract invoke --id "$CONTRACT_ID" --source "$CURRENT_ADMIN_KEY" --network "$NETWORK" \
  -- propose_admin --new_admin <NEW_ADMIN>
stellar contract invoke --id "$CONTRACT_ID" --source "$NEW_ADMIN_KEY" --network "$NETWORK" \
  -- accept_admin

# kyc-registry: propose_admin needs --caller. accept_admin ADDS the new admin
# to the list, so the old admin must then be removed.
stellar contract invoke --id "$KYC_ID" --source "$CURRENT_ADMIN_KEY" --network "$NETWORK" \
  -- propose_admin --caller <CURRENT_ADMIN> --new_admin <NEW_ADMIN>
stellar contract invoke --id "$KYC_ID" --source "$NEW_ADMIN_KEY" --network "$NETWORK" \
  -- accept_admin
stellar contract invoke --id "$KYC_ID" --source "$NEW_ADMIN_KEY" --network "$NETWORK" \
  -- remove_admin --caller <NEW_ADMIN> --admin_to_remove <CURRENT_ADMIN>

# rwa-token: propose_admin needs --caller and the current admin nonce.
stellar contract invoke --id "$RWA_ID" --source "$CURRENT_ADMIN_KEY" --network "$NETWORK" \
  -- admin_nonce
stellar contract invoke --id "$RWA_ID" --source "$CURRENT_ADMIN_KEY" --network "$NETWORK" \
  -- propose_admin --caller <CURRENT_ADMIN> --new_admin <NEW_ADMIN> --nonce <NONCE>
stellar contract invoke --id "$RWA_ID" --source "$NEW_ADMIN_KEY" --network "$NETWORK" \
  -- accept_admin
```

`remove_admin` refuses to remove the last remaining KYC admin
(`EmptyAdminList`), so it cannot lock the registry by mistake.

### Verifying the handover

- **KYC registry:** `get_admins` lists only the intended admins, and
  `verifier_list_pub` lists only the intended verifiers.
- **Compliance engine and asset tokens:** none has an admin getter. Confirm the
  `admin_set` event (topic `admin_set`, data `(old_admin, new_admin)`) that
  `accept_admin` publishes. For `rwa-token` the event is `adm_set`, with data
  `(old_admin, new_admin, nonce)`. See the
  [event-name review](event-name-review.md).
- **After the handover:** simulate any admin-only call signed by the old key.
  It must fail authorization.

## Observations for maintainer review

These were found while comparing the code with existing documents. They are
recorded here and not changed:

- A dedicated pauser or upgrader role would need contract changes. This issue
  keeps behaviour as it is, so the recommendations above use the existing
  admin checks.
- The KYC registry emits `admin_add` from `accept_admin`, while the compliance
  engine and asset tokens emit `admin_set`. Monitoring that watches only
  `admin_set` will miss KYC admin changes.

## Validation record

| Field | Value |
|---|---|
| Date | 2026-12-17 |
| Method | Read every `require_auth`, `require_admin`, `require_verifier`, and `require_admin_or_role` call in `contracts/*/src/lib.rs`, `contracts/token-helpers/src/lib.rs`, and `contracts/rwa-token/src/roles.rs`. Checked the deployment defaults in `deployment/config.testnet.json` and `scripts/deployment/orchestrator.py`, and the admin scripts in `scripts/admin/`. |
| Commands | None run against a network. The handover commands are shown for operators and were **not** executed for this record. |
| Environment limits | Source review only. Signer enforcement is covered by each contract's unit tests (for example `test_update_kyc_registry_admin_only` and `test_create_invoice_admin_only` in `invoice-token`), not by this document. |
