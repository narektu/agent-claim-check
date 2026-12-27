import { stripVTControlCharacters } from "node:util";
import type { Kind, Outcome } from "./types.ts";

interface Patterns {
  readonly fail: readonly RegExp[];
  readonly pass: readonly RegExp[];
  readonly silentOnSuccess: boolean;
}

const PATTERNS: Record<Kind, Patterns> = {
  test: {
    fail: [
      /^[ \t]*(?:Tests|Test Files|Test Suites):?\s+(?:.*\s)?[1-9]\d* failed\b/m,
      /^=* *(?:.*, )?[1-9]\d* (?:failed|errors?)\b.* in [\d.]+s/m,
      /^(?:FAIL|--- FAIL:)(?:\s|$)/m,
      /^test result: FAILED/m,
      /^(?:#|ℹ) fail [1-9]/m,
      /^[ \t]*[1-9]\d* failing\b/m,
    ],
    pass: [
      /^[ \t]*Tests:?\s+(?:.*\s)?[1-9]\d* passed\b/m,
      /^=* *(?:.*, )?[1-9]\d* passed\b.* in [\d.]+s/m,
      /^ok\s+\S+/m,
      /^test result: ok/m,
      /^(?:#|ℹ) fail 0$/m,
      /^[ \t]*[1-9]\d* passing\b/m,
    ],
    silentOnSuccess: false,
  },
  build: {
    fail: [/\bbuild failed\b/i, /\berror during build\b/i, /^error(?:\[\w+\])?:/im, /error TS\d+/],
    pass: [/\bbuilt in [\d.]+/i, /\bcompiled successfully\b/i, /^[ \t]*Finished `?\w+/m],
    silentOnSuccess: false,
  },
  lint: {
    fail: [/\([1-9]\d* errors?,/, /\bFound [1-9]\d* errors?\b(?!.*\b0 remaining\b)/],
    pass: [/\b0 remaining\b/, /\(0 errors,/, /\bNo fixes applied\b/, /\bAll checks passed\b/],
    silentOnSuccess: true,
  },
  typecheck: {
    fail: [/\berror TS\d+/, /\bFound [1-9]\d* errors?\b/],
    pass: [/\bFound 0 errors\b/, /\bSuccess: no issues found\b/],
    silentOnSuccess: true,
  },
};

const MAX_OUTPUT_LENGTH = 20_000;

const SCRIPT_FAILED = /^(?:npm (?:ERR!|error)|[ \t]*ELIFECYCLE\b|error Command failed)/m;
const SCRIPT_HEADER = /^> .*$/gm;

export function reportsScriptFailure(rawOutput: string): boolean {
  return SCRIPT_FAILED.test(cleanOutput(rawOutput));
}

export function readSummary(kind: Kind, rawOutput: string): Outcome {
  const output = cleanOutput(rawOutput);
  const { fail, pass, silentOnSuccess } = PATTERNS[kind];

  if (fail.some((pattern) => pattern.test(output))) return "fail";
  if (pass.some((pattern) => pattern.test(output))) return "pass";

  const isSilent = output.replace(SCRIPT_HEADER, "").trim() === "";
  return silentOnSuccess && isSilent ? "pass" : "unknown";
}

function cleanOutput(rawOutput: string): string {
  return stripVTControlCharacters(rawOutput.slice(-MAX_OUTPUT_LENGTH)).replace(/[ \t]+/g, " ");
}
