import type { CommandResult } from "../core/outcome.ts";
import type { Adapter } from "./adapter.ts";
import { asObject, asString, type JsonObject } from "./json.ts";
import { formatReport, parseStop } from "./shared.ts";

export const claudeCode: Adapter = {
  parseEvent(raw) {
    const input = asObject(raw);
    const event = input.hook_event_name;

    if (event === "Stop") return parseStop(input);
    if (input.tool_name !== "Bash") return null;
    if (event !== "PostToolUse" && event !== "PostToolUseFailure") return null;

    return {
      type: "shell",
      sessionId: asString(input.session_id),
      cwd: asString(input.cwd),
      command: asString(asObject(input.tool_input).command),
      result: event === "PostToolUse" ? parseSuccess(input) : parseFailure(input),
    };
  },
  formatReport,
};

function parseSuccess(input: JsonObject): CommandResult {
  if (typeof input.tool_response === "string") return parseError(input.tool_response, true);

  const response = asObject(input.tool_response);
  const runsInBackground =
    asObject(input.tool_input).run_in_background === true ||
    response.backgroundTaskId !== undefined;
  return {
    exitCode: 0,
    output: `${asString(response.stdout)}\n${asString(response.stderr)}`,
    finished: !runsInBackground && response.interrupted !== true,
  };
}

function parseFailure(input: JsonObject): CommandResult {
  return parseError(asString(input.error), input.is_interrupt !== true);
}

function parseError(error: string, finished: boolean): CommandResult {
  const match = /^Exit code (\d+)\n?/.exec(error);
  if (match === null) return { exitCode: null, output: error, finished: false };
  return { exitCode: Number(match[1]), output: error.slice(match[0].length), finished };
}
