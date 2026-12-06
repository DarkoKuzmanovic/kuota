import { validateProviderRecord } from "../../contract/validate.js";
import type { AntigravityProviderRecord, UsageWindow } from "../../contract/schema-v1.js";

export type AntigravityUsageParseResult =
  | { readonly ok: true; readonly record: AntigravityProviderRecord & { readonly state: "ok" } }
  | { readonly ok: false; readonly reason: "malformed-response" };

// Stable Kuota ids for the buckets `agy usage --json` reports today, in display order.
const KNOWN_BUCKETS: Readonly<Record<string, { readonly id: string; readonly label: string; readonly order: number }>> = {
  "gemini-5h": { id: "gemini-5h", label: "Gemini 5h", order: 0 },
  "gemini-weekly": { id: "gemini-weekly", label: "Gemini weekly", order: 1 },
  "3p-5h": { id: "claude-gpt-5h", label: "Claude/GPT 5h", order: 2 },
  "3p-weekly": { id: "claude-gpt-weekly", label: "Claude/GPT weekly", order: 3 },
};
const DURATIONS: Readonly<Record<string, number>> = { "5h": 18000, weekly: 604800 };
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SAFE_LABEL = /^[A-Za-z0-9][A-Za-z0-9 ._/()-]{0,79}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bucketWindow(group: Record<string, unknown>, bucket: unknown): { readonly order: number; readonly window: UsageWindow } | undefined {
  if (!isRecord(bucket) || typeof bucket.id !== "string") return undefined;
  const windowKind = typeof bucket.window === "string" ? bucket.window : "";
  const known = Object.prototype.hasOwnProperty.call(KNOWN_BUCKETS, bucket.id) ? KNOWN_BUCKETS[bucket.id] : undefined;
  // Future buckets keep their wire id and a group-qualified label, after the known four.
  const fallbackLabel = typeof group.name === "string" ? `${group.name} ${windowKind}`.trim() : "";
  const id = known?.id ?? (SAFE_ID.test(bucket.id) ? bucket.id : undefined);
  const label = known?.label ?? (SAFE_LABEL.test(fallbackLabel) ? fallbackLabel : undefined);
  if (id === undefined || label === undefined) return undefined;
  const fraction = bucket.remaining_fraction;
  const usedPercent = typeof fraction === "number" && Number.isFinite(fraction)
    ? Math.round(Math.min(100, Math.max(0, (1 - fraction) * 100)) * 100) / 100
    : undefined;
  const resetMs = typeof bucket.reset_time === "string" ? Date.parse(bucket.reset_time) : Number.NaN;
  // Untouched limits report the Unix epoch; omit it rather than show a 1970 reset.
  const resetAt = Number.isFinite(resetMs) && resetMs > 0 ? new Date(resetMs).toISOString() : undefined;
  if (usedPercent === undefined && resetAt === undefined) return undefined;
  const durationSeconds = Object.prototype.hasOwnProperty.call(DURATIONS, windowKind) ? DURATIONS[windowKind] : undefined;
  return {
    order: known?.order ?? 4,
    window: {
      id, label,
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
      ...(usedPercent === undefined ? {} : { usedPercent }),
      ...(resetAt === undefined ? {} : { resetAt }),
    },
  };
}

/** Normalize `agy usage --json` output into flat windows; nothing else from the CLI is kept. */
export function parseAntigravityUsageResponse(input: unknown, observedAt: string): AntigravityUsageParseResult {
  const failure: AntigravityUsageParseResult = { ok: false, reason: "malformed-response" };
  if (!isRecord(input) || input.status !== "SUCCESS" || !isRecord(input.command) ||
      !isRecord(input.command.data) || !Array.isArray(input.command.data.groups)) return failure;
  const rows: { readonly order: number; readonly window: UsageWindow }[] = [];
  for (const group of input.command.data.groups) {
    if (!isRecord(group) || !Array.isArray(group.buckets)) continue;
    for (const bucket of group.buckets) {
      const row = bucketWindow(group, bucket);
      if (row !== undefined && !rows.some((existing) => existing.window.id === row.window.id)) rows.push(row);
    }
  }
  // Array.prototype.sort is stable, so unknown buckets keep their wire order.
  const windows = rows.sort((a, b) => a.order - b.order).map((row) => row.window);
  if (windows.length === 0) return failure;
  const record: AntigravityProviderRecord & { readonly state: "ok" } = { id: "antigravity", state: "ok", lastSuccessAt: observedAt, windows };
  return validateProviderRecord(record).ok ? { ok: true, record } : failure;
}
