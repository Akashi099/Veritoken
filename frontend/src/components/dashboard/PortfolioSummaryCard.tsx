/**
 * PortfolioSummaryCard — shows per-asset-type balance breakdown and a pie chart.
 * Issue #547
 */

import { Component, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { Card, Skeleton } from "../ui";
import { StaleDataIndicator, getQueryFreshness } from "../StaleDataIndicator";
import HelpPanel, { type HelpItem } from "../HelpPanel";
import { contracts } from "../../lib/contracts/index";
import { CONTRACT_IDS } from "../../lib/stellar";

// ── Types ─────────────────────────────────────────────────────────────────────

interface AssetBalance {
  assetType: string;
  label: string;
  balance: bigint;
  contractId: string;
}

interface Props {
  walletAddress: string | null;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const COLORS: Record<string, string> = {
  Invoice: "#6366f1",
  Property: "#10b981",
  Carbon: "#f59e0b",
};

// ── Portfolio filter help copy ────────────────────────────────────────────────

const PORTFOLIO_FILTER_HELP_ITEMS: HelpItem[] = [
  {
    heading: "Asset filter",
    body: "The chart and balance rows show only asset types your wallet currently holds. Asset types with a zero balance are hidden. Use the Invoice, Property, and Carbon pages to acquire or transfer tokens.",
  },
  {
    heading: "Invoice tokens",
    body: "Invoice tokens represent tokenized accounts-receivable invoices. Each unit is backed by an on-chain invoice record with a face value, due date, and IPFS document hash. Tokens can be transferred to other KYC-approved addresses until the invoice is settled.",
  },
  {
    heading: "Property tokens",
    body: "Property tokens represent fractional ownership of a real-estate asset. Each unit is one share of the on-chain property record. Dividends are distributed pro-rata to all holders when the property admin calls the dividend function.",
  },
  {
    heading: "Carbon tokens",
    body: "Carbon tokens represent verified carbon credits (1 token = 1 tonne of CO\u2082e). Credits can be transferred between KYC-approved wallets or permanently retired. Retirement is irreversible — retired credits are burned and an on-chain receipt is written.",
  },
  {
    heading: "Network filter",
    body: "Balances shown here are live on the network configured in your environment (testnet or mainnet). Switching networks requires reconnecting your wallet and updating the contract IDs in the application environment. Testnet balances have no real-world value.",
  },
  {
    heading: "Status filter",
    body: "Active positions are wallets with a balance greater than zero. The 'No token positions yet' state means this wallet holds no tokens on the current network. KYC approval is required before any tokens can be received; visit the KYC page if your wallet is not yet approved.",
  },
];

const ASSET_CONTRACTS: Array<{
  key: keyof typeof CONTRACT_IDS;
  label: string;
  assetType: string;
  getBalance: (addr: string) => Promise<bigint>;
}> = [
  {
    key: "invoiceToken",
    label: "Invoice",
    assetType: "invoice",
    getBalance: (addr) => contracts.invoice.balance(addr),
  },
  {
    key: "propertyToken",
    label: "Property",
    assetType: "property",
    getBalance: (addr) => contracts.property.balance(addr),
  },
  {
    key: "carbonToken",
    label: "Carbon",
    assetType: "carbon",
    getBalance: (addr) => contracts.carbon.balance(addr),
  },
];

// ── Error boundary for this card ──────────────────────────────────────────────

class PortfolioErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <Card title="Portfolio Summary">
          <p style={{ color: "#ef4444", fontSize: "0.875rem" }}>
            Failed to load portfolio data.
          </p>
        </Card>
      );
    }
    return this.props.children;
  }
}

// ── Query function ────────────────────────────────────────────────────────────

async function fetchPortfolioBalances(walletAddress: string): Promise<AssetBalance[]> {
  const results = await Promise.allSettled(
    ASSET_CONTRACTS.filter((a) => CONTRACT_IDS[a.key]).map(async (asset) => ({
      assetType: asset.assetType,
      label: asset.label,
      balance: await asset.getBalance(walletAddress),
      contractId: CONTRACT_IDS[asset.key],
    }))
  );

  return results
    .filter(
      (r): r is PromiseFulfilledResult<AssetBalance> => r.status === "fulfilled"
    )
    .map((r) => r.value);
}

