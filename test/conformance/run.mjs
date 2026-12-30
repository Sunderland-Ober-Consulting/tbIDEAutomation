// Runs the conformance suite against one IDE:
//
//   node test/conformance/run.mjs <exe> [<args as JSON>] [--project-file <file>] [--picker-file <file>] [--addins <dir>] [--files <names>]
//
// <exe> is the IDE under test; <args>, an array holding {pipe} and {profile}, its command line, by
// default SPEC.md section 1's. A case that opens a project on the command line puts it where <args>
// holds {project}, and before every argument when <args> holds none. The cases of sections 5.7 and 5.8 give the IDE the fixture project as
// a folder (fixture/ConformanceDemo); --project-file gives it that project packed into <file>
// instead (the conformance job packs one with tblaunch pack), and every other fixture as the file
// of its name beside it (DesignerDemo, AfterBuildPrints) with the same extension, for an IDE that opens only a packed
// project. --picker-file names ConformanceDemo packed into a file, which modal.test.mjs answers the
// openProject picker with, for an IDE whose File > Open takes files alone; without it the case answers
// with what the IDE was given. --addins names a folder whose win32\ and win64\ subfolders hold the suite's add-in
// (addin/ConformanceAddin, which the conformance job builds), given to the IDE that addin.test.mjs
// starts as --addins <dir> (SPEC.md section 1); without it that file's case skips. --files runs only the files named, comma-separated, each a file's name without
// ".test.mjs" (preferences, lifecycle); an empty list runs them all, as leaving it out does
// (tools/affected.mjs gives it). TB_DOCS names the documentation repository's checkout, whose
// scripts/lib/tb-ide.mjs starts the IDE on a private desktop leased from tbbroker. The cases run one
// at a time; the exit code is node --test's.

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const words = process.argv.slice(2);
const usage = "usage: node test/conformance/run.mjs <exe> [<args as JSON>] [--project-file <file>] [--picker-file <file>] [--addins <dir>] [--files <names>]";
// the value of an option, taken out of the words; undefined when it is not given
function option(name) {
  const at = words.indexOf(name);
  if (at < 0) return undefined;
  if (at + 1 >= words.length) {
    console.error(usage);
    process.exit(2);
  }
  const value = words[at + 1];
  words.splice(at, 2);
  return value;
}
const projectFile = option("--project-file");
const pickerFile = option("--picker-file");
const addins = option("--addins");
const only = (option("--files") ?? "").split(",").map((n) => n.trim()).filter(Boolean);
const [exe, args] = words;
if (!exe || projectFile === "" || pickerFile === "" || addins === "") {
  console.error(usage);
  process.exit(2);
}
const spec = { exe: path.resolve(exe) };
if (args) spec.args = JSON.parse(args);
const all = readdirSync(here)
  .filter((n) => n.endsWith(".test.mjs"))
  .sort();
const unknown = only.filter((n) => !all.includes(`${n}.test.mjs`));
if (unknown.length) {
  console.error(`run.mjs: no test file ${unknown.join(", ")}; the files are ${all.map((n) => n.replace(".test.mjs", "")).join(", ")}`);
  process.exit(2);
}
const files = all.filter((n) => !only.length || only.includes(n.replace(".test.mjs", ""))).map((n) => path.join(here, n));
if (only.length) console.log(`run.mjs: only ${only.join(", ")}`);
const r = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], {
  stdio: "inherit",
  env: {
    ...process.env,
    TBIA_IDE: JSON.stringify(spec),
    ...(projectFile ? { TBIA_PROJECT_FILE: path.resolve(projectFile) } : {}),
    ...(pickerFile ? { TBIA_PICKER_FILE: path.resolve(pickerFile) } : {}),
    ...(addins ? { TBIA_ADDINS: path.resolve(addins) } : {}),
  },
});
process.exit(r.status ?? 1);
