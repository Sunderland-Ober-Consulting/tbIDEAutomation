// Run the documentation's tbbuild and probe_build_twice both ways, over CDP in twinBASIC.exe and over
// the protocol in an IDE that serves it (port/over-protocol.mjs), and report where they differ.
//
//     node port/compare-tools.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>]
//          [--arch win32|win64] [--only <case>,...] [--out <file>]
//
// TB_DOCS names the documentation checkout. --exe and --args are as in compare.mjs. --ide is the
// twinBASIC.exe of the CDP side (default: the documentation's findIde); name the BETA whose
// compiler the protocol IDE runs, since another one's answers can differ.
//
// tbbuild runs with --json on each case below, packed from the conformance suite's fixtures and
// this library. Its two runs agree when the exit codes, standard error and the reports agree, but for:
//
//   * idePid, the project's path and llvmCache, which belong to the run;
//   * the slot's number in the paths of the work folder;
//   * the times in the build log;
//   * the lines of a [RunAfterBuild] procedure: the log over CDP goes on past "[BUILD] Executing" to
//     the procedure's first output, and the protocol's holds the build's own lines alone. Both logs
//     are compared as far as the Executing line, plus an LLVM refusal after it, once: the compiler
//     can print it twice, and the protocol's log ends at the first.
//
// probe_build_twice compares two builds whose bytes differ by chance (heap addresses, compressed
// lengths, and the bytes after a block that they move), so its runs agree when the exit codes, the
// BETA, the sizes of the two exes, the sections' line and the verdict agree, the verdict's counts
// written as "#".
//
// The exit code is 0 when every case agrees, 1 when one differs, 2 for a usage error.

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const docs = process.env.TB_DOCS;
const lib = async (name) => import(pathToFileURL(path.join(docs, "scripts", "lib", name)).href);
const { LLVM_REFUSAL } = await lib("tb-ide.mjs");
const { findIde } = await lib("tb-install.mjs");
const { packTree } = await lib("tb-project.mjs");

const { values } = parseArgs({
  options: {
    exe: { type: "string" },
    args: { type: "string" },
    ide: { type: "string" },
    arch: { type: "string", default: "win32" },
    only: { type: "string" },
    out: { type: "string" },
  },
});
if (!values.exe) {
  console.error("usage: node port/compare-tools.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>] [--arch win32|win64] [--only ...]");
  process.exit(2);
}
const IDE = findIde(values.ide || undefined);
const arch = values.arch;

// ------------------------------------------------------------------ the cases
const fixture = (name) => path.join(root, "test", "conformance", "fixture", name);
const inFile = (rel, edit) => (dir) => {
  const f = path.join(dir, rel);
  const text = readFileSync(f, "utf8");
  const now = edit(text);
  if (now === text) throw new Error(`the edit of ${rel} changed nothing`);
  writeFileSync(f, now);
};
const CASES = [
  { name: "compile", src: fixture("BuildDemo"), flags: [] },
  { name: "build", src: fixture("BuildDemo"), flags: ["--build"] },
  { name: "llvm", src: fixture("BuildDemo"), flags: ["--llvm"] },
  {
    name: "error",
    src: fixture("BuildDemo"),
    edit: inFile("Sources/Main.twin", (t) => t.replace('Debug.Print "Hello"', "Call ZzNoSuchProcedure")),
    flags: ["--build"],
  },
  { name: "dll", src: fixture("BuildDemo"), edit: inFile("Settings", (t) => t.replace('"Standard EXE"', '"Standard DLL"')), flags: ["--build"] },
  { name: "package", src: path.join(root, "src", "tbIDEAutomation"), flags: ["--build"] },
  { name: "prints", src: fixture("AfterBuildPrints"), flags: ["--build"] },
  { name: "silent", src: fixture("AfterBuildSilent"), flags: ["--build"] },
  { name: "stops", src: fixture("AfterBuildStops"), flags: ["--build"] },
  { name: "refused", src: fixture("AfterBuildRefused"), flags: ["--build"] },
];
const only = values.only ? values.only.split(",") : null;
const unknown = (only ?? []).filter((n) => n !== "twice" && !CASES.some((c) => c.name === n));
if (unknown.length) {
  console.error(`no such case: ${unknown.join(", ")}`);
  process.exit(2);
}
const picked = (name) => !only || only.includes(name);

