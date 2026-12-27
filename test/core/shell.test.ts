import { describe, expect, it } from "vitest";
import { parseShell } from "../../src/core/shell.ts";

describe("parseShell", () => {
  it.each([
    ["npm test", [["npm test", null]]],
    [
      "cd web && npm test",
      [
        ["cd web", "&&"],
        ["npm test", null],
      ],
    ],
    [
      "npm test || true",
      [
        ["npm test", "||"],
        ["true", null],
      ],
    ],
    [
      "npm test 2>&1 | tail -5",
      [
        ["npm test", "|"],
        ["tail -5", null],
      ],
    ],
    ["npm test > out.log 2>&1", [["npm test", null]]],
    ["npm test &> out.log", [["npm test", null]]],
    [
      "npm test\nnpm run lint",
      [
        ["npm test", ";"],
        ["npm run lint", null],
      ],
    ],
    ["npm \\\n test", [["npm test", null]]],
    ["npm test # all of them", [["npm test", null]]],
    ["echo 'a && b'", [["echo a && b", null]]],
    ['echo "say \\"hi\\""', [['echo say "hi"', null]]],
    ["echo $(npm test; ls)", [["echo $(npm test; ls)", null]]],
    ["cat <<EOF\nnpm test\nEOF", [["cat", null]]],
    [
      "sleep 5 & npm test",
      [
        ["sleep 5", "&"],
        ["npm test", null],
      ],
    ],
    [
      "cat > a.ts <<'EOF'\nnpm run build\nEOF\nnpm test",
      [
        ["cat", ";"],
        ["npm test", null],
      ],
    ],
    ["cat <<< hello", [["cat", null]]],
    [
      "(cd web && npm test)",
      [
        ["cd web", "&&"],
        ["npm test", null],
      ],
    ],
    ["npm test\n", [["npm test", null]]],
    [
      'git commit -m "$(cat <<EOF\nsay "hi"\nnpm test\nEOF\n)"',
      [['git commit -m $(cat <<EOF\nsay "hi"\nnpm test\nEOF\n)', null]],
    ],
    ["", []],
  ] as const)("%s", (input, expected) => {
    const actual = parseShell(input).map(({ words, next }) => [words.join(" "), next]);
    expect(actual).toEqual(expected);
  });

  it.each(["'open", '"open', "$(open", ">", "<<", "&&", "\\", ")(", "a >&"])(
    "finishes on broken input: %s",
    (input) => {
      expect(Array.isArray(parseShell(input))).toBe(true);
    },
  );
});