// ── Component ─────────────────────────────────────────────────────────────────

function PortfolioSummaryCardInner({ walletAddress }: Props) {
  const { data, isLoading, error, isRefetchError, isPaused, dataUpdatedAt, refetch } = useQuery({
    queryKey: ["portfolioBalances", walletAddress],
    queryFn: () =>
      walletAddress ? fetchPortfolioBalances(walletAddress) : Promise.resolve([]),
    enabled: !!walletAddress,
    staleTime: 30_000,
  });

  if (!walletAddress) {
    return (
      <Card title="Portfolio Summary">
        <p className="muted" style={{ fontSize: "0.875rem" }}>
          Connect wallet to view your portfolio.
        </p>
      </Card>
    );
  }

  if (isLoading) {
    return (
      <Card title="Portfolio Summary">
        <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <Skeleton height="1rem" width="60%" />
          <Skeleton height="1rem" width="80%" />
          <Skeleton height="180px" />
        </div>
      </Card>
    );
  }

  // Only replace the card with an error when there is no cached read to show.
  if (error && data === undefined) {
    return (
      <Card title="Portfolio Summary">
        <p style={{ color: "#ef4444", fontSize: "0.875rem" }}>
          {error instanceof Error ? error.message : "Failed to load balances."}
        </p>
      </Card>
    );
  }

  const freshness = getQueryFreshness({
    hasData: data !== undefined,
    isRefetchError,
    isPaused,
    dataUpdatedAt,
  });

  const balances = data ?? [];
  const nonZero = balances.filter((b) => b.balance > 0n);
  const totalPositions = nonZero.length;

  const pieData = nonZero.map((b) => ({
    name: b.label,
    value: Number(b.balance),
  }));

  return (
    <Card title="Portfolio Summary">
      <StaleDataIndicator {...freshness} onRetry={() => void refetch()} />
      <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <div>
          <p className="muted" style={{ fontSize: "0.78rem", marginBottom: "0.2rem" }}>
            Active positions
          </p>
          <p style={{ fontSize: "1.5rem", fontWeight: 700 }}>{totalPositions}</p>
        </div>
        {nonZero.map((b) => (
          <div key={b.assetType}>
            <p className="muted" style={{ fontSize: "0.78rem", marginBottom: "0.2rem" }}>
              {b.label}
            </p>
            <p style={{ fontSize: "1.1rem", fontWeight: 600 }}>
              {Number(b.balance).toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      {totalPositions === 0 ? (
        <div>
          <p style={{ fontSize: "0.9rem", fontWeight: 600, marginBottom: "0.3rem" }}>
            No token positions yet
          </p>
          <p className="muted" style={{ fontSize: "0.875rem" }}>
            This wallet does not hold any invoice, property, or carbon tokens.{" "}
            <Link to="/invoices">Invoices</Link>,{" "}
            <Link to="/property">Property</Link>, and{" "}
            <Link to="/carbon">Carbon</Link> pages show what you can hold.
          </p>
        </div>
      ) : (
        <div
          role="img"
          aria-label={`Portfolio breakdown: ${pieData.map((d) => `${d.name} ${d.value}`).join(", ")}`}
          style={{ width: "100%", height: 200 }}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                outerRadius={70}
                label={({ name }) => name}
              >
                {pieData.map((entry) => (
                  <Cell
                    key={entry.name}
                    fill={COLORS[entry.name] ?? "#8884d8"}
                  />
                ))}
              </Pie>
              <Tooltip formatter={(value: number) => value.toLocaleString()} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}

      <HelpPanel
        title="About portfolio filters"
        items={PORTFOLIO_FILTER_HELP_ITEMS}
        style={{ marginTop: "1.25rem" }}
      />
    </Card>
  );
}

export function PortfolioSummaryCard(props: Props) {
  return (
    <PortfolioErrorBoundary>
      <PortfolioSummaryCardInner {...props} />
    </PortfolioErrorBoundary>
  );
}
