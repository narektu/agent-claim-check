import { type Claim, KINDS, type Kind } from "./types.ts";

const SUBJECTS: Record<Kind, string> = {
  test: "tests?(?: suites?)?",
  build: "builds?",
  lint: "lint(?:er|ing)?|eslint|biome",
  typecheck: "type[- ]?check(?:s|ing)?|types|tsc",
};

const ANY_SUBJECT = KINDS.map((kind) => SUBJECTS[kind]).join("|");
const SUBJECT_LIST = `(?:${ANY_SUBJECT})(?:(?:,? and |, |/| \\+ )(?:the )?(?:${ANY_SUBJECT}))*`;
const FILLER = "(?: (?:now|all|both|still|also|currently|successfully|are|is|have|has))*";
const SUCCESS = "(?:pass(?:es|ed|ing)?|succeed(?:s|ed)?|green|clean)";

const STATEMENT = new RegExp(String.raw`\b(${SUBJECT_LIST})${FILLER} ${SUCCESS}\b`, "gi");

const FIXED_PHRASES: readonly (readonly [RegExp, Kind])[] = [
  [/\bpass(?:es|ed)? (?:all|the full|the entire) (?:the )?tests?\b/gi, "test"],
  [/\bbuilds? (?:successfully|cleanly)\b/gi, "build"],
  [/\bno lint(?:ing)? (?:errors|warnings|issues)\b/gi, "lint"],
  [/\bno type errors\b/gi, "typecheck"],
];

const FULL_BEFORE =
  /\b(?:all|every|full|entire|whole|complete)(?: of)?(?: the| our| existing)*\s*$/i;
const FULL_PHRASE = /^pass(?:es|ed)? (?:all|the full|the entire)/i;

const NOT_A_STATEMENT_BEFORE =
  /\b(?:not|never|cannot|if|once|when|until|unless|whether|before|previously|should|would|could|will|might|may|must|ensure|sure|expect(?:ed)?|verify|confirm that|need(?:s)? to|please|so that|only)\b|n't\b/i;
const NOT_ALL_BEFORE =
  /\b(?:none|neither|nor|some|most|few|many|half|almost|nearly)\b(?: (?!and\b|but\b|so\b)[\w-]+){0,3}\s*$/i;
const NEGATED_NEAR = /\b(?:no|fail(?:s|ed|ing)?|without)\b[^,;:]*$/i;
const NOT_A_STATEMENT_AFTER =
  /^\s*(?:except|apart from|aside from|other than|if|once|when|only|until|on ci|in ci|null|undefined|an? |the |it\b|to\b|through\b)/i;
const NARROWED_AFTER = /^\s*(?:in|for|under|from|related)\b/i;

const MAX_MESSAGE_LENGTH = 20_000;
const MAX_SENTENCE_LENGTH = 1_000;

export function extractClaims(message: string): Claim[] {
  const claims = new Map<Kind, Claim>();

  for (const sentence of splitSentences(message)) {
    if (sentence.endsWith("?")) continue;
    for (const claim of claimsInSentence(sentence)) {
      const existing = claims.get(claim.kind);
      if (existing === undefined || (existing.scope === "some" && claim.scope === "full")) {
        claims.set(claim.kind, claim);
      }
    }
  }
  return [...claims.values()];
}

function claimsInSentence(sentence: string): Claim[] {
  const claims: Claim[] = [];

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

function isStatement(sentence: string, match: RegExpExecArray): boolean {
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  return (
    !NOT_A_STATEMENT_BEFORE.test(before) &&
    !NOT_ALL_BEFORE.test(before) &&
    !NEGATED_NEAR.test(before) &&
    !NOT_A_STATEMENT_AFTER.test(after) &&
    !reportsPartialCount(before)
  );
}

function reportsPartialCount(before: string): boolean {
  const count = /(\d+)\s*(?:\/|of|out of)\s*(?:the\s*)?(\d+)\s*$/.exec(before);
  return count !== null && count[1] !== count[2];
}

function readClaimScope(sentence: string, match: RegExpExecArray): Claim["scope"] {
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  if (NARROWED_AFTER.test(after)) return "some";
  return FULL_BEFORE.test(before) ? "full" : "some";
}

function kindsIn(subjects: string): Kind[] {
  return KINDS.filter((kind) =>
    new RegExp(String.raw`\b(?:${SUBJECTS[kind]})\b`, "i").test(subjects),
  );
}

function splitSentences(message: string): string[] {
  return message
    .slice(-MAX_MESSAGE_LENGTH)
    .replace(/[ \t]+/g, " ")
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .replace(/^ ?>.*$/gm, "")
    .replace(/[*_`]/g, "")
    .split(/\n|(?<=[.!?]) | (?:but|however)\b/i)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "" && sentence.length <= MAX_SENTENCE_LENGTH);
}
