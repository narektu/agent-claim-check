import { readFileSync } from "node:fs";
import { adapters } from "./adapters/index.ts";
import { type Dependencies, handleEvent } from "./app/handle-event.ts";
import { planChecks } from "./core/plan.ts";
import { createFileLedger, defaultLedgerDirectory } from "./infra/ledger.ts";
import {
  findProjectRoot,
  fingerprintWorkspace,
  isSameDirectory,
  readPackageScripts,
} from "./infra/workspace.ts";

const HELP = `agent-claim-check

Usage:
  agent-claim-check hook <agent>       Handle one hook event from stdin
  agent-claim-check explain <command>  Show which checks a shell command contains

Agents: ${[...adapters.keys()].join(", ")}

Environment:
  AGENT_CLAIM_CHECK_STRICT=1   Ask the agent to correct a wrong claim
  AGENT_CLAIM_CHECK_DEBUG=1    Print internal errors
  AGENT_CLAIM_CHECK_HOME=path  Where to keep recorded runs
`;

function main(args: readonly string[]): number {
  const [command, ...rest] = args;
  switch (command) {
    case "hook":
      return runHook(rest[0] ?? "");
    case "explain":
      return explain(rest.join(" "));
    case undefined:
    case "help":
    case "--help":
      process.stdout.write(HELP);
      return 0;
    default:
      process.stderr.write(`Unknown command: ${command}\n\n${HELP}`);
      return 1;
  }
}

function runHook(agent: string): number {
  try {
    const adapter = adapters.get(agent);
    if (adapter === undefined) throw new Error(`Unknown agent: ${agent}`);

    const event = adapter.parseEvent(JSON.parse(readFileSync(0, "utf8")));
    if (event === null) return 0;

    const report = handleEvent(event, createDependencies(), {
      strict: process.env.AGENT_CLAIM_CHECK_STRICT === "1",
    });
    if (report !== null) process.stdout.write(adapter.formatReport(report));
  } catch (error) {
    if (process.env.AGENT_CLAIM_CHECK_DEBUG === "1") {
      process.stderr.write(`agent-claim-check: ${String(error)}\n`);
    }
  }
  return 0;
}

function explain(commandLine: string): number {
  const checks = planChecks(commandLine, readPackageScripts);
  process.stdout.write(`${JSON.stringify(checks, null, 2)}\n`);
  return 0;
}

function createDependencies(): Dependencies {
  return {
    ledger: createFileLedger(defaultLedgerDirectory()),
    findProjectRoot,
    isSameDirectory,
    readPackageScripts,
    fingerprintWorkspace,
  };
}

process.exitCode = main(process.argv.slice(2));
