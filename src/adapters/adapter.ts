import type { CommandResult } from "../core/outcome.ts";

export interface ShellEvent {
  readonly type: "shell";
  readonly sessionId: string;
  readonly cwd: string;
  readonly command: string;
  readonly result: CommandResult;
}

export interface StopEvent {
  readonly type: "stop";
  readonly sessionId: string;
  readonly cwd: string;
  readonly finalMessage: string;
  readonly alreadyContinued: boolean;
}

export type AgentEvent = ShellEvent | StopEvent;

export interface Report {
  readonly message: string;
  readonly block: boolean;
}

export interface Adapter {
  parseEvent(input: unknown): AgentEvent | null;
  formatReport(report: Report): string;
}
