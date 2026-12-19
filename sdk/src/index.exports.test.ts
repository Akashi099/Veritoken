import { describe, it, expect } from "vitest";
// Import through the package entry point, not a private module path, so the
// test fails if the alert helpers stop being reachable by integrations.
import * as sdk from "./index.js";
import {
  alertForUnusualAmount,
  createClients,
  ClientFactory,
  checkHealth,
  parseEvent,
  KycRegistryClient,
  RwaTokenClient,
  resolveNetworkConfig,
} from "./index.js";
import type { Alert } from "./index.js";

const ADDRESS = "GBQG2SJ7MXUH34SI3MJ2I256I5UMGM2QSQZM77YFX5S6JOHXUQJEPC3A";

describe("package entry point — alert helper exports (#1077)", () => {
  it("exposes alertForUnusualAmount as a runtime helper", () => {
    expect(typeof alertForUnusualAmount).toBe("function");

    const alert: Alert = alertForUnusualAmount({
      address: ADDRESS,
      amount: 950n,
      maxTransferAmount: 1000n,
      txHash: "abc123",
    });

    expect(alert.severity).toBe("warning");
    expect(alert.category).toBe("unusual_amount");
    expect(alert.address).toBe(ADDRESS);
    expect(alert.txHash).toBe("abc123");
  });
});

describe("package entry point — public export surface (#1268)", () => {
  it("exposes key public runtime exports from the package entry point", () => {
    expect(typeof createClients).toBe("function");
    expect(typeof ClientFactory).toBe("function");
    expect(typeof checkHealth).toBe("function");
    expect(typeof parseEvent).toBe("function");
    expect(typeof alertForUnusualAmount).toBe("function");
    expect(typeof KycRegistryClient).toBe("function");
    expect(typeof RwaTokenClient).toBe("function");
    expect(typeof resolveNetworkConfig).toBe("function");
  });

  it("does not publish internal or test-only helpers", () => {
    expect("mockRpc" in sdk).toBe(false);
    expect((sdk as Record<string, unknown>).mockRpc).toBeUndefined();
  });
});