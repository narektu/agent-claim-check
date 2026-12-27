import type { CheckRun, Finding, Verdict } from "../core/types.ts";

const PROBLEMS: readonly Verdict[] = ["CONTRADICTED", "STALE", "PARTIAL"];

export function isWorthShowing(finding: Finding): boolean {
  return isProblem(finding) || finding.verdict === "NO_EVIDENCE";
}

export function isProblem(finding: Finding): boolean {
  return PROBLEMS.includes(finding.verdict);
}

export function formatFindings(findings: readonly Finding[]): string {
  const lines = findings.map(
    ({ claim, verdict, evidence }) =>
      `- ${verdict}: "${shorten(claim.text)}"\n  ${explain(verdict, claim.kind, evidence)}`,
  );
  return ["agent-claim-check", ...lines].join("\n");
}

function explain(verdict: Verdict, kind: string, evidence: CheckRun | null): string {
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

function shorten(text: string): string {
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}
