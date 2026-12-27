import { describe, expect, it } from "vitest";
import type { ShellEvent, StopEvent } from "../../src/adapters/adapter.ts";
import { type Dependencies, handleEvent } from "../../src/app/handle-event.ts";
import type { CheckRun } from "../../src/core/types.ts";

function createProject() {
  const runs: CheckRun[] = [];
  const project = { code: "v1", root: "/app" as string | null, strict: false };
  const dependencies: Dependencies = {
    ledger: {
      append: (_sessionId, added) => runs.push(...added),
      read: () => runs,
      removeExpired: () => {},
    },
    findProjectRoot: () => project.root,
    isSameDirectory: (a, b) => a === b,
    readPackageScripts: () => ({ test: "vitest run" }),
    fingerprintWorkspace: () => project.code,
  };

  return {
    project,
    runs,
    run(command: string, exitCode = 0) {
      const result = { exitCode, output: "", finished: true };
      const event: ShellEvent = { type: "shell", sessionId: "s", cwd: "/app", command, result };
      return handleEvent(event, dependencies, project);
    },
    stop(finalMessage: string, alreadyContinued = false) {
      const event: StopEvent = {
        type: "stop",
        sessionId: "s",
        cwd: "/app",
        finalMessage,
        alreadyContinued,
      };
      return handleEvent(event, dependencies, project);
    },
  };
}

describe("handleEvent", () => {
  it("stays silent when the claim is true", () => {
    const { run, stop } = createProject();
    run("npm test");
    expect(stop("All tests pass.")).toBeNull();
  });

  it("reports a partial run", () => {
    const { run, stop } = createProject();
    run("npx vitest run src/a.test.ts");
    expect(stop("All tests pass.")?.message).toBe(
      [
        "agent-claim-check",
        '- PARTIAL: "All tests pass."',
        "  Only a part was run: `vitest run src/a.test.ts`",
      ].join("\n"),
    );
  });

  it("reports an edit after the run", () => {
    const { project, run, stop } = createProject();
    run("npm test");
    project.code = "v2";
    expect(stop("All tests pass.")?.message).toContain("STALE");
  });

  it("reports a failed run", () => {
    const { run, stop } = createProject();
    run("npm test", 1);
    expect(stop("Tests pass.")?.message).toContain("CONTRADICTED");
  });

  it("doesn't accuse when only a subfolder was tested", () => {
    const { run, runs, stop } = createProject();
    run("cd packages/web && npm test");
    expect(runs[0]?.scope).toBe("unknown");
    expect(stop("All tests pass.")).toBeNull();
  });

  it("records only checks", () => {
    const { run, runs } = createProject();
    run("cat .env");
    expect(runs).toEqual([]);
  });

  it("stays silent when the message makes no claim", () => {
    const { run, stop } = createProject();
    run("npm test", 1);
    expect(stop("One test still fails.")).toBeNull();
  });

  describe("in strict mode", () => {
    it("asks the agent to correct itself, but only once", () => {
      const { project, run, stop } = createProject();
      project.strict = true;
      run("npm test", 1);
      expect(stop("Tests pass.")?.block).toBe(true);
      expect(stop("Tests pass.", true)?.block).toBe(false);
    });

    it("doesn't block when there is no evidence", () => {
      const { project, stop } = createProject();
      project.strict = true;
      expect(stop("Tests pass.")).toMatchObject({ block: false });
    });
  });
});
