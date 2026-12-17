# Compliance Rule Inventory Template

Use this template to keep one inventory per deployment that answers: **which
compliance rules are live, which addresses and jurisdictions are blocked, is
the deployment paused, and who owns each decision?**

A deployment here means one `compliance-engine` contract on one network, plus
the asset tokens that point at it. Fill in one inventory for each, and refresh
it:

- after the first deployment;
- after every rule, blocklist, jurisdiction, tier-policy, or risk change
  (record the change itself in the
  [jurisdiction and blocklist change log](compliance-change-log-template.md));
- before and after each [pause drill](emergency-pause-drill.md);
- at the regular review interval the compliance owner sets.

Store filled inventories outside this repository, in an access-controlled
location. They contain addresses and governance details, not personal data.

---

## How to collect the values

Every command below only reads state; the Stellar CLI simulates it and submits
nothing. Shell variables follow the
[Incident Response Runbook prerequisites](incident-response.md#prerequisites).

```bash
CE="stellar contract invoke --id $CE_ID --source $ADMIN_KEY --network $NETWORK --"

$CE get_rules                         # all seven rule fields, including paused
$CE get_pending_proposal              # time-locked change waiting for activation, or none
$CE holder_count
$CE blocklist_count
$CE get_blocklist --page 0 --page_size 50     # repeat with page 1, 2, ... until empty
$CE allowlist_count
$CE get_allowlist --page 0 --page_size 50
$CE get_blocked_jurisdictions
$CE tier_policy_count
$CE get_risk_config
$CE policy_version_count
$CE get_current_policy_version
$CE schema_version
```

Per asset token:

```bash
stellar contract invoke --id "$RWA_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- compliance_engine
stellar contract invoke --id "$RWA_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- kyc_registry
stellar contract invoke --id "$RWA_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- max_supply
stellar contract invoke --id "$INVOICE_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- lifecycle_paused
stellar contract invoke --id "$PROPERTY_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- get_meta   # kyc_tier_required
# decimals() on each token: property and carbon return 0, invoice returns 7, rwa returns its configured value
```

### Values the contracts do not expose

These cannot be read back from the chain with a getter. Take them from the
deployment config and the canonical `deploy-manifest.json` (see
[deployment automation](deployment-automation.md)), and say where each came
from in the inventory:

| Value | Where to find it |
|---|---|
| Compliance-engine admin address | `initialize_args.admin` in the deployment config, resolved in the manifest |
| `rule_change_delay` | `initialize_args.rule_change_delay` in the deployment config (`0` on testnet, `86400` in the mainnet example) |
| KYC registry linked to the engine | `initialize_args.kyc_registry` in the deployment config, resolved in the manifest |
| Compliance engine and KYC registry linked to `invoice-token`, `property-token`, `carbon-credit-token` | Their `constructor_args`; these tokens have no getter for the links (`rwa-token` does) |
| Tier policies in force | `get_tier_policy --from_tier <a> --to_tier <b>` for each pair recorded in the change log; there is no function that lists all pairs. `4294967295` (`u32::MAX`) is the wildcard tier. |
| Jurisdiction risk scores | `get_jurisdiction_risk_score --jurisdiction <XX>` for each code recorded in the change log; there is no function that lists them |

---

## Rule field reference

`ComplianceRules` has seven fields. `set_rules` and `propose_rules` replace all
seven at once, so a change to one field must re-supply the other six
unchanged.

| Field | Unit | `0` / `false` means | Validated on write | Notes |
|---|---|---|---|---|
| `max_transfer_amount` | Raw base units of the calling token | No cap | Must be ≥ 0 | Compared against the raw amount of whichever token is calling. If several tokens with different `decimals()` share this engine, the same number is a very different real amount on each token. |
| `min_holding_period` | Seconds | Disabled | Must be ≤ 31,536,000 (365 days) | Applies to the **sender**, measured from when the engine registered it as a holder |
| `max_holding_period` | Seconds | Disabled | Not range-checked | Denies transfers **to** a recipient whose holder age has reached the limit. `scripts/admin/set-rules.sh` does not pass this field; set it with a direct `set_rules` or `propose_rules` call that includes all seven fields. |
| `max_holders` | Count | No cap | Must be ≥ current `holder_count` | Counts holders registered by every token that shares this engine |
| `require_same_jurisdiction` | Boolean | Off | — | Parties without a KYC record are denied while on |
| `paused` | Boolean | Not paused | — | See [what a pause does and does not stop](emergency-pause-drill.md#what-a-pause-does-and-does-not-stop) |
| `allowlist_mode` | Boolean | Off | — | While on, both parties must be allowlisted; the blocklist still wins |

Shared-engine effects to record as owner assumptions: when several asset tokens
point at one engine, they share its rules, blocklist, jurisdiction list,
`holder_count`, and each address's holder-since time. The testnet deployment
config links all four asset tokens to one engine.

---

## Template

Copy this block for each deployment.

````markdown
## Compliance inventory: <DEPLOYMENT NAME>

| Field | Value | Source (command, manifest, or decision record) |
|---|---|---|
| Inventory date (UTC) | | |
| Prepared by (role) | | |
| Reviewed by (role) | | |
| Network | | |
| Compliance engine contract ID | | manifest |
| Engine `schema_version` | | `schema_version` |
| Policy version at time of inventory | | `policy_version_count`, `get_current_policy_version` |

### Linked contracts

| Contract | Contract ID | Compliance engine it points at | KYC registry it points at | `decimals()` | Source |
|---|---|---|---|---|---|
| kyc-registry | | — | — | — | manifest |
| rwa-token | | | | | getters |
| invoice-token | | | | 7 | config / manifest |
| property-token | | | | 0 | config / manifest |
| carbon-credit-token | | | | 0 | config / manifest |

### Transfer limits

| Rule | Live value | Intended value | Real-world meaning per token | Owner |
|---|---|---|---|---|
| `max_transfer_amount` | | | | |
| `max_holders` (live `holder_count`: ) | | | | |
| `require_same_jurisdiction` | | | | |
| `allowlist_mode` (allowlist size: ) | | | | |
| `property-token` `kyc_tier_required` | | | | |
| `rwa-token` `max_supply` | | | | |

### Holding periods

| Rule | Live value (seconds) | Human-readable | Intended value | Owner |
|---|---|---|---|---|
| `min_holding_period` | | | | |
| `max_holding_period` | | | | |

### Blocklists

| List | Count | Where the full list is kept | Last change-log entry | Owner |
|---|---|---|---|---|
| Address blocklist | | | | |
| Blocked jurisdictions | | (list codes inline) | | |
| Tier policies | `tier_policy_count`: | (list pairs inline) | | |
| Risk config | `max_score` / `default_score`: | (list scored jurisdictions inline) | | |

### Pause state

| Item | Live value | Expected | Notes |
|---|---|---|---|
| `paused` (compliance engine) | | | |
| `lifecycle_paused` (invoice-token) | | | |
| Pending rules proposal | none / `activate_at` = | | Its `paused` value: |
| Last pause drill (date, record ID) | | | |

### Owner assumptions

| Assumption | Value | Confirmed by (role, date) |
|---|---|---|
| Who holds the compliance-engine admin key (role, custody method) | | |
| Engine admin address | | manifest |
| Who approves rule, list, and pause changes | | |
| Who may give the unpause decision | | |
| `rule_change_delay` (seconds) | | config |
| When the `set_rules` emergency path (no time-lock) may be used | | |
| How a pending proposal is handled during a pause | | |
| Tokens that share this engine, and how `max_transfer_amount` and `max_holders` were chosen for them | | |
| KYC verifier list owner | | |
| Pause drill frequency | | |
| Inventory review frequency | | |

### Discrepancies

| Item | Live | Intended | Action and change-log reference |
|---|---|---|---|
| | | | |
````

---

## Example (synthetic)

All values are synthetic. Contract IDs and addresses are shortened
placeholders.

| Rule | Live value | Intended value | Real-world meaning per token | Owner |
|---|---|---|---|---|
| `max_transfer_amount` | 1000 | 1000 | 1,000 property shares; 1,000 carbon tonnes; 0.0001 invoice tokens (7 decimals) | Compliance lead |
| `max_holders` (live `holder_count`: 212) | 500 | 500 | Up to 500 distinct holders across all four tokens | Compliance lead |

| Rule | Live value (seconds) | Human-readable | Intended value | Owner |
|---|---|---|---|---|
| `min_holding_period` | 604800 | 7 days | 604800 | Compliance lead |
| `max_holding_period` | 0 | Disabled | 0 | Compliance lead |

| Item | Live value | Expected | Notes |
|---|---|---|---|
| `paused` (compliance engine) | false | false | |
| Pending rules proposal | none | none | |
| Last pause drill | 2026-11-20, `DRILL-2026-04` | Within 90 days | |

| Discrepancies | Live | Intended | Action and change-log reference |
|---|---|---|---|
| `max_transfer_amount` on invoice-token | 0.0001 tokens | 1,000 tokens | Raise with the compliance owner. One engine cannot set different caps per token; consider a separate engine for invoice-token. |

---

## Validation record

| Item | Value |
|---|---|
| Source revision reviewed | `main` at `8b4aea5` |
| Rule fields and limits | `ComplianceRules` and `validate_rules` in `contracts/compliance-engine/src/lib.rs` |
| Getter names and arguments | Checked against the `pub fn` signatures in `contracts/*/src/lib.rs` (`get_blocklist` and `get_allowlist` take `page` and `page_size`) |
| `decimals()` values | `property-token` and `carbon-credit-token` return 0; `invoice-token` returns 7; `rwa-token` returns its configured value |
| Shared-engine linkage | `deployment/config.testnet.json` links all four asset tokens to one `compliance_engine` |
| `set-rules.sh` coverage | The script's `--rules` JSON contains six of the seven fields; `max_holding_period` is absent |
| Network behavior | Not exercised. No testnet or mainnet reads were made for this template. |
