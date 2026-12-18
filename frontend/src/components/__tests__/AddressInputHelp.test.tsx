/**
 * Tests for AddressInput helpText and error props — Issue UX-ADDR-001
 *
 * Verifies that:
 *  - helpText is rendered and linked to the input via aria-describedby
 *  - error is rendered as role=alert and linked via aria-describedby
 *  - both helpText and error can coexist in aria-describedby
 *  - aria-invalid is set only when error is present
 *  - the STELLAR_ADDRESS_HELP constant is a non-empty string
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { AddressInput, STELLAR_ADDRESS_HELP } from "../AddressInput";

afterEach(() => {
  cleanup();
});

vi.mock("../../lib/addressBook", () => ({
  useAddressBook: () => ({ search: () => [] }),
}));

function renderAddressInput(
  overrides: Partial<React.ComponentProps<typeof AddressInput>> = {},
) {
  return render(
    <AddressInput
      label="Recipient"
      value=""
      onChange={vi.fn()}
      {...overrides}
    />,
  );
}

// ── STELLAR_ADDRESS_HELP constant ─────────────────────────────────────────────

describe("STELLAR_ADDRESS_HELP constant", () => {
  it("is a non-empty string", () => {
    expect(typeof STELLAR_ADDRESS_HELP).toBe("string");
    expect(STELLAR_ADDRESS_HELP.length).toBeGreaterThan(20);
  });

  it("mentions the G prefix", () => {
    expect(STELLAR_ADDRESS_HELP).toMatch(/\bG\b/);
  });

  it("mentions 56 characters", () => {
    expect(STELLAR_ADDRESS_HELP).toMatch(/56/);
  });

  it("warns against entering a secret key", () => {
    expect(STELLAR_ADDRESS_HELP).toMatch(/secret|starts with S/i);
  });
});

// ── helpText prop ─────────────────────────────────────────────────────────────

describe("AddressInput – helpText prop", () => {
  it("renders the help text below the input", () => {
    renderAddressInput({ helpText: "Enter a G… address." });
    expect(screen.getByText("Enter a G… address.")).toBeDefined();
  });

  it("associates helpText with the input via aria-describedby", () => {
    renderAddressInput({ helpText: "Enter a G… address." });
    const input = screen.getByRole("textbox");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    expect(ids.length).toBeGreaterThan(0);
    const helpEl = ids.map((id) => document.getElementById(id)).find((el) => el?.textContent?.includes("G…"));
    expect(helpEl).toBeDefined();
  });

  it("does not set aria-describedby when no helpText and no error", () => {
    renderAddressInput();
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("aria-describedby")).toBeNull();
  });
});

// ── error prop ────────────────────────────────────────────────────────────────

describe("AddressInput – error prop", () => {
  it("renders the error as role=alert", () => {
    renderAddressInput({ error: "Invalid Stellar address" });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Invalid Stellar address");
  });

  it("sets aria-invalid on the input when error is provided", () => {
    renderAddressInput({ error: "Invalid Stellar address" });
    expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBe("true");
  });

  it("associates error with the input via aria-describedby", () => {
    renderAddressInput({ error: "Bad address" });
    const input = screen.getByRole("textbox");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    const errorEl = ids.map((id) => document.getElementById(id)).find((el) => el?.getAttribute("role") === "alert");
    expect(errorEl).toBeDefined();
  });

  it("does not set aria-invalid when error is null", () => {
    renderAddressInput({ error: null });
    expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBeNull();
  });
});

// ── helpText + error coexist ──────────────────────────────────────────────────

describe("AddressInput – helpText and error coexist", () => {
  it("both helpText and error are referenced by aria-describedby", () => {
    renderAddressInput({
      helpText: "Enter a G… address.",
      error: "Must start with G",
    });
    const input = screen.getByRole("textbox");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    const nodes = ids.map((id) => document.getElementById(id));
    const hasHelp = nodes.some((n) => n?.textContent?.includes("G…"));
    const hasError = nodes.some((n) => n?.getAttribute("role") === "alert");
    expect(hasHelp).toBe(true);
    expect(hasError).toBe(true);
  });
});
