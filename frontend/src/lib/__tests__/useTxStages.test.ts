/**
 * Tests for useTxStages hook and related helpers.
 *
 * The hook is a plain function that calls useState/useCallback, so we
 * exercise it via renderHook from @testing-library/react.
 */
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useTxStages,
  TX_STAGE_LABELS,
  isTxInFlight,
  type TxStage,
} from "../useTxStages";

// ── isTxInFlight ──────────────────────────────────────────────────────────────

describe("isTxInFlight", () => {
  it("returns true for signing, submitting, confirming", () => {
    expect(isTxInFlight("signing")).toBe(true);
    expect(isTxInFlight("submitting")).toBe(true);
    expect(isTxInFlight("confirming")).toBe(true);
  });

  it("returns false for idle, timeout, error", () => {
    expect(isTxInFlight("idle")).toBe(false);
    expect(isTxInFlight("timeout")).toBe(false);
    expect(isTxInFlight("error")).toBe(false);
  });
});

// ── TX_STAGE_LABELS ───────────────────────────────────────────────────────────

describe("TX_STAGE_LABELS", () => {
  const STAGES: TxStage[] = ["idle", "signing", "submitting", "confirming", "timeout", "error"];

  it("has an entry for every stage", () => {
    for (const s of STAGES) {
      expect(TX_STAGE_LABELS).toHaveProperty(s);
    }
  });

  it("non-idle stages have non-empty labels", () => {
    for (const s of STAGES) {
      if (s === "idle") continue;
      expect(TX_STAGE_LABELS[s].length).toBeGreaterThan(0);
    }
  });

  it("idle stage label is empty", () => {
    expect(TX_STAGE_LABELS.idle).toBe("");
  });

  it("signing label mentions wallet or signature", () => {
    expect(TX_STAGE_LABELS.signing).toMatch(/wallet|sign/i);
  });

  it("submitting label mentions network or sending", () => {
    expect(TX_STAGE_LABELS.submitting).toMatch(/network|send/i);
  });

  it("confirming label mentions confirmation", () => {
    expect(TX_STAGE_LABELS.confirming).toMatch(/confirm/i);
  });

  it("timeout label warns that the transaction may still land", () => {
    expect(TX_STAGE_LABELS.timeout).toMatch(/still|longer/i);
  });
});

// ── useTxStages hook ──────────────────────────────────────────────────────────

describe("useTxStages – initial state", () => {
  it("starts idle with no error", () => {
    const { result } = renderHook(() => useTxStages());
    expect(result.current.stage).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.inFlight).toBe(false);
  });
});

describe("useTxStages – set()", () => {
  it("advances stage to signing", () => {
    const { result } = renderHook(() => useTxStages());
    act(() => result.current.set("signing"));
    expect(result.current.stage).toBe("signing");
    expect(result.current.inFlight).toBe(true);
  });

  it("clears error when moving to a non-error stage", () => {
    const { result } = renderHook(() => useTxStages());
    act(() => result.current.setError(new Error("boom")));
    expect(result.current.error).not.toBeNull();
    act(() => result.current.set("idle"));
    expect(result.current.error).toBeNull();
  });
});

describe("useTxStages – setError()", () => {
  it("sets stage to error and stores the Error object", () => {
    const { result } = renderHook(() => useTxStages());
    act(() => result.current.setError(new Error("user rejected")));
    expect(result.current.stage).toBe("error");
    expect(result.current.error?.message).toBe("user rejected");
    expect(result.current.inFlight).toBe(false);
  });

  it("wraps a non-Error value in an Error", () => {
    const { result } = renderHook(() => useTxStages());
    act(() => result.current.setError("string error"));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe("string error");
  });
});

describe("useTxStages – reset()", () => {
  it("returns to idle and clears error", () => {
    const { result } = renderHook(() => useTxStages());
    act(() => result.current.setError(new Error("failed")));
    act(() => result.current.reset());
    expect(result.current.stage).toBe("idle");
    expect(result.current.error).toBeNull();
  });
});

describe("useTxStages – wrapSign()", () => {
  it("sets signing before calling, submitting after, on success", async () => {
    const { result } = renderHook(() => useTxStages());

    // wrapSign is called, internally sets signing then submitting
    let signedXdr: string | undefined;
    await act(async () => {
      const wrapped = result.current.wrapSign(async (xdr: string) => `signed:${xdr}`);
      signedXdr = await wrapped("raw-xdr");
    });

    // After successful sign the stage must be "submitting" (signing → submitting)
    expect(signedXdr).toBe("signed:raw-xdr");
    expect(result.current.stage).toBe("submitting");
    expect(result.current.inFlight).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it("sets error stage when signTx throws", async () => {
    const { result } = renderHook(() => useTxStages());
    const signTx = vi.fn(async () => {
      throw new Error("user cancelled");
    });

    await act(async () => {
      try {
        await result.current.wrapSign(signTx)("raw-xdr");
      } catch {
        // expected
      }
    });

    expect(result.current.stage).toBe("error");
    expect(result.current.error?.message).toBe("user cancelled");
  });
});
