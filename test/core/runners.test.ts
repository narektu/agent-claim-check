import { describe, expect, it } from "vitest";
import { matchRunner } from "../../src/core/runners.ts";

const match = (command: string) => matchRunner(command.split(" "));

describe("matchRunner", () => {
  it.each([
    ["vitest run", "test", "full"],
    ["vitest run --coverage", "test", "full"],
    ["vitest run src/auth.test.ts", "test", "partial"],
    ["vitest run auth", "test", "partial"],
    ["vitest -t login", "test", "partial"],
    ["vitest run --testNamePattern=login", "test", "partial"],
    ["vitest run --reporter verbose", "test", "unknown"],
    ["vitest run --reporter=verbose", "test", "full"],
    ["./node_modules/.bin/jest", "test", "full"],
    ["pytest", "test", "full"],
    ["pytest tests", "test", "unknown"],
    ["pytest tests/test_auth.py::test_login", "test", "partial"],
    ["pytest -k login", "test", "partial"],
    ["go test ./...", "test", "full"],
    ["go test ./auth", "test", "partial"],
    ["go build ./...", "build", "full"],
    ["cargo test", "test", "full"],
    ["cargo test login", "test", "partial"],
    ["cargo clippy", "lint", "full"],
    ["tsc --noEmit", "typecheck", "full"],
    ["eslint .", "lint", "full"],
    ["eslint src/a.ts", "lint", "partial"],
    ["eslint src", "lint", "unknown"],
    ["vite build", "build", "full"],
  ] as const)("%s is a %s with %s scope", (command, kind, scope) => {
    expect(match(command)).toEqual({ kind, scope });
  });

  it.each(["ls", "go version", "vite", "echo vitest", "constructor", ""])(
    "ignores %j",
    (command) => {
      expect(match(command)).toBeNull();
    },
  );
});
