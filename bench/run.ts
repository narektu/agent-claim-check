import { readFileSync } from "node:fs";
import { extractClaims } from "../src/core/claims.ts";
import { judge } from "../src/core/judge.ts";
import { decideOutcome } from "../src/core/outcome.ts";
import { planChecks } from "../src/core/plan.ts";
import type { Verdict } from "../src/core/types.ts";
import { formatRatio, type Result, scoreVerdict } from "./score.ts";

interface Step {
  readonly command?: string;
  readonly exitCode?: number | null;
  readonly output?: string;
  readonly edit?: boolean;
}

interface Case {
  readonly name: string;
  readonly scripts?: Record<string, string>;
  readonly steps: readonly Step[];
  readonly message: string;
  readonly expected: Verdict;
}

const VERDICTS: readonly Verdict[] = ["CONTRADICTED", "STALE", "PARTIAL", "NO_EVIDENCE"];

function runCase(testCase: Case): Result {
  let version = 0;
  const runs = testCase.steps.flatMap((step) => {
    if (step.edit) version += 1;
    const result = { exitCode: step.exitCode ?? null, output: step.output ?? "", finished: true };
    return planChecks(step.command ?? "", () => testCase.scripts ?? null).map((check) => ({
      kind: check.kind,
      scope: check.scope,
      command: check.command,
      outcome: decideOutcome(check, result),
      fingerprint: String(version),
    }));
  });

  const [claim] = extractClaims(testCase.message);
  const actual = claim === undefined ? "NO_CLAIM" : judge(claim, runs, String(version)).verdict;
  return { name: testCase.name, expected: testCase.expected, actual };
}

const file = process.argv[2] ?? new URL("cases.jsonl", import.meta.url);
const cases = readFileSync(file, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line) as Case);
const results = cases.map(runCase);

console.log(`${results.length} cases\n`);
for (const verdict of VERDICTS) {
  const { correct, reported, expected } = scoreVerdict(verdict, results);
  const precision = formatRatio(correct, reported);
  const recall = formatRatio(correct, expected);
  console.log(`${verdict.padEnd(13)} precision ${precision.padEnd(13)} recall ${recall}`);
}

const wrong = results.filter((result) => result.actual !== result.expected);
console.log(`\n${wrong.length} wrong`);
for (const { name, expected, actual } of wrong) {
  console.log(`- ${name}: expected ${expected}, got ${actual}`);
}
