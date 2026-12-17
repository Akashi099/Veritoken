/**
 * DraftReviewPage — issue #686 (Drafts)
 *
 * Route: /draft-review
 *
 * Gives users an explicit place to inspect every saved draft across all flows,
 * then resume, delete, or export each one. This replaces the previously
 * implicit pattern where a draft only surfaced on the specific page it
 * originated from (via DraftBanner).
 *
 * Behaviour
 * ─────────
 * • Reads every DraftEntry from the Zustand draft store (localStorage).
 * • Prunes expired drafts on mount as a side-effect of getDraft().
 * • Renders a card per active draft with:
 *     - Flow name and human-readable saved/expires times
 *     - Collapsible field preview (synthetic values only — never raw secrets)
 *     - Resume → navigates to the originating flow route
 *     - Delete → calls discardDraft() after confirmation
 *     - Export → downloads the draft JSON for offline backup
 * • When no drafts remain, shows a focused empty state with a link back to
 *   the main dashboard.
 *
 * Sensitive-data note
 * ───────────────────
 * Draft values are shown as-is from localStorage. Pages that store sensitive
 * field values (e.g. KYC identifiers) must redact them before passing to
 * saveDraft(). This component has no knowledge of individual flow schemas and
 * cannot redact on its own.
 */

import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader, Icon } from "../components/ui";
import { useDraftStore, getDraft, discardDraft } from "../lib/drafts";
import type { DraftEntry } from "../lib/drafts";

// ── Route map ─────────────────────────────────────────────────────────────────
// Maps flow identifiers (the `flow` key used in saveDraft / getDraft) to the
// frontend route where that form lives. Add new flows here when they adopt
// the draft store.

const FLOW_ROUTES: Record<string, string> = {
  invoice:            "/invoices",
  property:           "/property",
  carbon:             "/carbon",
  kyc:                "/kyc",
  deploy:             "/deploy",
  "compliance-config": "/compliance-config",
  batch:              "/batch",
};

/** Human-readable display name for a flow key. Falls back to the raw key. */
function flowLabel(flow: string): string {
  const MAP: Record<string, string> = {
    invoice:             "Invoice Token",
    property:            "Property Share",
    carbon:              "Carbon Credit",
    kyc:                 "KYC Registry",
    deploy:              "Contract Deployment",
    "compliance-config": "Compliance Config",
    batch:               "Batch Operation",
  };
  return MAP[flow] ?? flow;
}

// ── Time helpers ──────────────────────────────────────────────────────────────

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function absoluteTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function timeUntilExpiry(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "expired";
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 1) return "< 1 hour";
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

// ── Draft export ──────────────────────────────────────────────────────────────

