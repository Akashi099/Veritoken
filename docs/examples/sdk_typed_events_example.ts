/**
 * Typed event example for @veritoken/sdk
 *
 * Demonstrates how to filter and interpret KYC, compliance, invoice, dividend,
 * and retirement events using the SDK's typed event parser.
 *
 * Run with:
 *   npx tsx docs/examples/sdk_typed_events_example.ts
 *
 * Notes:
 * - This example uses a clearly marked mock `getEvents` response so it can run
 *   without a live RPC connection.
 * - Live RPC filtering requires a configured contract ID and network. Replace
 *   the mock `getEvents` implementation with a real client call, e.g.:
 *
 *     const events = await client.getEvents({
 *       contractIds: [CONTRACT_ID],
 *       topics: [[TOPIC_KYC]],
 *     });
 *
 * - All payloads below are synthetic and contain no real identities or
 *   personal data.
 */

import {
  parseEvent,
  parseEvents,
  filterByName,
  TOPIC_KYC,
  TOPIC_COMPLIANCE,
  TOPIC_INVOICE,
  TOPIC_DIVIDEND,
  TOPIC_RETIREMENT,
  type ParsedEvent,
  type KycEventData,
  type ComplianceEventData,
  type InvoiceEventData,
  type DividendEventData,
  type RetirementEventData,
} from "@veritoken/sdk";

// ---------------------------------------------------------------------------
// Synthetic contract ID and mock event stream
// ---------------------------------------------------------------------------

const CONTRACT_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

/**
 * Minimal shape of an event as returned by `getEvents`.
 * The SDK's `parseEvent` / `parseEvents` accept this raw event shape.
 */
interface RawEvent {
  contractId: string;
  topics: string[];
  value: unknown;
  ledger: number;
  txHash: string;
}

/**
 * MOCK getEvents response.
 *
 * In a real integration this would be:
 *   const events = await client.getEvents({
 *     contractIds: [CONTRACT_ID],
 *     topics: [[TOPIC_KYC]], // topic[0] filter
 *   });
 *
 * Here we return a fixed, synthetic list so the example runs offline.
 */
