import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI = resolve(import.meta.dirname, "../src/cli.ts");

let parent: string;
let project: string;

beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), "cli-test-"));
  project = join(parent, "project");
  execFileSync("git", ["init", "--quiet", project]);
  writeFileSync(join(project, "package.json"), '{"scripts":{"test":"vitest run"}}');
});

afterEach(() => rmSync(parent, { recursive: true, force: true }));

function cli(args: string[], input = "", env: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    input,
    encoding: "utf8",
    env: { ...process.env, AGENT_CLAIM_CHECK_HOME: join(parent, "state"), ...env },
  });
}

function codexEvent(fields: object): string {
  return JSON.stringify({ session_id: "s", cwd: project, ...fields });
}

const testRun = (output: string) =>
  codexEvent({
    hook_event_name: "PostToolUse",
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    tool_response: output,
  });
const stop = (message: string) =>
  codexEvent({ hook_event_name: "Stop", last_assistant_message: message });

describe("hook", () => {
  it("catches an edit after the test run, across separate processes", () => {
    cli(["hook", "codex"], testRun("Tests  5 passed (5)"));
    expect(cli(["hook", "codex"], stop("All tests pass.")).stdout).toBe("");

    writeFileSync(join(project, "a.ts"), "export {};\n");
    const { stdout, status } = cli(["hook", "codex"], stop("All tests pass."));
    expect(status).toBe(0);
    expect(JSON.parse(stdout).systemMessage).toContain("STALE");
  });

  it("blocks in strict mode", () => {
    cli(["hook", "codex"], testRun("Tests  1 failed (5)"));
    const { stdout } = cli(["hook", "codex"], stop("Tests pass."), {
      AGENT_CLAIM_CHECK_STRICT: "1",
    });
    expect(JSON.parse(stdout).decision).toBe("block");
  });

  it.each([
    ["broken JSON", "codex", "{"],
    ["no input", "claude-code", ""],
    ["an unknown agent", "nobody", "{}"],
  ])("never interrupts the agent: %s", (_name, agent, input) => {
    expect(cli(["hook", agent], input)).toMatchObject({ status: 0, stdout: "", stderr: "" });
  });

  it("explains an internal error in debug mode", () => {
    const { stderr } = cli(["hook", "nobody"], "{}", { AGENT_CLAIM_CHECK_DEBUG: "1" });
    expect(stderr).toContain("Unknown agent: nobody");
  });
});

it("explains a command", () => {
  const { stdout } = cli(["explain", "npx vitest run a.test.ts"]);
  expect(JSON.parse(stdout)).toMatchObject([{ kind: "test", scope: "partial" }]);
});

it("rejects an unknown command", () => {
  expect(cli(["dance"]).status).toBe(1);
});
