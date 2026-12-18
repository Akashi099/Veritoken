import { useState, useEffect, useCallback } from "react";
import { useWallet } from "../lib/wallet";
import { contracts } from "../lib/contracts/index";
import { CONTRACT_IDS, fetchContractEvents } from "../lib/stellar";
import { useAmountValidation } from "../lib/validation";
import { PageHeader, Card, Field, Icon, Skeleton } from "../components/ui";
import { TxStatusBanner } from "../components/TxStatusBanner";
import { useTxStages } from "../lib/useTxStages";
import { EventFeed } from "../components/EventFeed";
import LockupStatusCard from "../components/LockupStatusCard";
import WalletGuard from "../components/WalletGuard";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../lib/toast";
import {
  TransactionSuccessSummary,
  buildTxSuccessResult,
  type TxSuccessResult,
} from "../components/TransactionSuccessSummary";
import type { InvoiceMeta, ContractEvent, JournalEntry } from "../types";

/**
 * Converts a validated amount string to stroops. Stroops are indivisible, so a
 * value the amount validator accepts (e.g. "1.5") can still be rejected here;
 * that rejection is surfaced inline on the amount field (issue #1070) instead
 * of only in a general toast.
 */
function toStroops(value: string): { amount: bigint | null; error: string | null } {
  try {
    return { amount: BigInt(value.trim()), error: null };
  } catch {
    return { amount: null, error: "Amount must be a whole number of stroops" };
  }
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      data-testid="spinner"
      style={{
        display: "inline-block",
        width: 16,
        height: 16,
        border: "2px solid currentColor",
        borderTopColor: "transparent",
        borderRadius: "50%",
        animation: "spin 0.7s linear infinite",
        verticalAlign: "middle",
        marginRight: 6,
      }}
    />
  );
}

