/**
 * TransactionSuccessSummary — issue #686 (submit workflows)
 *
 * Replaces the bare toast after a confirmed on-chain write with a structured
 * in-page panel that shows:
 *   • Operation type (what was done)
 *   • Transaction hash with a copy control and optional block-explorer link
 *   • Affected asset label
 *   • A concrete next-action CTA so the user knows what to do after success
 *
 * Usage
 * ─────
 * Render the component in place of (or alongside) the existing success toast
 * once a write resolves. Pass `null` to `result` to hide the panel (e.g. while
 * idle or while a new submission is in progress).
 *
 * ```tsx
 * const [successResult, setSuccessResult] = useState<TxSuccessResult | null>(null);
 *
 * // After a confirmed write:
 * setSuccessResult({
 *   operationLabel: "Invoice tokens issued",
 *   txHash: result.hash,          // FeeBumpResult.hash  -or-  WriteResult.txHash
 *   assetLabel: "Invoice Token",
 *   nextAction: { label: "View invoice details", onClick: () => setTab("details") },
 * });
 *
 * // In JSX:
 * <TransactionSuccessSummary result={successResult} onDismiss={() => setSuccessResult(null)} />
 * ```
 *
 * The component is intentionally presentational — it owns no state and makes
 * no network calls. All data comes from the caller so it can be tested with
 * synthetic values and is safe to render in Storybook / test environments.
 *
 * Sensitive-data note
 * ───────────────────
 * Transaction hashes are public ledger data and are safe to display. Never
 * pass KYC details, private keys, or personal data through this component.
 */

import type { ReactNode } from "react";
import { CopyButton } from "./CopyButton";

// ── Types ─────────────────────────────────────────────────────────────────────

/**
 * Everything the summary panel needs to describe a confirmed transaction.
 * Values must come from the write result — do not synthesise or infer them.
 */
export interface TxSuccessResult {
  /**
   * Short human label for the operation that completed.
   * Examples: "Invoice tokens issued", "Tokens redeemed", "Invoice settled",
   * "KYC approved", "Carbon credits retired", "Dividend distributed".
   */
  operationLabel: string;

  /**
   * Hash of the confirmed transaction (outer fee-bump hash when fee-bump was
   * used, inner Soroban hash otherwise). This is the hash to look up on a
   * block explorer.
   *
   * Pass `FeeBumpResult.hash` or `WriteResult.txHash`. Never pass a local
   * identifier — only on-chain hashes should appear here.
   */
  txHash: string;

  /**
   * Human-readable label for the asset this operation acted on.
   * Examples: "Invoice Token", "Property Share", "Carbon Credit".
   */
  assetLabel: string;

  /**
   * The primary action the user should take after this confirmation.
   * Provide either an `onClick` callback or an `href` link, not both.
   */
  nextAction: {
    label: string;
    onClick?: () => void;
    href?: string;
  };

  /**
   * Optional: number of fee-bump retries the pipeline needed. 0 means the
   * first attempt succeeded. Shown as a secondary detail when > 0.
   */
  retries?: number;
}

// ── Props ─────────────────────────────────────────────────────────────────────

interface TransactionSuccessSummaryProps {
  /** Pass a `TxSuccessResult` to show the panel; `null` to hide it. */
  result: TxSuccessResult | null;
  /** Called when the user dismisses the panel. Use this to reset result to null. */
  onDismiss: () => void;
  /**
   * Optional block-explorer base URL. When provided, the tx hash becomes a
   * hyperlink to `${explorerBase}/tx/${txHash}`.
   * Example: "https://stellar.expert/explorer/testnet"
   * Do not include a trailing slash.
   */
  explorerBase?: string;
  /** Additional container style overrides. */
  style?: React.CSSProperties;
}

// ── Component ─────────────────────────────────────────────────────────────────

/**
 * Structured panel shown after a confirmed on-chain transaction.
 * Returns null when `result` is null.
 */
