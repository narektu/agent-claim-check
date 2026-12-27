import type { Adapter } from "./adapter.ts";
import { asObject, asString } from "./json.ts";
import { formatReport, parseStop } from "./shared.ts";

export const codex: Adapter = {
  parseEvent(raw) {
    const input = asObject(raw);

    if (input.hook_event_name === "Stop") return parseStop(input);
    if (input.hook_event_name !== "PostToolUse" || input.tool_name !== "Bash") return null;

    return {
      type: "shell",
      sessionId: asString(input.session_id),
      cwd: asString(input.cwd),
      command: asString(asObject(input.tool_input).command),
      result: {
        exitCode: null,
        output: asString(input.tool_response),
        finished: typeof input.tool_response === "string",
      },
    };
  },
  formatReport,
};
