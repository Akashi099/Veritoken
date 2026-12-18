# Event-Name Consistency Review

This review compares every contract event in the Veritoken contracts with the
names and payload shapes that the SDK, the event indexer, and the
documentation expect. It records where they disagree and recommends a fix for
each disagreement. Use it when you:

- subscribe to contract events from the SDK, the indexer, or your own service,
- add or change an event in a contract, or
- update an event table in the docs.

**Nothing in this review renames an event.** Event names and payloads are part
of what deployed contracts publish. Indexers and monitoring depend on them,
and changing one requires a redeploy. Each finding below gives a
recommendation for a maintainer to accept or reject.

## How events are shaped

Every event is published as `env.events().publish(topics, data)`:

- `topics[0]` is the event name. Almost every name is a `symbol_short!`, which
  limits it to 9 characters. The exceptions in `rwa-token` use `Symbol::new`.
- `topics[1..]` usually carries the addresses involved, so RPC topic filters
  can match them.
- `data` carries the payload: one value, a tuple, or `()`.

## Inventory

`—` means no extra topics. Addresses appear by role name.

### `kyc-registry`

| Method | Name | Extra topics | Data |
|---|---|---|---|
| `propose_admin` | `proposed` | — | `new_admin` |
| `accept_admin`, `add_admin` | `admin_add` | — | `new_admin` |
| `remove_admin` | `admin_rem` | — | `admin_to_remove` |
| `add_verifier` | `add_vrf` | — | `verifier` (only when newly added) |
| `remove_verifier` | *(none)* | | |
| `approve`, `approve_batch` (per subject) | `approved` | `subject` | `verifier` |
| `approve_batch` | `batch_app` | — | `subjects_count: u32` |
| `reject` | `rejected` | `subject` | `verifier` |
| `revoke`, `revoke_batch`, `revoke_all_by_verifier` (per subject) | `revoked` | `subject` | `verifier` |
| `revoke_all_by_verifier` | `bulk_rvkd` | — | `(verifier, revoked: u32)` |
| `update_tier` | `tier_upd` | `subject` | `new_tier: u32` |
| `compact_expiry_buckets` | `cpct_bkt` | — | `(before_day: u32, deleted: u32)` |
| `migrate_schema` | `migrated` | — | `(from: u32, to: u32)` |

### `compliance-engine`

| Method | Name | Extra topics | Data |
|---|---|---|---|
| `propose_admin` | `proposed` | — | `new_admin` |
| `accept_admin` | `admin_set` | — | `(old_admin, new_admin)` |
| `propose_rules` | `rules_prp` | — | `activate_at: u64` |
| `activate_rules` | `rules_act` | — | `()` |
| `set_rules` | `rules_wrn`, then `rules_set` | — | `()` each |
| `pause` / `unpause` | `paused` / `unpaused` | — | `()` |
| `add_to_blocklist` | `blocked` | — | `addr` |
| `remove_from_blocklist` | *(none)* | | |
| `add_to_allowlist` / `remove_from_allowlist` | `al_add` / `al_rem` | — | `addr` |
| `add_blocked_jurisdiction` / `remove_blocked_jurisdiction` | `jur_add` / `jur_rem` | — | `jurisdiction` |
| `deny_transfer` | `deny_xfr` | — | `(from, to, amount, reason)` |
| `append_policy_record` | `pol_note` | — | `()` |
| `set_tier_policy` / `clear_tier_policy` | `tier_pol` / `tier_clr` | — | `(from_tier, to_tier)` |
| `set_risk_config` | `risk_cfg` | — | `(max_score, default_score)` |
| `set_jurisdiction_risk_score` / `clear_jurisdiction_risk_score` | `risk_jur` / `risk_clr` | — | `(jurisdiction, score)` / `jurisdiction` |
| `migrate_schema` | `migrated` | — | `(from: u32, to: u32)` |

### Shared asset-token admin events (`token-helpers`)

`invoice-token`, `property-token`, and `carbon-credit-token` publish these
through `contracts/token-helpers`.

| Method | Name | Extra topics | Data |
|---|---|---|---|
| `propose_admin` | `proposed` | — | `new_admin` |
| `accept_admin` | `admin_set` | — | `(old_admin, new_admin)` |
| `update_kyc_registry` | `upd_kyc` | — | `new_registry` |
| `update_compliance_engine` | `upd_ce` | — | `new_engine` |

### `invoice-token`

