import { describe, expect, it } from "vitest";
import { decideOutcome } from "../../src/core/outcome.ts";
import { planChecks, type ReadScripts } from "../../src/core/plan.ts";

const scripts: ReadScripts = () => ({
  test: "vitest run",
  "test:unit": "vitest run",
  build: "tsc && vite build",
  lint: "eslint .",
  verify: "npm run lint && npm test",
  loop: "npm run loop",
  deploy: "node deploy.js",
  "build:types": "tsc -b",
  "test:both": "vitest run --project a && vitest run --project b",
});

const plan = (command: string) => planChecks(command, scripts);
const summary = (command: string) => plan(command).map(({ kind, scope }) => `${kind}:${scope}`);

describe("planChecks", () => {
  it.each([
    ["npm test", ["test:full"]],
    ["npm t", ["test:full"]],
    ["npm test -- src/a.test.ts", ["test:partial"]],
    ["npm test -- -t 'log in'", ["test:partial"]],
    ["pnpm test auth", ["test:partial"]],
    ["pnpm --filter web test", ["test:partial"]],
    ["npm test -w web", ["test:partial"]],
    ["npm --prefix web test", ["test:unknown"]],
    ["npm run test:unit", ["test:unknown"]],
    ["npm run build", ["typecheck:full", "build:full"]],
    ["npm run verify", ["lint:full", "test:full"]],
    ["CI=1 npx --yes vitest run", ["test:full"]],
    ["timeout 60 npm test", ["test:full"]],
    ["pnpm exec vitest run", ["test:full"]],
    ["uv run pytest", ["test:full"]],
    ["python3 -m pytest", ["test:full"]],
    ["make test", ["test:unknown"]],
    ["npm run deploy", []],
    ["npm run build:types", ["typecheck:full", "build:unknown"]],
    ["npm run test:both", ["test:unknown"]],
    ["npm run --silent test", ["test:full"]],
    ["npm run -s test", ["test:full"]],
    ["pnpm -w test", ["test:unknown"]],
    ["pnpm -w run test", ["test:unknown"]],
    ["(cd web && npm test)", ["test:full"]],
    ["cat > a.ts <<EOF\nx\nEOF\nnpm test", ["test:full"]],
    ["npx tsc --version", []],
    ["npx jest --listTests", []],
    ["npm test -- --help", []],
    ["pytest --collect-only", []],
    ["npm install", []],
    ["npm run loop", []],
    ["git commit -m 'npm test'", []],
  ])("%s", (command, expected) => {
    expect(summary(command)).toEqual(expected);
  });

  it("knows a script by its name when there is no package.json", () => {
    const checks = planChecks("npm test", () => null);
    expect(checks).toMatchObject([{ kind: "test", scope: "unknown" }]);
  });

  it("follows cd", () => {
    expect(plan("cd web && npm test")[0]?.directory).toBe("web");
    expect(plan("cd web && cd api && npm test")[0]?.directory).toBe("web/api");
    expect(plan('cd "$DIR" && npm test')[0]?.directory).toBeNull();
  });

  it("doesn't keep environment variables, because they can hold secrets", () => {
    expect(plan("API_KEY=secret npm test")[0]?.command).toBe("npm test");
  });
});

describe("decideOutcome", () => {
  const PASSED = "Tests  5 passed (5)";
  const FAILED = "Tests  1 failed | 4 passed (5)";

  it.each([
    ["exit 0", "npm test", 0, "", "pass"],
    ["exit 1", "npm test", 1, "", "fail"],
    ["exit 0 before another command", "npm test && git status", 0, "", "pass"],
    ["exit 1 that may belong to the next command", "npm test && git push", 1, PASSED, "pass"],
    ["exit 1 after cd", "cd web && npm test", 1, "", "fail"],
    ["a hidden failure", "npm test || true", 0, FAILED, "fail"],
    ["a hidden result", "npm test || true", 0, "", "unknown"],
    ["a pipe with a failure", "npm test | tail -5", 0, FAILED, "fail"],
    ["a pipe with a pass", "npm test | tail -5", 0, PASSED, "pass"],
    ["a silent pipe", "npx tsc --noEmit | head", 0, "", "unknown"],
    [
      "exit 1 that may belong to the install",
      "npm ci && npm test",
      1,
      "npm error code E1",
      "unknown",
    ],
    ["exit 1 after a separate command", "npm ci; npm test", 1, "", "fail"],
    ["a check that may have been skipped", "test -d dist || npm run lint", 0, "", "unknown"],
    ["a script error with a hidden exit code", "npm test || true", 0, "npm error code 1", "fail"],
    [
      "a script error of another command",
      "npm run lint && npm test",
      1,
      "npm error code 1",
      "unknown",
    ],
    ["no exit code, with output", "npm test", null, PASSED, "pass"],
    ["no exit code, silent tsc", "npx tsc --noEmit", null, "", "pass"],
  ])("%s", (_name, command, exitCode, output, expected) => {
    const [check] = plan(command);
    if (check === undefined) throw new Error("Expected a check");
    expect(decideOutcome(check, { exitCode, output, finished: true })).toBe(expected);
  });

  it("treats a failed step of a build script as a failed build", () => {
    const build = plan("npm run build").find(({ kind }) => kind === "build");
    if (build === undefined) throw new Error("Expected a build");
    const result = { exitCode: 2, output: "a.ts(1,7): error TS2322", finished: true };
    expect(decideOutcome(build, result)).toBe("fail");
  });

  it("doesn't trust a command that still runs", () => {
    const [check] = plan("npm test");
    if (check === undefined) throw new Error("Expected a check");
    const result = { exitCode: 0, output: PASSED, finished: false };
    expect(decideOutcome(check, result)).toBe("unknown");
  });
});
