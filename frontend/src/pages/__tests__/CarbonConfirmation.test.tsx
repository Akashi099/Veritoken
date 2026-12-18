import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CarbonPage from "../CarbonPage";
import { ToastProvider } from "../../lib/toast";

const mocks = vi.hoisted(() => ({
  getMeta: vi.fn(), totalSupply: vi.fn(), mint: vi.fn(),
}));
vi.mock("../../lib/wallet", () => ({ useWallet: () => ({
  connected: true, address: "synthetic-wallet", signTx: vi.fn(),
}) }));
vi.mock("../../lib/contracts/index", () => ({ contracts: { carbon: {
  ...mocks, getRegistryLink: vi.fn().mockResolvedValue(["", ""]),
} } }));
vi.mock("../../lib/stellar", () => ({
  CONTRACT_IDS: { carbonToken: "synthetic-contract" },
  fetchContractEvents: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../components/WalletGuard", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("../../components/LockupStatusCard", () => ({ default: () => null }));
vi.mock("../../components/EventFeed", () => ({ EventFeed: () => null }));
vi.mock("../../components/NetworkIndicator", () => ({ NetworkIndicator: () => <span>Test network</span> }));

function renderPage() {
  render(<ToastProvider><CarbonPage /></ToastProvider>);
}

describe("carbon issuance review", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getMeta.mockResolvedValue({
      project_name: "Synthetic Forest", project_id: "DEMO-1", vintage_year: 2025,
      standard: "Demo standard", country: "NG", verifier: "Demo verifier",
    });
    mocks.totalSupply.mockResolvedValue(100n);
    mocks.mint.mockResolvedValue(undefined);
  });

  it("reviews project, vintage, recipient and supply before minting", async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(/Credits to Mint/), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Issue Carbon Credits" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Synthetic Forest (DEMO-1)");
    expect(dialog).toHaveTextContent("vintage: 2025");
    expect(dialog).toHaveTextContent("synthetic-wallet");
    expect(dialog).toHaveTextContent("100 → 105");
    expect(dialog).toHaveTextContent("cannot be undone by this form");
    expect(mocks.mint).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mocks.mint).toHaveBeenCalledWith(
      "synthetic-wallet", "synthetic-wallet", 5n, expect.any(Function),
    ));
  });

  it("does not offer confirmation when review data cannot be loaded", async () => {
    mocks.getMeta.mockRejectedValue(new Error("Metadata unavailable"));
    renderPage();
    fireEvent.change(screen.getByLabelText(/Credits to Mint/), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Issue Carbon Credits" }));
    await screen.findByText("Metadata unavailable");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.mint).not.toHaveBeenCalled();
  });

  it("explains retirement permanence and receipt lookup before submission", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Retire Credits" }));
    fireEvent.change(screen.getByLabelText(/Amount to Retire/), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Beneficiary Name"), { target: { value: "Demo foundation" } });
    fireEvent.click(screen.getByRole("button", { name: "Retire Credits (Permanent)" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("5 whole token units (5 tCO₂e)");
    expect(dialog).toHaveTextContent("Demo foundation");
    expect(dialog).toHaveTextContent("not a token recipient");
    expect(dialog).toHaveTextContent("cannot be recovered");
    expect(dialog).toHaveTextContent("zero-based index");
    expect(dialog).toHaveTextContent("synthetic-contract");
  });
});
