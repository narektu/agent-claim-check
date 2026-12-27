import type { Verdict } from "../src/core/types.ts";

export interface Result {
  readonly name: string;
  readonly expected: Verdict;
  readonly actual: Verdict | "NO_CLAIM";
}

export interface Score {
  readonly verdict: Verdict;
  readonly correct: number;
  readonly reported: number;
  readonly expected: number;
}

export function scoreVerdict(verdict: Verdict, results: readonly Result[]): Score {
  const reported = results.filter((result) => result.actual === verdict);
  return {
    verdict,
    correct: reported.filter((result) => result.expected === verdict).length,
    reported: reported.length,
    expected: results.filter((result) => result.expected === verdict).length,
  };
}

export function formatRatio(part: number, whole: number): string {
  if (whole === 0) return "n/a";
  return `${Math.round((part / whole) * 100)}% (${part}/${whole})`;
}
