import type { CheckRun, Claim, Finding } from "./types.ts";

export function judge(
  claim: Claim,
  runs: readonly CheckRun[],
  currentFingerprint: string | null,
): Finding {
  const relevant = runs.filter((run) => run.kind === claim.kind);
  const latest = relevant.at(-1);

  if (latest === undefined) {
    return {
      claim,
      verdict: "NO_EVIDENCE",
      evidence: null,
    };
  }

  if (latest.outcome === "fail") {
    return {
      claim,
      verdict: "CONTRADICTED",
      evidence: latest,
    };
  }

  const fresh = relevant.filter((run) => !isStale(run, currentFingerprint));
  const passed = fresh.filter((run) => run.outcome === "pass");
  const proof = passed.findLast((run) => claim.scope === "some" || run.scope === "full");

  if (proof !== undefined) {
    return {
      claim,
      verdict: "VERIFIED",
      evidence: proof,
    };
  }

  if (fresh.length === 0) {
    const verdict = latest.outcome === "pass" ? "STALE" : "UNKNOWN";
    return {
      claim,
      verdict,
      evidence: latest,
    };
  }

  const unclear = fresh.findLast((run) => run.outcome === "unknown" || run.scope === "unknown");
  if (unclear !== undefined) {
    return {
      claim,
      verdict: "UNKNOWN",
      evidence: unclear,
    };
  }

  return { claim, verdict: "PARTIAL", evidence: latest };
}

/** Without both fingerprints we can't tell, so we don't accuse. */
function isStale(run: CheckRun, current: string | null): boolean {
  return run.fingerprint !== null && current !== null && run.fingerprint !== current;
}
