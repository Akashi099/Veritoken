/**
 * ComplianceConfigIOPage — Issue #436
 *
 * Export the current compliance configuration to a versioned JSON file and
 * import a previously saved file to preview and restore rules.
 */

import { useState, useRef } from "react";
import { PageHeader, Card } from "../components/ui";
import WalletGuard from "../components/WalletGuard";
import ConfirmDialog from "../components/ConfirmDialog";
import HelpPanel from "../components/HelpPanel";
import { useToast } from "../lib/toast";
import { readApi } from "../lib/readApi";
import { contracts } from "../lib/contracts/index";
import {
  exportConfig,
  downloadConfigJson,
  parseConfigJson,
  configToRules,
  type ComplianceConfigExport,
} from "../lib/complianceConfig";
import {
  createSnapshot,
  addSnapshot,
  removeSnapshot,
  listSnapshots,
  type AdminSnapshot,
} from "../lib/snapshots";
import { useNetworkStore } from "../lib/networkStore";
import type { ComplianceRules, TierPolicy } from "../types";

// ── Help content ──────────────────────────────────────────────────────────────

const HELP_ITEMS = [
  {
    heading: "What does Export do?",
    body: "Reads the current compliance rules and tier policies from the on-chain contract and saves them as a versioned JSON file. No write transaction is needed.",
  },
  {
    heading: "What does Import do?",
    body: "Loads a JSON file for preview. Confirm review prepares values locally and sends no transaction. Manually enter supported rule fields in Admin for a separate authorized save; this page does not populate that form. Tier policies and risk config require separate supported contract calls. Proposed rules need activation after their delay.",
  },
  {
    heading: "When would I use this?",
    body: "Back up your policy before testing changes, move settings from Testnet to Mainnet, or share a standard policy template with another team.",
  },
  {
    heading: "Is the paused flag included?",
    body: "Yes — the exported file captures the paused flag. Import and Apply here do not change transfers. Saving paused=true on-chain from the Admin page pauses transfers checked by that compliance engine; a proposal requires separate activation after its delay.",
  },
  {
    heading: "How do state snapshots and restore work? (issue #448)",
    body: "Take snapshot now stores rules, tier policies, risk config, and up to the first 50 blocklisted addresses in this browser. Restore loads only the configuration preview; it does not restore the blocklist or write on-chain. To reverse a later on-chain change, review the earlier values and submit separate authorized transactions. Snapshots are not shared across devices.",
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function RuleRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.4rem 0", borderBottom: "1px solid var(--border)" }}>
      <span style={{ fontSize: "0.845rem", color: "var(--text-muted)" }}>{label}</span>
      <span style={{ fontSize: "0.845rem", fontFamily: "monospace" }}>{value}</span>
    </div>
  );
}

