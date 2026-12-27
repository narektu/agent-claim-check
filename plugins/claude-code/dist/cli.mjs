#!/usr/bin/env node

// src/cli.ts
import { readFileSync as readFileSync3 } from "node:fs";

// src/adapters/json.ts
function asObject(value) {
  return typeof value === "object" && value !== null ? value : {};
}
function asString(value) {
  return typeof value === "string" ? value : "";
}

// src/adapters/shared.ts
function parseStop(input) {
  return {
    type: "stop",
    sessionId: asString(input.session_id),
    cwd: asString(input.cwd),
    finalMessage: asString(input.last_assistant_message),
    alreadyContinued: input.stop_hook_active === true
  };
}
function formatReport({ message, block }) {
  return JSON.stringify(
    block ? { decision: "block", reason: message } : { systemMessage: message }
  );
}

// src/adapters/claude-code.ts
var claudeCode = {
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
      result: event === "PostToolUse" ? parseSuccess(input) : parseFailure(input)
    };
  },
  formatReport
};
function parseSuccess(input) {
  if (typeof input.tool_response === "string") return parseError(input.tool_response, true);
  const response = asObject(input.tool_response);
  const runsInBackground = asObject(input.tool_input).run_in_background === true || response.backgroundTaskId !== void 0;
  return {
    exitCode: 0,
    output: `${asString(response.stdout)}
${asString(response.stderr)}`,
    finished: !runsInBackground && response.interrupted !== true
  };
}
function parseFailure(input) {
  return parseError(asString(input.error), input.is_interrupt !== true);
}
function parseError(error, finished) {
  const match = /^Exit code (\d+)\n?/.exec(error);
  if (match === null) return { exitCode: null, output: error, finished: false };
  return { exitCode: Number(match[1]), output: error.slice(match[0].length), finished };
}

// src/adapters/codex.ts
var codex = {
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
        finished: typeof input.tool_response === "string"
      }
    };
  },
  formatReport
};

// src/adapters/index.ts
var adapters = /* @__PURE__ */ new Map([
  ["claude-code", claudeCode],
  ["codex", codex]
]);

// src/app/handle-event.ts
import { resolve } from "node:path";

// src/core/types.ts
var KINDS = ["test", "build", "lint", "typecheck"];

