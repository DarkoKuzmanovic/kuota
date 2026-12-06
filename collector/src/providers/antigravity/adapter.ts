import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

import { createNormalizedProviderResult, type ProviderAdapter, type ProviderAdapterContext, type ProviderNormalizedResult } from "../types.js";
import { parseAntigravityUsageResponse } from "./usage.js";

const RUN_TIMEOUT_MS = 8000;
const KILL_GRACE_MS = 1000;
const MAX_STDOUT_BYTES = 256 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;

export interface AgyRunResult {
  readonly code: number;
  readonly stdout: string;
  readonly terminated: boolean;
}
export type AgyRunner = (binary: string, signal: AbortSignal) => Promise<AgyRunResult>;

export interface AntigravityAdapterDependencies extends Readonly<Record<string, unknown>> {
  readonly homeDirectory?: string;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  /** Resolves a usable agy binary, or undefined when agy is not installed or never set up. */
  readonly locate?: () => Promise<string | undefined>;
  readonly run?: AgyRunner;
  readonly now?: () => number;
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** PATH first, then ~/.local/bin/agy: Plasma and the artifact check run with a bare PATH. */
export async function resolveAgyBinary(path: string | undefined, home: string): Promise<string | undefined> {
  for (const entry of (path ?? "").split(":")) {
    if (isAbsolute(entry) && await isExecutable(join(entry, "agy"))) return join(entry, "agy");
  }
  const fallback = join(home, ".local", "bin", "agy");
  return await isExecutable(fallback) ? fallback : undefined;
}

/** The CLI creates this directory on first use; without it agy was never set up here. */
export async function hasAgyState(home: string): Promise<boolean> {
  try {
    return (await stat(join(home, ".gemini", "antigravity-cli"))).isDirectory();
  } catch {
    return false;
  }
}

/** Runs the unmodified `agy usage --json` in its own process group with bounded output and time. */
export const defaultRunAgy: AgyRunner = (binary, signal) => {
  if (signal.aborted) return Promise.resolve({ code: 1, stdout: "", terminated: true });
  return new Promise((resolve) => {
    const output: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let terminated = false;
    let failed = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let drainTimer: ReturnType<typeof setTimeout> | undefined;
    const child = spawn(binary, ["usage", "--json"], { stdio: ["ignore", "pipe", "pipe"], detached: true, shell: false });
    const signalGroup = (name: NodeJS.Signals): void => {
      if (child.pid === undefined) return;
      try { process.kill(-child.pid, name); } catch { /* group already gone */ }
    };
    const releaseStreams = (): void => { child.stdout.destroy(); child.stderr.destroy(); };
    const terminate = (): void => {
      if (terminated) return;
      terminated = true;
      output.length = 0;
      signalGroup("SIGTERM");
      killTimer = setTimeout(() => { signalGroup("SIGKILL"); releaseStreams(); }, KILL_GRACE_MS);
    };
    const timer = setTimeout(terminate, RUN_TIMEOUT_MS);
    signal.addEventListener("abort", terminate, { once: true });
    child.stdout.on("data", (chunk: Buffer) => {
      if (terminated) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_STDOUT_BYTES) terminate();
      else output.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes > MAX_STDERR_BYTES) terminate();
    });
    child.on("error", () => { failed = true; });
    // A leftover grandchild may hold the pipes open after agy exits; stop waiting for it.
    child.once("exit", () => { drainTimer = setTimeout(() => { signalGroup("SIGKILL"); releaseStreams(); }, 500); });
    child.once("close", (code) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      clearTimeout(drainTimer);
      signal.removeEventListener("abort", terminate);
      resolve({
        code: failed ? 127 : code ?? 1,
        stdout: terminated || failed ? "" : Buffer.concat(output).toString("utf8"),
        terminated,
      });
    });
  });
};

function result(state: "auth-needed" | "error", status: string): ProviderNormalizedResult<"antigravity"> {
  return createNormalizedProviderResult("antigravity", { id: "antigravity", state, status });
}

/** Reads quota only through the official CLI; Kuota never touches Antigravity's own login. */
export function createAntigravityAdapter(dependencies: AntigravityAdapterDependencies = {}): ProviderAdapter<"antigravity", AntigravityAdapterDependencies> {
  const home = dependencies.homeDirectory ?? homedir();
  const environment = dependencies.environment ?? process.env;
  const locate = dependencies.locate ?? (async () => {
    const binary = await resolveAgyBinary(environment.PATH, home);
    return binary !== undefined && await hasAgyState(home) ? binary : undefined;
  });
  const run = dependencies.run ?? defaultRunAgy;
  const now = dependencies.now ?? Date.now;
  return {
    id: "antigravity",
    async collect(context: ProviderAdapterContext<AntigravityAdapterDependencies>): Promise<ProviderNormalizedResult<"antigravity">> {
      try {
        const binary = await locate();
        if (binary === undefined) return result("auth-needed", "Antigravity CLI not set up");
        const outcome = await run(binary, context.signal);
        if (outcome.terminated || outcome.code !== 0) return result("error", "Provider unavailable");
        const parsed = parseAntigravityUsageResponse(JSON.parse(outcome.stdout), new Date(now()).toISOString());
        return parsed.ok ? createNormalizedProviderResult("antigravity", parsed.record) : result("error", "Provider unavailable");
      } catch {
        return result("error", "Provider unavailable");
      }
    },
  };
}
