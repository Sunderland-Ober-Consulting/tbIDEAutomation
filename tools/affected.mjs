// Says which jobs, units, unit cases and suite files a change needs, and runs them with --run:
//
//   node tools/affected.mjs [--since <rev> | --since-tag | --paths <paths>] [--all] [--run] [--docs <checkout>]
//
// The change is the working tree and the untracked files against HEAD, or against <rev> with
// --since (origin/main: everything not pushed), or against the last tag with --since-tag (what
// runs before a tag, WIP.md "Versions and tags"), or the paths given, comma-separated, from the
// repository's root, to see what a change would pick. --all picks every job whole. Without --run it
// prints the Drover commands, run from ext/PicoLanes/python; with --run it runs them one after
// another, and exits with the first non-zero code. --docs, or TB_DOCS, names the documentation
// repository's checkout, the jobs' docs parameter.
//
// Each changed path picks what can see it (the table below); a path the table does not know picks
// everything, so a new kind of file is never left untested. In short:
//
//   a library source of one domain   the package and clash builds, names, the unit cases and the
//                                    suite files that use the domain's names, on both arches
//   any other library source         the unit and conformance jobs whole, and the replay job too
//                                    for the compiler link (IaCompiler, IaCodec)
//   a stand-in source of one domain  the suite files that use its names, on both arches
//   a suite file                     that file, on win64; the suite's lib, the files using it
//   a unit fixture                   its cases, on both arches; the fakes, every case and the pipe
//   SPEC.md                          the suite's framing file, which reads section 10
//   the release's files              the release-check job (tools/repack.py, its job, the workflow)
//   the port (port/, its job)        the port job; also the stand-in and the suite's client, which
//                                    it runs on
//   other prose                      nothing
//
// A domain's names are found in the files themselves: a unit fixture or suite file uses a domain
// when it holds a name of it in quotes ("editor.open"). That picks a file too many now and then
// (an option named "editor.fontSize"), never on purpose one too few; but a file can depend on a
// domain without naming it, so a run narrowed this way is for working, not a substitute for the
// whole jobs.
//
// --since-tag also runs the release-check job, whatever changed: it goes before every tag (WIP.md,
// "Releasing").

import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const words = process.argv.slice(2);
const usage = "usage: node tools/affected.mjs [--since <rev> | --since-tag | --paths <paths>] [--all] [--run] [--docs <checkout>]";
function option(name) {
  const at = words.indexOf(name);
  if (at < 0) return undefined;
  const value = words[at + 1];
  if (value === undefined || value.startsWith("--")) {
    console.error(usage);
    process.exit(2);
  }
  words.splice(at, 2);
  return value;
}
function flag(name) {
  const at = words.indexOf(name);
  if (at >= 0) words.splice(at, 1);
  return at >= 0;
}
let since = option("--since");
const given = option("--paths");
const sinceTag = flag("--since-tag");
const docs = option("--docs") ?? process.env.TB_DOCS;
const all = flag("--all");
const execute = flag("--run");
if (words.length || [since, given, sinceTag || undefined].filter((x) => x !== undefined).length > 1) {
  console.error(usage);
  process.exit(2);
}
if (sinceTag) since = execFileSync("git", ["describe", "--tags", "--abbrev=0"], { cwd: root, encoding: "utf8" }).trim();

// The domains of the library's sources and the stand-in's, by the prefixes of their names.
const LIBRARY_DOMAINS = {
  IaPreferences: ["options.", "keymap.", "theme."],
  IaDesigner: ["designer."],
  IaTest: ["test."],
  IaWeb: ["web."],
  IaCapture: ["capture."],
  IaPng: ["capture."],
  IaBuild: ["build.", "run."],
  IaConsole: ["console."],
  IaDebugger: ["debugger."],
  IaEditor: ["editor.", "language."],
  IaProject: ["project.", "explorer."],
  IaProblems: ["problems.", "compiler."],
  IaRegistry: ["registry."],
  IaElement: ["element."],
  IaInput: ["input."],
  IaMenu: ["menu.", "command."],
  IaDialog: ["dialog.", "notification."],
  IaLayout: ["layout.", "toolWindow."],
};
// The compiler link's sources, which the replay job holds against real traffic.
const COMPILER_LINK = ["IaCompiler", "IaCodec"];
// The stand-in's compiler and its project are under every file that opens the project, whatever
// names it uses: PROJECT picks those files.
const PROJECT = "project";
const STANDIN_DOMAINS = {
  Preferences: ["options.", "keymap.", "theme."],
  Designer: ["designer."],
  Hooks: ["test."],
  Web: ["web."],
  Capture: ["capture."],
  Build: ["build.", "run.", "console."],
  Debugger: ["debugger.", "command.", "console."],
  Screen: ["element.", "input.", "menu.", "dialog."],
  Compiler: PROJECT,
  Work: PROJECT,
};

