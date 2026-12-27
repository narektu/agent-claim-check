import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const GIT_TIMEOUT_MS = 5_000;
const MAX_GIT_OUTPUT_BYTES = 256 * 1024 * 1024;
const DOCUMENTATION =
  /(?:\.(?:md|mdx|rst)|[\t/](?:readme|licen[cs]e|changelog|authors|notes|todo)\.txt)$/i;

export function findProjectRoot(directory: string): string | null {
  try {
    return realpathSync(runGit(directory, ["rev-parse", "--show-toplevel"]).trim());
  } catch {
    return null;
  }
}

export function isSameDirectory(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
}

export function readPackageScripts(directory: string): Record<string, string> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(resolve(directory, "package.json"), "utf8"));
    const scripts = (parsed as { scripts?: unknown } | null)?.scripts;
    if (typeof scripts !== "object" || scripts === null) return {};
    return Object.fromEntries(
      Object.entries(scripts).filter((entry): entry is [string, string] => {
        return typeof entry[1] === "string";
      }),
    );
  } catch {
    return null;
  }
}

export function fingerprintWorkspace(projectRoot: string): string | null {
  const scratch = mkdtempSync(join(tmpdir(), "agent-claim-check-"));
  try {
    const [indexPath = "", objectsPath = ""] = runGit(projectRoot, [
      "rev-parse",
      "--git-path",
      "index",
      "--git-path",
      "objects",
    ])
      .trim()
      .split("\n")
      .map((path) => resolve(projectRoot, path));

    const temporaryIndex = join(scratch, "index");
    if (existsSync(indexPath)) copyFileSync(indexPath, temporaryIndex);

    const env = {
      GIT_INDEX_FILE: temporaryIndex,
      GIT_OBJECT_DIRECTORY: scratch,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objectsPath,
    };
    runGit(projectRoot, ["add", "--all"], env);
    const files = runGit(projectRoot, ["ls-files", "--stage", "-z"], env).split("\0");
    const code = files.filter((entry) => !DOCUMENTATION.test(entry));
    return createHash("sha256").update(code.join("\0")).digest("hex");
  } catch {
    return null;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function runGit(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv = {}): string {
  return execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: GIT_TIMEOUT_MS,
  });
}
