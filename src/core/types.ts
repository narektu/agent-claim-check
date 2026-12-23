export const KINDS = ["test", "build", "lint", "typecheck"] as const;
export type Kind = (typeof KINDS)[number];

export type Scope = "full" | "partial" | "unknown";
export type Outcome = "pass" | "fail" | "unknown";

export interface CheckRun {
  readonly kind: Kind;
  readonly scope: Scope;
  readonly outcome: Outcome;
  /** The command, without environment variables, because those can hold secrets. */
  readonly command: string;
  /** Identifies the code as it was right after the run. Null when it can't be computed. */
  readonly fingerprint: string | null;
}

export interface Claim {
  readonly kind: Kind;
  readonly scope: "full" | "some";
  readonly text: string;
}

export type Verdict = "VERIFIED" | "PARTIAL" | "STALE" | "CONTRADICTED" | "NO_EVIDENCE" | "UNKNOWN";

export interface Finding {
  readonly claim: Claim;
  readonly verdict: Verdict;
  readonly evidence: CheckRun | null;
}
