import { describe, expect, it } from "vitest";
import { judge } from "../../src/core/judge.ts";
import type { CheckRun, Claim } from "../../src/core/types.ts";

const NOW = "current-code";
const BEFORE = "older-code";

function run(overrides: Partial<CheckRun> = {}): CheckRun {
  return {
    kind: "test",
    scope: "full",
    outcome: "pass",
    command: "npm test",
    fingerprint: NOW,
    ...overrides,
  };
}

const allTestsPass: Claim = { kind: "test", scope: "full", text: "All tests pass." };
const testsPass: Claim = { kind: "test", scope: "some", text: "Tests pass." };

describe("judge", () => {
  it.each([
    ["a fresh full run", allTestsPass, [run()], "VERIFIED"],
    ["a partial run for a modest claim", testsPass, [run({ scope: "partial" })], "VERIFIED"],
    ["a partial run for a full claim", allTestsPass, [run({ scope: "partial" })], "PARTIAL"],
    ["an edit after the run", allTestsPass, [run({ fingerprint: BEFORE })], "STALE"],
    ["a failed last run", allTestsPass, [run(), run({ outcome: "fail" })], "CONTRADICTED"],
    ["a fix after a failure", allTestsPass, [run({ outcome: "fail" }), run()], "VERIFIED"],
    ["no run", allTestsPass, [], "NO_EVIDENCE"],
    ["only another kind of run", allTestsPass, [run({ kind: "lint" })], "NO_EVIDENCE"],
    ["an unclear result", allTestsPass, [run({ outcome: "unknown" })], "UNKNOWN"],
    ["an unclear scope", allTestsPass, [run({ scope: "unknown" })], "UNKNOWN"],
    [
      "a full run, then a partial one",
      allTestsPass,
      [run(), run({ scope: "partial" })],
      "VERIFIED",
    ],
    [
      "a stale full run and a fresh partial one",
      allTestsPass,
      [run({ fingerprint: BEFORE }), run({ scope: "partial" })],
      "PARTIAL",
    ],
    ["a missing fingerprint", allTestsPass, [run({ fingerprint: null })], "VERIFIED"],
  ] as const)("%s", (_name, claim, runs, expected) => {
    expect(judge(claim, runs, NOW).verdict).toBe(expected);
  });

  it("points to the run that decided the verdict", () => {
    const failed = run({ outcome: "fail", command: "vitest run" });
    expect(judge(allTestsPass, [run(), failed], NOW).evidence).toBe(failed);
  });
});
