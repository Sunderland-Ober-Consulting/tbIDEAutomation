// Runs the conformance suite against one IDE:
//
//   node test/conformance/run.mjs <exe> [<args as JSON>] [--project-file <file>]
//
// <exe> is the IDE under test; <args>, an array holding {pipe} and {profile}, its command line, by
// default SPEC.md section 1's. A case that opens a project on the command line puts it where <args>
// holds {project}, and before every argument when <args> holds none. The cases of sections 5.7 and 5.8 give the IDE the fixture project as
// a folder (fixture/ConformanceDemo); --project-file gives it that project packed into <file>
// instead (the conformance job packs one with tblaunch pack), for an IDE that opens only a packed
// project. TB_DOCS names the documentation repository's checkout, whose
// scripts/lib/tb-ide.mjs starts the IDE on a private desktop leased from tbbroker. The cases run one
// at a time; the exit code is node --test's.

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const words = process.argv.slice(2);
let projectFile = null;
const at = words.indexOf("--project-file");
if (at >= 0) {
  projectFile = words[at + 1];
  words.splice(at, 2);
}
const [exe, args] = words;
if (!exe || (at >= 0 && !projectFile)) {
  console.error("usage: node test/conformance/run.mjs <exe> [<args as JSON>] [--project-file <file>]");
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
  env: {
    ...process.env,
    TBIA_IDE: JSON.stringify(spec),
    ...(projectFile ? { TBIA_PROJECT_FILE: path.resolve(projectFile) } : {}),
  },
});
process.exit(r.status ?? 1);
