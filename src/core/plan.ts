import { matchRunner } from "./runners.ts";
import { parseShell, type Segment } from "./shell.ts";
import type { Kind, Scope } from "./types.ts";

export interface PlannedCheck {
  readonly kind: Kind;
  readonly scope: Scope;
  readonly command: string;
  readonly directory: string | null;
  readonly zeroMeansPass: boolean;
  readonly nonZeroMeansFail: boolean;
  readonly isAlone: boolean;
}

export type ReadScripts = (directory: string) => Readonly<Record<string, string>> | null;

const MAX_SCRIPT_DEPTH = 3;
const ENV_ASSIGNMENT = /^[A-Za-z_]\w*=/;
const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"];
const NARROWS_WORKSPACE = ["-w", "--workspace", "--filter", "-F"];
const PNPM_WORKSPACE_ROOT = ["-w", "--workspace-root"];
const CHANGES_DIRECTORY = ["-C", "--dir", "--prefix", "--cwd"];

const HARMLESS = [
  "cd",
  "true",
  ":",
  "echo",
  "printf",
  "sleep",
  "export",
  "set",
  "tail",
  "head",
  "tee",
];
const RUNS_NOTHING = [
  "--version",
  "--help",
  "-h",
  "--list",
  "--listTests",
  "--collect-only",
  "--co",
  "--init",
  "--showConfig",
  "--print-config",
];

const SCRIPT_KINDS: readonly (readonly [RegExp, Kind])[] = [
  [/^test(?::|$)/, "test"],
  [/^build(?::|$)/, "build"],
  [/^lint(?::|$)/, "lint"],
  [/^(?:typecheck|type-check|check-types|check:types|tsc)$/, "typecheck"],
];

export function planChecks(commandLine: string, readScripts: ReadScripts): PlannedCheck[] {
  return planLine(commandLine, ".", readScripts, 0);
}

function planLine(
  commandLine: string,
  startDirectory: string,
  readScripts: ReadScripts,
  depth: number,
): PlannedCheck[] {
  const segments = parseShell(commandLine);
  const checks: PlannedCheck[] = [];
  let directory: string | null = startDirectory;

  for (const [index, segment] of segments.entries()) {
    const words = stripWrappers(segment.words);

    if (words[0] === "cd") {
      directory = changeDirectory(directory, words[1]);
      continue;
    }

    const earlier = segments.slice(0, index);
    const later = segments.slice(index + 1);
    const zeroMeansPass =
      [segment, ...later].every(isFollowedByAndOrNothing) && !mayBeSkippedOnSuccess(earlier);
    const nonZeroMeansFail = later.length === 0 && !mayFailBefore(earlier);
    const isAlone = [...earlier, ...later].every(isHarmless);

    for (const check of planCommand(words, directory, readScripts, depth)) {
      checks.push({
        ...check,
        zeroMeansPass: zeroMeansPass && check.zeroMeansPass,
        nonZeroMeansFail: nonZeroMeansFail && check.nonZeroMeansFail,
        isAlone: isAlone && check.isAlone,
      });
    }
  }
  return checks;
}

function isFollowedByAndOrNothing(segment: Segment): boolean {
  return segment.next === null || segment.next === "&&";
}

function mayBeSkippedOnSuccess(earlier: readonly Segment[]): boolean {
  return earlier.findLast((segment) => segment.next !== "|")?.next === "||";
}

function mayFailBefore(earlier: readonly Segment[]): boolean {
  const start = earlier.findLastIndex(({ next }) => next === ";" || next === "&") + 1;
  return earlier.slice(start).some((segment) => segment.next === "&&" && !isHarmless(segment));
}

function isHarmless(segment: Segment): boolean {
  return HARMLESS.includes(segment.words[0] ?? "");
}

function planCommand(
  words: readonly string[],
  directory: string | null,
  readScripts: ReadScripts,
  depth: number,
): PlannedCheck[] {
  if (words.some((word) => RUNS_NOTHING.includes(word))) return [];

  const command = words.join(" ");
  const found = { command, directory, zeroMeansPass: true, nonZeroMeansFail: true, isAlone: true };

  const runner = matchRunner(words);
  if (runner !== null) return [{ ...runner, ...found }];

  if (words[0] === "make") {
    const kind = kindOfScript(words[1] ?? "");
    return kind === null ? [] : [{ kind, scope: "unknown", ...found }];
  }

  const script = parseScriptCall(words);
  if (script === null) return [];

  const scripts = directory === null || script.movesDirectory ? null : readScripts(directory);
  const body = scripts?.[script.name];
  const inner =
    body === undefined || depth >= MAX_SCRIPT_DEPTH
      ? []
      : planLine(
          [body, ...script.args.map(quote)].join(" "),
          directory ?? ".",
          readScripts,
          depth + 1,
        );

  const ownKind = kindOfScript(script.name);
  const checks = inner
    .filter((check) => check.kind !== ownKind)
    .map((check) => ({ ...check, command, scope: limitScriptScope(check.scope, script) }));
  if (ownKind === null) return checks;

  const ownScopes = inner.filter((check) => check.kind === ownKind).map((check) => check.scope);
  const ownCheck = {
    ...found,
    kind: ownKind,
    scope: limitScriptScope(combineScopes(ownScopes), script),
    zeroMeansPass: inner.every((check) => check.zeroMeansPass),
  };
  return [...checks, ownCheck];
}

