// Runs the conformance suite against one IDE:
//
//   node test/conformance/run.mjs <exe> [<args as JSON>]
//
// <exe> is the IDE under test; <args>, an array holding {pipe} and {profile}, its command line, by
// default SPEC.md section 1's. TB_DOCS names the documentation repository's checkout, whose
// scripts/lib/tb-ide.mjs starts the IDE on a private desktop leased from tbbroker. The cases run one
// at a time; the exit code is node --test's.

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [exe, args] = process.argv.slice(2);
if (!exe) {
  console.error("usage: node test/conformance/run.mjs <exe> [<args as JSON>]");
  process.exit(2);
}
const spec = { exe: path.resolve(exe) };
if (args) spec.args = JSON.parse(args);
const files = readdirSync(here)
  .filter((n) => n.endsWith(".test.mjs"))
  .sort()
  .map((n) => path.join(here, n));
const r = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], {
  stdio: "inherit",
  env: { ...process.env, TBIA_IDE: JSON.stringify(spec) },
});
process.exit(r.status ?? 1);