function exportDraft(draft: DraftEntry): void {
  const blob = new Blob([JSON.stringify(draft, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `veritoken-draft-${draft.flow}-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── DraftCard ─────────────────────────────────────────────────────────────────

interface DraftCardProps {
  draft: DraftEntry;
  onDelete: (flow: string) => void;
}

function DraftCard({ draft, onDelete }: DraftCardProps) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const route = FLOW_ROUTES[draft.flow];
  const fieldCount = Object.keys(draft.values).length;
  const expiresIn = timeUntilExpiry(draft.expiresAt);
  const isExpiringSoon =
    new Date(draft.expiresAt).getTime() - Date.now() < 6 * 3_600_000; // < 6 hours

  function handleResume() {
    navigate(route ?? "/");
  }

  function handleDeleteConfirm() {
    discardDraft(draft.flow);
    onDelete(draft.flow);
    setConfirmDelete(false);
  }

  return (
    <div style={cardStyle} data-testid={`draft-card-${draft.flow}`}>
      {/* Header row */}
      <div style={cardHeaderStyle}>
        <div style={cardIconStyle} aria-hidden="true">
          <Icon.invoice size={18} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={cardTitleStyle}>{flowLabel(draft.flow)}</p>
          <p className="muted" style={cardMetaStyle}>
            Saved {relativeTime(draft.savedAt)} · {fieldCount} field{fieldCount !== 1 ? "s" : ""} ·{" "}
            <span
              style={{ color: isExpiringSoon ? "var(--warning, #e0a752)" : undefined }}
              title={`Expires ${absoluteTime(draft.expiresAt)}`}
            >
              expires in {expiresIn}
            </span>
          </p>
        </div>
        <div style={cardActionsStyle}>
          <button
            type="button"
            className="btn"
            style={actionBtnStyle}
            onClick={handleResume}
            disabled={!route}
            title={route ? `Resume ${flowLabel(draft.flow)}` : "No route configured for this flow"}
          >
            Resume
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={actionBtnStyle}
            onClick={() => exportDraft(draft)}
            title="Download draft as JSON"
          >
            Export
          </button>
          {confirmDelete ? (
            <span style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
              <span className="muted" style={{ fontSize: "0.78rem" }}>Delete?</span>
              <button
                type="button"
                className="btn"
                style={{ ...actionBtnStyle, background: "var(--error, #f87171)", color: "#fff", border: "none" }}
                onClick={handleDeleteConfirm}
              >
                Yes
              </button>
              <button
                type="button"
                className="btn-ghost"
                style={actionBtnStyle}
                onClick={() => setConfirmDelete(false)}
              >
                No
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="btn-ghost"
              style={{ ...actionBtnStyle, color: "var(--error, #f87171)" }}
              onClick={() => setConfirmDelete(true)}
              title="Delete this draft permanently"
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {/* Collapsible field preview */}
      <div>
        <button
          type="button"
          className="btn-ghost"
          style={toggleStyle}
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls={`draft-fields-${draft.flow}`}
        >
          {expanded ? "Hide" : "Preview"} saved fields
          <Icon.arrow
            size={13}
            style={{
              display: "inline",
              verticalAlign: "-2px",
              marginLeft: 4,
              transform: expanded ? "rotate(90deg)" : undefined,
              transition: "transform 0.15s",
            }}
          />
        </button>

        {expanded && (
          <div
            id={`draft-fields-${draft.flow}`}
            style={fieldsGridStyle}
            role="region"
            aria-label={`Draft fields for ${flowLabel(draft.flow)}`}
          >
            {Object.entries(draft.values).map(([key, value]) => (
              <div key={key} style={fieldRowStyle}>
                <span className="muted" style={fieldKeyStyle}>{key}</span>
                <span style={fieldValueStyle}>
                  {value === null || value === undefined
                    ? <span className="muted">—</span>
                    : String(value)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DraftReviewPage() {
  // Read all drafts from the store. The store is Zustand-persisted in
  // localStorage so this is synchronous on first render.
  const allDrafts = useDraftStore((s) => s.drafts);

  // Prune expired drafts by calling getDraft() for each key on mount. getDraft
  // discards expired entries as a side effect without needing a separate sweep.
  useEffect(() => {
    Object.keys(allDrafts).forEach((flow) => getDraft(flow));
    // Run only on mount — exhaustive-deps would cause a loop because allDrafts
    // changes when getDraft() prunes an entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep local list in sync when items are deleted or pruned.
  const [visibleFlows, setVisibleFlows] = useState<string[]>(() =>
    Object.keys(allDrafts)
  );

  // After the prune effect runs, recalculate which flows are still live.
  useEffect(() => {
    setVisibleFlows(
      Object.keys(allDrafts).filter((flow) => {
        const entry = allDrafts[flow];
        return entry && new Date(entry.expiresAt).getTime() > Date.now();
      })
    );
  }, [allDrafts]);

  function handleDelete(flow: string) {
    setVisibleFlows((prev) => prev.filter((f) => f !== flow));
  }

  const activeDrafts = visibleFlows
    .map((flow) => allDrafts[flow])
    .filter((d): d is DraftEntry => !!d);

  return (
    <div>
      <PageHeader
        eyebrow="Drafts"
        icon={<Icon.invoice size={22} />}
        title="Saved Drafts"
        description="Drafts are saved locally in this browser. They are not stored on-chain and have not been submitted. Each draft expires 72 hours after it was last saved."
      />

      {activeDrafts.length === 0 ? (
        /* ── Empty state ─────────────────────────────────────────────── */
        <div style={emptyStateStyle} role="status">
          <div style={emptyIconStyle} aria-hidden="true">
            <Icon.invoice size={28} />
          </div>
          <p style={emptyTitleStyle}>No saved drafts</p>
          <p className="muted" style={emptyBodyStyle}>
            Drafts appear here when you start but don't complete a multi-step
            form — for example, an invoice issue or a contract deployment.
            They are saved automatically in this browser and expire after
            72 hours.
          </p>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center" }}>
            <Link to="/" className="btn" style={{ fontSize: "0.875rem" }}>
              Back to dashboard
            </Link>
            <Link to="/invoices" className="btn btn-ghost" style={{ fontSize: "0.875rem" }}>
              Open Invoice Token
            </Link>
          </div>
        </div>
      ) : (
        /* ── Draft list ──────────────────────────────────────────────── */
        <div>
          <p className="muted" style={{ fontSize: "0.85rem", marginBottom: "1.25rem" }}>
            {activeDrafts.length} saved {activeDrafts.length === 1 ? "draft" : "drafts"}.
            Resuming a draft navigates to the form and restores your last saved
            values. Exporting downloads the raw JSON for offline backup.
            Drafts are stored only in this browser — clearing site data or using
            a different browser will not show these drafts.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {activeDrafts.map((draft) => (
              <DraftCard
                key={draft.flow}
                draft={draft}
                onDelete={handleDelete}
              />
            ))}
          </div>

          {/* Bulk action */}
          <div style={bulkActionStyle}>
            <BulkDeleteAll flows={visibleFlows} onDone={() => setVisibleFlows([])} />
          </div>
        </div>
      )}
    </div>
  );
}

// ── Bulk delete ───────────────────────────────────────────────────────────────

function BulkDeleteAll({ flows, onDone }: { flows: string[]; onDone: () => void }) {
  const [confirm, setConfirm] = useState(false);

  if (flows.length < 2) return null;

  if (confirm) {
    return (
      <span style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
        <span className="muted" style={{ fontSize: "0.82rem" }}>
          Delete all {flows.length} drafts permanently?
        </span>
        <button
          type="button"
          className="btn"
          style={{ fontSize: "0.78rem", background: "var(--error, #f87171)", color: "#fff", border: "none" }}
          onClick={() => {
            flows.forEach((flow) => discardDraft(flow));
            onDone();
            setConfirm(false);
          }}
        >
          Yes, delete all
        </button>
        <button
          type="button"
          className="btn-ghost"
          style={{ fontSize: "0.78rem" }}
          onClick={() => setConfirm(false)}
        >
          Cancel
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      className="btn-ghost"
      style={{ fontSize: "0.82rem", color: "var(--error, #f87171)" }}
      onClick={() => setConfirm(true)}
    >
      Delete all drafts
    </button>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const cardStyle: React.CSSProperties = {
  padding: "1.1rem 1.25rem",
  borderRadius: 12,
  background: "var(--surface)",
  border: "1px solid var(--border)",
  display: "flex",
  flexDirection: "column",
  gap: "0.75rem",
};

const cardHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: "0.75rem",
  flexWrap: "wrap",
};

const cardIconStyle: React.CSSProperties = {
  display: "grid",
  placeItems: "center",
  width: 36,
  height: 36,
  borderRadius: 10,
  background: "var(--accent-soft)",
  color: "var(--accent-2)",
  flexShrink: 0,
};

const cardTitleStyle: React.CSSProperties = {
  fontWeight: 700,
  fontSize: "0.95rem",
  margin: 0,
};

const cardMetaStyle: React.CSSProperties = {
  fontSize: "0.8rem",
  margin: "0.15rem 0 0",
};

const cardActionsStyle: React.CSSProperties = {
  display: "flex",
  gap: "0.4rem",
  flexWrap: "wrap",
  alignItems: "center",
  marginLeft: "auto",
};

const actionBtnStyle: React.CSSProperties = {
  fontSize: "0.78rem",
  padding: "0.3rem 0.75rem",
};

const toggleStyle: React.CSSProperties = {
  fontSize: "0.8rem",
  padding: "0.2rem 0",
  boxShadow: "none",
};

const fieldsGridStyle: React.CSSProperties = {
  marginTop: "0.5rem",
  display: "grid",
  gridTemplateColumns: "max-content 1fr",
  gap: "0.25rem 1rem",
  fontSize: "0.82rem",
  padding: "0.75rem",
  borderRadius: 8,
  background: "var(--surface-2)",
  border: "1px solid var(--border)",
};

const fieldRowStyle: React.CSSProperties = {
  display: "contents",
};

const fieldKeyStyle: React.CSSProperties = {
  fontWeight: 600,
  fontSize: "0.78rem",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

const fieldValueStyle: React.CSSProperties = {
  fontFamily: "monospace",
  wordBreak: "break-all",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const emptyStateStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  padding: "3rem 1.5rem",
  gap: "0.75rem",
};

const emptyIconStyle: React.CSSProperties = {
  display: "grid",
  placeItems: "center",
  width: 56,
  height: 56,
  borderRadius: 16,
  background: "var(--surface-2)",
  border: "1px solid var(--border)",
  color: "var(--text-muted)",
};

const emptyTitleStyle: React.CSSProperties = {
  fontSize: "1.1rem",
  fontWeight: 700,
  margin: 0,
};

const emptyBodyStyle: React.CSSProperties = {
  fontSize: "0.9rem",
  maxWidth: 480,
  margin: "0 0 0.5rem",
};

const bulkActionStyle: React.CSSProperties = {
  marginTop: "1.25rem",
  paddingTop: "1.25rem",
  borderTop: "1px solid var(--border)",
};