const ALL = "all";
const pick = {
  unit: new Set(), // units of the unit job, or ALL
  cases: new Set(), // unit cases; with unit-* picked and no case, every case
  allCases: false,
  suite: new Set(), // suite files; with an arch picked and no file, every file
  allSuite: false,
  arches: new Set(), // "32", "64"
  replay: false,
  release: false,
  port: false,
  why: [],
};

// Every job whole; the replay job, which runs a real IDE, only when `replay`.
function everything(why, replay = true) {
  pick.unit.add(ALL);
  pick.allCases = true;
  pick.allSuite = true;
  pick.arches.add("32").add("64");
  if (replay) pick.replay = true;
  pick.release = true;
  pick.port = true;
  pick.why.push(why);
}

const suiteDir = path.join(root, "test", "conformance");
const suiteFiles = readdirSync(suiteDir).filter((n) => n.endsWith(".test.mjs"));
const fixtureDir = path.join(root, "test", "unit", "Sources");
const fixtures = readdirSync(fixtureDir).filter((n) => n.endsWith("Tests.twin"));

const text = (p) => readFileSync(p, "utf8");
const quotedPrefix = (t, prefixes) => prefixes.some((pre) => new RegExp(`["'\`]${pre.replace(".", "\\.")}[A-Za-z*]`).test(t));

// The suite files that hold one of the names.
function suiteUsing(prefixes) {
  return suiteFiles.filter((n) => quotedPrefix(text(path.join(suiteDir, n)), prefixes)).map((n) => n.replace(".test.mjs", ""));
}

// The suite files that open the fixture project.
function projectUsers() {
  return suiteFiles.filter((n) => text(path.join(suiteDir, n)).includes("lib/project.mjs")).map((n) => n.replace(".test.mjs", ""));
}

// The [TestCase] Subs of a unit fixture, as Fixture.Sub.
function casesOf(file) {
  const fixture = path.basename(file, ".twin");
  const out = [];
  const lines = text(path.join(fixtureDir, file)).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== "[TestCase]") continue;
    const m = /Sub\s+(\w+)/.exec(lines[i + 1] ?? "");
    if (m) out.push(`${fixture}.${m[1]}`);
  }
  return out;
}

// The unit fixtures whose requests hold one of the names, and the fixture named after the source.
function fixturesUsing(prefixes, source) {
  const own = `${source.replace(/^Ia/, "")}Tests.twin`;
  return fixtures.filter((n) => n === own || quotedPrefix(text(path.join(fixtureDir, n)).replaceAll('""', '"'), prefixes));
}

function suite(files, arches, why) {
  if (files === ALL) pick.allSuite = true;
  else for (const f of files) pick.suite.add(f);
  for (const a of arches) pick.arches.add(a);
  pick.why.push(why);
}

function unitCases(fixtureFiles, why) {
  pick.unit.add("unit-*");
  for (const f of fixtureFiles) for (const c of casesOf(f)) pick.cases.add(c);
  pick.why.push(why);
}

