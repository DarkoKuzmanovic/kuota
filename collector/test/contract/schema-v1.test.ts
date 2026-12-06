import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { validateCollectorDocument } from "../../src/contract/validate.js";
import { PROVIDER_IDS, SCHEMA_VERSION, type CollectorDocument, type ProviderRecord } from "../../src/contract/schema-v1.js";

const FIXTURE_DIRECTORY = findFixtureDirectory();
const REQUIRED_VALID_FIXTURE_NAMES = [
  "valid-auth-needed.json",
  "valid-error.json",
  "valid-limited.json",
  "valid-partial-success.json",
  "valid-window-boundaries.json",
  "valid-stale.json",
  "valid-unlimited.json",
] as const;
const REQUIRED_INVALID_FIXTURE_NAMES = [
  "invalid-credential-shaped-field.json",
  "invalid-credential-shaped-text.json",
  "invalid-details-namespace.json",
  "invalid-details-shape.json",
  "invalid-duplicate-providers.json",
  "invalid-impossible-counts.json",
  "invalid-malformed-percent.json",
  "invalid-stale-without-retention.json",
  "invalid-missing-required-top-level-fields.json",
  "invalid-partial-document.json",
  "invalid-timestamp.json",
  "invalid-unknown-field.json",
  "invalid-unknown-provider.json",
  "invalid-unknown-state.json",
  "invalid-unsupported-schema-version.json",
  "invalid-value-free-errors.json",
] as const;
const VALID_FIXTURE_NAMES = REQUIRED_VALID_FIXTURE_NAMES;
const INVALID_FIXTURE_NAMES = REQUIRED_INVALID_FIXTURE_NAMES;

test("normalized fixture inventory is explicit", () => {
  const expected = [...REQUIRED_VALID_FIXTURE_NAMES, ...REQUIRED_INVALID_FIXTURE_NAMES].sort();
  assert.deepEqual(fixtureNames(), expected);
});

test("schema v2 identity appends Muse after the existing providers", () => {
  assert.equal(SCHEMA_VERSION, 2);
  assert.deepEqual(
    [...PROVIDER_IDS],
    ["claude", "codex", "grok", "kimi", "cursor", "opencode", "commandcode", "antigravity", "mistral", "opendesign", "muse"],
  );
  assert.equal((PROVIDER_IDS as readonly string[]).includes("umans"), false);
});

test("Muse details accept only the tier and retain stale data", () => {
  const record = { id: "muse", state: "stale", lastSuccessAt: "2026-07-10T10:00:00.000Z", details: { muse: { tier: "Pro" } } };
  assert.equal(validateCollectorDocument({ ...minimalDocument, providers: [record] }).ok, true);
  assert.equal(validateCollectorDocument({ ...minimalDocument, providers: [{ ...record, details: { muse: { tier: "Pro", teamId: "123" } } }] }).ok, false);
  assert.equal(validateCollectorDocument({ ...minimalDocument, providers: [{ ...record, details: { muse: {} } }] }).ok, false);
});

const minimalDocument = {
  schemaVersion: 2,
  collectionStartedAt: "2026-07-11T10:00:00.000Z",
  collectionFinishedAt: "2026-07-11T10:00:01.000Z",
  providers: [],
};

test("window duration is optional and must be a positive safe integer", () => {
  const document = (window: object) => ({
    ...minimalDocument,
    providers: [{ id: "codex", state: "ok", windows: [window] }],
  });
  for (const durationSeconds of [1, 18_000, Number.MAX_SAFE_INTEGER]) {
    const result = validateCollectorDocument(document({ id: "primary", label: "Primary", durationSeconds }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.value.providers[0]?.windows?.[0]?.durationSeconds, durationSeconds);
  }
  const absent = validateCollectorDocument(document({ id: "primary", label: "Primary" }));
  assert.equal(absent.ok, true);
  if (absent.ok) assert.equal("durationSeconds" in (absent.value.providers[0]?.windows?.[0] ?? {}), false);
  for (const durationSeconds of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, null, "18000", true, NaN, Infinity]) {
    assert.equal(validateCollectorDocument(document({ id: "primary", label: "Primary", durationSeconds })).ok, false);
  }
});

