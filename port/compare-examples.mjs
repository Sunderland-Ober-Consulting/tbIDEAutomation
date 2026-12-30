// Run the documentation's check_examples both ways, over CDP in twinBASIC.exe and over the protocol in
// an IDE that serves it (port/over-protocol.mjs), and report where they differ.
//
//     node port/compare-examples.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>]
//          [--only <regex>] [--jobs <n>] [--build] [--llvm] [--propose] [--fresh] [--out <file>]
//
// --exe, --args and --ide are as in compare-tools.mjs; the others are check_examples' own. It runs
// with --json, one side after the other. The two agree when the exit codes, the samples that passed
// and those not run, and the findings agree, in any order, the times and the run folder's name aside:
// lanes take batches as they come free. "starting a new IDE" lines are counted for each side and
// reported, and are no difference.
//
// The exit code is 0 when the two agree, 1 when they differ, 2 for a usage error or a side that gave
// no report.

import { mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = process.env.TB_DOCS;
const { findIde } = await import(pathToFileURL(path.join(docs, "scripts", "lib", "tb-install.mjs")).href);

const { values } = parseArgs({
  options: {
    exe: { type: "string" },
    args: { type: "string" },
    ide: { type: "string" },
    only: { type: "string" },
    jobs: { type: "string", default: "2" },
    build: { type: "boolean" },
    llvm: { type: "boolean" },
    propose: { type: "boolean" },
    fresh: { type: "boolean" },
    out: { type: "string" },
  },
});
if (!values.exe) {
  console.error("usage: node port/compare-examples.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>] [--only <regex>] [--jobs <n>] [--build] [--llvm] [--propose] [--fresh]");
  process.exit(2);
}
const IDE = findIde(values.ide || undefined);
// Both sides run this install's compiler: tblaunch picks its own by TB_IDE, else the newest BETA.
process.env.TB_IDE = IDE;

function run(protocol) {
  const hook = protocol ? ["--import", pathToFileURL(path.join(here, "over-protocol.mjs")).href] : [];
  const env = { ...process.env, ...(protocol ? { PORT_EXE: values.exe, ...(values.args ? { PORT_ARGS: values.args } : {}) } : {}) };
  const flags = ["--json", "--ide", IDE, "--jobs", values.jobs];
  if (values.only) flags.push("--only", values.only);
  if (values.build) flags.push("--build");
  if (values.llvm) flags.push("--llvm");
  if (values.propose) flags.push("--propose");
  if (values.fresh) flags.push("--fresh");
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [...hook, path.join(docs, "scripts", "check_examples.mjs"), ...flags], { env, cwd: docs, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code, stdout, stderr: stderr.trim(), ms: Date.now() - t0 }));
  });
}

const plain = (s) =>
  s
    .replace(/((?:tbexamples|check_examples|tb-examples)[\w-]*[\\/]+)[^\\/\s"]+/gi, "$1<run>")
    .replace(/([\\/]lane)\d+/g, "$1#")
    .replace(/\b\d+(?:\.\d+)?\s?(ms|s|secs?|seconds)\b/g, "# $1");
function reportOf(r) {
  let j;
  try {
    j = JSON.parse(r.stdout);
  } catch {
    return null;
  }
  const { findings, ids, ...rest } = j;
  return {
    exit: r.code,
    ...rest,
    passedIds: [...ids.passed].sort(),
    unrun: [...ids.unrun].sort(),
    findings: findings.map((f) => plain(JSON.stringify(f))).sort(),
  };
}

const cdp = await run(false);
const pro = await run(true);
const [a, b] = [reportOf(cdp), reportOf(pro)];
const out = values.out ?? path.join(process.cwd(), "out", "port", "compare-examples.json");
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ cdpIde: IDE, protocolIde: values.exe, flags: values, cdp, protocol: pro }, null, 2));
for (const [side, r, rep] of [["CDP", cdp, a], ["protocol", pro, b]]) {
  const given = (r.stderr.match(/starting a new IDE/g) ?? []).length;
  console.error(`${side}: exit ${r.code} in ${(r.ms / 1000).toFixed(0)} s, ${rep ? `${rep.passed} of ${rep.selected} samples passed, ${rep.findings.length} finding(s)` : "NO REPORT"}, ${given} IDE(s) given up`);
  if (!rep) console.error(`  ${(r.stderr || r.stdout).split(/\r?\n/).slice(-15).join("\n  ")}`);
}
console.error(`the report is ${out}`);
if (!a || !b) process.exit(2);
const only = (x, y) => x.filter((v) => !y.includes(v));
let differ = false;
for (const k of Object.keys(a)) {
  if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
  differ = true;
  if (!Array.isArray(a[k])) console.error(`  ${k}: CDP ${JSON.stringify(a[k])}, protocol ${JSON.stringify(b[k])}`);
  else for (const [side, list] of [["CDP", only(a[k], b[k])], ["protocol", only(b[k], a[k])]]) for (const v of list.slice(0, 20)) console.error(`  ${k}, ${side} alone: ${v}`);
}
console.error(differ ? "DIFFERENT" : "the same");
process.exit(differ ? 1 : 0);