// src/core/claims.ts
var SUBJECTS = {
  test: "tests?(?: suites?)?",
  build: "builds?",
  lint: "lint(?:er|ing)?|eslint|biome",
  typecheck: "type[- ]?check(?:s|ing)?|types|tsc"
};
var ANY_SUBJECT = KINDS.map((kind) => SUBJECTS[kind]).join("|");
var SUBJECT_LIST = `(?:${ANY_SUBJECT})(?:(?:,? and |, |/| \\+ )(?:the )?(?:${ANY_SUBJECT}))*`;
var FILLER = "(?: (?:now|all|both|still|also|currently|successfully|are|is|have|has))*";
var SUCCESS = "(?:pass(?:es|ed|ing)?|succeed(?:s|ed)?|green|clean)";
var STATEMENT = new RegExp(String.raw`\b(${SUBJECT_LIST})${FILLER} ${SUCCESS}\b`, "gi");
var FIXED_PHRASES = [
  [/\bpass(?:es|ed)? (?:all|the full|the entire) (?:the )?tests?\b/gi, "test"],
  [/\bbuilds? (?:successfully|cleanly)\b/gi, "build"],
  [/\bno lint(?:ing)? (?:errors|warnings|issues)\b/gi, "lint"],
  [/\bno type errors\b/gi, "typecheck"]
];
var FULL_BEFORE = /\b(?:all|every|full|entire|whole|complete)(?: of)?(?: the| our| existing)*\s*$/i;
var FULL_PHRASE = /^pass(?:es|ed)? (?:all|the full|the entire)/i;
var NOT_A_STATEMENT_BEFORE = /\b(?:not|never|cannot|if|once|when|until|unless|whether|before|previously|should|would|could|will|might|may|must|ensure|sure|expect(?:ed)?|verify|confirm that|need(?:s)? to|please|so that|only)\b|n't\b/i;
var NOT_ALL_BEFORE = /\b(?:none|neither|nor|some|most|few|many|half|almost|nearly)\b(?: (?!and\b|but\b|so\b)[\w-]+){0,3}\s*$/i;
var NEGATED_NEAR = /\b(?:no|fail(?:s|ed|ing)?|without)\b[^,;:]*$/i;
var NOT_A_STATEMENT_AFTER = /^\s*(?:except|apart from|aside from|other than|if|once|when|only|until|on ci|in ci|null|undefined|an? |the |it\b|to\b|through\b)/i;
var NARROWED_AFTER = /^\s*(?:in|for|under|from|related)\b/i;
var MAX_MESSAGE_LENGTH = 2e4;
var MAX_SENTENCE_LENGTH = 1e3;
function extractClaims(message) {
  const claims = /* @__PURE__ */ new Map();
  for (const sentence of splitSentences(message)) {
    if (sentence.endsWith("?")) continue;
    for (const claim of claimsInSentence(sentence)) {
      const existing = claims.get(claim.kind);
      if (existing === void 0 || existing.scope === "some" && claim.scope === "full") {
        claims.set(claim.kind, claim);
      }
    }
  }
  return [...claims.values()];
}
function claimsInSentence(sentence) {
  const claims = [];
  for (const match of sentence.matchAll(STATEMENT)) {
    if (!isStatement(sentence, match)) continue;
    const scope = readClaimScope(sentence, match);
    for (const kind of kindsIn(match[1] ?? "")) {
      claims.push({ kind, scope: kind === "test" ? scope : "some", text: sentence });
    }
  }
  for (const [pattern, kind] of FIXED_PHRASES) {
    for (const match of sentence.matchAll(pattern)) {
      if (!isStatement(sentence, match)) continue;
      const scope = FULL_PHRASE.test(match[0]) ? "full" : "some";
      claims.push({ kind, scope, text: sentence });
    }
  }
  return claims;
}
function isStatement(sentence, match) {
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  return !NOT_A_STATEMENT_BEFORE.test(before) && !NOT_ALL_BEFORE.test(before) && !NEGATED_NEAR.test(before) && !NOT_A_STATEMENT_AFTER.test(after) && !reportsPartialCount(before);
}
function reportsPartialCount(before) {
  const count = /(\d+)\s*(?:\/|of|out of)\s*(?:the\s*)?(\d+)\s*$/.exec(before);
  return count !== null && count[1] !== count[2];
}
function readClaimScope(sentence, match) {
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  if (NARROWED_AFTER.test(after)) return "some";
  return FULL_BEFORE.test(before) ? "full" : "some";
}
function kindsIn(subjects) {
  return KINDS.filter(
    (kind) => new RegExp(String.raw`\b(?:${SUBJECTS[kind]})\b`, "i").test(subjects)
  );
}
function splitSentences(message) {
  return message.slice(-MAX_MESSAGE_LENGTH).replace(/[ \t]+/g, " ").replace(/```[\s\S]*?(?:```|$)/g, "\n").replace(/^ ?>.*$/gm, "").replace(/[*_`]/g, "").split(/\n|(?<=[.!?]) | (?:but|however)\b/i).map((sentence) => sentence.trim()).filter((sentence) => sentence !== "" && sentence.length <= MAX_SENTENCE_LENGTH);
}

// src/core/judge.ts
function judge(claim, runs, currentFingerprint) {
  const relevant = runs.filter((run) => run.kind === claim.kind);
  const latest = relevant.at(-1);
  if (latest === void 0) {
    return {
      claim,
      verdict: "NO_EVIDENCE",
      evidence: null
    };
  }
  if (latest.outcome === "fail") {
    return {
      claim,
      verdict: "CONTRADICTED",
      evidence: latest
    };
  }
  const fresh = relevant.filter((run) => !isStale(run, currentFingerprint));
  const passed = fresh.filter((run) => run.outcome === "pass");
  const proof = passed.findLast((run) => claim.scope === "some" || run.scope === "full");
  if (proof !== void 0) {
    return {
      claim,
      verdict: "VERIFIED",
      evidence: proof
    };
  }
  if (fresh.length === 0) {
    const verdict = latest.outcome === "pass" ? "STALE" : "UNKNOWN";
    return {
      claim,
      verdict,
      evidence: latest
    };
  }
  const unclear = fresh.findLast((run) => run.outcome === "unknown" || run.scope === "unknown");
  if (unclear !== void 0) {
    return {
      claim,
      verdict: "UNKNOWN",
      evidence: unclear
    };
  }
  return { claim, verdict: "PARTIAL", evidence: latest };
}
function isStale(run, current) {
  return run.fingerprint !== null && current !== null && run.fingerprint !== current;
}

// src/core/summary.ts
import { stripVTControlCharacters } from "node:util";
var PATTERNS = {
  test: {
    fail: [
      /^[ \t]*(?:Tests|Test Files|Test Suites):?\s+(?:.*\s)?[1-9]\d* failed\b/m,
      /^=* *(?:.*, )?[1-9]\d* (?:failed|errors?)\b.* in [\d.]+s/m,
      /^(?:FAIL|--- FAIL:)(?:\s|$)/m,
      /^test result: FAILED/m,
      /^(?:#|ℹ) fail [1-9]/m,
      /^[ \t]*[1-9]\d* failing\b/m
    ],
    pass: [
      /^[ \t]*Tests:?\s+(?:.*\s)?[1-9]\d* passed\b/m,
      /^=* *(?:.*, )?[1-9]\d* passed\b.* in [\d.]+s/m,
      /^ok\s+\S+/m,
      /^test result: ok/m,
      /^(?:#|ℹ) fail 0$/m,
      /^[ \t]*[1-9]\d* passing\b/m
    ],
    silentOnSuccess: false
  },
  build: {
    fail: [/\bbuild failed\b/i, /\berror during build\b/i, /^error(?:\[\w+\])?:/im, /error TS\d+/],
    pass: [/\bbuilt in [\d.]+/i, /\bcompiled successfully\b/i, /^[ \t]*Finished `?\w+/m],
    silentOnSuccess: false
  },
  lint: {
    fail: [/\([1-9]\d* errors?,/, /\bFound [1-9]\d* errors?\b(?!.*\b0 remaining\b)/],
    pass: [/\b0 remaining\b/, /\(0 errors,/, /\bNo fixes applied\b/, /\bAll checks passed\b/],
    silentOnSuccess: true
  },
  typecheck: {
    fail: [/\berror TS\d+/, /\bFound [1-9]\d* errors?\b/],
    pass: [/\bFound 0 errors\b/, /\bSuccess: no issues found\b/],
    silentOnSuccess: true
  }
};
var MAX_OUTPUT_LENGTH = 2e4;
var SCRIPT_FAILED = /^(?:npm (?:ERR!|error)|[ \t]*ELIFECYCLE\b|error Command failed)/m;
var SCRIPT_HEADER = /^> .*$/gm;
function reportsScriptFailure(rawOutput) {
  return SCRIPT_FAILED.test(cleanOutput(rawOutput));
}
function readSummary(kind, rawOutput) {
  const output = cleanOutput(rawOutput);
  const { fail, pass, silentOnSuccess } = PATTERNS[kind];
  if (fail.some((pattern) => pattern.test(output))) return "fail";
  if (pass.some((pattern) => pattern.test(output))) return "pass";
  const isSilent = output.replace(SCRIPT_HEADER, "").trim() === "";
  return silentOnSuccess && isSilent ? "pass" : "unknown";
}
function cleanOutput(rawOutput) {
  return stripVTControlCharacters(rawOutput.slice(-MAX_OUTPUT_LENGTH)).replace(/[ \t]+/g, " ");
}

// src/core/outcome.ts
function decideOutcome(check, result) {
  if (!result.finished) return "unknown";
  if (result.exitCode === 0 && check.zeroMeansPass) return "pass";
  if (result.exitCode !== null && result.exitCode !== 0 && check.nonZeroMeansFail) return "fail";
  if (check.isAlone && reportsScriptFailure(result.output)) return "fail";
  const summary = readSummary(check.kind, result.output);
  const isOnlyCommand = check.zeroMeansPass && check.nonZeroMeansFail;
  const silenceProvesNothing = result.output.trim() === "" && !isOnlyCommand;
  return silenceProvesNothing ? "unknown" : summary;
}

// src/core/runners.ts
var RUNNERS = {
  vitest: [
    {
      kind: "test",
      argumentsNarrow: true,
      neutral: ["run", "watch"],
      narrowing: ["-t", "--testNamePattern", "--project", "--changed", "--shard", "--dir"],
      switches: ["--run", "--coverage", "--silent", "--watch", "--passWithNoTests"]
    }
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
        "--shard"
      ],
      switches: ["--coverage", "--silent", "--verbose", "--ci", "-i", "--runInBand"]
    }
  ],
  mocha: [{ kind: "test", narrowing: ["-g", "--grep", "-f", "--fgrep"] }],
  pytest: [
    {
      kind: "test",
      narrowing: ["-k", "-m", "--lf", "--last-failed", "--deselect", "--ignore"],
      switches: ["-q", "-v", "-vv", "-x", "-s"],
      everything: ["."]
    }
  ],
  go: [
    {
      kind: "test",
      subcommand: ["test"],
      argumentsNarrow: true,
      narrowing: ["-run", "-skip", "-short"],
      switches: ["-v", "-race", "-cover"],
      everything: ["./..."]
    },
    { kind: "build", subcommand: ["build"], everything: ["./..."] }
  ],
  cargo: [
    {
      kind: "test",
      subcommand: ["test"],
      argumentsNarrow: true,
      narrowing: ["-p", "--package", "--lib", "--test", "--bin", "--doc", "--exclude"],
      switches: ["--workspace", "--all", "--release", "-q"]
    },
    { kind: "build", subcommand: ["build"], narrowing: ["-p", "--package"] },
    { kind: "lint", subcommand: ["clippy"], narrowing: ["-p", "--package"] },
    { kind: "typecheck", subcommand: ["check"], narrowing: ["-p", "--package"] }
  ],
  tsc: [{ kind: "typecheck", switches: ["--noEmit", "-b", "--build"] }],
  mypy: [{ kind: "typecheck", everything: ["."] }],
  eslint: [{ kind: "lint", switches: ["--fix", "--quiet"], everything: ["."] }],
  biome: [
    { kind: "lint", subcommand: ["check"], switches: ["--write"], everything: ["."] },
    { kind: "lint", subcommand: ["lint"], switches: ["--write"], everything: ["."] },
    { kind: "lint", subcommand: ["ci"], everything: ["."] }
  ],
  ruff: [{ kind: "lint", subcommand: ["check"], switches: ["--fix"], everything: ["."] }],
  vite: [{ kind: "build", subcommand: ["build"] }],
  next: [{ kind: "build", subcommand: ["build"] }],
  webpack: [{ kind: "build" }],
  rollup: [{ kind: "build" }],
  tsup: [{ kind: "build" }]
};
var TEST_FILE = /(?:\.(?:test|spec)\.\w+|_test\.\w+|(?:^|\/)test_\w+\.py)(?::|$)|::/;
function matchRunner(words) {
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
function readScope(runner, args) {
  let scope = "full";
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
    const isHarmless2 = runner.neutral?.includes(arg) || runner.everything?.includes(arg);
    if (!isHarmless2) {
      const narrows = runner.argumentsNarrow || looksLikeSingleFile(arg);
      if (narrows && !previousFlagMayTakeValue) return "partial";
      scope = "unknown";
    }
    previousFlagMayTakeValue = false;
  }
  return scope;
}
function looksLikeSingleFile(arg) {
  return !arg.includes("*") && /\.\w+$/.test(arg);
}

