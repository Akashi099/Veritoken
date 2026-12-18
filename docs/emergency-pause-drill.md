# Emergency Pause and Unpause Drill

This guide is a repeatable rehearsal of the
[Emergency Pause](incident-response.md#1-emergency-pause) procedure in the
Incident Response Runbook. It defines who takes part, what each participant
does, which evidence to keep, and how to confirm afterwards that the deployment
is back in its pre-drill state.

The runbook is the procedure for a **real** incident. This guide is for
**practicing** it, so the team can pause within the runbook's 5-minute target
and unpause without side effects.

---

## Where to run a drill

| Level | Environment | Network calls | Purpose |
|---|---|---|---|
| 1. Local rehearsal | Your machine | None | Confirm the pause behavior with the unit tests and walk through the steps as a tabletop exercise |
| 2. Live drill | Testnet, or a local standalone network ([Docker environment](docker-environment.md)) | Yes | Time the full procedure with real keys, the CLI, and the Admin frontend |
| 3. Mainnet | Production | Yes | **Do not run a live pause drill on mainnet** unless the business and compliance owners have explicitly approved it and holders have been notified. A mainnet pause halts real holders' transfers. |

Level 1 rehearsal commands (no network, no funded identity):

```bash
cargo test -p compliance-engine --features testutils pause
cargo test -p rwa-token --features testutils pause
```

These run the existing pause tests: for example,
`test_pause_cycle_allow_deny_allow_via_evaluate_transfer`,
`test_pause_then_set_rules_keeps_pause_flag`, and
`test_pause_unpause_roundtrip_changes_decision_and_appends_policy_records`.

---

## Participants

At least **two people** are required: the person who pauses must not be the
only person who confirms the pause.

| Role | Responsibility | Can be combined with |
|---|---|---|
| Drill lead | Announces the drill window, starts the clock, runs the checklist, declares the end | Scribe |
| Pause operator | Holds the compliance-engine admin identity; runs `pause` and `unpause` | No other role |
| Verifier | Independently reads contract state and confirms each step | Communications owner |
| Compliance owner | Approves running the drill and gives the unpause decision, as in a real incident | Drill lead |
| Communications owner | Drafts (does not send) the holder notice from the [runbook template](incident-response.md#5-holder-communication) | Verifier |
| Scribe | Fills in the [drill record](#drill-record-template) and stores evidence | Drill lead |

The compliance engine has one admin address, and only it can sign `pause` and
`unpause`. If that admin sits behind a multisig or custody service, include
every required signer in the drill and time how long it takes to collect
their signatures.

---

## What a pause does and does not stop

`pause` sets `paused: true` in the compliance engine's rules. Asset tokens see
it only on code paths that consult the engine, so a pause is **not** a full
freeze of every contract function. The verifier uses this table to choose test
calls and to recognize the expected error. Error codes are explained in the
[error-code catalog](contract-error-catalog.md#transfer-denials-across-asset-tokens).

| Contract | Blocked while paused (expected error) | Not blocked by the compliance pause |
|---|---|---|
| `rwa-token` | `transfer`, `transfer_from`, batch transfers (`#3 TransferBlocked`); `mint` to an address with zero balance (`#3`) | `mint` to an existing holder, `burn`, `burn_from` |
| `invoice-token` | `transfer`, `transfer_from`, `redeem`, `burn`, `burn_from` (`#11 TransferBlocked`) | `issue`, `settle`, `partial_settle` (use `pause_lifecycle` for settlement; see below) |
| `property-token` | `mint`, `transfer`, `transfer_from`, `forced_transfer` (`#7 CompliancePaused`) | `buyback`, `deposit_dividend`, `claim_dividend` |
| `carbon-credit-token` | `mint`, `transfer` (`#4 CompliancePaused`); `retire`, `retire_on_behalf`, `batch_retire`, `batch_retire_on_behalf` (`#6 TransferBlocked`) | Read-only calls |
| `compliance-engine` | `evaluate_transfer` returns `Deny(CompliancePaused)`; `can_transfer` returns `false` | All admin configuration calls still work |

If the incident requires stopping any of the "not blocked" paths, the drill
should note that a pause alone does not cover it.

### Settlement-only pause (invoice-token)

`invoice-token` has a separate `pause_lifecycle` / `unpause_lifecycle` switch
that blocks `settle`, `partial_settle`, and `redeem` with
`#19 LifecyclePaused`, and does not block transfers. Drill it the same way,
reading `lifecycle_paused` instead of `get_rules`.

---

## Hazards to check before and during a pause

Both of these come from the compliance engine source and can silently undo a
pause.

1. **`set_rules` replaces the whole rule set, including `paused`.** Any rules
   update made while paused must pass `"paused": true`, or it unpauses the
   engine. `scripts/admin/set-rules.sh` takes `paused` as its fifth argument.
2. **`activate_rules` is permissionless and also replaces `paused`.** Once a
   pending proposal's `activate_at` has passed, **anyone** can call
   `activate_rules`, and the proposal's own `paused` value (set when it was
   proposed) becomes live. A proposal made before the pause usually has
   `"paused": false`. Before the drill, read `get_pending_proposal`. If a
   proposal is pending, the team must agree beforehand how it will be handled
   during a real incident, and record that decision in the
   [rule inventory](compliance-rule-inventory-template.md).

---

## Drill procedure

The shell variables follow the
[Incident Response Runbook prerequisites](incident-response.md#prerequisites).
Reads are simulated by the Stellar CLI and do not submit transactions.

### Before the drill (T-1 day to T-15 min)

- [ ] Compliance owner approves the drill and its window; the window is announced.
- [ ] Contract IDs are taken from the deployment manifest, not from memory.
- [ ] Pause operator confirms the admin identity is available and funded on the drill network.
- [ ] Two synthetic, KYC-approved test holders exist on the drill network, and at least one holds a balance on an asset token.
- [ ] Verifier records the baseline:

```bash
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- get_rules
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- get_pending_proposal
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- policy_version_count
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- holder_count
stellar contract invoke --id "$INVOICE_ID" --source "$ADMIN_KEY" --network "$NETWORK" -- lifecycle_paused
stellar contract invoke --id "$CE_ID" --source "$ADMIN_KEY" --network "$NETWORK" \
  -- evaluate_transfer --from "G...TEST_HOLDER_A" --to "G...TEST_HOLDER_B" --amount 1
```

The baseline `evaluate_transfer` should return `Allow`. If it does not, record
the deny reason; the post-drill check compares against it.

### Pause (T0 to T+5 min)

1. **T0.** Drill lead declares "pause drill start" and records the time.
2. Pause operator runs the pause, with either the CLI
   (`bash scripts/veritoken-cli.sh compliance pause`, or the direct
   `stellar contract invoke ... -- pause` from the runbook) or the Admin
   frontend (**Admin → Emergency Controls → Pause All Transfers**). Record the
   transaction hash and the time it was confirmed.
3. Verifier, independently:
   - `get_rules` shows `"paused": true`.
   - `evaluate_transfer` for the test holders returns `Deny(CompliancePaused)`.
   - A simulated transfer on one asset token fails with the code from the
     table above, for example on `property-token`:

     ```bash
     stellar contract invoke --id "$PROPERTY_ID" --source "$TEST_HOLDER_A_KEY" --network "$NETWORK" \
       -- transfer --from "G...TEST_HOLDER_A" --to "G...TEST_HOLDER_B" --shares 1
     # Expected: Error(Contract, #7). The simulation fails, so nothing is submitted.
     ```

   - The Admin frontend shows the paused state.
4. Drill lead records **time to pause** (T0 to the verifier's confirmation)
   and compares it with the 5-minute target.
5. Communications owner drafts the holder notice. On testnet, do not send it.

### Hold

Keep the pause in place long enough to check the [hazards](#hazards-to-check-before-and-during-a-pause):
confirm `get_pending_proposal` is unchanged and no one has run `set_rules`.

### Unpause

1. Compliance owner gives the unpause decision; the scribe records who gave it and when.
2. Pause operator runs `unpause` (CLI or **Unpause Transfers** in the Admin
   frontend) and records the transaction hash.
3. Verifier runs the [post-drill verification](#post-drill-verification).
4. Drill lead declares "pause drill end" and records the time.

---

## Post-drill verification

Every item must pass before the drill is closed. If one fails, treat it as a
finding: do not "fix" it silently.

| # | Check | Command or method | Pass condition |
|---|---|---|---|
| 1 | Engine is unpaused | `get_rules` | `"paused": false` |
| 2 | No other rule changed | `get_rules` | Every other field equals the baseline |
| 3 | Exactly two policy records added | `policy_version_count` | Baseline + 2 |
| 4 | The two records are the pause and unpause | `get_policy_history --start <baseline count> --limit 2` | `change_kind` values `Pause`, then `Unpause` |
| 5 | Pending proposal unchanged | `get_pending_proposal` | Same as the baseline |
| 6 | Holder count unchanged | `holder_count` | Same as the baseline (unless the drill moved test tokens on purpose) |
| 7 | Invoice lifecycle switch unchanged | `lifecycle_paused` | Same as the baseline |
| 8 | Transfers evaluate as before | `evaluate_transfer` for the test holders | Same result as the baseline (normally `Allow`) |
| 9 | Frontend reflects state | Admin page | Not paused |
| 10 | Admin identity unchanged | Deployment record | No admin transfer was proposed or accepted during the drill |

---

## Evidence to retain

Store drill evidence with the deployment's operational records, outside this
repository. Keep it for at least as long as your organization keeps incident
records.

Keep:

- The completed [drill record](#drill-record-template).
- Transaction hashes for `pause` and `unpause` (and `pause_lifecycle` /
  `unpause_lifecycle` if drilled).
- Baseline and post-drill outputs of `get_rules`, `get_pending_proposal`,
  `policy_version_count`, `holder_count`, `lifecycle_paused`, and
  `evaluate_transfer`.
- The two new `get_policy_history` entries.
- The failed-transfer simulation output showing the expected error code.
- Timestamps for T0, pause confirmed, unpause decision, unpause confirmed, and
  drill end.
- Screenshots of the Admin frontend before, during, and after, if the frontend
  was used.
- The draft holder notice.
- Findings and their owners.

Do **not** keep: secret keys, seed phrases, wallet exports, or real holder
names. Record identities by public address or by Stellar CLI identity alias
only, and use synthetic test holders.

---

## Drill record template

```markdown
### Pause drill <DRILL-ID>

| Field | Value |
|---|---|
| Drill ID | |
| Level | Local rehearsal / Testnet / Standalone / Mainnet (approval reference required) |
| Compliance engine contract ID | |
| Drill lead | |
| Pause operator (public address) | |
| Verifier | |
| Compliance owner (unpause decision) | |
| Communications owner | |
| Scribe | |
| T0 declared (UTC) | |
| Pause transaction hash | |
| Pause confirmed by verifier (UTC) | |
| Time to pause (target: 5 min) | |
| Method | CLI / Admin frontend |
| Expected error observed (contract, code) | |
| Unpause decision (who, UTC) | |
| Unpause transaction hash | |
| Unpause confirmed (UTC) | |
| Post-drill checks 1–10 | Pass / Fail (list failures) |
| Findings and owners | |
| Next drill due | |
```

---

## Validation record

| Item | Value |
|---|---|
| Source revision reviewed | `main` at `8b4aea5` |
| Pause scope table | Derived from the compliance-engine checks in each asset token (`contracts/*/src/lib.rs`, `contracts/rwa-token/src/compliance.rs`, `contracts/token-helpers/src/lib.rs`) |
| Hazards | `set_rules` and `activate_rules` both overwrite the stored `ComplianceRules`, including `paused` (`contracts/compliance-engine/src/lib.rs`); the first is also covered by `test_pause_then_set_rules_keeps_pause_flag` |
| Level 1 commands | `cargo test -p compliance-engine --features testutils pause` and `cargo test -p rwa-token --features testutils pause`, run locally on macOS; both pass |
| Environment limit | At this revision, the `property-token`, `carbon-credit-token`, and `invoice-token` unit-test targets do not compile, so their pause tests are not part of the Level 1 commands. The contracts themselves build. |
| Network behavior | Not exercised. No testnet or mainnet pause was performed for this guide; record the first live drill using the template above. |

**Assumptions.**

- Contract IDs come from the deployment manifest written by
  `scripts/deploy.sh` (see [deployment automation](deployment-automation.md)).
- Drill frequency is set by the deployment's compliance owner and recorded in
  the [rule inventory](compliance-rule-inventory-template.md); this guide does
  not prescribe one.