// ------------------------------------------------------------------ running a tool
function run(tool, args, protocol) {
  const hook = protocol ? ["--import", pathToFileURL(path.join(here, "over-protocol.mjs")).href] : [];
  const env = { ...process.env, ...(protocol ? { PORT_EXE: values.exe, ...(values.args ? { PORT_ARGS: values.args } : {}) } : {}) };
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [...hook, path.join(docs, "scripts", tool), ...args], { env, cwd: docs, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code, stdout, stderr: stderr.trim(), ms: Date.now() - t0 }));
  });
}

// ------------------------------------------------------------------ comparing
const plain = (s) => s.replace(/(tbbuild[\\/]+)\d+/gi, "$1<slot>").replace(/\b\d+(?:\.\d+)?\s?(ms|s|secs?|seconds)\b/g, "# $1");
function ownLog(log) {
  const at = log.findIndex((l) => /^\[BUILD\] Executing '/.test(l));
  const own = at < 0 ? log : [...log.slice(0, at + 1), ...log.slice(at + 1).filter((l) => LLVM_REFUSAL.test(l))];
  return own.filter((l, i) => l !== "" && !(LLVM_REFUSAL.test(l) && l === own[i - 1])).map(plain);
}
// A report of tbbuild --json, or the text when it is none (an error before the report).
function reportOf(r) {
  let j;
  try {
    j = JSON.parse(r.stdout);
  } catch {
    return { text: r.stdout };
  }
  const { idePid, project, llvmCache, buildLog, built, diagnostics, ...rest } = j;
  return { ...rest, built: built && plain(built), diagnostics: diagnostics.map(plain), buildLog: ownLog(buildLog) };
}
const differences = (a, b) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .map((k) => `${k}: CDP ${JSON.stringify(a[k])}, protocol ${JSON.stringify(b[k])}`);
const steady = (s) =>
  s.split(/\r?\n/).flatMap((l) =>
    /^BETA /.test(l) ? [l.replace(/ on \S+$/, "")]
    : /^(?:build \d|sizes): /.test(l) ? [l]
    : /^the decompressed startup blocks /.test(l) ? [l.replace(/\b\d+ (bytes?|ranges?)/g, "# $1")]
    : [],
  );

const report = { started: new Date().toISOString(), arch, cdpIde: IDE, protocolIde: values.exe, cases: [] };
let differ = 0;
function note(name, cdp, protocol, diffs) {
  if (diffs.length) differ++;
  console.error(`${name}: CDP ${cdp.code} in ${(cdp.ms / 1000).toFixed(1)} s, protocol ${protocol.code} in ${(protocol.ms / 1000).toFixed(1)} s: ${diffs.length ? "DIFFERENT" : "the same"}`);
  for (const d of diffs) console.error(`  ${d}`);
  report.cases.push({ name, cdp, protocol, diffs });
}

const work = mkdtempSync(path.join(tmpdir(), "tbia-port-tools-"));
try {
  for (const c of CASES.filter((x) => picked(x.name))) {
    const dir = path.join(work, c.name);
    cpSync(c.src, dir, { recursive: true });
    c.edit?.(dir);
    const project = path.join(work, `${c.name}.twinproj`);
    packTree(project, dir);
    const args = [project, "--json", "--arch", arch, "--ide", IDE, ...c.flags];
    const cdp = await run("tbbuild.mjs", args, false);
    const pro = await run("tbbuild.mjs", args, true);
    note(
      c.name,
      cdp,
      pro,
      differences({ exit: cdp.code, stderr: plain(cdp.stderr), ...reportOf(cdp) }, { exit: pro.code, stderr: plain(pro.stderr), ...reportOf(pro) }),
    );
  }
  if (picked("twice")) {
    const args = ["--arch", arch, "--ide", IDE];
    const cdp = await run("probe_build_twice.mjs", args, false);
    const pro = await run("probe_build_twice.mjs", args, true);
    const a = steady(cdp.stdout);
    const b = steady(pro.stdout);
    note("twice", cdp, pro, differences({ exit: cdp.code, stderr: cdp.stderr, lines: a }, { exit: pro.code, stderr: pro.stderr, lines: b }));
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
report.ended = new Date().toISOString();
const out = values.out ?? path.join(process.cwd(), "out", "port", `compare-tools-${arch}.json`);
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
console.error(`${report.cases.length - differ} of ${report.cases.length} case(s) the same; the report is ${out}`);
process.exit(differ ? 1 : 0);