function combineScopes(scopes: readonly Scope[]): Scope {
  if (scopes.includes("full")) return "full";
  return scopes.length === 1 ? (scopes[0] ?? "unknown") : "unknown";
}

interface ScriptCall {
  readonly name: string;
  readonly args: readonly string[];
  readonly narrowsWorkspace: boolean;
  readonly movesDirectory: boolean;
}

function parseScriptCall(words: readonly string[]): ScriptCall | null {
  const [manager = "", ...rest] = words;
  if (!PACKAGE_MANAGERS.includes(manager)) return null;

  const args: string[] = [];
  let narrowsWorkspace = false;
  let movesDirectory = false;

  for (let i = 0; i < rest.length; i += 1) {
    const word = rest[i] ?? "";
    const flag = word.split("=")[0] ?? word;
    const isWorkspaceFlag = NARROWS_WORKSPACE.includes(flag);
    const isDirectoryFlag = CHANGES_DIRECTORY.includes(flag);

    if (word === "--") {
      args.push(...rest.slice(i + 1));
      break;
    }
    if (manager === "pnpm" && PNPM_WORKSPACE_ROOT.includes(word)) {
      movesDirectory = true;
      continue;
    }
    if (isWorkspaceFlag || isDirectoryFlag) {
      narrowsWorkspace ||= isWorkspaceFlag;
      movesDirectory ||= isDirectoryFlag;
      if (!word.includes("=")) i += 1;
      continue;
    }
    args.push(word);
  }

  const withoutFlags = dropLeadingFlags(args);
  const isRun = withoutFlags[0] === "run" || withoutFlags[0] === "run-script";
  const [name, ...scriptArgs] = isRun ? dropLeadingFlags(withoutFlags.slice(1)) : withoutFlags;
  if (name === undefined) return null;

  return {
    name: name === "t" ? "test" : name,
    args: scriptArgs.filter((arg) => arg !== "--silent" && arg !== "-s"),
    narrowsWorkspace,
    movesDirectory,
  };
}

function limitScriptScope(scope: Scope, script: ScriptCall): Scope {
  if (script.narrowsWorkspace) return "partial";
  const isOneOfSeveral = script.name.startsWith("test:");
  return isOneOfSeveral && scope === "full" ? "unknown" : scope;
}

function kindOfScript(name: string): Kind | null {
  return SCRIPT_KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

function stripWrappers(words: readonly string[]): readonly string[] {
  const [first = "", second = "", third = ""] = words;

  if (ENV_ASSIGNMENT.test(first)) return stripWrappers(words.slice(1));
  if (["npx", "bunx", "time", "env", "command", "exec"].includes(first)) {
    return stripWrappers(dropLeadingFlags(words.slice(1)));
  }
  if (first === "timeout") return stripWrappers(dropLeadingFlags(words.slice(1)).slice(1));
  if (["pnpm", "yarn", "npm", "bun"].includes(first) && ["exec", "dlx", "x"].includes(second)) {
    return stripWrappers(dropLeadingFlags(words.slice(2)));
  }
  if (["uv", "poetry", "pipenv"].includes(first) && second === "run") {
    return stripWrappers(words.slice(2));
  }
  if (/^python[\d.]*$/.test(first) && second === "-m") return [third, ...words.slice(3)];
  return words;
}

function quote(word: string): string {
  return /^[\w./:=@-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}

function dropLeadingFlags(words: readonly string[]): readonly string[] {
  const start = words.findIndex((word) => !word.startsWith("-"));
  return start === -1 ? [] : words.slice(start);
}

function changeDirectory(current: string | null, target: string | undefined): string | null {
  const isPredictable = target !== undefined && !/^[~-]|\$/.test(target);
  if (current === null || !isPredictable) return null;
  if (target.startsWith("/") || current === ".") return target;
  return `${current}/${target}`;
}