function ConfigPreview({ config }: { config: ComplianceConfigExport }) {
  const r = config.rules;
  const tierLabel = (n: number) => ["Basic", "Accredited", "Institutional"][n] ?? `T${n}`;
  return (
    <div>
      <div style={{ marginBottom: "0.6rem" }}>
        <span style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-faint)" }}>
          {config.label} · {config.network} · {new Date(config.exportedAt).toLocaleString()}
        </span>
      </div>
      <RuleRow label="Max transfer amount" value={r.max_transfer_amount === "0" ? "Unlimited" : `${r.max_transfer_amount} stroops`} />
      <RuleRow label="Min holding period" value={r.min_holding_period === "0" ? "None" : `${r.min_holding_period} seconds`} />
      <RuleRow label="Max holding period" value={r.max_holding_period === "0" ? "Unlimited" : `${r.max_holding_period} seconds`} />
      <RuleRow label="Max holders" value={r.max_holders === 0 ? "Unlimited" : String(r.max_holders)} />
      <RuleRow label="Require same jurisdiction" value={r.require_same_jurisdiction ? "Yes" : "No"} />
      <RuleRow label="Allowlist mode" value={r.allowlist_mode ? "On" : "Off"} />
      <RuleRow label="Transfers paused" value={r.paused ? "⚠ Yes" : "No"} />

      {config.tierPolicies.length > 0 && (
        <div style={{ marginTop: "1rem" }}>
          <p style={{ fontSize: "0.78rem", fontWeight: 600, marginBottom: "0.5rem", color: "var(--text-faint)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Tier policies ({config.tierPolicies.length})
          </p>
          {config.tierPolicies.map((e, i) => (
            <div key={i} style={{ fontSize: "0.82rem", color: "var(--text-muted)", padding: "0.3rem 0", borderBottom: "1px solid var(--border)" }}>
              {tierLabel(e.fromTier)} → {tierLabel(e.toTier)}: {e.policy.blocked ? "Blocked" : `limit ${e.policy.max_transfer_amount === "0" ? "inherited" : e.policy.max_transfer_amount}`}
            </div>
          ))}
        </div>
      )}

      {config.riskConfig && (
        <div style={{ marginTop: "1rem" }}>
          <p style={{ fontSize: "0.78rem", fontWeight: 600, marginBottom: "0.5rem", color: "var(--text-faint)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Risk config
          </p>
          <RuleRow label="Max score" value={String(config.riskConfig.max_score)} />
          <RuleRow label="Default score" value={String(config.riskConfig.default_score)} />
        </div>
      )}
    </div>
  );
}

// ── File scope explanation (issue #1073) ─────────────────────────────────────

/**
 * Describes exactly what the exported file contains (mirrors
 * `ComplianceConfigExport` in lib/complianceConfig.ts) and that importing it
 * prepares configuration only — activation is a separate on-chain step.
 */
export function ConfigFileExplainer() {
  return (
    <section
      aria-labelledby="config-file-explainer-heading"
      data-testid="config-file-explainer"
      style={{
        borderRadius: 10,
        border: "1px solid var(--border)",
        background: "var(--surface-2)",
        padding: "0.85rem 1rem",
        fontSize: "0.845rem",
        lineHeight: 1.5,
      }}
    >
      <h2 id="config-file-explainer-heading" style={{ fontSize: "0.9rem", fontWeight: 600, margin: "0 0 0.4rem" }}>
        What the file contains
      </h2>
      <p style={{ margin: "0 0 0.4rem" }}>
        Policy values: the compliance rules (including the paused flag), tier transfer policies, and
        risk config. It also records environment metadata — the export label, the source network, the
        export timestamp, and a format version. Blocklisted addresses are not included.
      </p>
      <p style={{ margin: 0 }}>
        <strong>Importing does not activate a policy.</strong> Import and review here only load the
        settings for review; no transaction is sent. Changes take effect on-chain only when an admin
        manually enters and saves supported rule values in the Compliance Rules form on the Admin page.
        This page does not populate that form. Tier policies and risk config require separate
        supported contract calls; the Admin form does not restore them. Proposals require
        separate activation after their delay.
      </p>
    </section>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ComplianceConfigIOPage() {
  const { addToast } = useToast();
  const { network } = useNetworkStore();
  const fileRef = useRef<HTMLInputElement>(null);

  // Export state
  const [exportLoading, setExportLoading] = useState(false);
  const [exportLabel, setExportLabel] = useState("Compliance config");

  // Import state
  const [importedConfig, setImportedConfig] = useState<ComplianceConfigExport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [applyLoading, setApplyLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Snapshot state (issue #448)
  const [snapshots, setSnapshots] = useState<AdminSnapshot[]>(() => listSnapshots());
  const [snapshotLabel, setSnapshotLabel] = useState("Snapshot");
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

  // ── Export ──────────────────────────────────────────────────────────────
  const handleExport = async () => {
    setExportLoading(true);
    try {
      const [compSnap, polSnap] = await Promise.all([
        readApi.complianceSnapshot(),
        readApi.policySnapshot(),
      ]);
      if (!compSnap.rules) throw new Error("Compliance rules not available — is the contract deployed?");
      const cfg = exportConfig(
        compSnap.rules,
        polSnap.tierPolicies,
        polSnap.riskConfig,
        { label: exportLabel.trim() || "Compliance config", network },
      );
      downloadConfigJson(cfg);
      addToast("Configuration exported successfully.", "success");
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Export failed.", "error");
    } finally {
      setExportLoading(false);
    }
  };

  // ── Snapshots (issue #448) ────────────────────────────────────────────────
  const handleTakeSnapshot = async () => {
    setSnapshotLoading(true);
    try {
      const [compSnap, polSnap, blocklist] = await Promise.all([
        readApi.complianceSnapshot(),
        readApi.policySnapshot(),
        contracts.compliance.getBlocklist(0, 50),
      ]);
      if (!compSnap.rules) throw new Error("Compliance rules not available — is the contract deployed?");
      const snapshot = createSnapshot(
        snapshotLabel.trim() || "Snapshot",
        network,
        compSnap.rules,
        polSnap.tierPolicies,
        polSnap.riskConfig,
        blocklist,
      );
      addSnapshot(snapshot);
      setSnapshots(listSnapshots());
      addToast("Snapshot captured.", "success");
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Snapshot failed.", "error");
    } finally {
      setSnapshotLoading(false);
    }
  };

  const handleDeleteSnapshot = (id: string) => {
    removeSnapshot(id);
    setSnapshots(listSnapshots());
    if (previewId === id) setPreviewId(null);
  };

  const handleRestoreSnapshot = (snapshot: AdminSnapshot) => {
    setImportError(null);
    setImportedConfig(snapshot.config);
    addToast("Snapshot loaded for review only. No on-chain state or blocklist changed.", "info");
  };

  // ── Import (file pick) ──────────────────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    setImportedConfig(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const result = parseConfigJson(text);
      if (!result.ok) {
        setImportError(result.error);
      } else {
        setImportedConfig(result.config);
      }
    };
    reader.readAsText(file);
    // Reset input so same file can be re-picked
    e.target.value = "";
  };

  // ── Apply ───────────────────────────────────────────────────────────────
  const handleApply = async () => {
    if (!importedConfig) return;
    setApplyLoading(true);
    try {
      // Convert the imported config back to typed rules for display confirmation.
      // Actual on-chain write uses the existing AdminPage flow; here we surface
      // the parsed rules so the user can copy-paste values or copy them programmatically.
      const _rules: ComplianceRules = configToRules(importedConfig);
      const _tierPolicies: TierPolicy[] = importedConfig.tierPolicies.map((e) => ({
        blocked: e.policy.blocked,
        max_transfer_amount: BigInt(e.policy.max_transfer_amount),
        min_from_tier: e.policy.min_from_tier,
        min_to_tier: e.policy.min_to_tier,
      }));
      // Suppress unused-variable warnings from strict TS
      void _rules;
      void _tierPolicies;
      // NOTE: submitting rules on-chain is handled by the existing AdminPage write path.
      // This page surfaces the config for review; a future iteration will wire the
      // write call directly from here once multi-step form support is added.
      addToast("Review prepared. No transaction sent; manually enter supported rules on the Admin page.", "success");
      setConfirmOpen(false);
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Apply failed.", "error");
    } finally {
      setApplyLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <PageHeader
        eyebrow="Compliance · Config I/O"
        title="Export & Import Configuration"
        description="Back up the current compliance policy, share it across environments, or restore a previously saved configuration."
      />

      <div style={{ display: "grid", gap: "1.25rem" }}>
        <ConfigFileExplainer />

        {/* ── Export card ──────────────────────────────────────────────── */}
        <Card title="Export current configuration" subtitle="Downloads the live compliance rules and tier policies as a JSON file.">
          <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div className="field">
              <label htmlFor="export-label">Export label</label>
              <input
                id="export-label"
                type="text"
                value={exportLabel}
                onChange={(e) => setExportLabel(e.target.value)}
                placeholder="e.g. Testnet staging — 2026-Q3"
                maxLength={80}
              />
            </div>
            <button
              onClick={handleExport}
              disabled={exportLoading}
              style={{ alignSelf: "flex-start" }}
            >
              {exportLoading ? "Fetching…" : "↓ Download JSON"}
            </button>
          </div>
        </Card>

        {/* ── Import card ──────────────────────────────────────────────── */}
        <Card title="Import configuration" subtitle="Load a JSON file for review. No on-chain changes are made here.">
          <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            {/* Hidden file input */}
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              style={{ display: "none" }}
              aria-label="Select compliance config JSON file"
            />
            <button
              className="btn-ghost"
              onClick={() => fileRef.current?.click()}
              style={{ alignSelf: "flex-start" }}
            >
              ↑ Select JSON file
            </button>

            {importError && (
              <p role="alert" style={{ fontSize: "0.845rem", color: "var(--danger, #f87171)" }}>
                {importError}
              </p>
            )}

            {importedConfig && (
              <>
                <p role="status" className="muted">
                  File parsed. Review every value before use; parsing does not verify contract
                  limits, permissions, current chain state, or transfer eligibility.
                  Source network: {importedConfig.network}; selected network: {network}.
                  No settings have been applied on-chain.
                </p>
                <div
                  style={{
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    background: "var(--surface-2)",
                    padding: "0.85rem 1rem",
                  }}
                >
                  <ConfigPreview config={importedConfig} />
                </div>

                <WalletGuard message="Connect your wallet to confirm configuration review.">
                  <button
                    onClick={() => setConfirmOpen(true)}
                    disabled={applyLoading}
                    style={{ alignSelf: "flex-start" }}
                  >
                    Review for {network} (no transaction)
                  </button>
                </WalletGuard>
              </>
            )}
          </div>
        </Card>

        {/* ── State snapshots card (issue #448) ───────────────────────── */}
        <Card
          title="State Snapshots"
          subtitle="Capture a local configuration preview and up to 50 blocklisted addresses. Restore does not write on-chain."
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div style={{ display: "flex", gap: "0.6rem", alignItems: "flex-end", flexWrap: "wrap" }}>
              <div className="field" style={{ flex: 1, minWidth: 200, margin: 0 }}>
                <label htmlFor="snapshot-label">Snapshot label</label>
                <input
                  id="snapshot-label"
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  placeholder="e.g. Pre-migration baseline"
                  maxLength={80}
                />
              </div>
              <button onClick={handleTakeSnapshot} disabled={snapshotLoading}>
                {snapshotLoading ? "Capturing…" : "Take snapshot now"}
              </button>
            </div>

            {snapshots.length === 0 ? (
              <p className="muted" style={{ fontSize: "0.845rem" }}>
                No snapshots yet. Snapshots are stored in this browser only.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                {snapshots.map((s) => (
                  <div key={s.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.7rem 0.85rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>{s.label}</div>
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                          {s.network} · {new Date(s.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: "0.4rem" }}>
                        <button
                          className="btn-ghost"
                          style={{ fontSize: "0.78rem", padding: "0.3rem 0.7rem" }}
                          onClick={() => setPreviewId(previewId === s.id ? null : s.id)}
                        >
                          {previewId === s.id ? "Hide" : "Preview"}
                        </button>
                        <WalletGuard>
                          <button
                            style={{ fontSize: "0.78rem", padding: "0.3rem 0.7rem" }}
                            onClick={() => handleRestoreSnapshot(s)}
                          >
                            Restore
                          </button>
                        </WalletGuard>
                        <button
                          className="btn-danger"
                          style={{ fontSize: "0.78rem", padding: "0.3rem 0.7rem" }}
                          onClick={() => handleDeleteSnapshot(s.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    {previewId === s.id && (
                      <div style={{ marginTop: "0.75rem", borderTop: "1px solid var(--border)", paddingTop: "0.75rem" }}>
                        <ConfigPreview config={s.config} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* ── Help panel ───────────────────────────────────────────────── */}
        <HelpPanel title="How does Config I/O work?" items={HELP_ITEMS} />
      </div>

      {/* Confirm dialog */}
      <ConfirmDialog
        open={confirmOpen}
        title="Review compliance configuration"
        description={
          importedConfig?.rules.paused
            ? "This config has paused=true. Confirming here only prepares values for review. A later on-chain save can pause transfers; a proposal requires activation after its delay. No transaction or automatic rollback is provided here."
            : "Confirming here only prepares values for review. Manually enter supported rules on the Admin page to submit a separate transaction. No form is populated and no on-chain change or automatic rollback occurs here."
        }
        confirmLabel={applyLoading ? "Preparing…" : "Confirm review"}
        onConfirm={handleApply}
        onCancel={() => setConfirmOpen(false)}
        danger={Boolean(importedConfig?.rules.paused)}
      />
    </div>
  );
}