// What one changed path picks.
function place(p) {
  const base = path.posix.basename(p);
  let m;
  // The port runs on the suite's client and the stand-in, so a change of either runs it too.
  if (p === "test/conformance/lib/client.mjs" || p.startsWith("test/standin/")) pick.port = true;
  if (p.startsWith("port/") || p === "jobs/port.job.json")
    return void ((pick.port = true), pick.why.push(`${p}: the port job`));
  if (p === "jobs/port-tblaunch.job.json" || p === "jobs/port-tools.job.json" || p === "jobs/port-repro.job.json" || p === "jobs/port-examples.job.json" || p === "jobs/port-lanes.job.json") return void pick.why.push(`${p}: nothing (it runs against an installed tblaunch, by hand)`);
  if (p === "ext/tbLauncher" || p === "ext/PicoLanes" || p === ".gitmodules") return everything(`${p}: the tools every job runs`);
  if ((m = /^src\/tbIDEAutomation\/Sources\/(\w+)\.twin$/.exec(p))) {
    const source = m[1];
    const prefixes = LIBRARY_DOMAINS[source];
    if (COMPILER_LINK.includes(source)) return everything(`${p}: the compiler link, which the replay job holds too`);
    if (!prefixes) return everything(`${p}: a library source every domain uses`, false);
    for (const u of ["package-*", "clash-*", "names"]) pick.unit.add(u);
    const f = fixturesUsing(prefixes, source);
    unitCases(f, `${p}: the domain ${prefixes.join(" ")}; unit ${f.map((n) => n.replace(".twin", "")).join(", ") || "none"}`);
    if (!f.length) pick.unit.delete("unit-*");
    const s = suiteUsing(prefixes);
    suite(s, ["32", "64"], `${p}: suite ${s.join(", ") || "none"}`);
    return;
  }
  if (p === "src/tbIDEAutomation/Settings") {
    pick.unit.add("package-*");
    pick.why.push(`${p}: the package's build`);
    return;
  }
  if ((m = /^test\/standin\/Sources\/(\w+)\.twin$/.exec(p)) && STANDIN_DOMAINS[m[1]]) {
    const d = STANDIN_DOMAINS[m[1]];
    if (d === PROJECT) return suite(projectUsers(), ["32", "64"], `${p}: under the project; suite ${projectUsers().join(", ")}`);
    const s = suiteUsing(d);
    return suite(s, ["32", "64"], `${p}: the stand-in's ${d.join(" ")}; suite ${s.join(", ")}`);
  }
  if (p.startsWith("test/standin/")) return suite(ALL, ["32", "64"], `${p}: the whole stand-in`);
  if ((m = /^test\/conformance\/(\w+)\.test\.mjs$/.exec(p))) return suite([m[1]], ["64"], `${p}: itself`);
  if (p === "test/conformance/run.mjs" || p === "test/conformance/lib/ide.mjs" || p === "test/conformance/lib/client.mjs")
    return suite(ALL, ["32", "64"], `${p}: every suite file, both command lines`);
  if ((m = /^test\/conformance\/lib\/(\w+)\.mjs$/.exec(p))) {
    const users = suiteFiles.filter((n) => text(path.join(suiteDir, n)).includes(`lib/${m[1]}.mjs`)).map((n) => n.replace(".test.mjs", ""));
    return suite(users, ["64"], `${p}: suite ${users.join(", ")}`);
  }
  if (p.startsWith("test/conformance/addin/")) return suite(["addin"], ["32", "64"], `${p}: the suite's add-in, built for both arches`);
  if (p.startsWith("test/conformance/fixture/"))
    return suite(projectUsers(), ["64"], `${p}: the files that open the project, ${projectUsers().join(", ")}`);
  if ((m = /^test\/unit\/Sources\/(\w+Tests)\.twin$/.exec(p))) {
    if (fixtures.includes(base)) return unitCases([base], `${p}: its cases`);
    return; // a fixture deleted: the rest is unchanged
  }
  if (p.startsWith("test/unit/")) {
    pick.unit.add("unit-*").add("pipe-*");
    pick.allCases = true;
    return void pick.why.push(`${p}: every unit case, and the pipe's tests, which hold the fakes`);
  }
  if (p.startsWith("test/pipe/")) return void (pick.unit.add("pipe-*"), pick.why.push(`${p}: the pipe's tests`));
  if (p.startsWith("test/clash/")) return void (pick.unit.add("clash-*"), pick.why.push(`${p}: the clash build`));
  if (p === "tools/check-names.mjs") return void (pick.unit.add("names"), pick.why.push(`${p}: names`));
  if (p === "tools/run-tests.mjs") {
    pick.unit.add("unit-*");
    pick.allCases = true;
    return void pick.why.push(`${p}: every unit case`);
  }
  if (p === "tools/affected.mjs") return void pick.why.push(`${p}: nothing (this tool)`);
  if (p === "test/replay/Replayer/tBLaunch.json")
    return void (pick.unit.add("replayer-*"), pick.why.push(`${p}: the Replayer's build, in the unit job`));
  if (p.startsWith("test/replay/") || p === "tools/wire-replay.mjs" || p === "tools/check-replay.mjs" || p === "jobs/replay.job.json")
    return void ((pick.replay = true), pick.why.push(`${p}: the replay job`));
  if (p === "jobs/unit.job.json") return void (pick.unit.add(ALL), (pick.allCases = true), pick.why.push(`${p}: the unit job whole`));
  if (p === "jobs/conformance.job.json") return suite(ALL, ["32", "64"], `${p}: the conformance job whole`);
  if (p === "tools/repack.py" || p === "jobs/release-check.job.json" || p === ".github/workflows/release.yml")
    return void ((pick.release = true), pick.why.push(`${p}: the release-check job`));
  if (p === "jobs/tblaunch.job.json") return void pick.why.push(`${p}: nothing (it runs against an installed tblaunch, by hand)`);
  if (p === "spec/SPEC.md") return suite(["framing"], ["64"], `${p}: framing, which reads section 10's tokens`);
  if (/\.md$/.test(p) || p === ".gitignore" || p === ".gitattributes") return void pick.why.push(`${p}: nothing (prose)`);
  everything(`${p}: not in the table, so everything`);
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\n").map((l) => l.trim()).filter(Boolean);
let changed = [];
if (all) everything("--all");
else {
  changed = given
    ? given.split(",").map((p) => p.trim().replaceAll("\\", "/")).filter(Boolean)
    : [...new Set([...git("diff", "--name-only", since ?? "HEAD"), ...git("ls-files", "--others", "--exclude-standard")])].sort();
  for (const p of changed) place(p);
  if (sinceTag && !pick.release) (pick.release = true), pick.why.push("--since-tag: the release-check job, which goes before a tag");
}

// The commands.
const MAX_CASES = 150; // past this many cases, every case: the command line stays short
const jobs = [];
const docsArg = `docs=${docs ?? "<documentation checkout>"}`;
if (pick.unit.size) {
  const args = ["../../../jobs/unit.job.json", "--param", docsArg];
  const whole = pick.unit.has(ALL);
  if (!whole) for (const u of [...pick.unit].sort()) args.push("--only", u);
  if (!pick.allCases && pick.cases.size && pick.cases.size <= MAX_CASES && (whole || pick.unit.has("unit-*")))
    args.push("--param", `cases=${[...pick.cases].sort().join(",")}`);
  jobs.push({ name: "unit", args });
}
if (pick.arches.size && (pick.allSuite || pick.suite.size)) {
  const args = ["../../../jobs/conformance.job.json", "--param", docsArg];
  if (pick.arches.size < 2) for (const a of pick.arches) args.push("--only", `conformance-${a}`);
  if (!pick.allSuite) args.push("--param", `suite=${[...pick.suite].sort().join(",")}`);
  jobs.push({ name: "conformance", args });
}
if (pick.replay) jobs.push({ name: "replay", args: ["../../../jobs/replay.job.json", "--param", docsArg] });
if (pick.port) jobs.push({ name: "port", args: ["../../../jobs/port.job.json", "--param", docsArg] });
if (pick.release) jobs.push({ name: "release-check", args: ["../../../jobs/release-check.job.json", "--param", docsArg] });

console.log(all ? "change: --all" : given ? `change: ${changed.length} path(s) given` : `change against ${since ?? "HEAD"}: ${changed.length} path(s)`);
for (const w of pick.why) console.log(`  ${w}`);
if (!jobs.length) {
  console.log("nothing to run");
  process.exit(0);
}
const quote = (a) => (/[\s"]/.test(a) ? `"${a.replaceAll('"', '\\"')}"` : a);
console.log("from ext/PicoLanes/python:");
for (const j of jobs) console.log(`  python -m drover run ${j.args.map(quote).join(" ")}`);
if (!execute) process.exit(0);
if (!docs) {
  console.error("affected: --run needs --docs or TB_DOCS");
  process.exit(2);
}
for (const j of jobs) {
  console.log(`affected: running ${j.name}`);
  // no input for Drover: it is shared with no other program (PicoLanes spec/job-file.md section 10)
  const r = spawnSync("python", ["-m", "drover", "run", ...j.args], { cwd: path.join(root, "ext", "PicoLanes", "python"), stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) process.exit(r.status ?? 2);
}
