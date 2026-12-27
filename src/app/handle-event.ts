import { resolve } from "node:path";
import type { AgentEvent, Report, ShellEvent, StopEvent } from "../adapters/adapter.ts";
import { extractClaims } from "../core/claims.ts";
import { judge } from "../core/judge.ts";
import { decideOutcome } from "../core/outcome.ts";
import { type PlannedCheck, planChecks } from "../core/plan.ts";
import type { CheckRun, Scope } from "../core/types.ts";
import type { Ledger } from "../infra/ledger.ts";
import { formatFindings, isProblem, isWorthShowing } from "./report.ts";

export interface Dependencies {
  readonly ledger: Ledger;
  readonly findProjectRoot: (directory: string) => string | null;
  readonly isSameDirectory: (a: string, b: string) => boolean;
  readonly readPackageScripts: (directory: string) => Record<string, string> | null;
  readonly fingerprintWorkspace: (projectRoot: string) => string | null;
}

export interface Options {
  readonly strict: boolean;
}

export function handleEvent(
  event: AgentEvent,
  dependencies: Dependencies,
  options: Options,
): Report | null {
  if (event.type === "shell") {
    recordChecks(event, dependencies);
    return null;
  }
  return checkClaims(event, dependencies, options);
}

function recordChecks(event: ShellEvent, dependencies: Dependencies): void {
  const planned = planChecks(event.command, (directory) =>
    dependencies.readPackageScripts(resolve(event.cwd, directory)),
  );
  if (planned.length === 0) return;

  const root = dependencies.findProjectRoot(event.cwd);
  const fingerprint = root === null ? null : dependencies.fingerprintWorkspace(root);

  const runs = planned.map(
    (check): CheckRun => ({
      kind: check.kind,
      scope: limitToProject(check, event.cwd, root, dependencies),
      outcome: decideOutcome(check, event.result),
      command: check.command,
      fingerprint,
    }),
  );
  dependencies.ledger.append(event.sessionId, runs);
}

function limitToProject(
  check: PlannedCheck,
  cwd: string,
  root: string | null,
  dependencies: Dependencies,
): Scope {
  if (check.scope !== "full" || root === null) return check.scope;
  if (check.directory === null) return "unknown";
  return dependencies.isSameDirectory(resolve(cwd, check.directory), root) ? "full" : "unknown";
}

function checkClaims(
  event: StopEvent,
  dependencies: Dependencies,
  options: Options,
): Report | null {
  const claims = extractClaims(event.finalMessage);
  if (claims.length === 0) return null;

  const runs = dependencies.ledger.read(event.sessionId);
  const root = dependencies.findProjectRoot(event.cwd);
  const fingerprint = root === null ? null : dependencies.fingerprintWorkspace(root);
  dependencies.ledger.removeExpired();

  const findings = claims
    .map((claim) => judge(claim, runs, fingerprint))
    .filter((finding) => isWorthShowing(finding));
  if (findings.length === 0) return null;

  return {
    message: formatFindings(findings),
    block: options.strict && !event.alreadyContinued && findings.some(isProblem),
  };
}
