import { copyFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { build } from "esbuild";

const OUTPUT = "dist/cli.mjs";
const PLUGIN_COPIES = ["plugins/claude-code/dist/cli.mjs", "plugins/codex/dist/cli.mjs"];

await build({
  entryPoints: ["src/cli.ts"],
  outfile: OUTPUT,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  banner: { js: "#!/usr/bin/env node" },
});

for (const copy of PLUGIN_COPIES) {
  mkdirSync(dirname(copy), { recursive: true });
  copyFileSync(OUTPUT, copy);
}
