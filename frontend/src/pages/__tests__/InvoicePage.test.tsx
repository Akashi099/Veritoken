import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { computeAccessibleName } from "dom-accessibility-api";
import InvoicePage from "../../pages/InvoicePage";
import { ToastProvider } from "../../lib/toast";
import { contracts } from "../../lib/contracts/index";

// ── Module mocks ──────────────────────────────────────────────────────────────

const ADDRESS = "GBQG2SJ7MXUH34SI3MJ2I256I5UMGM2QSQZM77YFX5S6JOHXUQJEPC3A";

vi.mock("../../lib/wallet", () => ({
  useWallet: () => ({
    connected: true,
    address: "GBQG2SJ7MXUH34SI3MJ2I256I5UMGM2QSQZM77YFX5S6JOHXUQJEPC3A",
    signTx: vi.fn(),
  }),
}));

vi.mock("../../lib/stellar", () => ({
  CONTRACT_IDS: { invoiceToken: "CTEST123" },
  fetchContractEvents: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../lib/contracts/index", () => ({
  contracts: {
    invoice: {
      getMeta: vi.fn().mockResolvedValue({
        invoice_id: "INV-001",
        issuer: "Acme Corp",
        debtor: "Globex Inc",
        face_value_usd: 1000000n,
        currency: "USD",
        discount_rate_bps: 250,
        due_date: 1767225600,
        ipfs_doc_hash: "",
      }),
      isSettled: vi.fn().mockResolvedValue(true),
      totalSupply: vi.fn().mockResolvedValue(1000n),
      lifecyclePaused: vi.fn().mockResolvedValue(false),
      issue: vi.fn().mockResolvedValue(undefined),
      redeem: vi.fn().mockResolvedValue(undefined),
      settle: vi.fn().mockResolvedValue(undefined),
      getJournal: vi.fn().mockResolvedValue([]),
    },
  },
}));

vi.mock("../../components/WalletGuard", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("../../components/LockupStatusCard", () => ({
  default: () => null,
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderInvoicePage() {
  return render(
    <ToastProvider>
      <InvoicePage />
    </ToastProvider>,
  );
}

/**
 * Asserts every input, select and textarea inside `container` has a
 * programmatically associated accessible name backed by a <label> element
 * (placeholder text alone does not count).
 */
function expectAllControlsLabelled(container: HTMLElement) {
  const controls = container.querySelectorAll<HTMLElement>("input, select, textarea");
  expect(controls.length).toBeGreaterThan(0);
  controls.forEach((control) => {
    const placeholder = control.getAttribute("placeholder");
    const name = computeAccessibleName(control);
    expect(name, `control ${control.outerHTML} has no accessible name`).not.toBe("");
    if (placeholder) expect(name).not.toBe(placeholder);
    expect((control as HTMLInputElement).labels?.length ?? 0).toBeGreaterThan(0);
  });
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("InvoicePage – issue form accessibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("associates a label with every control in the issue form", async () => {
    renderInvoicePage();
    const submit = await screen.findByRole("button", { name: /Issue Invoice Tokens/i });
    expectAllControlsLabelled(submit.closest("form")!);
  });

  it("exposes the issue controls by accessible name", async () => {
    renderInvoicePage();
    expect(await screen.findByRole("textbox", { name: /Recipient Address/i })).toHaveAttribute(
      "name",
      "issueTo",
    );
    expect(screen.getByRole("spinbutton", { name: /^Amount \(stroops\)/i })).toHaveAttribute(
      "name",
      "issueAmount",
    );
  });

  it("still submits the issue form with the entered values", async () => {
    const issueMock = vi.mocked(contracts.invoice.issue);
    renderInvoicePage();

    fireEvent.change(await screen.findByLabelText(/Recipient Address/i), {
      target: { value: ADDRESS },
    });
    fireEvent.change(screen.getByLabelText(/^Amount \(stroops\)/i), {
      target: { value: "500" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Issue Invoice Tokens/i }));
    expect(contracts.invoice.issue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm$/i }));

    await waitFor(() => {
      expect(issueMock).toHaveBeenCalledWith(ADDRESS, ADDRESS, 500n, expect.any(Function));
    });
  });

  it("keeps validation errors associated with the amount control", async () => {
    renderInvoicePage();
    const amount = await screen.findByLabelText(/^Amount \(stroops\)/i);
    fireEvent.change(amount, { target: { value: "-5" } });

    await waitFor(() => {
      expect(amount).toHaveAttribute("aria-invalid", "true");
    });
    const errorId = amount.getAttribute("aria-describedby");
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)).toHaveAttribute("role", "alert");
    expect(screen.getByRole("button", { name: /Issue Invoice Tokens/i })).toBeDisabled();
  });
});

describe("InvoicePage – numeric error placement (issue #1070)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("attaches the whole-stroop error to the amount input instead of a toast", async () => {
    const issueMock = vi.mocked(contracts.invoice.issue);
    renderInvoicePage();
    const amount = await screen.findByLabelText(/^Amount \(stroops\)/i);

    // "1.5" passes the generic amount validator but is not a whole stroop value.
    fireEvent.change(amount, { target: { value: "1.5" } });
    expect(amount).not.toHaveAttribute("aria-invalid");

    fireEvent.submit(amount.closest("form")!);

    await waitFor(() => {
      expect(amount).toHaveAttribute("aria-invalid", "true");
    });
    const errorId = amount.getAttribute("aria-describedby");
    expect(errorId).toBeTruthy();
    const error = document.getElementById(errorId!);
    expect(error).toHaveAttribute("role", "alert");
    expect(error).toHaveTextContent(/whole number of stroops/i);
    expect(issueMock).not.toHaveBeenCalled();

    // Correcting the value clears the field-level error.
    fireEvent.change(amount, { target: { value: "2" } });
    expect(amount).not.toHaveAttribute("aria-invalid");
  });
});

