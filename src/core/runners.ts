import type { Kind, Scope } from "./types.ts";

interface Runner {
  readonly kind: Kind;
  readonly subcommand?: readonly string[];
  readonly neutral?: readonly string[];
  readonly narrowing?: readonly string[];
  readonly switches?: readonly string[];
  readonly everything?: readonly string[];
  readonly argumentsNarrow?: boolean;
}

export interface RunnerMatch {
  readonly kind: Kind;
  readonly scope: Scope;
}

const RUNNERS: Readonly<Record<string, readonly Runner[]>> = {
  vitest: [
    {
      kind: "test",
      argumentsNarrow: true,
      neutral: ["run", "watch"],
      narrowing: ["-t", "--testNamePattern", "--project", "--changed", "--shard", "--dir"],
      switches: ["--run", "--coverage", "--silent", "--watch", "--passWithNoTests"],
    },
  ],
  jest: [
    {
      kind: "test",
      argumentsNarrow: true,
      narrowing: [
        "-t",
        "--testNamePattern",
        "--testPathPattern",
        "--testPathPatterns",
        "-o",
        "--onlyChanged",
        "--findRelatedTests",
        "--selectProjects",
        "--shard",
      ],
      switches: ["--coverage", "--silent", "--verbose", "--ci", "-i", "--runInBand"],
    },
  ],
  mocha: [{ kind: "test", narrowing: ["-g", "--grep", "-f", "--fgrep"] }],
  pytest: [
    {
      kind: "test",
      narrowing: ["-k", "-m", "--lf", "--last-failed", "--deselect", "--ignore"],
      switches: ["-q", "-v", "-vv", "-x", "-s"],
      everything: ["."],
    },
  ],
  go: [
    {
      kind: "test",
      subcommand: ["test"],
      argumentsNarrow: true,
      narrowing: ["-run", "-skip", "-short"],
      switches: ["-v", "-race", "-cover"],
      everything: ["./..."],
    },
    { kind: "build", subcommand: ["build"], everything: ["./..."] },
  ],
  cargo: [
    {
      kind: "test",
      subcommand: ["test"],
      argumentsNarrow: true,
      narrowing: ["-p", "--package", "--lib", "--test", "--bin", "--doc", "--exclude"],
      switches: ["--workspace", "--all", "--release", "-q"],
    },
    { kind: "build", subcommand: ["build"], narrowing: ["-p", "--package"] },
    { kind: "lint", subcommand: ["clippy"], narrowing: ["-p", "--package"] },
    { kind: "typecheck", subcommand: ["check"], narrowing: ["-p", "--package"] },
  ],
  tsc: [{ kind: "typecheck", switches: ["--noEmit", "-b", "--build"] }],
  mypy: [{ kind: "typecheck", everything: ["."] }],
  eslint: [{ kind: "lint", switches: ["--fix", "--quiet"], everything: ["."] }],
  biome: [
    { kind: "lint", subcommand: ["check"], switches: ["--write"], everything: ["."] },
    { kind: "lint", subcommand: ["lint"], switches: ["--write"], everything: ["."] },
    { kind: "lint", subcommand: ["ci"], everything: ["."] },
  ],
  ruff: [{ kind: "lint", subcommand: ["check"], switches: ["--fix"], everything: ["."] }],
  vite: [{ kind: "build", subcommand: ["build"] }],
  next: [{ kind: "build", subcommand: ["build"] }],
  webpack: [{ kind: "build" }],
  rollup: [{ kind: "build" }],
  tsup: [{ kind: "build" }],
};

const TEST_FILE = /(?:\.(?:test|spec)\.\w+|_test\.\w+|(?:^|\/)test_\w+\.py)(?::|$)|::/;

export function matchRunner(words: readonly string[]): RunnerMatch | null {
  const [program = "", ...args] = words;
  const name = program.split("/").at(-1) ?? program;
  if (!Object.hasOwn(RUNNERS, name)) return null;

  for (const runner of RUNNERS[name] ?? []) {
    const subcommand = runner.subcommand ?? [];
    const matches = subcommand.every((word, index) => args[index] === word);
    if (matches) {
      return { kind: runner.kind, scope: readScope(runner, args.slice(subcommand.length)) };
    }
  }
  return null;
}

function readScope(runner: Runner, args: readonly string[]): Scope {
  let scope: Scope = "full";
  let previousFlagMayTakeValue = false;

  for (const arg of args) {
    if (arg === "--") continue;

    if (arg.startsWith("-")) {
      const flag = arg.split("=")[0] ?? arg;
      if (runner.narrowing?.includes(flag)) return "partial";
      previousFlagMayTakeValue = !arg.includes("=") && !runner.switches?.includes(flag);
      continue;
    }

    if (TEST_FILE.test(arg)) return "partial";
    const isHarmless = runner.neutral?.includes(arg) || runner.everything?.includes(arg);
    if (!isHarmless) {
      const narrows = runner.argumentsNarrow || looksLikeSingleFile(arg);
      if (narrows && !previousFlagMayTakeValue) return "partial";
      scope = "unknown";
    }
    previousFlagMayTakeValue = false;
  }
  return scope;
}

function looksLikeSingleFile(arg: string): boolean {
  return !arg.includes("*") && /\.\w+$/.test(arg);
}