const typedClaudeRecord: ProviderRecord = {
  id: "claude",
  state: "ok",
  status: "Current",
  lastSuccessAt: "2026-07-11T10:00:00.000Z",
  windows: [{ id: "weekly", label: "Weekly" }],
  details: { claude: { model: "synthetic-model" } },
};
const typedKimiRecord: ProviderRecord = {
  id: "kimi",
  state: "auth-needed",
  details: { kimi: { concurrency: 2 } },
};
const typedCodexRecord: ProviderRecord = {
  id: "codex",
  state: "error",
  details: { codex: { credits: 1.5 } },
};
const typedStaleWithWindow: ProviderRecord = {
  id: "claude",
  state: "stale",
  lastSuccessAt: "2026-07-10T10:00:00.000Z",
  windows: [{ id: "weekly", label: "Weekly" }],
};
const typedStaleWithDetails: ProviderRecord = {
  id: "codex",
  state: "stale",
  lastSuccessAt: "2026-07-10T10:00:00.000Z",
  details: { codex: { credits: 1.5 } },
};
// @ts-expect-error stale details must retain at least one detail field
const typedStaleWithEmptyDetails: ProviderRecord = {
  id: "claude",
  state: "stale",
  lastSuccessAt: "2026-07-10T10:00:00.000Z",
  details: { claude: {} },
};
const typedMismatchedClaudeDetails: ProviderRecord = {
  id: "claude",
  state: "ok",
  // @ts-expect-error provider IDs and namespaced details must match
  details: { umans: { plan: "synthetic-plan" } },
};
const typedMismatchedCodexDetails: ProviderRecord = {
  id: "codex",
  state: "ok",
  // @ts-expect-error provider IDs and namespaced details must match
  details: { claude: { model: "synthetic-model" } },
};
const typedMismatchedKimiDetails: ProviderRecord = {
  id: "kimi",
  state: "ok",
  // @ts-expect-error provider IDs and namespaced details must match
  details: { codex: { credits: 1.5 } },
};
const typedMismatchedGrokDetails: ProviderRecord = {
  id: "grok",
  state: "ok",
  // @ts-expect-error provider IDs and namespaced details must match
  details: { kimi: { concurrency: 2 } },
};
const typedMismatchedKimiNamespaceDetails: ProviderRecord = {
  id: "kimi",
  state: "ok",
  // @ts-expect-error provider IDs and namespaced details must match
  details: { grok: { monthlyUsed: 100 } },
};
const typedGrokRecord: ProviderRecord = {
  id: "grok",
  state: "ok",
  details: { grok: { monthlyUsed: 100, monthlyLimit: 1000, monthlyResetAt: "2026-07-11T10:00:00.000Z" } },
};
const typedKimiOkRecord: ProviderRecord = {
  id: "kimi",
  state: "ok",
  details: { kimi: { concurrency: 2, concurrencyLimit: 4 } },
};
const typedGrokStaleWithDetails: ProviderRecord = {
  id: "grok",
  state: "stale",
  lastSuccessAt: "2026-07-10T10:00:00.000Z",
  details: { grok: { monthlyUsed: 100 } },
};
const typedOpencodeRecord: ProviderRecord = {
  id: "opencode",
  state: "ok",
  windows: [
    { id: "rolling", label: "5h", usedPercent: 12 },
    { id: "weekly", label: "Weekly", usedPercent: 40 },
    { id: "monthly", label: "Monthly", usedPercent: 55 },
  ],
};
const typedCommandCodeRecord: ProviderRecord = {
  id: "commandcode",
  state: "ok",
  windows: [
    { id: "fiveHour", label: "5h", usedPercent: 42, used: 420, limit: 1000 },
  ],
  details: {
    commandcode: {
      monthlyCredits: 200,
      purchasedCredits: 50,
      freeCredits: 10,
      planName: "GOAT",
      exceeded: false,
    },
  },
};
const typedOpencodeWithDetails: ProviderRecord = {
  id: "opencode",
  state: "ok",
  windows: [{ id: "rolling", label: "5h", usedPercent: 1 }],
  // @ts-expect-error opencode records have no details namespace
  details: { opencode: { plan: "synthetic-plan" } },
};
// @ts-expect-error stale details must retain at least one detail field
const typedGrokStaleWithEmptyDetails: ProviderRecord = {
  id: "grok",
  state: "stale",
  lastSuccessAt: "2026-07-10T10:00:00.000Z",
  details: { grok: {} },
};
// @ts-expect-error stale records require a last-success timestamp and retained data
const typedStaleWithoutRetention: ProviderRecord = {
  id: "kimi",
  state: "stale",
};
void [
  typedClaudeRecord,
  typedKimiRecord,
  typedCodexRecord,
  typedGrokRecord,
  typedKimiOkRecord,
  typedOpencodeRecord,
  typedCommandCodeRecord,
  typedOpencodeWithDetails,
  typedStaleWithWindow,
  typedStaleWithDetails,
  typedGrokStaleWithDetails,
  typedMismatchedClaudeDetails,
  typedMismatchedKimiDetails,
  typedMismatchedCodexDetails,
  typedMismatchedGrokDetails,
  typedMismatchedKimiNamespaceDetails,
  typedStaleWithoutRetention,
  typedGrokStaleWithEmptyDetails,
];

