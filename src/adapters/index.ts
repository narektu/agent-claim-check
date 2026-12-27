import type { Adapter } from "./adapter.ts";
import { claudeCode } from "./claude-code.ts";
import { codex } from "./codex.ts";

export const adapters: ReadonlyMap<string, Adapter> = new Map([
  ["claude-code", claudeCode],
  ["codex", codex],
]);
