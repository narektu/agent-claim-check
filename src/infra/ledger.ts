import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type CheckRun, KINDS } from "../core/types.ts";

const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export interface Ledger {
  append(sessionId: string, runs: readonly CheckRun[]): void;
  read(sessionId: string): CheckRun[];
  removeExpired(now?: number): void;
}

export function defaultLedgerDirectory(env: NodeJS.ProcessEnv = process.env): string {
  if (env.AGENT_CLAIM_CHECK_HOME) return env.AGENT_CLAIM_CHECK_HOME;
  const stateHome = env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(stateHome, "agent-claim-check");
}

export function createFileLedger(directory: string): Ledger {
  const fileFor = (sessionId: string): string =>
    join(directory, `${createHash("sha256").update(sessionId).digest("hex")}.jsonl`);

  return {
    append(sessionId, runs) {
      if (runs.length === 0) return;
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const lines = runs.map((run) => `${JSON.stringify(run)}\n`).join("");
      appendFileSync(fileFor(sessionId), lines, { mode: 0o600 });
    },

    read(sessionId) {
      return readIfExists(fileFor(sessionId))
        .split("\n")
        .map(parseRun)
        .filter((run) => run !== null);
    },

    removeExpired(now = Date.now()) {
      for (const name of listIfExists(directory)) {
        if (!name.endsWith(".jsonl")) continue;
        const path = join(directory, name);
        if (now - statSync(path).mtimeMs > MAX_AGE_MS) rmSync(path, { force: true });
      }
    },
  };
}

function parseRun(line: string): CheckRun | null {
  try {
    const value: unknown = JSON.parse(line);
    return isCheckRun(value) ? value : null;
  } catch {
    return null;
  }
}

function isCheckRun(value: unknown): value is CheckRun {
  if (typeof value !== "object" || value === null) return false;
  const run = value as Record<keyof CheckRun, unknown>;
  return (
    KINDS.some((kind) => kind === run.kind) &&
    ["full", "partial", "unknown"].includes(String(run.scope)) &&
    ["pass", "fail", "unknown"].includes(String(run.outcome)) &&
    typeof run.command === "string" &&
    (run.fingerprint === null || typeof run.fingerprint === "string")
  );
}

function readIfExists(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) return "";
    throw error;
  }
}

function listIfExists(directory: string): string[] {
  try {
    return readdirSync(directory);
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