describe("InvoicePage – redeem form accessibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("associates a label with every control in the redeem form", async () => {
    renderInvoicePage();
    fireEvent.click(screen.getByRole("button", { name: /^Redeem$/i }));
    const submit = await screen.findByRole("button", { name: /Redeem Tokens/i });
    expectAllControlsLabelled(submit.closest("form")!);
    expect(screen.getByRole("spinbutton", { name: /Amount to Redeem/i })).toHaveAttribute(
      "name",
      "redeemAmount",
    );
  });
});

describe("InvoicePage – form values after submission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("preserves issue form values when the transaction fails", async () => {
    vi.mocked(contracts.invoice.issue).mockRejectedValueOnce(new Error("Network error"));
    renderInvoicePage();

    const recipient = await screen.findByLabelText(/Recipient Address/i);
    const amount = screen.getByLabelText(/^Amount \(stroops\)/i);
    fireEvent.change(recipient, { target: { value: ADDRESS } });
    fireEvent.change(amount, { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: /Issue Invoice Tokens/i }));
    expect(contracts.invoice.issue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm$/i }));

    expect(await screen.findByText("Network error")).toBeInTheDocument();
    expect(recipient).toHaveValue(ADDRESS);
    expect(amount).toHaveValue(500);
  });

  it("preserves issue form values when the wallet rejects signing", async () => {
    vi.mocked(contracts.invoice.issue).mockRejectedValueOnce(new Error("User declined"));
    renderInvoicePage();

    const amount = await screen.findByLabelText(/^Amount \(stroops\)/i);
    fireEvent.change(amount, { target: { value: "750" } });
    fireEvent.click(screen.getByRole("button", { name: /Issue Invoice Tokens/i }));
    expect(contracts.invoice.issue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm$/i }));

    expect(await screen.findByText("User declined")).toBeInTheDocument();
    expect(amount).toHaveValue(750);
  });

  it("clears issue form values after a confirmed success", async () => {
    renderInvoicePage();

    const recipient = await screen.findByLabelText(/Recipient Address/i);
    const amount = screen.getByLabelText(/^Amount \(stroops\)/i);
    fireEvent.change(recipient, { target: { value: ADDRESS } });
    fireEvent.change(amount, { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: /Issue Invoice Tokens/i }));
    expect(contracts.invoice.issue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm$/i }));

    await waitFor(() => expect(amount).toHaveValue(null));
    expect(recipient).toHaveValue("");
  });

  it("preserves redeem amount when the transaction fails", async () => {
    vi.mocked(contracts.invoice.redeem).mockRejectedValueOnce(new Error("Redeem failed"));
    renderInvoicePage();
    await screen.findByText("INV-001");

    fireEvent.click(screen.getByRole("button", { name: /^Redeem$/i }));
    const amount = await screen.findByLabelText(/Amount to Redeem/i);
    fireEvent.change(amount, { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: /Redeem Tokens/i }));

    expect(await screen.findByText("Redeem failed")).toBeInTheDocument();
    expect(amount).toHaveValue(25);
  });
});

describe("InvoicePage – pending action labels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows action-specific pending text and blocks duplicate issue submissions", async () => {
    let resolveIssue: () => void = () => {};
    const issueMock = vi.mocked(contracts.invoice.issue);
    issueMock.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveIssue = resolve; }),
    );
    renderInvoicePage();

    fireEvent.change(await screen.findByLabelText(/^Amount \(stroops\)/i), {
      target: { value: "500" },
    });
    const form = screen.getByRole("button", { name: /Issue Invoice Tokens/i }).closest("form")!;
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole("button", { name: /^Confirm$/i }));

    const pendingButton = await screen.findByRole("button", { name: /Issuing invoice tokens/i });
    expect(pendingButton).toBeDisabled();
    expect(pendingButton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("invoice-pending-status")).toHaveTextContent(
      "Issuing invoice tokens, please wait.",
    );
    // Spinner is decorative and must not be the only cue.
    expect(screen.getByTestId("spinner")).toHaveAttribute("aria-hidden", "true");

    // A second submission while pending must not trigger another request.
    fireEvent.submit(form);
    fireEvent.click(pendingButton);
    expect(issueMock).toHaveBeenCalledTimes(1);

    resolveIssue();
    expect(await screen.findByRole("button", { name: /Issue Invoice Tokens/i })).toHaveAttribute(
      "aria-busy",
      "false",
    );
    expect(screen.getByTestId("invoice-pending-status")).toHaveTextContent("");
  });
});

describe("InvoicePage – issuance preview", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the default recipient and exact amount; cancel preserves input without issuing", async () => {
    renderInvoicePage();
    await screen.findByText("INV-001");
    const amount = screen.getByLabelText(/^Amount \(stroops\)/i);
    fireEvent.change(amount, { target: { value: "500123" } });
    fireEvent.submit(amount.closest("form")!);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(ADDRESS);
    expect(dialog).toHaveTextContent("500123");
    expect(dialog).toHaveTextContent("INV-001");
    expect(dialog).toHaveTextContent("Not provided");
    expect(dialog.querySelectorAll("input")).toHaveLength(0);
    expect(contracts.invoice.issue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect((amount as HTMLInputElement).value).toBe("500123");
    expect(contracts.invoice.issue).not.toHaveBeenCalled();
  });
});
