import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  findProjectRoot,
  fingerprintWorkspace,
  readPackageScripts,
} from "../../src/infra/workspace.ts";

let root: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd: root,
    encoding: "utf8",
  });
const write = (name: string, content: string) => writeFileSync(join(root, name), content);

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "workspace-test-")));
  git("init", "--quiet");
  write("a.ts", "export const a = 1;\n");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("fingerprintWorkspace", () => {
  it("stays the same when nothing changes", () => {
    expect(fingerprintWorkspace(root)).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprintWorkspace(root)).toBe(fingerprintWorkspace(root));
  });

  it("stays the same after a commit", () => {
    const before = fingerprintWorkspace(root);
    git("add", ".");
    git("commit", "--quiet", "-m", "first");
    expect(fingerprintWorkspace(root)).toBe(before);
  });

  it.each([
    ["an edit", () => write("a.ts", "export const a = 2;\n")],
    ["a new file", () => write("b.ts", "")],
    ["a deleted file", () => rmSync(join(root, "a.ts"))],
    ["a changed requirements.txt", () => write("requirements.txt", "flask==3.0\n")],
  ])("changes after %s", (_name, change) => {
    const before = fingerprintWorkspace(root);
    change();
    expect(fingerprintWorkspace(root)).not.toBe(before);
  });

  it("ignores documentation and files that Git ignores", () => {
    write(".gitignore", "coverage/\n");
    const before = fingerprintWorkspace(root);
    write("README.md", "# Hello\n");
    write("LICENSE.txt", "MIT\n");
    mkdirSync(join(root, "coverage"));
    write("coverage/report.json", "{}");
    expect(fingerprintWorkspace(root)).toBe(before);
  });

  it("doesn't change the user's index or repository", () => {
    write("b.ts", "");
    const before = [git("status", "--porcelain"), git("count-objects")];
    fingerprintWorkspace(root);
    expect([git("status", "--porcelain"), git("count-objects")]).toEqual(before);
  });

  it("returns null outside a repository", () => {
    rmSync(join(root, ".git"), { recursive: true });
    expect(fingerprintWorkspace(root)).toBeNull();
  });
});

it("finds the project root from a subfolder", () => {
  mkdirSync(join(root, "src"));
  expect(findProjectRoot(join(root, "src"))).toBe(root);
});

describe("readPackageScripts", () => {
  it.each([
    ["scripts", '{"scripts":{"test":"vitest run","bad":1}}', { test: "vitest run" }],
    ["no scripts", "{}", {}],
    ["broken JSON", "{", null],
  ])("handles %s", (_name, content, expected) => {
    write("package.json", content);
    expect(readPackageScripts(root)).toEqual(expected);
  });

  it("returns null without a package.json", () => {
    expect(readPackageScripts(root)).toBeNull();
  });
});
