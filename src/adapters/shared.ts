import type { Report, StopEvent } from "./adapter.ts";
import { asString, type JsonObject } from "./json.ts";

export function parseStop(input: JsonObject): StopEvent {
  return {
    type: "stop",
    sessionId: asString(input.session_id),
    cwd: asString(input.cwd),
    finalMessage: asString(input.last_assistant_message),
    alreadyContinued: input.stop_hook_active === true,
  };
}

export function formatReport({ message, block }: Report): string {
  return JSON.stringify(
    block ? { decision: "block", reason: message } : { systemMessage: message },
  );
}