export function TransactionSuccessSummary({
  result,
  onDismiss,
  explorerBase,
  style,
}: TransactionSuccessSummaryProps) {
  if (!result) return null;

  const { operationLabel, txHash, assetLabel, nextAction, retries } = result;

  const explorerHref =
    explorerBase && txHash
      ? `${explorerBase}/tx/${txHash}`
      : undefined;

  const shortHash = txHash
    ? `${txHash.slice(0, 8)}…${txHash.slice(-8)}`
    : "—";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="tx-success-summary"
      style={{ ...containerStyle, ...style }}
    >
      {/* Header row */}
      <div style={headerStyle}>
        <div style={iconStyle} aria-hidden="true">✓</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={opLabelStyle}>{operationLabel}</p>
          <p className="muted" style={assetLabelStyle}>{assetLabel}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss transaction summary"
          style={dismissBtnStyle}
        >
          ✕
        </button>
      </div>

      {/* Transaction hash */}
      <div style={hashRowStyle}>
        <span className="muted" style={hashLabelStyle}>Transaction</span>
        <span style={hashValueStyle}>
          {explorerHref ? (
            <a
              href={explorerHref}
              target="_blank"
              rel="noreferrer"
              style={hashLinkStyle}
              title={txHash}
            >
              {shortHash}
            </a>
          ) : (
            <code style={hashCodeStyle} title={txHash}>{shortHash}</code>
          )}
          <CopyButton
            text={txHash}
            label="Copy transaction hash"
            style={{ padding: "0.15rem 0.5rem", fontSize: "0.7rem" }}
          />
        </span>
      </div>

      {/* Retry count — only shown when the pipeline needed more than one attempt */}
      {typeof retries === "number" && retries > 0 && (
        <p className="muted" style={retryNoteStyle}>
          Confirmed after {retries} {retries === 1 ? "retry" : "retries"} — fee was escalated automatically.
        </p>
      )}

      {/* Next-action CTA */}
      <div style={ctaRowStyle}>
        {nextAction.href ? (
          <a
            href={nextAction.href}
            className="btn"
            style={ctaBtnStyle}
          >
            {nextAction.label}
          </a>
        ) : (
          <button
            type="button"
            className="btn"
            style={ctaBtnStyle}
            onClick={nextAction.onClick}
          >
            {nextAction.label}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const containerStyle: React.CSSProperties = {
  padding: "1rem 1.1rem",
  borderRadius: 12,
  background: "var(--success-soft, color-mix(in srgb, #34d399 12%, transparent))",
  border: "1px solid var(--success, #34d399)",
  marginBottom: "1.25rem",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: "0.75rem",
  marginBottom: "0.75rem",
};

const iconStyle: React.CSSProperties = {
  display: "grid",
  placeItems: "center",
  width: 32,
  height: 32,
  borderRadius: "50%",
  background: "var(--success, #34d399)",
  color: "#fff",
  fontWeight: 700,
  fontSize: "1rem",
  flexShrink: 0,
};

const opLabelStyle: React.CSSProperties = {
  fontWeight: 700,
  fontSize: "0.95rem",
  margin: 0,
};

const assetLabelStyle: React.CSSProperties = {
  fontSize: "0.8rem",
  margin: "0.15rem 0 0",
};

const dismissBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  padding: "0.1rem 0.3rem",
  color: "var(--text-muted)",
  lineHeight: 1,
  flexShrink: 0,
};

const hashRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "0.75rem",
  marginBottom: "0.5rem",
};

const hashLabelStyle: React.CSSProperties = {
  fontSize: "0.78rem",
  fontWeight: 600,
  flexShrink: 0,
};

const hashValueStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  minWidth: 0,
};

const hashCodeStyle: React.CSSProperties = {
  fontFamily: "monospace",
  fontSize: "0.82rem",
};

const hashLinkStyle: React.CSSProperties = {
  fontFamily: "monospace",
  fontSize: "0.82rem",
  color: "var(--accent-2)",
};

const retryNoteStyle: React.CSSProperties = {
  fontSize: "0.78rem",
  marginBottom: "0.75rem",
};

const ctaRowStyle: React.CSSProperties = {
  marginTop: "0.75rem",
};

const ctaBtnStyle: React.CSSProperties = {
  fontSize: "0.85rem",
  padding: "0.4rem 1rem",
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Build a TxSuccessResult from the common fields returned after any write.
 * Use this in page components to avoid spelling out the shape each time.
 *
 * @param operationLabel - What was done ("Invoice tokens issued", etc.)
 * @param txHash         - Confirmed transaction hash from FeeBumpResult.hash
 *                         or WriteResult.txHash.
 * @param assetLabel     - Which asset was affected ("Invoice Token", etc.)
 * @param nextAction     - What the user should do next.
 * @param retries        - Retry count from FeeBumpResult.retries / WriteResult.retries.
 */
export function buildTxSuccessResult(
  operationLabel: string,
  txHash: string,
  assetLabel: string,
  nextAction: TxSuccessResult["nextAction"],
  retries = 0,
): TxSuccessResult {
  return { operationLabel, txHash, assetLabel, nextAction, retries };
}

/** Unused — defined here only for JSDoc clarity on the icon slot above. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _IconSlot = ReactNode;