async function mockGetEvents(filter: {
  contractIds: string[];
  topics?: string[][];
}): Promise<RawEvent[]> {
  const allEvents: RawEvent[] = [
    // --- KYC events -------------------------------------------------------
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_KYC, "approve"],
      value: { subject: "GUSER1", tier: 2, expiresAt: 1_900_000_000 },
      ledger: 1001,
      txHash: "0xkyc-approve",
    },
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_KYC, "revoke"],
      value: { subject: "GUSER2", reason: "expired" },
      ledger: 1002,
      txHash: "0xkyc-revoke",
    },
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_KYC, "stale"],
      value: { subject: "GUSER3", lastVerifiedAt: 1_600_000_000 },
      ledger: 1003,
      txHash: "0xkyc-stale",
    },

    // --- Compliance events ------------------------------------------------
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_COMPLIANCE, "rule_updated"],
      value: { ruleId: "R-001", enabled: true },
      ledger: 1004,
      txHash: "0xcomp-rule",
    },
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_COMPLIANCE, "paused"],
      value: { paused: true, reason: "maintenance" },
      ledger: 1005,
      txHash: "0xcomp-pause",
    },
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_COMPLIANCE, "blocked"],
      value: { subject: "GUSER4", ruleId: "R-002" },
      ledger: 1006,
      txHash: "0xcomp-blocked",
    },

    // --- Invoice lifecycle events ----------------------------------------
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_INVOICE, "created"],
      value: { invoiceId: "INV-100", amount: "1000", currency: "USDC" },
      ledger: 1007,
      txHash: "0xinv-created",
    },
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_INVOICE, "funded"],
      value: { invoiceId: "INV-100", funder: "GUSER5" },
      ledger: 1008,
      txHash: "0xinv-funded",
    },
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_INVOICE, "settled"],
      value: { invoiceId: "INV-100", settledAt: 1_700_000_000 },
      ledger: 1009,
      txHash: "0xinv-settled",
    },

    // --- Dividend distribution events ------------------------------------
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_DIVIDEND, "distributed"],
      value: { distributionId: "DIV-1", total: "5000", currency: "USDC" },
      ledger: 1010,
      txHash: "0xdiv-distributed",
    },

    // --- Carbon retirement events ----------------------------------------
    {
      contractId: CONTRACT_ID,
      topics: [TOPIC_RETIREMENT, "retired"],
      value: { retirementId: "RET-1", amount: "250", projectId: "PROJ-9" },
      ledger: 1011,
      txHash: "0xret-retired",
    },
  ];

  // Apply the same filtering semantics a real getEvents call would:
  // match contract ID and topic[0] when provided.
  return allEvents.filter((event) => {
    if (!filter.contractIds.includes(event.contractId)) return false;
    if (filter.topics && filter.topics.length > 0) {
      const topic0 = event.topics[0];
      const matchesTopic = filter.topics.some(
        (topicFilter) => topicFilter[0] === topic0,
      );
      if (!matchesTopic) return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Helpers for narrowing typed events
// ---------------------------------------------------------------------------

/**
 * Type guard: narrows a ParsedEvent to one whose `data` is known/typed.
 * The SDK exposes a `known` discriminant on parsed events.
 */
function isKnown(
  event: ParsedEvent,
): event is ParsedEvent & { known: true; data: unknown } {
  return event.known === true;
}

// ---------------------------------------------------------------------------
// Event interpretation
// ---------------------------------------------------------------------------

function interpretKyc(data: KycEventData): string {
  switch (data.action) {
    case "approve":
      return `KYC approved for ${data.subject} (tier ${data.tier})`;
    case "revoke":
      return `KYC revoked for ${data.subject} (reason: ${data.reason})`;
    case "stale":
      return `KYC stale for ${data.subject} (last verified at ${data.lastVerifiedAt})`;
    default:
      return `KYC event: ${JSON.stringify(data)}`;
  }
}

function interpretCompliance(data: ComplianceEventData): string {
  switch (data.action) {
    case "rule_updated":
      return `Compliance rule ${data.ruleId} ${data.enabled ? "enabled" : "disabled"}`;
    case "paused":
      return `Compliance ${data.paused ? "paused" : "resumed"} (reason: ${data.reason})`;
    case "blocked":
      return `Subject ${data.subject} blocked by rule ${data.ruleId}`;
    default:
      return `Compliance event: ${JSON.stringify(data)}`;
  }
}

function interpretInvoice(data: InvoiceEventData): string {
  switch (data.action) {
    case "created":
      return `Invoice ${data.invoiceId} created for ${data.amount} ${data.currency}`;
    case "funded":
      return `Invoice ${data.invoiceId} funded by ${data.funder}`;
    case "settled":
      return `Invoice ${data.invoiceId} settled at ${data.settledAt}`;
    default:
      return `Invoice event: ${JSON.stringify(data)}`;
  }
}

function interpretDividend(data: DividendEventData): string {
  switch (data.action) {
    case "distributed":
      return `Dividend ${data.distributionId} distributed: ${data.total} ${data.currency}`;
    default:
      return `Dividend event: ${JSON.stringify(data)}`;
  }
}

function interpretRetirement(data: RetirementEventData): string {
  switch (data.action) {
    case "retired":
      return `Retirement ${data.retirementId}: ${data.amount} retired for project ${data.projectId}`;
    default:
      return `Retirement event: ${JSON.stringify(data)}`;
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  // 1. Build a getEvents filter for the contract and a topic[0].
  //    Here we fetch all events for the contract (no topic[0] restriction),
  //    then demonstrate per-category filtering below.
  const rawEvents = await mockGetEvents({
    contractIds: [CONTRACT_ID],
    // topics: [[TOPIC_KYC]], // uncomment to filter to KYC events only
  });

  // 2. Parse the raw events into typed ParsedEvent objects.
  const parsedEvents = parseEvents(rawEvents);

  console.log(`Parsed ${parsedEvents.length} events for ${CONTRACT_ID}\n`);

  // 3. Demonstrate filtering by event name using filterByName.
  const kycEvents = filterByName(parsedEvents, "kyc");
  console.log(`KYC events: ${kycEvents.length}`);

  // 4. Iterate over all parsed events, narrowing with the `known`
  //    discriminant before reading typed `data`.
  for (const event of parsedEvents) {
    if (!isKnown(event)) {
      console.log(`[unknown] ${event.name ?? "unrecognized"} -> ${JSON.stringify(event.data)}`);
      continue;
    }

    // Narrow by category using the event name / topic.
    const name = event.name ?? "";
    if (name.startsWith("kyc")) {
      console.log(interpretKyc(event.data as KycEventData));
    } else if (name.startsWith("compliance")) {
      console.log(interpretCompliance(event.data as ComplianceEventData));
    } else if (name.startsWith("invoice")) {
      console.log(interpretInvoice(event.data as InvoiceEventData));
    } else if (name.startsWith("dividend")) {
      console.log(interpretDividend(event.data as DividendEventData));
    } else if (name.startsWith("retirement")) {
      console.log(interpretRetirement(event.data as RetirementEventData));
    } else {
      console.log(`[other] ${name} -> ${JSON.stringify(event.data)}`);
    }
  }

  // 5. Show single-event parsing with parseEvent.
  const firstRaw = rawEvents[0];
  if (firstRaw) {
    const single = parseEvent(firstRaw);
    console.log(
      `\nparseEvent example: known=${single.known} name=${single.name ?? "unknown"}`,
    );
  }

  // 6. Show topic[0]-based filtering for a single category.
  const complianceRaw = await mockGetEvents({
    contractIds: [CONTRACT_ID],
    topics: [[TOPIC_COMPLIANCE]],
  });
  const complianceParsed = parseEvents(complianceRaw);
  console.log(
    `\nCompliance-only filter (topic[0]=${TOPIC_COMPLIANCE}): ${complianceParsed.length} events`,
  );

  // 7. Show topic[0]-based filtering for the remaining categories.
  for (const [label, topic] of [
    ["KYC", TOPIC_KYC],
    ["Invoice", TOPIC_INVOICE],
    ["Dividend", TOPIC_DIVIDEND],
    ["Retirement", TOPIC_RETIREMENT],
  ] as const) {
    const filtered = await mockGetEvents({
      contractIds: [CONTRACT_ID],
      topics: [[topic]],
    });
    console.log(`${label}-only filter (topic[0]=${topic}): ${filtered.length} events`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});