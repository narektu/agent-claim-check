import { appendFileSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CheckRun } from "../../src/core/types.ts";
import { createFileLedger, defaultLedgerDirectory } from "../../src/infra/ledger.ts";

const run: CheckRun = {
  kind: "test",
  scope: "full",
  outcome: "pass",
  command: "npm test",
  fingerprint: null,
};
const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;

let parent: string;
let directory: string;

beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), "ledger-test-"));
  directory = join(parent, "state");
});

afterEach(() => rmSync(parent, { recursive: true, force: true }));

describe("createFileLedger", () => {
  it("returns runs in the order they were added", () => {
    const ledger = createFileLedger(directory);
    const lint: CheckRun = { ...run, kind: "lint" };
    ledger.append("a", [run]);
    ledger.append("a", [lint]);
    expect(ledger.read("a")).toEqual([run, lint]);
  });

  it("keeps sessions apart", () => {
    const ledger = createFileLedger(directory);
    ledger.append("a", [run]);
    expect(ledger.read("b")).toEqual([]);
  });

  it("skips damaged lines", () => {
    const ledger = createFileLedger(directory);
    ledger.append("a", [run]);
    const [file = ""] = readdirSync(directory);
    appendFileSync(join(directory, file), '{"kind":"te\n{"kind":"dance"}\nnull\n');
    ledger.append("a", [run]);
    expect(ledger.read("a")).toEqual([run, run]);
  });

  it("stays inside its folder for any session id", () => {
    createFileLedger(directory).append("../../escape", [run]);
    expect(readdirSync(parent)).toEqual(["state"]);
  });

  it.skipIf(process.platform === "win32")("is readable only by the user", () => {
    createFileLedger(directory).append("a", [run]);
    const [file = ""] = readdirSync(directory);
    expect(statSync(directory).mode & 0o777).toBe(0o700);
    expect(statSync(join(directory, file)).mode & 0o777).toBe(0o600);
  });

  it("removes only expired sessions", () => {
    const ledger = createFileLedger(directory);
    ledger.append("a", [run]);
    ledger.removeExpired();
    expect(ledger.read("a")).toHaveLength(1);
    ledger.removeExpired(Date.now() + FIFTEEN_DAYS_MS);
    expect(ledger.read("a")).toEqual([]);
  });

  it("has nothing to remove before the first run", () => {
    expect(() => createFileLedger(directory).removeExpired()).not.toThrow();
  });
});

it("lets the user choose the folder", () => {
  expect(defaultLedgerDirectory({ AGENT_CLAIM_CHECK_HOME: "/custom" })).toBe("/custom");
  expect(defaultLedgerDirectory({ XDG_STATE_HOME: "/state" })).toBe(
    join("/state", "agent-claim-check"),
  );
});