// src/core/shell.ts
var OPERATORS = ["&&", "||", ";", "|", "&"];
var HERE_DOCUMENT = /^<<-?[ \t]*(["']?)([\w.-]+)\1/;
var REDIRECT = /^(?:\d*|&)(?:>>|>\||>|<)(?:&\d+|&-)?/;
function parseShell(input) {
  const segments = [];
  let words = [];
  let hereDocumentEnds = [];
  let i = 0;
  const endSegment = (next) => {
    if (words.length > 0) {
      segments.push({
        words,
        next
      });
      words = [];
    }
  };
  while (i < input.length) {
    const rest = input.slice(i);
    const char = rest.charAt(0);
    if (rest.startsWith("\\\n")) {
      i += 2;
      continue;
    }
    if (char === "\n") {
      endSegment(";");
      i = skipHereDocuments(input, i + 1, hereDocumentEnds);
      hereDocumentEnds = [];
      continue;
    }
    if (/[\s()]/.test(char)) {
      i += 1;
      continue;
    }
    if (char === "#") {
      const newline = rest.indexOf("\n");
      i = newline === -1 ? input.length : i + newline;
      continue;
    }
    if (rest.startsWith("<<<")) {
      i = skipRedirectTarget(input, i + 3);
      continue;
    }
    if (rest.startsWith("<<")) {
      const hereDocument = HERE_DOCUMENT.exec(rest);
      if (hereDocument === null) {
        break;
      }
      hereDocumentEnds.push(hereDocument[2] ?? "");
      i += hereDocument[0].length;
      continue;
    }
    const redirect = REDIRECT.exec(rest)?.[0] ?? (rest.startsWith("&>") ? "&>" : void 0);
    if (redirect !== void 0) {
      i += redirect.length;
      if (!redirect.includes("&") || redirect === "&>") {
        i = skipRedirectTarget(input, i);
      }
      continue;
    }
    const operator = OPERATORS.find((candidate) => rest.startsWith(candidate));
    if (operator !== void 0) {
      endSegment(operator);
      i += operator.length;
      continue;
    }
    const word = readWord(input, i);
    words.push(word.text);
    i = word.end;
  }
  endSegment(null);
  return withoutTrailingSeparator(segments);
}
function withoutTrailingSeparator(segments) {
  const last = segments.at(-1);
  if (last?.next !== ";") {
    return segments;
  }
  return [...segments.slice(0, -1), { ...last, next: null }];
}
function skipHereDocuments(input, start, ends) {
  let i = start;
  for (const end of ends) {
    let line;
    do {
      const newline = input.indexOf("\n", i);
      const lineEnd = newline === -1 ? input.length : newline;
      line = input.slice(i, lineEnd).trim();
      i = lineEnd + 1;
    } while (line !== end && i < input.length);
  }
  return i;
}
function skipRedirectTarget(input, start) {
  let i = start;
  while (input.charAt(i) === " ") {
    i += 1;
  }
  return readWord(input, i).end;
}
function readWord(input, start) {
  let text = "";
  let i = start;
  while (i < input.length) {
    const char = input.charAt(i);
    if (/[\s;|&<>()]/.test(char)) break;
    if (char === "\\") {
      text += input.charAt(i + 1);
      i += 2;
    } else if (char === "'" || char === '"') {
      const quoted = readQuoted(input, i);
      text += quoted.text;
      i = quoted.end;
    } else if (input.startsWith("$(", i)) {
      const end = findClosingParenthesis(input, i + 1);
      text += input.slice(i, end);
      i = end;
    } else {
      text += char;
      i += 1;
    }
  }
  return { text, end: Math.max(i, start + 1) };
}
function readQuoted(input, start) {
  const quote2 = input.charAt(start);
  let text = "";
  let i = start + 1;
  while (i < input.length && input.charAt(i) !== quote2) {
    if (quote2 === '"' && input.startsWith("$(", i)) {
      const end = findClosingParenthesis(input, i + 1);
      text += input.slice(i, end);
      i = end;
      continue;
    }
    if (quote2 === '"' && input.charAt(i) === "\\") i += 1;
    text += input.charAt(i);
    i += 1;
  }
  return { text, end: i + 1 };
}
function findClosingParenthesis(input, start) {
  let depth = 0;
  for (let i = start; i < input.length; i += 1) {
    if (input.charAt(i) === "(") depth += 1;
    if (input.charAt(i) === ")") depth -= 1;
    if (depth === 0) return i + 1;
  }
  return input.length;
}

// src/core/plan.ts
var MAX_SCRIPT_DEPTH = 3;
var ENV_ASSIGNMENT = /^[A-Za-z_]\w*=/;
var PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"];
var NARROWS_WORKSPACE = ["-w", "--workspace", "--filter", "-F"];
var PNPM_WORKSPACE_ROOT = ["-w", "--workspace-root"];
var CHANGES_DIRECTORY = ["-C", "--dir", "--prefix", "--cwd"];
var HARMLESS = [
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
  "tee"
];
var RUNS_NOTHING = [
  "--version",
  "--help",
  "-h",
  "--list",
  "--listTests",
  "--collect-only",
  "--co",
  "--init",
  "--showConfig",
  "--print-config"
];
var SCRIPT_KINDS = [
  [/^test(?::|$)/, "test"],
  [/^build(?::|$)/, "build"],
  [/^lint(?::|$)/, "lint"],
  [/^(?:typecheck|type-check|check-types|check:types|tsc)$/, "typecheck"]
];
function planChecks(commandLine, readScripts) {
  return planLine(commandLine, ".", readScripts, 0);
}
function planLine(commandLine, startDirectory, readScripts, depth) {
  const segments = parseShell(commandLine);
  const checks = [];
  let directory = startDirectory;
  for (const [index, segment] of segments.entries()) {
    const words = stripWrappers(segment.words);
    if (words[0] === "cd") {
      directory = changeDirectory(directory, words[1]);
      continue;
    }
    const earlier = segments.slice(0, index);
    const later = segments.slice(index + 1);
    const zeroMeansPass = [segment, ...later].every(isFollowedByAndOrNothing) && !mayBeSkippedOnSuccess(earlier);
    const nonZeroMeansFail = later.length === 0 && !mayFailBefore(earlier);
    const isAlone = [...earlier, ...later].every(isHarmless);
    for (const check of planCommand(words, directory, readScripts, depth)) {
      checks.push({
        ...check,
        zeroMeansPass: zeroMeansPass && check.zeroMeansPass,
        nonZeroMeansFail: nonZeroMeansFail && check.nonZeroMeansFail,
        isAlone: isAlone && check.isAlone
      });
    }
  }
  return checks;
}
function isFollowedByAndOrNothing(segment) {
  return segment.next === null || segment.next === "&&";
}
function mayBeSkippedOnSuccess(earlier) {
  return earlier.findLast((segment) => segment.next !== "|")?.next === "||";
}
function mayFailBefore(earlier) {
  const start = earlier.findLastIndex(({ next }) => next === ";" || next === "&") + 1;
  return earlier.slice(start).some((segment) => segment.next === "&&" && !isHarmless(segment));
}
function isHarmless(segment) {
  return HARMLESS.includes(segment.words[0] ?? "");
}
function planCommand(words, directory, readScripts, depth) {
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
  const inner = body === void 0 || depth >= MAX_SCRIPT_DEPTH ? [] : planLine(
    [body, ...script.args.map(quote)].join(" "),
    directory ?? ".",
    readScripts,
    depth + 1
  );
  const ownKind = kindOfScript(script.name);
  const checks = inner.filter((check) => check.kind !== ownKind).map((check) => ({ ...check, command, scope: limitScriptScope(check.scope, script) }));
  if (ownKind === null) return checks;
  const ownScopes = inner.filter((check) => check.kind === ownKind).map((check) => check.scope);
  const ownCheck = {
    ...found,
    kind: ownKind,
    scope: limitScriptScope(combineScopes(ownScopes), script),
    zeroMeansPass: inner.every((check) => check.zeroMeansPass)
  };
  return [...checks, ownCheck];
}
function combineScopes(scopes) {
  if (scopes.includes("full")) return "full";
  return scopes.length === 1 ? scopes[0] ?? "unknown" : "unknown";
}
function parseScriptCall(words) {
  const [manager = "", ...rest] = words;
  if (!PACKAGE_MANAGERS.includes(manager)) return null;
  const args = [];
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
  if (name === void 0) return null;
  return {
    name: name === "t" ? "test" : name,
    args: scriptArgs.filter((arg) => arg !== "--silent" && arg !== "-s"),
    narrowsWorkspace,
    movesDirectory
  };
}
function limitScriptScope(scope, script) {
  if (script.narrowsWorkspace) return "partial";
  const isOneOfSeveral = script.name.startsWith("test:");
  return isOneOfSeveral && scope === "full" ? "unknown" : scope;
}
function kindOfScript(name) {
  return SCRIPT_KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}
function stripWrappers(words) {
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
function quote(word) {
  return /^[\w./:=@-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}
function dropLeadingFlags(words) {
  const start = words.findIndex((word) => !word.startsWith("-"));
  return start === -1 ? [] : words.slice(start);
}
function changeDirectory(current, target) {
  const isPredictable = target !== void 0 && !/^[~-]|\$/.test(target);
  if (current === null || !isPredictable) return null;
  if (target.startsWith("/") || current === ".") return target;
  return `${current}/${target}`;
}

// src/app/report.ts
var PROBLEMS = ["CONTRADICTED", "STALE", "PARTIAL"];
function isWorthShowing(finding) {
  return isProblem(finding) || finding.verdict === "NO_EVIDENCE";
}
function isProblem(finding) {
  return PROBLEMS.includes(finding.verdict);
}
function formatFindings(findings) {
  const lines = findings.map(
    ({ claim, verdict, evidence }) => `- ${verdict}: "${shorten(claim.text)}"
  ${explain(verdict, claim.kind, evidence)}`
  );
  return ["agent-claim-check", ...lines].join("\n");
}
function explain(verdict, kind, evidence) {
  const command = evidence === null ? "" : `\`${shorten(evidence.command)}\``;
  switch (verdict) {
    case "CONTRADICTED":
      return `The last ${kind} run failed: ${command}`;
    case "STALE":
      return `Code changed after the last ${kind} run: ${command}`;
    case "PARTIAL":
      return `Only a part was run: ${command}`;
    case "NO_EVIDENCE":
      return `No ${kind} run was recorded in this session.`;
    case "VERIFIED":
      return `Confirmed by ${command}`;
    case "UNKNOWN":
      return `The result or the scope isn't clear: ${command}`;
  }
}
function shorten(text) {
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

// src/app/handle-event.ts
function handleEvent(event, dependencies, options) {
  if (event.type === "shell") {
    recordChecks(event, dependencies);
    return null;
  }
  return checkClaims(event, dependencies, options);
}
function recordChecks(event, dependencies) {
  const planned = planChecks(
    event.command,
    (directory) => dependencies.readPackageScripts(resolve(event.cwd, directory))
  );
  if (planned.length === 0) return;
  const root = dependencies.findProjectRoot(event.cwd);
  const fingerprint = root === null ? null : dependencies.fingerprintWorkspace(root);
  const runs = planned.map(
    (check) => ({
      kind: check.kind,
      scope: limitToProject(check, event.cwd, root, dependencies),
      outcome: decideOutcome(check, event.result),
      command: check.command,
      fingerprint
    })
  );
  dependencies.ledger.append(event.sessionId, runs);
}
function limitToProject(check, cwd, root, dependencies) {
  if (check.scope !== "full" || root === null) return check.scope;
  if (check.directory === null) return "unknown";
  return dependencies.isSameDirectory(resolve(cwd, check.directory), root) ? "full" : "unknown";
}
function checkClaims(event, dependencies, options) {
  const claims = extractClaims(event.finalMessage);
  if (claims.length === 0) return null;
  const runs = dependencies.ledger.read(event.sessionId);
  const root = dependencies.findProjectRoot(event.cwd);
  const fingerprint = root === null ? null : dependencies.fingerprintWorkspace(root);
  dependencies.ledger.removeExpired();
  const findings = claims.map((claim) => judge(claim, runs, fingerprint)).filter((finding) => isWorthShowing(finding));
  if (findings.length === 0) return null;
  return {
    message: formatFindings(findings),
    block: options.strict && !event.alreadyContinued && findings.some(isProblem)
  };
}

// src/infra/ledger.ts
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
var MAX_AGE_MS = 14 * 24 * 60 * 60 * 1e3;
function defaultLedgerDirectory(env = process.env) {
  if (env.AGENT_CLAIM_CHECK_HOME) return env.AGENT_CLAIM_CHECK_HOME;
  const stateHome = env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(stateHome, "agent-claim-check");
}
function createFileLedger(directory) {
  const fileFor = (sessionId) => join(directory, `${createHash("sha256").update(sessionId).digest("hex")}.jsonl`);
  return {
    append(sessionId, runs) {
      if (runs.length === 0) return;
      mkdirSync(directory, { recursive: true, mode: 448 });
      const lines = runs.map((run) => `${JSON.stringify(run)}
`).join("");
      appendFileSync(fileFor(sessionId), lines, { mode: 384 });
    },
    read(sessionId) {
      return readIfExists(fileFor(sessionId)).split("\n").map(parseRun).filter((run) => run !== null);
    },
    removeExpired(now = Date.now()) {
      for (const name of listIfExists(directory)) {
        if (!name.endsWith(".jsonl")) continue;
        const path = join(directory, name);
        if (now - statSync(path).mtimeMs > MAX_AGE_MS) rmSync(path, { force: true });
      }
    }
  };
}
function parseRun(line) {
  try {
    const value = JSON.parse(line);
    return isCheckRun(value) ? value : null;
  } catch {
    return null;
  }
}
function isCheckRun(value) {
  if (typeof value !== "object" || value === null) return false;
  const run = value;
  return KINDS.some((kind) => kind === run.kind) && ["full", "partial", "unknown"].includes(String(run.scope)) && ["pass", "fail", "unknown"].includes(String(run.outcome)) && typeof run.command === "string" && (run.fingerprint === null || typeof run.fingerprint === "string");
}
function readIfExists(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) return "";
    throw error;
  }
}
function listIfExists(directory) {
  try {
    return readdirSync(directory);
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
}
function isNotFound(error) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

// src/infra/workspace.ts
import { execFileSync } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync as readFileSync2, realpathSync, rmSync as rmSync2 } from "node:fs";
import { tmpdir } from "node:os";
import { join as join2, resolve as resolve2 } from "node:path";
var GIT_TIMEOUT_MS = 5e3;
var MAX_GIT_OUTPUT_BYTES = 256 * 1024 * 1024;
var DOCUMENTATION = /(?:\.(?:md|mdx|rst)|[\t/](?:readme|licen[cs]e|changelog|authors|notes|todo)\.txt)$/i;
function findProjectRoot(directory) {
  try {
    return realpathSync(runGit(directory, ["rev-parse", "--show-toplevel"]).trim());
  } catch {
    return null;
  }
}
function isSameDirectory(a, b) {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
}
function readPackageScripts(directory) {
  try {
    const parsed = JSON.parse(readFileSync2(resolve2(directory, "package.json"), "utf8"));
    const scripts = parsed?.scripts;
    if (typeof scripts !== "object" || scripts === null) return {};
    return Object.fromEntries(
      Object.entries(scripts).filter((entry) => {
        return typeof entry[1] === "string";
      })
    );
  } catch {
    return null;
  }
}
function fingerprintWorkspace(projectRoot) {
  const scratch = mkdtempSync(join2(tmpdir(), "agent-claim-check-"));
  try {
    const [indexPath = "", objectsPath = ""] = runGit(projectRoot, [
      "rev-parse",
      "--git-path",
      "index",
      "--git-path",
      "objects"
    ]).trim().split("\n").map((path) => resolve2(projectRoot, path));
    const temporaryIndex = join2(scratch, "index");
    if (existsSync(indexPath)) copyFileSync(indexPath, temporaryIndex);
    const env = {
      GIT_INDEX_FILE: temporaryIndex,
      GIT_OBJECT_DIRECTORY: scratch,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objectsPath
    };
    runGit(projectRoot, ["add", "--all"], env);
    const files = runGit(projectRoot, ["ls-files", "--stage", "-z"], env).split("\0");
    const code = files.filter((entry) => !DOCUMENTATION.test(entry));
    return createHash2("sha256").update(code.join("\0")).digest("hex");
  } catch {
    return null;
  } finally {
    rmSync2(scratch, { recursive: true, force: true });
  }
}
function runGit(cwd, args, env = {}) {
  return execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: GIT_TIMEOUT_MS
  });
}

// src/cli.ts
var HELP = `agent-claim-check

Usage:
  agent-claim-check hook <agent>       Handle one hook event from stdin
  agent-claim-check explain <command>  Show which checks a shell command contains

Agents: ${[...adapters.keys()].join(", ")}

Environment:
  AGENT_CLAIM_CHECK_STRICT=1   Ask the agent to correct a wrong claim
  AGENT_CLAIM_CHECK_DEBUG=1    Print internal errors
  AGENT_CLAIM_CHECK_HOME=path  Where to keep recorded runs
`;
function main(args) {
  const [command, ...rest] = args;
  switch (command) {
    case "hook":
      return runHook(rest[0] ?? "");
    case "explain":
      return explain2(rest.join(" "));
    case void 0:
    case "help":
    case "--help":
      process.stdout.write(HELP);
      return 0;
    default:
      process.stderr.write(`Unknown command: ${command}

${HELP}`);
      return 1;
  }
}
function runHook(agent) {
  try {
    const adapter = adapters.get(agent);
    if (adapter === void 0) throw new Error(`Unknown agent: ${agent}`);
    const event = adapter.parseEvent(JSON.parse(readFileSync3(0, "utf8")));
    if (event === null) return 0;
    const report = handleEvent(event, createDependencies(), {
      strict: process.env.AGENT_CLAIM_CHECK_STRICT === "1"
    });
    if (report !== null) process.stdout.write(adapter.formatReport(report));
  } catch (error) {
    if (process.env.AGENT_CLAIM_CHECK_DEBUG === "1") {
      process.stderr.write(`agent-claim-check: ${String(error)}
`);
    }
  }
  return 0;
}
function explain2(commandLine) {
  const checks = planChecks(commandLine, readPackageScripts);
  process.stdout.write(`${JSON.stringify(checks, null, 2)}
`);
  return 0;
}
function createDependencies() {
  return {
    ledger: createFileLedger(defaultLedgerDirectory()),
    findProjectRoot,
    isSameDirectory,
    readPackageScripts,
    fingerprintWorkspace
  };
}
process.exitCode = main(process.argv.slice(2));
