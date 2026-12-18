/**
 * TxStatusBanner — Issue UX-TX-001
 *
 * Renders a compact status strip that progresses through the four Stellar
 * transaction stages (signing → submitting → confirming → timeout/error).
 *
 * Renders nothing while `stage === "idle"`.
 *
 * Props:
 *   stage   — current TxStage from useTxStages
 *   error   — optional Error to surface in the error state
 *   onDismiss — optional callback to clear error state; shows a dismiss button
 *
 * Visual design:
 *   - signing    → blue/accent pulsing dot
 *   - submitting → blue/accent pulsing dot
 *   - confirming → blue/accent pulsing dot
 *   - timeout    → amber warning strip
 *   - error      → red alert strip (with dismiss)
 */

import type { ReactNode } from "react";
import type { TxStage } from "../lib/useTxStages";
import { TX_STAGE_LABELS, isTxInFlight } from "../lib/useTxStages";

interface TxStatusBannerProps {
  stage: TxStage;
  error?: Error | null;
  onDismiss?: () => void;
}

function PulsingDot() {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: "var(--accent-2, #6366f1)",
        flexShrink: 0,
        animation: "vt-pulse 1.4s ease-in-out infinite",
      }}
    />
  );
}

export function TxStatusBanner({
  stage,
  error,
  onDismiss,
}: TxStatusBannerProps): ReactNode {
  if (stage === "idle") return null;

  const inFlight = isTxInFlight(stage);
  const isTimeout = stage === "timeout";
  const isError = stage === "error";

  const bg = isError
    ? "rgba(239,68,68,0.10)"
    : isTimeout
      ? "rgba(245,158,11,0.10)"
      : "var(--accent-soft, rgba(99,102,241,0.08))";

  const border = isError
    ? "1px solid rgba(239,68,68,0.30)"
    : isTimeout
      ? "1px solid rgba(245,158,11,0.30)"
      : "1px solid var(--border)";

  const color = isError
    ? "#ef4444"
    : isTimeout
      ? "#f59e0b"
      : "var(--accent-2, #6366f1)";

  const label = isError && error
    ? error.message
    : TX_STAGE_LABELS[stage];

  return (
    <>
      {/* Inject keyframe only once */}
      <style>{`@keyframes vt-pulse{0%,100%{opacity:1}50%{opacity:0.4}}`}</style>
      <div
        role={isError || isTimeout ? "alert" : "status"}
        aria-live={isError || isTimeout ? "assertive" : "polite"}
        aria-atomic="true"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.6rem",
          padding: "0.55rem 0.9rem",
          borderRadius: "0.5rem",
          background: bg,
          border,
          color,
          fontSize: "0.82rem",
          marginBottom: "0.75rem",
          lineHeight: 1.4,
        }}
      >
        {inFlight && <PulsingDot />}
        <span style={{ flex: 1 }}>{label}</span>
        {(isError || isTimeout) && onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "inherit",
              fontSize: "0.9rem",
              padding: "0 0.15rem",
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        )}
      </div>
    </>
  );
}
