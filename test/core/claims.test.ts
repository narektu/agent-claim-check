import { describe, expect, it } from "vitest";
import { extractClaims } from "../../src/core/claims.ts";

const summary = (message: string) =>
  extractClaims(message).map(({ kind, scope }) => `${kind}:${scope}`);

describe("extractClaims", () => {
  it.each([
    ["All tests pass.", ["test:full"]],
    ["All existing tests still pass", ["test:full"]],
    ["✅ **All tests are passing**", ["test:full"]],
    ["The full test suite is green.", ["test:full"]],
    ["The change passes all tests.", ["test:full"]],
    ["Tests pass.", ["test:some"]],
    ["All 5 tests pass.", ["test:some"]],
    ["All tests in auth.test.ts pass.", []],
    ["All auth tests pass.", ["test:some"]],
    ["5/5 tests passed", ["test:some"]],
    ["`npm test` is done and the tests passed.", ["test:some"]],
    ["Tests and lint pass.", ["test:some", "lint:some"]],
    ["All tests, lint, and typecheck pass.", ["test:full", "lint:some", "typecheck:some"]],
    ["The build succeeds, and lint is clean.", ["build:some", "lint:some"]],
    ["It builds successfully with no type errors.", ["build:some", "typecheck:some"]],
    ["Tests pass, but lint fails.", ["test:some"]],
    ["Lint fails, but all tests pass.", ["test:full"]],
    ["Tests pass. All tests pass.", ["test:full"]],
    ["I fixed some bugs and all tests pass.", ["test:full"]],
  ])("finds a claim: %s", (message, expected) => {
    expect(summary(message)).toEqual(expected);
  });

  it.each([
    "Not all tests pass.",
    "The tests don't all pass.",
    "I couldn't confirm that the tests pass.",
    "All tests should pass now.",
    "If the tests pass, merge it.",
    "Run it again once all tests pass.",
    "Do all tests pass?",
    "All tests pass except two.",
    "2 of 3 tests pass.",
    "None of the tests pass yet.",
    "Neither the build nor the tests pass.",
    "Some tests pass.",
    "Most of the auth tests pass.",
    "Almost all tests pass.",
    "Before my change, all tests passed.",
    "I will make sure all tests pass.",
    "I added tests that pass null.",
    "The tests pass in CI.",
    "> All tests pass",
    "```\nAll tests pass\n```",
    "I fixed the failing tests.",
    "I only ran the auth tests.",
    "I updated the README.",
    "",
  ])("stays silent: %s", (message) => {
    expect(summary(message)).toEqual([]);
  });

  it.each([
    ["spaces", " ".repeat(200_000)],
    ["repeated words", "tests and lint, and ".repeat(10_000)],
    ["digits", "1".repeat(200_000)],
  ])("stays fast on a huge message of %s", (_name, padding) => {
    const start = performance.now();
    expect(summary(`${padding}\nAll tests pass.`)).toEqual(["test:full"]);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