| Method | Name | Extra topics | Data |
|---|---|---|---|
| constructor, `create_invoice` | `inv_crt` | — | `invoice_id` |
| `issue` | `issued` | `to` | `(invoice_id, amount, notification_webhook)` |
| `partial_settle`, `batch_settle` items | `p_settld` | — | `(invoice_id, settlement_amount)` |
| `settle` | `settled` | — | `(invoice_id, notification_webhook)` |
| `redeem` | `redeemed` | `from` | `(invoice_id, amount)` |
| `burn`, `burn_from` | `burn` | `from` | `(invoice_id, amount)` |
| `transfer`, `transfer_from` | `transfer` | `from`, `to` | `(invoice_id, amount)` |
| `approve` | `approve` | `from`, `spender` | `(invoice_id, amount, expiration_ledger)` |
| `update_meta` | `upd_meta` | — | `()` |
| `set_webhook` | `wh_set` / `wh_clear` | — | `(invoice_id, webhook)` / `invoice_id` |
| `append_journal_entry` | `jrn_add` | — | `(invoice_id, event_tag)` |
| `pause_lifecycle` / `unpause_lifecycle` | `lc_pause` / `lc_unpse` | — | `()` |
| `set_fee_recipient` | `fee_role` | — | `addr` |
| `set_fee_recipient_exempt` | `fee_xmpt` | — | `exempt: bool` |
| `transfer`, `transfer_from` (exempt fee recipient) | `fee_skip` | — | `recipient` |

### `property-token`

| Method | Name | Extra topics | Data |
|---|---|---|---|
| `mint` | `mint` | `to` | `shares: i128` |
| `transfer`, `transfer_from` | `transfer` | `from`, `to` | `shares: i128` |
| `approve` | `approve` | `from`, `spender` | `(amount, expiration_ledger)` |
| `buyback` | `buyback` | — | `(from, shares)` |
| `forced_transfer` | `frc_xfer` | `from`, `to` | `shares` |
| `update_meta` | `meta_upd` | — | `()` |
| `deposit_dividend` | `div_dep`, then `dist_chk` | — / `count` | `(amount, distribution_type)` / `(allocated, remainder, per_share_scaled)` |
| `claim_dividend` / `claim_rent_yield` / `claim_capital_return` | `div_claim` / `rent_clm` / `cap_clm` | `holder` | `amount` |
| `collect_dust_reserve` | `dust_clm` | — | `(to, dust)` |
| `migrate_schema`, `force_migrate_holder_checkpoint` | *(none)* | | |

### `carbon-credit-token`

| Method | Name | Extra topics | Data |
|---|---|---|---|
| `mint` | `mint` | `to` | `amount: i128` |
| `transfer` | `transfer` | `from`, `to` | `amount: i128` |
| `retire` | `retired` | `retiree` | `amount` |
| `retire_on_behalf` | `ret_obo` | `retiree` | `on_behalf_of` |
| `batch_retire` / `batch_retire_on_behalf` | `bt_retire` / `bt_ret_ob` | `retiree` | `total` |
| `append_retirement_receipt` | `app_rcpt` | `retiree` | `amount` |
| `update_meta` | `upd_meta` | — | `()` |

### `rwa-token`

The header table in `contracts/rwa-token/src/events.rs` is the reference for
this contract. The full list:

| Method | Name | Extra topics | Data |
|---|---|---|---|
| `transfer`, `transfer_from`, batch legs | `transfer` | `from`, `to` | `(amount, timestamp)` |
| `batch_transfer`, `batch_transfer_from` | `batch_xfer` (`Symbol::new`) | — | `count: u32` |
| `mint` | `mint` | `to` | `(amount, timestamp)` |
| `burn`, `burn_from` | `burn` | `from` | `(amount, timestamp)` |
| `approve` | `approve` | `from`, `spender` | `(amount, expiration_ledger)` |
| `freeze` / `unfreeze` | `freeze` / `unfreeze` | `addr` | `()` |
| `propose_admin` | `adm_clr` (only if a proposal was pending), then `adm_prp` | — | `()` / `(new_admin, nonce)` |
| `accept_admin`, `set_admin` (deprecated) | `adm_set` | — | `(old_admin, new_admin, nonce)` |
| `update_kyc_registry` / `update_compliance_engine` | `kyc_upd` / `ce_upd` | — | `(address, nonce)` |
| `assign_role` / `revoke_role` | `role_set` / `role_rev` | — | `(role, holder, nonce)` / `(role, nonce)` |
| `configure_recovery` | `rcv_cfg` | — | `(threshold, member_count)` |
| `propose_recovery` / `approve_recovery` | `rcv_prp` / `rcv_apv` | — | `(proposed_admin, expiry_ledger)` / `(approver, approval_count)` |
| `execute_recovery` / `cancel_recovery` | `rcv_exe` / `rcv_can` | — | `(old_admin, new_admin)` / `()` |
| `set_external_uri` | `ext_uri` / `ext_uri_cleared` (`Symbol::new`) | — | `uri` / `()` |
| `sync_kyc_status` | `kyc_stale` | `addr` | `(is_active, expiry)` |
| `migrate` | `migrated` | — | `(new_version: String, nonce: u64)` |
| `migrate_schema` | `migrated` | — | `(from: u32, to: u32)` |