test("normalized schema v1 accepts every valid JSON fixture", () => {
  assert.ok(VALID_FIXTURE_NAMES.length > 0, "expected valid normalized fixtures");

  for (const fixtureName of VALID_FIXTURE_NAMES) {
    const result = validateCollectorDocument(loadFixture(fixtureName));

    assert.equal(result.ok, true, fixtureName);
  }
});

test("normalized schema v1 rejects every invalid JSON fixture", () => {
  assert.ok(INVALID_FIXTURE_NAMES.length > 0, "expected invalid normalized fixtures");

  for (const fixtureName of INVALID_FIXTURE_NAMES) {
    const result = validateCollectorDocument(loadFixture(fixtureName));

    assert.equal(result.ok, false, fixtureName);
    if (result.ok) {
      continue;
    }
    assert.ok(result.errors.length > 0, fixtureName);
    for (const issue of result.errors) {
      assert.deepEqual(Object.keys(issue).sort(), ["path", "reason"]);
      assert.equal(typeof issue.path, "string");
      assert.equal(typeof issue.reason, "string");
    }
  }
});

test("normalized schema v1 narrows unknown input to the contract", () => {
  const result = validateCollectorDocument(minimalDocument);

  if (!result.ok) {
    assert.fail("expected a valid collector document");
  }
  const document: CollectorDocument = result.value;
  assert.deepEqual(document.providers, []);
});

test("unlimited windows omit invented limits and percentages", () => {
  const result = validateCollectorDocument(
    documentWith({
      id: "kimi",
      state: "ok",
      windows: [{ id: "requests", label: "Requests", used: 120 }],
    }),
  );

  assert.equal(result.ok, true);
});


test("Kimi concurrencyLimit is optional, namespaced, and a non-negative integer", () => {
  const valid = validateCollectorDocument(documentWith({
    id: "kimi",
    state: "ok",
    details: { kimi: { concurrency: 2, concurrencyLimit: 3 } },
  }));
  const malformed = validateCollectorDocument(documentWith({
    id: "kimi",
    state: "ok",
    details: { kimi: { concurrencyLimit: -1 } },
  }));
  assert.equal(valid.ok, true);
  assert.equal(malformed.ok, false);
});

test("optional fields may be omitted", () => {
  const result = validateCollectorDocument(
    documentWith({ id: "codex", state: "ok" }),
  );

  assert.equal(result.ok, true);
});

