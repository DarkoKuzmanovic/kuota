import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createAntigravityAdapter, defaultRunAgy, resolveAgyBinary, type AgyRunner } from "../../../src/providers/antigravity/adapter.js";
import { parseAntigravityUsageResponse } from "../../../src/providers/antigravity/usage.js";
import { validateProviderRecord } from "../../../src/contract/validate.js";

const now = Date.parse("2026-12-06T20:00:00.000Z");
const observedAt = new Date(now).toISOString();
const context = { signal: new AbortController().signal, dependencies: {} };

// Real-shaped synthetic `agy usage --json` output (agy v1.5.25), wire order kept: weekly before 5h.
function usage(groups: unknown = [
  { name: "Gemini Models", description: "synthetic", buckets: [
    { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.9685815572738647, reset_time: "2026-12-12T21:53:48Z" },
    { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 0.75, reset_time: "2026-12-06T23:16:12Z" },
  ] },
  { name: "Claude and GPT models", description: "synthetic", buckets: [
    { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
    { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
  ] },
]): unknown {
  return { conversation_id: "", status: "SUCCESS", response: "synthetic", usage: { total_tokens: 0 }, command: { name: "usage", data: { description: "synthetic", groups } } };
}

const expectedWindows = [
  { id: "gemini-5h", label: "Gemini 5h", durationSeconds: 18000, usedPercent: 25, resetAt: "2026-12-06T23:16:12.000Z" },
  { id: "gemini-weekly", label: "Gemini weekly", durationSeconds: 604800, usedPercent: 3.14, resetAt: "2026-12-12T21:53:48.000Z" },
  { id: "claude-gpt-5h", label: "Claude/GPT 5h", durationSeconds: 18000, usedPercent: 0 },
  { id: "claude-gpt-weekly", label: "Claude/GPT weekly", durationSeconds: 604800, usedPercent: 0 },
];

function syntheticHome(options: { binary?: string; state?: boolean } = {}): string {
  const home = mkdtempSync(join(tmpdir(), "kuota-agy-test-"));
  if (options.state !== false) mkdirSync(join(home, ".gemini", "antigravity-cli"), { recursive: true });
  if (options.binary !== undefined) {
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(join(home, ".local", "bin", "agy"), options.binary);
    chmodSync(join(home, ".local", "bin", "agy"), 0o755);
  }
  return home;
}

test("parser bridges real-shaped agy output into four ordered windows and omits epoch resets", () => {
  const parsed = parseAntigravityUsageResponse(usage(), observedAt);
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.record, { id: "antigravity", state: "ok", lastSuccessAt: observedAt, windows: expectedWindows });
  assert.equal(JSON.stringify(parsed.record).includes("1970"), false);
  assert.ok(validateProviderRecord(parsed.record).ok);
});

test("parser clamps fractions, skips unusable buckets and keeps future buckets after the known four", () => {
  const parsed = parseAntigravityUsageResponse(usage([
    { name: "New Models", buckets: [{ id: "new-daily", window: "daily", remaining_fraction: 0.5, reset_time: "2026-12-07T00:00:00Z" }] },
    { name: "Gemini Models", buckets: [
      { id: "gemini-5h", window: "5h", remaining_fraction: -0.5 },
      { id: "gemini-weekly", window: "weekly", remaining_fraction: 1.5, reset_time: "not a date" },
      { id: "3p-5h", window: "5h", remaining_fraction: "0.5", reset_time: "1970-01-01T00:00:00Z" },
      { id: "bad id!", window: "5h", remaining_fraction: 0.5 },
      "not a bucket",
    ] },
    "not a group",
  ]), observedAt);
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.record.windows, [
    { id: "gemini-5h", label: "Gemini 5h", durationSeconds: 18000, usedPercent: 100 },
    { id: "gemini-weekly", label: "Gemini weekly", durationSeconds: 604800, usedPercent: 0 },
    { id: "new-daily", label: "New Models daily", usedPercent: 50, resetAt: "2026-12-07T00:00:00.000Z" },
  ]);
});

test("parser rejects non-success, malformed and empty documents", () => {
  for (const input of [null, [], {}, { ...Object(usage()), status: "ERROR" }, { status: "SUCCESS", command: { data: {} } }, usage([]), usage([{ name: "x", buckets: [] }])]) {
    assert.deepEqual(parseAntigravityUsageResponse(input, observedAt), { ok: false, reason: "malformed-response" });
  }
});

