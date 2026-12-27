import { describe, expect, it } from "vitest";
import { readSummary, reportsScriptFailure } from "../../src/core/summary.ts";

describe("readSummary", () => {
  it.each([
    ["Vitest pass", "test", " Test Files  1 passed (1)\n      Tests  5 passed (5)", "pass"],
    [
      "Vitest fail",
      "test",
      " Test Files  1 failed (1)\n      Tests  1 failed | 4 passed (5)",
      "fail",
    ],
    ["Jest pass", "test", "Tests:       3 passed, 3 total", "pass"],
    ["Jest fail", "test", "Tests:       1 failed, 2 passed, 3 total", "fail"],
    ["pytest pass", "test", "===== 3 passed in 0.12s =====", "pass"],
    ["pytest quiet pass", "test", "3 passed in 0.12s", "pass"],
    ["pytest fail", "test", "===== 1 failed, 2 passed in 0.12s =====", "fail"],
    ["go pass", "test", "ok  \texample.com/app\t0.01s", "pass"],
    ["go fail", "test", "--- FAIL: TestAdd (0.00s)\nFAIL\texample.com/app\t0.01s", "fail"],
    ["cargo pass", "test", "test result: ok. 3 passed; 0 failed; 0 ignored", "pass"],
    ["cargo fail", "test", "test result: FAILED. 2 passed; 1 failed", "fail"],
    ["node pass", "test", "ℹ pass 2\nℹ fail 0", "pass"],
    ["Mocha fail", "test", "  4 passing (10ms)\n  1 failing", "fail"],
    ["colors", "test", "\u001b[1m Tests \u001b[22m \u001b[32m5 passed\u001b[39m (5)", "pass"],
    ["silent tests prove nothing", "test", "", "unknown"],
    ["tests that only log words", "test", "the login failed as expected", "unknown"],
    ["silent tsc", "typecheck", "", "pass"],
    ["silent tsc through npm", "typecheck", "\n> app@1.0.0 typecheck\n> tsc --noEmit\n", "pass"],
    ["tsc error", "typecheck", "a.ts(1,7): error TS2322: Type 'string'", "fail"],
    ["ESLint error", "lint", "✖ 3 problems (2 errors, 1 warning)", "fail"],
    ["ESLint warnings only", "lint", "✖ 1 problem (0 errors, 1 warning)", "pass"],
    ["Vite build", "build", "✓ built in 1.21s", "pass"],
    ["Vite build error", "build", "error during build:\nCould not resolve", "fail"],
    ["Ruff error", "lint", "Found 3 errors.", "fail"],
    ["Ruff fixed everything", "lint", "Found 3 errors (3 fixed, 0 remaining).", "pass"],
    ["Ruff fixed a part", "lint", "Found 3 errors (1 fixed, 2 remaining).", "fail"],
  ] as const)("%s", (_name, kind, output, expected) => {
    expect(readSummary(kind, output)).toBe(expected);
  });
});

describe("reportsScriptFailure", () => {
  it.each([
    ["npm error code ELIFECYCLE", true],
    ["npm ERR! Test failed.", true],
    ["Tests  5 passed (5)", false],
  ])("%s", (output, expected) => {
    expect(reportsScriptFailure(output)).toBe(expected);
  });
});