test("Claude extra-usage details and integer credit windows remain schema-valid", () => {
  const valid = validateCollectorDocument(
    documentWith({
      id: "claude",
      state: "ok",
      windows: [{ id: "extra-usage", label: "Extra usage", used: 2, limit: 10 }],
      details: {
        claude: {
          extraUsageEnabled: false,
          extraUsageUsedCredits: 2,
          extraUsageMonthlyLimit: 10,
          extraUsageCurrency: "USD",
          extraUsageDecimalPlaces: 2,
          extraUsageDisabledReason: "not_enabled",
        },
      },
    }),
  );
  assert.equal(valid.ok, true);

  const invalid = validateCollectorDocument(
    documentWith({
      id: "claude",
      state: "ok",
      details: { claude: { extraUsageEnabled: "synthetic" } },
    }),
  );
  assert.equal(invalid.ok, false);

  const fractionalWindow = validateCollectorDocument(
    documentWith({
      id: "claude",
      state: "ok",
      windows: [{ id: "session", label: "Session", used: 2.5 }],
    }),
  );
  assert.equal(fractionalWindow.ok, false);
});

test("Grok details are optional, namespaced, and valid as non-negative numbers + timestamp", () => {
  const valid = validateCollectorDocument(
    documentWith({
      id: "grok",
      state: "ok",
      details: { grok: { monthlyUsed: 100, monthlyLimit: 1000, monthlyResetAt: "2026-07-11T10:00:00.000Z" } },
    }),
  );
  const minimal = validateCollectorDocument(documentWith({ id: "grok", state: "ok", details: { grok: {} } }));
  const malformedMonthlyUsed = validateCollectorDocument(
    documentWith({ id: "grok", state: "ok", details: { grok: { monthlyUsed: -1 } } }),
  );
  const malformedTimestamp = validateCollectorDocument(
    documentWith({ id: "grok", state: "ok", details: { grok: { monthlyResetAt: "tomorrow" } } }),
  );
  const unknownField = validateCollectorDocument(
    documentWith({ id: "grok", state: "ok", details: { grok: { unknownFlag: true } } }),
  );
  assert.equal(valid.ok, true);
  assert.equal(minimal.ok, true);
  assert.equal(malformedMonthlyUsed.ok, false);
  assert.equal(malformedTimestamp.ok, false);
  assert.equal(unknownField.ok, false);
});

test("Kimi details are optional, namespaced, and valid as non-negative integers", () => {
  const valid = validateCollectorDocument(
    documentWith({
      id: "kimi",
      state: "ok",
      details: { kimi: { concurrency: 2, concurrencyLimit: 4 } },
    }),
  );
  const minimal = validateCollectorDocument(documentWith({ id: "kimi", state: "ok", details: { kimi: {} } }));
  const malformedConcurrency = validateCollectorDocument(
    documentWith({ id: "kimi", state: "ok", details: { kimi: { concurrency: -1 } } }),
  );
  const malformedConcurrencyLimit = validateCollectorDocument(
    documentWith({ id: "kimi", state: "ok", details: { kimi: { concurrencyLimit: 1.5 } } }),
  );
  assert.equal(valid.ok, true);
  assert.equal(minimal.ok, true);
  assert.equal(malformedConcurrency.ok, false);
  assert.equal(malformedConcurrencyLimit.ok, false);
});

test("Grok and Kimi namespaces correlate with their provider IDs", () => {
  const grokWithKimi = validateCollectorDocument(
    documentWith({ id: "grok", state: "ok", details: { kimi: { concurrency: 2 } } }),
  );
  const kimiWithGrok = validateCollectorDocument(
    documentWith({ id: "kimi", state: "ok", details: { grok: { monthlyUsed: 100 } } }),
  );
  assert.equal(grokWithKimi.ok, false);
  assert.equal(kimiWithGrok.ok, false);
});

test("Grok and Kimi stale records require retained data", () => {
  const grokStaleWithDetails = validateCollectorDocument(
    documentWith({
      id: "grok",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
      details: { grok: { monthlyUsed: 100 } },
    }),
  );
  const grokStaleEmpty = validateCollectorDocument(
    documentWith({
      id: "grok",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
      details: { grok: {} },
    }),
  );
  const kimiStaleWithDetails = validateCollectorDocument(
    documentWith({
      id: "kimi",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
      details: { kimi: { concurrency: 2 } },
    }),
  );
  assert.equal(grokStaleWithDetails.ok, true);
  assert.equal(grokStaleEmpty.ok, false);
  assert.equal(kimiStaleWithDetails.ok, true);
});