test("missing binary or missing CLI state fails fast to auth-needed without running agy", async () => {
  let runs = 0;
  const run: AgyRunner = async () => { runs += 1; return { code: 0, stdout: JSON.stringify(usage()), terminated: false }; };
  const noBinary = syntheticHome();
  const noState = syntheticHome({ binary: "#!/bin/sh\n", state: false });
  try {
    for (const home of [noBinary, noState]) {
      const record = await createAntigravityAdapter({ homeDirectory: home, environment: { PATH: "/usr/bin:/bin" }, run }).collect(context);
      assert.deepEqual(record, { id: "antigravity", state: "auth-needed", status: "Antigravity CLI not set up" });
    }
    assert.equal(runs, 0);
  } finally {
    rmSync(noBinary, { recursive: true, force: true });
    rmSync(noState, { recursive: true, force: true });
  }
});

test("binary lookup prefers PATH, then ~/.local/bin, and ignores relative PATH entries", async () => {
  const home = syntheticHome({ binary: "#!/bin/sh\n" });
  const other = syntheticHome({ binary: "#!/bin/sh\n" });
  try {
    assert.equal(await resolveAgyBinary(`relative:${join(other, ".local", "bin")}`, home), join(other, ".local", "bin", "agy"));
    assert.equal(await resolveAgyBinary("/usr/bin:/bin", home), join(home, ".local", "bin", "agy"));
    assert.equal(await resolveAgyBinary(undefined, other), join(other, ".local", "bin", "agy"));
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test("adapter maps runner failures to a value-free error", async () => {
  const home = syntheticHome({ binary: "#!/bin/sh\n" });
  try {
    for (const outcome of [
      { code: 1, stdout: JSON.stringify(usage()), terminated: false },
      { code: 0, stdout: "", terminated: true },
      { code: 0, stdout: "not json synthetic-secret-canary", terminated: false },
      { code: 0, stdout: JSON.stringify({ status: "ERROR", response: "synthetic-secret-canary" }), terminated: false },
    ]) {
      const record = await createAntigravityAdapter({ homeDirectory: home, environment: {}, run: async () => outcome }).collect(context);
      assert.deepEqual(record, { id: "antigravity", state: "error", status: "Provider unavailable" });
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("real runner executes agy usage --json without a shell and the adapter returns ok", async () => {
  const home = syntheticHome({ binary: `#!/bin/sh\n[ "$1 $2 $#" = "usage --json 2" ] || exit 3\ncat <<'EOF'\n${JSON.stringify(usage())}\nEOF\n` });
  try {
    const record = await createAntigravityAdapter({ homeDirectory: home, environment: {}, now: () => now }).collect(context);
    assert.deepEqual(record, { id: "antigravity", state: "ok", lastSuccessAt: observedAt, windows: expectedWindows });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("real runner bounds output, honors abort and reaps the whole process group", async () => {
  const home = syntheticHome();
  const script = (name: string, body: string): string => {
    const path = join(home, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  const marker = join(home, "grandchild-alive");
  try {
    const failing = await defaultRunAgy(script("fail", "echo synthetic; exit 7"), new AbortController().signal);
    assert.deepEqual(failing, { code: 7, stdout: "synthetic\n", terminated: false });

    const overflow = await defaultRunAgy(script("overflow", "head -c 400000 /dev/zero; sleep 30"), new AbortController().signal);
    assert.deepEqual(overflow, { code: 1, stdout: "", terminated: true });

    const controller = new AbortController();
    const started = Date.now();
    // The grandchild ignores SIGTERM, so only the group SIGKILL can stop it.
    const hanging = defaultRunAgy(script("hang", `sh -c 'trap "" TERM; while true; do touch ${marker}; sleep 0.1; done' &\nsleep 30`), controller.signal);
    setTimeout(() => controller.abort(), 200);
    assert.deepEqual(await hanging, { code: 1, stdout: "", terminated: true });
    assert.ok(Date.now() - started < 5000);
    rmSync(marker, { force: true });
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(existsSync(marker), false, "grandchild survived termination");

    const aborted = new AbortController();
    aborted.abort();
    assert.deepEqual(await defaultRunAgy(script("never", "exit 0"), aborted.signal), { code: 1, stdout: "", terminated: true });
    assert.equal((await defaultRunAgy(join(home, "missing"), new AbortController().signal)).code, 127);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