## Cross-contract comparison

One concept, different names or payloads:

| Concept | `kyc-registry` | `compliance-engine` | Asset tokens (`token-helpers`) | `rwa-token` |
|---|---|---|---|---|
| Admin proposed | `proposed` (new) | `proposed` (new) | `proposed` (new) | `adm_prp` (new, nonce) |
| Admin changed | `admin_add` (new) | `admin_set` (old, new) | `admin_set` (old, new) | `adm_set` (old, new, nonce) |
| KYC registry pointer changed | — | — | `upd_kyc` | `kyc_upd` |
| Compliance engine pointer changed | — | — | `upd_ce` | `ce_upd` |
| Schema migration | `migrated` (u32, u32) | `migrated` (u32, u32) | none (property) | `migrated` (u32, u32) **and** (String, u64) |

| Concept | `invoice-token` | `property-token` | `carbon-credit-token` | `rwa-token` |
|---|---|---|---|---|
| Metadata updated | `upd_meta` | `meta_upd` | `upd_meta` | — |
| New supply | `issued` (invoice_id, amount, webhook) | `mint` shares | `mint` amount | `mint` (amount, ts) |
| `transfer` data | (invoice_id, amount) | shares | amount | (amount, ts) |
| `burn` data | (invoice_id, amount) | — | — | (amount, ts) |
| `approve` data | (invoice_id, amount, exp) | (amount, exp) | — | (amount, exp) |

## Findings

Every finding was **recorded, not changed**. The finding IDs are for
discussion in review.

### Consumers that do not match the contracts

**C-01. The SDK has topic constants that no contract emits.** In
`sdk/src/events.ts`:

| SDK constant | SDK value | What the contract emits |
|---|---|---|
| `TOPIC_KYC_APPROVED` | `kyc_apr` | `approved` (`kyc-registry`) |
| `TOPIC_KYC_REVOKED` | `kyc_rev` | `revoked` (`kyc-registry`) |
| `TOPIC_VERIFIER_ADDED` | `vfy_add` | `add_vrf` (`kyc-registry`) |
| `TOPIC_VERIFIER_REMOVED` | `vfy_rem` | nothing (see G-01) |
| `TOPIC_RECOVERY_APPROVED` | `rcv_apr` | `rcv_apv` (`rwa-token`) |
| `TOPIC_RECOVERY_CANCELLED` | `rcv_cnl` | `rcv_can` (`rwa-token`) |

A `getEvents` filter built from these constants returns nothing.
*Recommendation:* change the SDK values to match the contracts, because the
contracts are what is deployed. Treat it as a public-API change to the SDK,
with a changelog entry. Inside this repository the constants are only
re-exported from `sdk/src/index.ts`.

**C-02. Only some of the SDK's admin and registry constants exist in every
contract.** `TOPIC_ADMIN_PROPOSED` (`adm_prp`), `TOPIC_ADMIN_SET` (`adm_set`),
`TOPIC_KYC_UPDATED` (`kyc_upd`), and `TOPIC_CE_UPDATED` (`ce_upd`) match
`rwa-token` only. The compliance engine and asset tokens emit `proposed`,
`admin_set`, `upd_kyc`, and `upd_ce`. The KYC registry emits `admin_add`.
*Recommendation:* document in the SDK which contract each constant applies to,
or add the other names as separate constants.

**C-03. The SDK's typed decoders assume `rwa-token` payloads.**
`sdk/src/eventParser.ts` decodes `transfer`, `mint`, `burn`, and `approve`
from any contract with the `rwa-token` layout. For `invoice-token` events, the
first data element is `invoice_id`, so `amount` holds the invoice ID. For
`property-token` and `carbon-credit-token`, `transfer` and `mint` carry one
`i128`, so `timestamp` is `undefined`. Also, `adm_set` drops the `nonce`, and
`migrated` assumes `(u32, u32)` even though `rwa-token` `migrate` sends
`(String, u64)`. *Recommendation:* decode based on the source contract, or
restrict the typed decoders to `rwa-token` and return the others as unknown.

**C-04. The event indexer documents events that do not exist.**
`services/event-indexer/src/eventParser.ts` says it matches the contracts. It
lists `compliance_violation` and `kyc_change`, which no contract emits. It
reads `approve`'s expiration ledger from `topics[3]`, which no contract uses.
It treats `transfer`, `mint`, and `burn` data as one `i128`, which is only
true for `property-token` and `carbon-credit-token`. *Recommendation:* align
the indexer's header and parsers with the inventory above.

