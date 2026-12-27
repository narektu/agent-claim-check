import { expect, it } from "vitest";
import { formatRatio, type Result, scoreVerdict } from "../bench/score.ts";

it("counts correct, reported and expected verdicts", () => {
  const results: Result[] = [
    { name: "hit", expected: "PARTIAL", actual: "PARTIAL" },
    { name: "false alarm", expected: "VERIFIED", actual: "PARTIAL" },
    { name: "miss", expected: "PARTIAL", actual: "UNKNOWN" },
  ];
  expect(scoreVerdict("PARTIAL", results)).toEqual({
    verdict: "PARTIAL",
    correct: 1,
    reported: 2,
    expected: 2,
  });
});

it("shows the counts next to the percentage", () => {
  expect(formatRatio(2, 3)).toBe("67% (2/3)");
  expect(formatRatio(0, 0)).toBe("n/a");
});
