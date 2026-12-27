import { describe, expect, it } from "vitest";
import type { Adapter } from "../../src/adapters/adapter.ts";
import { claudeCode } from "../../src/adapters/claude-code.ts";
import { codex } from "../../src/adapters/codex.ts";
import claudeFailure from "../fixtures/claude-code-failure.json" with { type: "json" };
import claudeStop from "../fixtures/claude-code-stop.json" with { type: "json" };
import claudeSuccess from "../fixtures/claude-code-success.json" with { type: "json" };
import codexCommand from "../fixtures/codex-command.json" with { type: "json" };
import codexStop from "../fixtures/codex-stop.json" with { type: "json" };

const shellEvent = {
  type: "shell",
  sessionId: "session-1",
  cwd: "/home/dev/app",
  command: "npm test",
};

describe("claudeCode", () => {
  it("reads a successful command", () => {
    expect(claudeCode.parseEvent(claudeSuccess)).toEqual({
      ...shellEvent,
      result: { exitCode: 0, output: "Tests  5 passed (5)\n", finished: true },
    });
  });

  it("reads a failed command", () => {
    expect(claudeCode.parseEvent(claudeFailure)).toEqual({
      ...shellEvent,
      result: { exitCode: 1, output: "Tests  1 failed | 4 passed (5)", finished: true },
    });
  });

  it.each([
    ["a background flag", { tool_input: { command: "npm test", run_in_background: true } }],
    ["a background task", { tool_response: { stdout: "", backgroundTaskId: "b1" } }],
    ["an interrupted command", { tool_response: { stdout: "", interrupted: true } }],
    ["an error without an exit code", { tool_response: "Command timed out" }],
  ])("marks %s as not finished", (_name, change) => {
    expect(claudeCode.parseEvent({ ...claudeSuccess, ...change })).toMatchObject({
      result: { finished: false },
    });
  });
});

describe("codex", () => {
  it("reads a command, without an exit code", () => {
    expect(codex.parseEvent(codexCommand)).toEqual({
      ...shellEvent,
      result: { exitCode: null, output: "Tests  1 failed | 4 passed (5)\n", finished: true },
    });
  });
});

describe.each<[string, Adapter, object]>([
  ["claudeCode", claudeCode, claudeStop],
  ["codex", codex, codexStop],
])("%s", (_name, adapter, stop) => {
  it("reads the end of a turn", () => {
    expect(adapter.parseEvent(stop)).toEqual({
      type: "stop",
      sessionId: "session-1",
      cwd: "/home/dev/app",
      finalMessage: "All tests pass.",
      alreadyContinued: false,
    });
  });

  it.each([null, 1, "text", [], {}, { hook_event_name: "PostToolUse", tool_name: "Read" }])(
    "ignores other input: %j",
    (input) => {
      expect(adapter.parseEvent(input)).toBeNull();
    },
  );

  it("shows a message, or asks the agent to continue", () => {
    const show = adapter.formatReport({ message: "Look", block: false });
    const block = adapter.formatReport({ message: "Look", block: true });
    expect(JSON.parse(show)).toEqual({ systemMessage: "Look" });
    expect(JSON.parse(block)).toEqual({ decision: "block", reason: "Look" });
  });
});
