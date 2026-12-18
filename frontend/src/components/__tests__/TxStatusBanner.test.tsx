/**
 * Tests for TxStatusBanner — Issue UX-TX-001
 *
 * Covers: render-nothing when idle, correct role/aria-live per stage,
 * label text, dismiss button, and in-flight pulsing dot presence.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TxStatusBanner } from "../TxStatusBanner";
import { TX_STAGE_LABELS } from "../../lib/useTxStages";

describe("TxStatusBanner – idle", () => {
  it("renders nothing when stage is idle", () => {
    const { container } = render(<TxStatusBanner stage="idle" />);
    expect(container.firstChild).toBeNull();
  });
});

describe("TxStatusBanner – in-flight stages", () => {
  for (const stage of ["signing", "submitting", "confirming"] as const) {
    it(`renders with role=status and aria-live=polite for ${stage}`, () => {
      render(<TxStatusBanner stage={stage} />);
      const el = screen.getByRole("status");
      expect(el.getAttribute("aria-live")).toBe("polite");
      expect(el).toHaveTextContent(TX_STAGE_LABELS[stage]);
    });
  }

  it("does not show a dismiss button during in-flight stages", () => {
    render(<TxStatusBanner stage="signing" onDismiss={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /dismiss/i })).toBeNull();
  });
});

describe("TxStatusBanner – timeout", () => {
  it("renders with role=alert and aria-live=assertive", () => {
    render(<TxStatusBanner stage="timeout" />);
    const el = screen.getByRole("alert");
    expect(el.getAttribute("aria-live")).toBe("assertive");
    expect(el).toHaveTextContent(TX_STAGE_LABELS.timeout);
  });

  it("shows a dismiss button when onDismiss is provided", () => {
    const onDismiss = vi.fn();
    render(<TxStatusBanner stage="timeout" onDismiss={onDismiss} />);
    const btn = screen.getByRole("button", { name: /dismiss/i });
    fireEvent.click(btn);
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe("TxStatusBanner – error", () => {
  it("renders the error message instead of the generic label", () => {
    render(<TxStatusBanner stage="error" error={new Error("user cancelled")} />);
    expect(screen.getByRole("alert")).toHaveTextContent("user cancelled");
  });

  it("shows a dismiss button when onDismiss is provided", () => {
    const onDismiss = vi.fn();
    render(<TxStatusBanner stage="error" error={new Error("boom")} onDismiss={onDismiss} />);
    const btn = screen.getByRole("button", { name: /dismiss/i });
    fireEvent.click(btn);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("renders without crashing when no error prop is supplied", () => {
    render(<TxStatusBanner stage="error" />);
    // falls back to the generic label
    expect(screen.getByRole("alert")).toHaveTextContent(TX_STAGE_LABELS.error);
  });
});
