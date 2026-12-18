/**
 * useTxStages — Issue UX-TX-001
 *
 * Lightweight hook that tracks the four visible stages of a Stellar/Soroban
 * write: signing, submitting, confirming, and timeout.
 *
 * Usage:
 *   const tx = useTxStages();
 *
 *   try {
 *     tx.set("signing");
 *     const signed = await wallet.signTx(xdr);
 *     tx.set("submitting");
 *     await contracts.invoice.issue(addr, to, amount, () => Promise.resolve(signed));
 *     tx.set("confirming");
 *     // …contract client resolves when confirmed
 *     tx.set("idle");
 *   } catch (err) {
 *     tx.setError(err);
 *   }
 *
 * The hook wraps a signTx callback so the page does not need to call
 * tx.set("signing") / tx.set("submitting") manually:
 *
 *   const wrappedSign = tx.wrapSign(signTx);
 *   await contracts.invoice.issue(addr, to, amount, wrappedSign);
 *   tx.set("idle");
 */

import { useCallback, useState } from "react";

// ── Stage type ────────────────────────────────────────────────────────────────

export type TxStage =
  | "idle"
  | "signing"
  | "submitting"
  | "confirming"
  | "timeout"
  | "error";

// ── Human-readable label for each stage ──────────────────────────────────────

export const TX_STAGE_LABELS: Record<TxStage, string> = {
  idle:       "",
  signing:    "Waiting for wallet signature…",
  submitting: "Sending transaction to the network…",
  confirming: "Waiting for on-chain confirmation…",
  timeout:    "Confirmation is taking longer than expected. The transaction may still land.",
  error:      "Transaction failed.",
};

/** Returns true while any non-idle, non-terminal stage is active. */
export function isTxInFlight(stage: TxStage): boolean {
  return stage === "signing" || stage === "submitting" || stage === "confirming";
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export interface UseTxStagesReturn {
  stage: TxStage;
  error: Error | null;
  set(stage: TxStage): void;
  setError(err: unknown): void;
  reset(): void;
  /**
   * Wrap a signTx callback so the hook automatically advances through the
   * signing → submitting stages without manual calls.
   *
   * The wrapped function:
   *   1. Sets stage = "signing" before invoking the original callback.
   *   2. Sets stage = "submitting" after the wallet signs successfully.
   *   3. If signing throws, records the error and re-throws.
   *
   * The caller is responsible for setting stage = "confirming" (or "idle" /
   * "timeout" / "error") after the contract client resolves or rejects.
   */
  wrapSign(signTx: (xdr: string) => Promise<string>): (xdr: string) => Promise<string>;
  /** Convenience: true while signing, submitting, or confirming. */
  inFlight: boolean;
}

export function useTxStages(): UseTxStagesReturn {
  const [stage, setStageState] = useState<TxStage>("idle");
  const [error, setErrorState] = useState<Error | null>(null);

  const set = useCallback((s: TxStage) => {
    setStageState(s);
    if (s !== "error") setErrorState(null);
  }, []);

  const setError = useCallback((err: unknown) => {
    const wrapped = err instanceof Error ? err : new Error(String(err));
    setStageState("error");
    setErrorState(wrapped);
  }, []);

  const reset = useCallback(() => {
    setStageState("idle");
    setErrorState(null);
  }, []);

  const wrapSign = useCallback(
    (signTx: (xdr: string) => Promise<string>) =>
      async (xdr: string): Promise<string> => {
        setStageState("signing");
        setErrorState(null);
        try {
          const signed = await signTx(xdr);
          setStageState("submitting");
          return signed;
        } catch (err) {
          const wrapped = err instanceof Error ? err : new Error(String(err));
          setStageState("error");
          setErrorState(wrapped);
          throw wrapped;
        }
      },
    [],
  );

  return {
    stage,
    error,
    set,
    setError,
    reset,
    wrapSign,
    inFlight: isTxInFlight(stage),
  };
}