### Naming drift between contracts

**N-01. Admin handover uses three schemes** (see the comparison table).
Monitoring that watches `admin_set` misses KYC registry admin changes
(`admin_add`) and `rwa-token` changes (`adm_set`).

**N-02. Registry pointer updates** are `upd_kyc` / `upd_ce` on asset tokens
and `kyc_upd` / `ce_upd` on `rwa-token`.

**N-03. Metadata updates** are `upd_meta` on invoice and carbon tokens and
`meta_upd` on `property-token`.

**N-04. `migrated` has two payload shapes** in `rwa-token`: `migrate` and
`migrate_schema` share the name but send different data.

**N-05. Addresses are sometimes in data, not topics.** `property-token`
`buyback` (`from`) and `dust_clm` (`to`), and `kyc-registry` `bulk_rvkd`
(`verifier`), put the address in `data`. Elsewhere the affected address is a
topic. RPC topic filters cannot select these events by address.

**N-06. `invoice-token` uses `issued` for new supply.** The other tokens use
`mint`. This fits the invoice lifecycle naming and is listed for
completeness, not as an error.

*Recommendation for N-01 to N-05:* keep the existing names. Renaming breaks
deployed consumers. New events should reuse the existing name and payload when
the concept is the same, and should put affected addresses in topics.
Consumers should key on contract plus name, not name alone.

### State changes with no event

| ID | Method | Paired method that does emit |
|---|---|---|
| G-01 | `kyc-registry` `remove_verifier` | `add_verifier` → `add_vrf` |
| G-02 | `compliance-engine` `remove_from_blocklist` | `add_to_blocklist` → `blocked`; allowlist removal → `al_rem` |
| G-03 | `property-token` `migrate_schema`, `force_migrate_holder_checkpoint` | `kyc-registry`, `compliance-engine`, `rwa-token` `migrate_schema` → `migrated` |

For G-01 and G-02, verifier removal and blocklist removal are only visible
through state reads, or through the compliance engine's policy history for
G-02. *Recommendation:* adding these events is a contract change. Track it
separately from this review.

### Documentation drift

- **D-01.** The header table in `sdk/src/eventParser.ts` lists `adm_set` data
  as `(old, new)` and `migrated` as `(u32, u32)`. See C-03.
- **D-02.** The header table in `contracts/rwa-token/src/events.rs` leaves out
  `rcv_*`, `ext_uri`, `ext_uri_cleared`, and `batch_xfer`, which the same file
  emits.
- **D-03.** A comment in `rwa-token` `propose_admin` mentions an `adm_prop`
  event. The real name is `adm_prp`.

The Markdown files under `docs/` do not quote event names, apart from
[role-separation.md](role-separation.md#verifying-the-handover), which uses
the names in this inventory.

## Alternatives considered

- **Renaming contract events to one convention.** Not chosen. It changes what
  deployed contracts emit, needs redeployment, and breaks existing indexers.
  That is beyond this issue's scope.
- **Fixing the SDK constants and decoders in the same change.** Deferred. The
  values are exported public API, and a fix needs a maintainer decision and an
  SDK release note. C-01 to C-03 give the exact replacements.
- **Adding a test that compares SDK constants with contract events.** Deferred
  until C-01 is resolved, because it would fail today.

## How to reproduce this review

Run from the repository root:

```bash
# Every event name emitted per contract source file
for f in contracts/*/src/lib.rs contracts/rwa-token/src/events.rs; do
  echo "== $f"
  grep -n -A3 "events()" "$f" \
    | grep -o 'symbol_short!("[a-z_0-9]*")\|Symbol::new([^)]*)' | sort | uniq -c
done

# Topic names the SDK expects
grep -n 'export const TOPIC_' sdk/src/events.ts

# Topic names the indexer expects
grep -n 'KIND_SYMBOLS' -A8 services/event-indexer/src/eventParser.ts
```

For payloads, read the `publish(...)` call shown by `grep -n -A4 "events()"`
in each file.

## Validation record

| Field | Value |
|---|---|
| Date | 2026-12-17 |
| Scope | `contracts/*/src/lib.rs`, `contracts/rwa-token/src/events.rs`, `contracts/token-helpers/src/lib.rs`, `sdk/src/events.ts`, `sdk/src/eventParser.ts`, `services/event-indexer/src/eventParser.ts`, `docs/` |
| Method | Source review using the commands above. Each event's method was matched by reading the surrounding function. |
| Executed | Only the read-only `grep` commands above. No contract, SDK, or indexer code was changed or run for this review. |
| Environment limits | Events on a live network were not observed. Payload shapes come from source, not from decoded RPC output. |