test("Cursor details are optional, namespaced, and correlated", () => {
  const valid = validateCollectorDocument(documentWith({
    id: "cursor",
    state: "ok",
    windows: [{ id: "plan", label: "Plan", used: 40, limit: 100, usedPercent: 40 }],
    details: { cursor: { membershipType: "pro", onDemandUsed: 120 } },
  }));
  const mismatched = validateCollectorDocument(documentWith({
    id: "cursor",
    state: "ok",
    details: { kimi: { concurrency: 1 } },
  }));
  assert.equal(valid.ok, true);
  assert.equal(mismatched.ok, false);
});

test("Cursor details validate optional safe text, counts, and percents", () => {
  const valid = validateCollectorDocument(documentWith({
    id: "cursor",
    state: "ok",
    details: {
      cursor: {
        membershipType: "pro",
        onDemandUsed: 250,
        onDemandLimit: 1000,
        autoPercentUsed: 12.5,
        apiPercentUsed: 8,
        totalPercentUsed: 40,
      },
    },
  }));
  const minimal = validateCollectorDocument(documentWith({ id: "cursor", state: "ok", details: { cursor: {} } }));
  const malformedOnDemand = validateCollectorDocument(
    documentWith({ id: "cursor", state: "ok", details: { cursor: { onDemandUsed: -1 } } }),
  );
  const malformedPercent = validateCollectorDocument(
    documentWith({ id: "cursor", state: "ok", details: { cursor: { totalPercentUsed: 101 } } }),
  );
  const unknownField = validateCollectorDocument(
    documentWith({ id: "cursor", state: "ok", details: { cursor: { unknownFlag: true } } }),
  );
  assert.equal(valid.ok, true);
  assert.equal(minimal.ok, true);
  assert.equal(malformedOnDemand.ok, false);
  assert.equal(malformedPercent.ok, false);
  assert.equal(unknownField.ok, false);
});

test("OpenCode records are windows-only and reject any details namespace", () => {
  const valid = validateCollectorDocument(documentWith({
    id: "opencode",
    state: "ok",
    windows: [
      { id: "rolling", label: "5h", usedPercent: 12, resetAt: "2026-09-01T10:00:00.000Z" },
      { id: "weekly", label: "Weekly", usedPercent: 40 },
      { id: "monthly", label: "Monthly", usedPercent: 55 },
    ],
  }));
  const noWindows = validateCollectorDocument(documentWith({ id: "opencode", state: "ok" }));
  const withDetails = validateCollectorDocument(
    documentWith({ id: "opencode", state: "ok", details: { opencode: { plan: "synthetic-plan" } } }),
  );
  const mismatchedDetails = validateCollectorDocument(
    documentWith({ id: "opencode", state: "ok", details: { kimi: { concurrency: 1 } } }),
  );
  const staleWithWindows = validateCollectorDocument(
    documentWith({
      id: "opencode",
      state: "stale",
      lastSuccessAt: "2026-09-01T10:00:00.000Z",
      windows: [{ id: "rolling", label: "5h", usedPercent: 12 }],
    }),
  );
  const staleWithoutRetention = validateCollectorDocument(
    documentWith({ id: "opencode", state: "stale", lastSuccessAt: "2026-09-01T10:00:00.000Z" }),
  );
  assert.equal(valid.ok, true);
  assert.equal(noWindows.ok, true);
  assert.equal(withDetails.ok, false);
  assert.equal(mismatchedDetails.ok, false);
  assert.equal(staleWithWindows.ok, true);
  assert.equal(staleWithoutRetention.ok, false);
});

