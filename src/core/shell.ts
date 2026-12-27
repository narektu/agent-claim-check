export type Operator = "&&" | "||" | ";" | "|" | "&";

export interface Segment {
  readonly words: readonly string[];
  readonly next: Operator | null;
}

const OPERATORS: readonly Operator[] = ["&&", "||", ";", "|", "&"];
const HERE_DOCUMENT = /^<<-?[ \t]*(["']?)([\w.-]+)\1/;
const REDIRECT = /^(?:\d*|&)(?:>>|>\||>|<)(?:&\d+|&-)?/;

export function parseShell(input: string): Segment[] {
  const segments: Segment[] = [];
  let words: string[] = [];
  let hereDocumentEnds: string[] = [];
  let i = 0;

  const endSegment = (next: Operator | null): void => {
    if (words.length > 0) {
      segments.push({
        words,
        next,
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

    const redirect = REDIRECT.exec(rest)?.[0] ?? (rest.startsWith("&>") ? "&>" : undefined);
    if (redirect !== undefined) {
      i += redirect.length;
      if (!redirect.includes("&") || redirect === "&>") {
        i = skipRedirectTarget(input, i);
      }
      continue;
    }

    const operator = OPERATORS.find((candidate) => rest.startsWith(candidate));
    if (operator !== undefined) {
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

function withoutTrailingSeparator(segments: Segment[]): Segment[] {
  const last = segments.at(-1);
  if (last?.next !== ";") {
    return segments;
  }
  return [...segments.slice(0, -1), { ...last, next: null }];
}

function skipHereDocuments(input: string, start: number, ends: readonly string[]): number {
  let i = start;
  for (const end of ends) {
    let line: string;
    do {
      const newline = input.indexOf("\n", i);
      const lineEnd = newline === -1 ? input.length : newline;
      line = input.slice(i, lineEnd).trim();
      i = lineEnd + 1;
    } while (line !== end && i < input.length);
  }
  return i;
}

function skipRedirectTarget(input: string, start: number): number {
  let i = start;
  while (input.charAt(i) === " ") {
    i += 1;
  }
  return readWord(input, i).end;
}

function readWord(input: string, start: number): { text: string; end: number } {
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

function readQuoted(input: string, start: number): { text: string; end: number } {
  const quote = input.charAt(start);
  let text = "";
  let i = start + 1;

  while (i < input.length && input.charAt(i) !== quote) {
    if (quote === '"' && input.startsWith("$(", i)) {
      const end = findClosingParenthesis(input, i + 1);
      text += input.slice(i, end);
      i = end;
      continue;
    }
    if (quote === '"' && input.charAt(i) === "\\") i += 1;
    text += input.charAt(i);
    i += 1;
  }
  return { text, end: i + 1 };
}

function findClosingParenthesis(input: string, start: number): number {
  let depth = 0;
  for (let i = start; i < input.length; i += 1) {
    if (input.charAt(i) === "(") depth += 1;
    if (input.charAt(i) === ")") depth -= 1;
    if (depth === 0) return i + 1;
  }
  return input.length;
}
