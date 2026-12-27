import type { PlannedCheck } from "./plan.ts";
import { readSummary, reportsScriptFailure } from "./summary.ts";
import type { Outcome } from "./types.ts";

export interface CommandResult {
  readonly exitCode: number | null;
  readonly output: string;
  readonly finished: boolean;
}

export function decideOutcome(check: PlannedCheck, result: CommandResult): Outcome {
  if (!result.finished) return "unknown";
  if (result.exitCode === 0 && check.zeroMeansPass) return "pass";
  if (result.exitCode !== null && result.exitCode !== 0 && check.nonZeroMeansFail) return "fail";

  if (check.isAlone && reportsScriptFailure(result.output)) return "fail";

  const summary = readSummary(check.kind, result.output);
  const isOnlyCommand = check.zeroMeansPass && check.nonZeroMeansFail;
  const silenceProvesNothing = result.output.trim() === "" && !isOnlyCommand;
  return silenceProvesNothing ? "unknown" : summary;
}