test("CommandCode details are optional, namespaced, and correlated", () => {
  const valid = validateCollectorDocument(documentWith({
    id: "commandcode",
    state: "ok",
    windows: [
      { id: "fiveHour", label: "5h", usedPercent: 42, used: 420, limit: 1000, resetAt: "2026-09-01T10:00:00.000Z" },
      { id: "weekly", label: "Weekly", usedPercent: 10, used: 30, limit: 300 },
    ],
    details: {
      commandcode: {
        monthlyCredits: 200,
        purchasedCredits: 50,
        freeCredits: 10,
        planName: "GOAT",
        exceeded: false,
      },
    },
  }));
  const minimal = validateCollectorDocument(documentWith({ id: "commandcode", state: "ok", details: { commandcode: {} } }));
  const mismatched = validateCollectorDocument(
    documentWith({ id: "commandcode", state: "ok", details: { cursor: { membershipType: "pro" } } }),
  );
  const negativeCredits = validateCollectorDocument(
    documentWith({ id: "commandcode", state: "ok", details: { commandcode: { monthlyCredits: -1 } } }),
  );
  const nonBooleanExceeded = validateCollectorDocument(
    documentWith({ id: "commandcode", state: "ok", details: { commandcode: { exceeded: "yes" } } }),
  );
  assert.equal(valid.ok, true);
  assert.equal(minimal.ok, true);
  assert.equal(mismatched.ok, false);
  assert.equal(negativeCredits.ok, false);
  assert.equal(nonBooleanExceeded.ok, false);
});

test("CommandCode windows may exceed their cap; other providers may not (exceeded-window exception)", () => {
  const commandCodeExceeded = validateCollectorDocument(
    documentWith({
      id: "commandcode",
      state: "ok",
      windows: [
        { id: "fiveHour", label: "5h", used: 1500, limit: 1000, usedPercent: 100, resetAt: "2026-09-01T10:00:00.000Z" },
      ],
    }),
  );
  assert.equal(commandCodeExceeded.ok, true);
  for (const id of ["claude", "codex", "grok", "kimi", "cursor", "opencode"]) {
    const exceeded = validateCollectorDocument(
      documentWith({
        id,
        state: "ok",
        windows: [
          { id: "rolling", label: "5h", used: 1500, limit: 1000, usedPercent: 100, resetAt: "2026-09-01T10:00:00.000Z" },
        ],
      }),
    );
    assert.equal(exceeded.ok, false, `${id} window must not exceed its limit`);
  }
});

test("CommandCode stale records retain detail facts or windows", () => {
  const staleWithDetails = validateCollectorDocument(
    documentWith({
      id: "commandcode",
      state: "stale",
      lastSuccessAt: "2026-09-01T10:00:00.000Z",
      details: { commandcode: { planName: "GOAT" } },
    }),
  );
  const staleEmptyDetails = validateCollectorDocument(
    documentWith({
      id: "commandcode",
      state: "stale",
      lastSuccessAt: "2026-09-01T10:00:00.000Z",
      details: { commandcode: {} },
    }),
  );
  assert.equal(staleWithDetails.ok, true);
  assert.equal(staleEmptyDetails.ok, false);
});

test("provider details namespaces must match provider IDs", () => {
  const mismatches = [
    { id: "claude", details: { umans: { plan: "synthetic-plan" } } },
    { id: "kimi", details: { codex: { credits: 1.5 } } },
    { id: "codex", details: { claude: { model: "synthetic-model" } } },
    { id: "grok", details: { kimi: { concurrency: 2 } } },
    { id: "kimi", details: { grok: { monthlyUsed: 100 } } },
  ];

  for (const provider of mismatches) {
    const result = validateCollectorDocument(documentWith({ ...provider, state: "ok" }));
    assert.equal(result.ok, false);
  }
});

test("stale records require a timestamp and retained data", () => {
  const staleWithWindow = validateCollectorDocument(
    documentWith({
      id: "claude",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
      windows: [{ id: "weekly", label: "Weekly" }],
    }),
  );
  assert.equal(staleWithWindow.ok, true);

  const staleWithDetails = validateCollectorDocument(
    documentWith({
      id: "codex",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
      details: { codex: { credits: 1.5 } },
    }),
  );
  assert.equal(staleWithDetails.ok, true);

  const missingTimestamp = validateCollectorDocument(
    documentWith({
      id: "claude",
      state: "stale",
      windows: [{ id: "weekly", label: "Weekly" }],
    }),
  );
  assert.equal(missingTimestamp.ok, false);
  if (!missingTimestamp.ok) {
    assert.ok(
      missingTimestamp.errors.some(
        (issue) => issue.path === "$.providers[0].lastSuccessAt",
      ),
    );
  }

  const missingRetention = validateCollectorDocument(
    documentWith({
      id: "kimi",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
    }),
  );
  assert.equal(missingRetention.ok, false);

  const emptyDetails = validateCollectorDocument(
    documentWith({
      id: "codex",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
      details: { codex: {} },
    }),
  );
  assert.equal(emptyDetails.ok, false);
});