export default function InvoicePage() {
  const { connected, address, signTx } = useWallet();
  const { addToast } = useToast();

  const [tab, setTab] = useState<"issue" | "redeem" | "timeline">("issue");

  // ── On-chain state ───────────────────────────────────────────────────────
  const [meta, setMeta] = useState<InvoiceMeta | null>(null);
  const [isSettled, setIsSettled] = useState<boolean | null>(null);
  const [totalSupply, setTotalSupply] = useState<bigint | null>(null);
  const [lifecyclePaused, setLifecyclePaused] = useState<boolean | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  // ── Issue form ───────────────────────────────────────────────────────────
  const [issueAmount, setIssueAmount] = useState("");
  const [issueTo, setIssueTo] = useState("");
  const [issueLoading, setIssueLoading] = useState(false);
  const [issueAmountSubmitError, setIssueAmountSubmitError] = useState<string | null>(null);

  // ── Transaction stage feedback ────────────────────────────────────────────
  const issueTx = useTxStages();
  const redeemTx = useTxStages();
  const settleTx = useTxStages();

  // ── Settle ───────────────────────────────────────────────────────────────
  const [settleLoading, setSettleLoading] = useState(false);
  const [pauseLifecycleLoading, setPauseLifecycleLoading] = useState(false);

  // ── Redeem form ──────────────────────────────────────────────────────────
  const [redeemAmount, setRedeemAmount] = useState("");
  const [redeemLoading, setRedeemLoading] = useState(false);
  const [redeemAmountSubmitError, setRedeemAmountSubmitError] = useState<string | null>(null);

  // ── Events ───────────────────────────────────────────────────────────────
  const [events, setEvents] = useState<ContractEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  // ── Timeline ─────────────────────────────────────────────────────────────
  const [journal, setJournal] = useState<JournalEntry[] | null>(null);
  const [journalLoading, setJournalLoading] = useState(false);
  const [, setJournalError] = useState<string | null>(null);

  const [confirm, setConfirm] = useState<{
    title: string;
    description: React.ReactNode;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    setConfirm(null);
  }, [connected, address]);

  // Action-specific text announced to screen readers while a request is pending.
  const pendingAnnouncement = issueLoading
    ? "Issuing invoice tokens, please wait."
    : redeemLoading
      ? "Redeeming tokens, please wait."
      : settleLoading
        ? "Settling invoice, please wait."
        : pauseLifecycleLoading
          ? "Updating lifecycle status, please wait."
          : "";

  // Validations
  const issueAmountValidation = useAmountValidation(issueAmount);
  const redeemAmountValidation = useAmountValidation(redeemAmount);

  // ── Load on-chain state ──────────────────────────────────────────────────
  const loadChainState = useCallback(async () => {
    if (!CONTRACT_IDS.invoiceToken) return;
    setMetaLoading(true);
    setMetaError(null);
    try {
      const [fetchedMeta, settled, supply, paused] = await Promise.all([
        contracts.invoice.getMeta(),
        contracts.invoice.isSettled(),
        contracts.invoice.totalSupply(),
        contracts.invoice.lifecyclePaused(),
      ]);
      setMeta(fetchedMeta);
      setIsSettled(settled);
      setTotalSupply(supply);
      setLifecyclePaused(paused);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : "Failed to load invoice metadata.");
    } finally {
      setMetaLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChainState();
  }, [loadChainState]);

  const fetchEvents = async () => {
    if (!CONTRACT_IDS.invoiceToken) return;
    try {
      const fetched = await fetchContractEvents(CONTRACT_IDS.invoiceToken, 10);
      setEvents(fetched);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    setEventsLoading(true);
    fetchEvents().finally(() => setEventsLoading(false));
  }, []);

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected || !address || issueLoading) return;
    if (!issueAmountValidation.isValid) {
      setIssueAmountSubmitError(issueAmountValidation.error || "Amount is required");
      return;
    }
    const { amount, error: stroopsError } = toStroops(issueAmount);
    if (amount === null) {
      setIssueAmountSubmitError(stroopsError);
      return;
    }
    setIssueAmountSubmitError(null);
    const recipient = issueTo || address;
    setConfirm({
      title: "Review invoice issuance",
      description: (
        <div style={{ maxHeight: "50vh", overflowY: "auto", overflowWrap: "anywhere" }}>
          <p>Review these values before signing. Invoice details are existing on-chain context; only the recipient and amount are submitted to issue.</p>
          <p>Metadata amounts are shown in contract units; due date is Unix seconds and rates are basis points (bps).</p>
          <dl>
            <dt>Signing wallet</dt><dd>{address}</dd>
            <dt>Invoice contract</dt><dd>{CONTRACT_IDS.invoiceToken}</dd>
            <dt>Recipient Address</dt><dd>{recipient}</dd>
            <dt>Amount (stroops)</dt><dd>{amount.toString()}</dd>
            {meta ? Object.entries(meta).map(([key, value]) => (
              <div key={key}>
                <dt>{key.replace(/_/g, " ")}</dt>
                <dd>{value === null || value === undefined || value === "" ? "Not provided" : String(value)}</dd>
              </div>
            )) : <dd>Invoice metadata unavailable. Return to the page to refresh details before issuing.</dd>}
          </dl>
          {meta?.ipfs_doc_hash && <a href={`https://ipfs.io/ipfs/${encodeURIComponent(meta.ipfs_doc_hash)}`} target="_blank" rel="noopener noreferrer">Open invoice evidence (IPFS)</a>}
        </div>
      ),
      onConfirm: async () => {
        setConfirm(null);
        await submitIssue(address, recipient, amount);
      },
    });
  };

  const submitIssue = async (issuer: string, recipient: string, amount: bigint) => {
    if (!connected || address !== issuer || issueLoading) return;
    setIssueLoading(true);
    setTxSuccess(null);
    try {
      const result = await contracts.invoice.issue(
        address,
        issueTo || address,
        amount,
        issueTx.wrapSign(signTx),
      );
      issueTx.set("confirming");
      addToast("Invoice tokens issued successfully.", "success");
      issueTx.set("idle");
      setIssueAmount("");
      setIssueTo("");
      // Show structured success summary with tx hash and next-action CTA.
      if (result && typeof result === "object" && "hash" in result) {
        setTxSuccess(
          buildTxSuccessResult(
            "Invoice tokens issued",
            String((result as { hash: string }).hash),
            "Invoice Token",
            { label: "View invoice details", onClick: () => setTab("redeem") },
            typeof (result as { retries?: number }).retries === "number"
              ? (result as { retries: number }).retries
              : 0,
          ),
        );
      }
      await loadChainState();
    } catch (err) {
      issueTx.setError(err);
      addToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setIssueLoading(false);
    }
  };

  const handleSettle = async () => {
    if (!connected || !address || settleLoading) return;
    setSettleLoading(true);
    setTxSuccess(null);
    try {
      const result = await contracts.invoice.settle(address, signTx);
      addToast("Invoice settled. Redemption is now open.", "success");
      settleTx.set("idle");
      setIsSettled(true);
      if (result && typeof result === "object" && "hash" in result) {
        setTxSuccess(
          buildTxSuccessResult(
            "Invoice settled",
            String((result as { hash: string }).hash),
            "Invoice Token",
            { label: "Open redemption", onClick: () => setTab("redeem") },
            typeof (result as { retries?: number }).retries === "number"
              ? (result as { retries: number }).retries
              : 0,
          ),
        );
      }
    } catch (err) {
      settleTx.setError(err);
      addToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSettleLoading(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected || !address || redeemLoading) return;
    if (!redeemAmountValidation.isValid) {
      setRedeemAmountSubmitError(redeemAmountValidation.error || "Amount is required");
      return;
    }
    const { amount, error: stroopsError } = toStroops(redeemAmount);
    if (amount === null) {
      setRedeemAmountSubmitError(stroopsError);
      return;
    }
    setRedeemAmountSubmitError(null);
    setRedeemLoading(true);
    setTxSuccess(null);
    try {
      const result = await contracts.invoice.redeem(address, amount, signTx);
      addToast("Tokens redeemed successfully.", "success");
      redeemTx.set("idle");
      setRedeemAmount("");
      if (result && typeof result === "object" && "hash" in result) {
        setTxSuccess(
          buildTxSuccessResult(
            "Tokens redeemed",
            String((result as { hash: string }).hash),
            "Invoice Token",
            { label: "Back to invoice details", onClick: () => setTab("issue") },
            typeof (result as { retries?: number }).retries === "number"
              ? (result as { retries: number }).retries
              : 0,
          ),
        );
      }
      await loadChainState();
    } catch (err) {
      redeemTx.setError(err);
      addToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setRedeemLoading(false);
    }
  };

  const hasIssueAmountError =
    issueAmount.length > 0 && !issueAmountValidation.isValid;
  const hasRedeemAmountError =
    redeemAmount.length > 0 && !redeemAmountValidation.isValid;

  const loadJournal = useCallback(async () => {
    if (!CONTRACT_IDS.invoiceToken || !meta) return;
    setJournalLoading(true);
    setJournalError(null);
    try {
      const entries = await contracts.invoice.getJournal(meta.invoice_id);
      setJournal(entries);
    } catch (err) {
      setJournalError(err instanceof Error ? err.message : "Failed to load timeline.");
    } finally {
      setJournalLoading(false);
    }
  }, [meta]);

  const handleTabTimeline = () => {
    setTab("timeline");
    if (!journal && !journalLoading) loadJournal();
  };

  const handleToggleLifecyclePause = async () => {
    if (!connected || !address || pauseLifecycleLoading) return;
    setPauseLifecycleLoading(true);
    try {
      if (lifecyclePaused) {
        await contracts.invoice.unpauseLifecycle(address, signTx);
        addToast("Invoice lifecycle resumed. Settlement and redemption are now open.", "success");
        setLifecyclePaused(false);
      } else {
        await contracts.invoice.pauseLifecycle(address, signTx);
        addToast("Invoice lifecycle paused. Settlement and redemption are blocked.", "info");
        setLifecyclePaused(true);
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setPauseLifecycleLoading(false);
    }
  };

  return (
    <div className="form-narrow">
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="invoice-pending-status"
      >
        {pendingAnnouncement}
      </div>

      <PageHeader
        eyebrow="Asset Module"
        icon={<Icon.invoice size={22} />}
        title="Invoice Token"
        description="Tokenize an accounts-receivable invoice. Each token unit represents one stroop (10⁻⁷ USD) of face value."
      />

      {/* ── Lockup status panel ─────────────────────────────────────────── */}
      {connected && address && <LockupStatusCard address={address} />}

      {/* ── Invoice metadata panel ─────────────────────────────────────── */}
      <Card title="Invoice Details" style={{ marginBottom: "1.25rem" }}>
        {metaLoading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
            <Skeleton height="1rem" width="60%" />
            <Skeleton height="1rem" width="80%" />
            <Skeleton height="1rem" width="50%" />
            <Skeleton height="1rem" width="70%" />
          </div>
        ) : metaError ? (
          <p style={{ color: "#ef4444", fontSize: "0.875rem" }}>{metaError}</p>
        ) : meta ? (
          <>
            {/* Status badges */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
              <span
                role="status"
                aria-live="polite"
                data-testid="invoice-status-badge"
                style={{
                  display: "inline-block", padding: "0.2rem 0.7rem", borderRadius: 99,
                  fontSize: "0.78rem", fontWeight: 700,
                  background: isSettled ? "var(--accent-soft)" : "var(--surface-2)",
                  color: isSettled ? "var(--accent-2)" : "var(--muted)",
                  border: "1px solid var(--border)",
                }}
              >
                {isSettled === null ? "Checking…" : isSettled ? "✓ Settled — Redemption Open" : "Pending Settlement"}
              </span>
              {lifecyclePaused !== null && (
                <span
                  role="status"
                  aria-live="polite"
                  aria-label={lifecyclePaused ? "Lifecycle paused" : "Lifecycle active"}
                  style={{
                    display: "inline-block", padding: "0.2rem 0.7rem", borderRadius: 99,
                    fontSize: "0.78rem", fontWeight: 700,
                    background: lifecyclePaused ? "rgba(239,68,68,0.12)" : "var(--success-soft)",
                    color: lifecyclePaused ? "#ef4444" : "var(--success)",
                    border: `1px solid ${lifecyclePaused ? "rgba(239,68,68,0.3)" : "rgba(52,211,153,0.3)"}`,
                  }}
                >
                  {lifecyclePaused ? "⏸ Lifecycle Paused" : "▶ Lifecycle Active"}
                </span>
              )}
            </div>

            <dl style={styles.dl}>
              <dt style={{ gridColumn: "1 / -1", fontWeight: 700, marginTop: "0.75rem" }}>Identity</dt>
              <dt style={styles.dt}>Invoice ID</dt>
              <dd style={styles.dd}>{meta.invoice_id}</dd>

              <dt style={styles.dt}>Issuer</dt>
              <dd style={styles.dd}>{meta.issuer}</dd>

              <dt style={styles.dt}>Debtor</dt>
              <dd style={styles.dd}>{meta.debtor}</dd>

              <dt style={{ gridColumn: "1 / -1", fontWeight: 700, marginTop: "0.75rem" }}>Economics</dt>
              <dt style={styles.dt}>Face Value</dt>
              <dd style={styles.dd}>
                {Number(meta.face_value_usd).toLocaleString()} {meta.currency}
              </dd>

              <dt style={styles.dt}>Discount Rate</dt>
              <dd style={styles.dd}>{meta.discount_rate_bps} bps</dd>

              <dt style={{ gridColumn: "1 / -1", fontWeight: 700, marginTop: "0.75rem" }}>Dates</dt>
              <dt style={styles.dt}>Due Date</dt>
              <dd style={styles.dd}>
                {new Date(
                  (typeof meta.due_date === "bigint"
                    ? Number(meta.due_date)
                    : meta.due_date) * 1000,
                ).toLocaleDateString()}
              </dd>

              <dt style={{ gridColumn: "1 / -1", fontWeight: 700, marginTop: "0.75rem" }}>Token supply</dt>
              <dt style={styles.dt}>Total Supply</dt>
              <dd style={styles.dd}>
                {totalSupply !== null
                  ? Number(totalSupply).toLocaleString()
                  : "—"}{" "}
                tokens
              </dd>

              {meta.ipfs_doc_hash && (
                <>
                  <dt style={{ gridColumn: "1 / -1", fontWeight: 700, marginTop: "0.75rem" }}>Evidence</dt>
              <dt style={styles.dt}>IPFS Doc Hash</dt>
                  <dd
                    style={{
                      ...styles.dd,
                      fontFamily: "monospace",
                      fontSize: "0.78rem",
                      wordBreak: "break-all",
                    }}
                  >
                    {meta.ipfs_doc_hash}
                  </dd>
                </>
              )}

              {meta.transfer_fee_bps !== undefined && meta.transfer_fee_bps !== null && (
                <>
                  <dt style={styles.dt}>Transfer Fee</dt>
                  <dd style={styles.dd}>
                    {meta.transfer_fee_bps > 0
                      ? `${meta.transfer_fee_bps} bps (${(meta.transfer_fee_bps / 100).toFixed(2)}%)`
                      : "No fee"}
                  </dd>
                </>
              )}

              {meta.fee_recipient && (
                <>
                  <dt style={styles.dt}>Fee Recipient</dt>
                  <dd style={{ ...styles.dd, fontFamily: "monospace", fontSize: "0.78rem", wordBreak: "break-all" }}>
                    {meta.fee_recipient}
                  </dd>
                </>
              )}
            </dl>

            <h3 style={{ fontSize: "0.9rem", marginTop: "1.25rem" }}>Settlement</h3>
            {/* Admin: settle button, visible only when not yet settled */}
            {connected && isSettled === false && (
              <div style={{ marginTop: "1.25rem" }}>
                <TxStatusBanner stage={settleTx.stage} error={settleTx.error} onDismiss={settleTx.reset} />
                <button className="btn-block" onClick={handleSettle} disabled={settleLoading} aria-busy={settleLoading}>
                  {settleLoading && <Spinner />}
                  {settleLoading ? "Settling invoice…" : "Settle Invoice"}
                </button>
                <p className="muted" style={{ fontSize: "0.75rem", marginTop: "0.4rem" }}>
                  Admin only. Marks this invoice as settled and opens token redemption for all holders.
                </p>
              </div>
            )}

            {/* Admin: lifecycle pause controls */}
            {connected && (
              <div style={{ marginTop: "1.25rem", paddingTop: "1.25rem", borderTop: "1px solid var(--border)" }}>
                <p style={{ fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.6rem" }}>
                  Lifecycle Controls
                  <span className="muted" style={{ fontWeight: 400, marginLeft: "0.4rem" }}>— admin only</span>
                </p>
                <button
                  className={lifecyclePaused ? "btn-success btn-block" : "btn-block"}
                  style={lifecyclePaused ? undefined : { background: "rgba(239,68,68,0.15)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.3)" }}
                  onClick={handleToggleLifecyclePause}
                  disabled={pauseLifecycleLoading || lifecyclePaused === null}
                  aria-busy={pauseLifecycleLoading}
                  aria-pressed={lifecyclePaused === true}
                >
                  {pauseLifecycleLoading && <Spinner />}
                  {pauseLifecycleLoading ? "Updating lifecycle…" : lifecyclePaused ? "Resume Settlement & Redemption" : "Pause Settlement & Redemption"}
                </button>
                <p className="muted" style={{ fontSize: "0.75rem", marginTop: "0.4rem" }}>
                  Pausing blocks <code>settle()</code> and <code>redeem()</code>. Transfers in Issued state continue normally.
                </p>
              </div>
            )}
          </>
        ) : (
          <p className="muted" style={{ fontSize: "0.875rem" }}>
            No contract deployed or contract ID not configured.
          </p>
        )}
      </Card>

      {/* ── Transaction success summary (issue #686) ───────────────────── */}
      <TransactionSuccessSummary
        result={txSuccess}
        onDismiss={() => setTxSuccess(null)}
        explorerBase="https://stellar.expert/explorer/testnet"
      />

      {/* ── Tabs ───────────────────────────────────────────────────────── */}
      <div style={styles.tabs}>
        <button
          onClick={() => setTab("issue")}
          className={tab === "issue" ? "" : "btn-ghost"}
          style={styles.tab}
        >
          Issue Tokens
        </button>
        <button
          onClick={() => setTab("redeem")}
          className={tab === "redeem" ? "" : "btn-ghost"}
          style={styles.tab}
        >
          Redeem
        </button>
        <button
          onClick={handleTabTimeline}
          className={tab === "timeline" ? "" : "btn-ghost"}
          style={styles.tab}
        >
          Timeline
        </button>
      </div>

      {/* ── Issue tab ──────────────────────────────────────────────────── */}
      {tab === "issue" && (
        <WalletGuard>
          <Card>
            <TxStatusBanner stage={issueTx.stage} error={issueTx.error} onDismiss={issueTx.reset} />
            <form onSubmit={handleIssue}>
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend>Identity — recipient</legend>
              <Field
                label="Recipient Address"
                name="issueTo"
                value={issueTo}
                onChange={(e) => setIssueTo(e.target.value)}
                placeholder={address ?? "G…"}
              />
              </fieldset>
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend>Economics — issuance amount</legend>
              <Field
                label="Amount (stroops)"
                name="issueAmount"
                type="number"
                value={issueAmount}
                onChange={(e) => {
                  setIssueAmount(e.target.value);
                  setIssueAmountSubmitError(null);
                }}
                required
                hint="Enter a whole number of stroops — the invoice token's indivisible unit. 1 stroop = 10⁻⁷ of the face-value currency. 1 token represents 1 stroop of face value."
                error={issueAmountValidation.error ?? issueAmountSubmitError}
              />
              </fieldset>
              <button
                type="submit"
                className="btn-block"
                style={{ marginTop: "0.75rem" }}
                disabled={issueLoading || hasIssueAmountError}
                aria-busy={issueLoading}
              >
                {issueLoading && <Spinner />}
                {issueLoading ? "Issuing invoice tokens…" : "Issue Invoice Tokens"}
              </button>
            </form>
          </Card>
        </WalletGuard>
      )}

      {/* ── Redeem tab ─────────────────────────────────────────────────── */}
      {tab === "redeem" && (
        <WalletGuard>
          <Card>
            <TxStatusBanner stage={redeemTx.stage} error={redeemTx.error} onDismiss={redeemTx.reset} />
            {isSettled === false && (
              <p style={{ color: "#f59e0b", fontSize: "0.85rem", marginBottom: "1rem", padding: "0.6rem 0.75rem", background: "var(--surface-2)", borderRadius: 8, border: "1px solid var(--border)" }}>
                ⚠ Redemption is only available after the invoice is settled by the admin.
              </p>
            )}
            {lifecyclePaused && (
              <p role="alert" style={{ color: "#ef4444", fontSize: "0.85rem", marginBottom: "1rem", padding: "0.6rem 0.75rem", background: "rgba(239,68,68,0.08)", borderRadius: 8, border: "1px solid rgba(239,68,68,0.25)" }}>
                ⏸ Redemption is currently paused by the admin. Please check back later.
              </p>
            )}
            <form onSubmit={handleRedeem}>
              <Field
                label="Amount to Redeem (stroops)"
                name="redeemAmount"
                type="number"
                value={redeemAmount}
                onChange={(e) => {
                  setRedeemAmount(e.target.value);
                  setRedeemAmountSubmitError(null);
                }}
                required
                hint="Whole number of stroops to burn. Each stroop corresponds to one unit of the invoice's face value at the exchange rate set during issuance."
                error={redeemAmountValidation.error ?? redeemAmountSubmitError}
              />
              <button
                type="submit"
                className="btn-block"
                style={{ marginTop: "0.75rem" }}
                disabled={redeemLoading || hasRedeemAmountError || !isSettled || !!lifecyclePaused}
                aria-busy={redeemLoading}
              >
                {redeemLoading && <Spinner />}
                {redeemLoading ? "Redeeming tokens…" : "Redeem Tokens"}
              </button>
            </form>
          </Card>
        </WalletGuard>
      )}

      <EventFeed
        events={events}
        loading={eventsLoading}
        onRefresh={fetchEvents}
        title="Recent Invoice Activity"
        autoRefreshInterval={30000}
      />

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          description={confirm.description}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  tabs: {
    display: "inline-flex",
    gap: "0.35rem",
    padding: "0.3rem",
    marginBottom: "1.5rem",
    background: "var(--surface-2)",
    border: "1px solid var(--border)",
    borderRadius: 12,
  },
  tab: { boxShadow: "none" },
  dl: {
    display: "grid",
    gridTemplateColumns: "max-content 1fr",
    gap: "0.3rem 1rem",
    margin: 0,
    fontSize: "0.875rem",
  },
  dt: {
    color: "var(--muted)",
    fontWeight: 500,
  },
  dd: {
    margin: 0,
  },
};