test("document state fixtures describe partial and unlimited semantics", () => {
  const partial = validateCollectorDocument(loadFixture("valid-partial-success.json"));
  assert.equal(partial.ok, true);
  if (partial.ok) {
    assert.deepEqual(
      partial.value.providers.map(({ id, state }) => ({ id, state })),
      [
        { id: "claude", state: "ok" },
        { id: "kimi", state: "auth-needed" },
        { id: "codex", state: "error" },
      ],
    );
  }

  const unlimited = validateCollectorDocument(loadFixture("valid-unlimited.json"));
  assert.equal(unlimited.ok, true);
  if (unlimited.ok) {
    const provider = unlimited.value.providers[0];
    assert.ok(provider);
    assert.equal(provider.id, "kimi");
    assert.equal(provider.windows?.[0]?.limit, undefined);
    assert.equal(provider.windows?.[0]?.usedPercent, undefined);
  }

  const stale = validateCollectorDocument(loadFixture("valid-stale.json"));
  assert.equal(stale.ok, true);
  if (stale.ok) {
    const provider = stale.value.providers[0];
    assert.ok(provider);
    assert.equal(provider.state, "stale");
    assert.equal(typeof provider.lastSuccessAt, "string");
    assert.ok((provider.windows?.length ?? 0) > 0 || provider.details !== undefined);
  }
});

test("accepts usage window boundary values", () => {
  const result = validateCollectorDocument(loadFixture("valid-window-boundaries.json"));

  assert.equal(result.ok, true);
  if (result.ok) {
    const provider = result.value.providers[0];
    assert.ok(provider);
    assert.deepEqual(
      provider.windows?.map(({ id, used, limit, usedPercent }) => ({
        id,
        used,
        limit,
        usedPercent,
      })),
      [
        { id: "at-limit", used: 100, limit: 100, usedPercent: 100 },
        { id: "empty", used: 0, limit: 100, usedPercent: 0 },
        { id: "zero-limit", used: 0, limit: 0, usedPercent: 0 },
      ],
    );
  }
});

test("focused invalid fixtures report their contract failures", () => {
  const unsupported = validateCollectorDocument(loadFixture("invalid-unsupported-schema-version.json"));
  assertHasIssue(unsupported, "$.schemaVersion", "unsupported schema version");

  const missingTopLevel = validateCollectorDocument(
    loadFixture("invalid-missing-required-top-level-fields.json"),
  );
  assertHasIssue(missingTopLevel, "$.collectionStartedAt", "required field");
  assertHasIssue(missingTopLevel, "$.collectionFinishedAt", "required field");

  const partial = validateCollectorDocument(loadFixture("invalid-partial-document.json"));
  assertHasIssue(partial, "$.providers", "expected an array");

  const duplicate = validateCollectorDocument(loadFixture("invalid-duplicate-providers.json"));
  assertHasIssue(duplicate, "$.providers[1].id", "duplicate provider");

  const valueFree = validateCollectorDocument(loadFixture("invalid-value-free-errors.json"));
  assert.equal(valueFree.ok, false);
  if (!valueFree.ok) {
    for (const issue of valueFree.errors) {
      assert.deepEqual(Object.keys(issue).sort(), ["path", "reason"]);
      assert.equal("value" in issue, false);
    }
  }

  const staleWithoutRetention = validateCollectorDocument(
    loadFixture("invalid-stale-without-retention.json"),
  );
  assertHasIssue(
    staleWithoutRetention,
    "$.providers[0]",
    "stale provider requires retained usage data",
  );
});

test("rejects stale records with unknown provider IDs without retaining issue values", () => {
  const result = validateCollectorDocument(
    documentWith({
      id: "synthetic-provider",
      state: "stale",
      lastSuccessAt: "2026-07-10T10:00:00.000Z",
    }),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.length > 0);
    for (const issue of result.errors) {
      assert.deepEqual(Object.keys(issue).sort(), ["path", "reason"]);
      assert.equal(typeof issue.path, "string");
      assert.equal(typeof issue.reason, "string");
      assert.equal("value" in issue, false);
    }
    assert.ok(
      result.errors.some(
        (issue) => issue.path === "$.providers[0].id" && issue.reason === "unknown provider",
      ),
    );
    assert.ok(
      result.errors.some(
        (issue) =>
          issue.path === "$.providers[0]" &&
          issue.reason === "stale provider requires retained usage data",
      ),
    );
  }
});

test("migrates schema v1 documents by stripping umans then validating as v2", () => {
  const result = validateCollectorDocument({
    schemaVersion: 1,
    collectionStartedAt: "2026-07-11T10:00:00.000Z",
    collectionFinishedAt: "2026-07-11T10:00:01.000Z",
    providers: [
      {
        id: "claude",
        state: "ok",
        status: "Usage is current",
        windows: [{ id: "weekly", label: "Weekly", usedPercent: 10, used: 10, limit: 100 }],
        details: { claude: { model: "synthetic-model" } },
      },
      { id: "umans", state: "auth-needed", status: "Login required" },
      { id: "codex", state: "error", status: "Provider unavailable" },
    ],
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.schemaVersion, 2);
  assert.deepEqual(
    result.value.providers.map((provider) => provider.id),
    ["claude", "codex"],
  );
});

test("rejects schema v2 documents that still include umans", () => {
  const result = validateCollectorDocument({
    schemaVersion: 2,
    collectionStartedAt: "2026-07-11T10:00:00.000Z",
    collectionFinishedAt: "2026-07-11T10:00:01.000Z",
    providers: [{ id: "umans", state: "auth-needed", status: "Login required" }],
  });
  assert.equal(result.ok, false);
});

test("migration does not salvage malformed non-umans fields", () => {
  const result = validateCollectorDocument({
    schemaVersion: 1,
    collectionStartedAt: "2026-07-11T10:00:00.000Z",
    collectionFinishedAt: "2026-07-11T10:00:01.000Z",
    providers: [
      { id: "claude", state: "ok", windows: [{ id: "weekly", label: "Weekly", usedPercent: 101 }] },
      { id: "umans", state: "auth-needed", status: "Login required" },
    ],
  });
  assert.equal(result.ok, false);
});

test("accepts UTC timestamps without fractional seconds", () => {
  const result = validateCollectorDocument({
    schemaVersion: 2,
    collectionStartedAt: "2026-07-11T10:00:00Z",
    collectionFinishedAt: "2026-07-11T10:00:01Z",
    providers: [],
  });

  assert.equal(result.ok, true);
});

function assertHasIssue(
  result: ReturnType<typeof validateCollectorDocument>,
  path: string,
  reason: string,
): void {
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.some((issue) => issue.path === path && issue.reason === reason));
  }
}

function documentWith(provider: unknown): unknown {
  return {
    schemaVersion: 2,
    collectionStartedAt: minimalDocument.collectionStartedAt,
    collectionFinishedAt: minimalDocument.collectionFinishedAt,
    providers: [provider],
  };
}

function loadFixture(name: string): unknown {
  const contents = readFileSync(resolve(FIXTURE_DIRECTORY, name), "utf8");
  return JSON.parse(contents) as unknown;
}

function fixtureNames(): readonly string[] {
  return readdirSync(FIXTURE_DIRECTORY)
    .filter((name) => name.endsWith(".json"))
    .sort();
}

function findFixtureDirectory(): string {
  let directory = dirname(fileURLToPath(import.meta.url));

  while (true) {
    const candidate = resolve(directory, "tests/fixtures/normalized");
    if (existsSync(candidate)) {
      return candidate;
    }

    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error("Could not locate tests/fixtures/normalized from the compiled test");
    }
    directory = parent;
  }
}
