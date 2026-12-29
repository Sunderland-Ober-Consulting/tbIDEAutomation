// Run the documentation's bug_repro both ways, its tbbuild and tbrun over CDP in twinBASIC.exe and
// over the protocol in an IDE that serves it, and report where a reproducer's verdict differs.
//
//     node port/compare-repro.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>]
//          [--only <slug>,...] [--shard <i>/<n>] [--out <file>]
//
// bug_repro starts tbbuild and tbrun as programs of their own, so port/over-protocol.mjs reaches
// them through NODE_OPTIONS. `bug_repro verify` runs on the reproducers whose repro.json asks for a
// compile, a build, a run or a test. The others do not go through what is ported: a lane, a probe or a
// cli reproducer reaches the IDE or the compiler itself. A test reproducer with a [TestCase] Sub needs
// debugger.evaluate of the protocol's IDE, so it runs only when --only names it, until tblaunch serves
// that; one with compile cases alone needs nothing more than the others.
//
// verify packs each project beside its sources, so it runs on a copy of the reproducers in the temp
// folder (BUG_REPRO_BUGS), one for each side. Two verdicts agree when verify's line for the
// reproducer agrees, the times and the temp folders' names aside. --exe, --args and --ide are as in
// compare-tools.mjs. A shard is every n-th of the reproducers picked, from the i-th (1 to n).
//
// The exit code is 0 when every verdict agrees, 1 when one differs, 2 for a usage error.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = process.env.TB_DOCS;
const { findIde } = await import(pathToFileURL(path.join(docs, "scripts", "lib", "tb-install.mjs")).href);
const { findCases } = await import(pathToFileURL(path.join(docs, "scripts", "lib", "tb-tests.mjs")).href);

const { values } = parseArgs({
  options: {
    exe: { type: "string" },
    args: { type: "string" },
    ide: { type: "string" },
    only: { type: "string" },
    shard: { type: "string", default: "1/1" },
    out: { type: "string" },
  },
});
const [shard, shards] = values.shard.split("/").map(Number);
if (!values.exe || !(shard >= 1 && shard <= shards)) {
  console.error("usage: node port/compare-repro.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>] [--only <slug>,...] [--shard <i>/<n>]");
  process.exit(2);
}
const IDE = findIde(values.ide || undefined);
// Both sides run this install's compiler: tblaunch picks its own by TB_IDE, else the newest BETA.
process.env.TB_IDE = IDE;
const MODES = ["compile", "build", "run", "test"];

const bugs = path.join(docs, "bugs");
const all = ["", "filed"].flatMap((group) =>
  readdirSync(path.join(bugs, group))
    .filter((slug) => existsSync(path.join(bugs, group, slug, "repro.json")))
    .map((slug) => ({ slug, group, mode: JSON.parse(readFileSync(path.join(bugs, group, slug, "repro.json"), "utf8").replace(/^\u{FEFF}/u, "")).mode })),
);
const ported = all.filter((r) => MODES.includes(r.mode));
const only = values.only ? values.only.split(",") : null;
const unknown = (only ?? []).filter((s) => !ported.some((r) => r.slug === s));
if (unknown.length) {
  console.error(`no such reproducer of mode ${MODES.join(", ")}: ${unknown.join(", ")}`);
  process.exit(2);
}
const evaluates = ({ slug, group, mode }) => {
  if (mode !== "test") return false;
  const dir = path.join(bugs, group, slug);
  const files = readdirSync(dir, { recursive: true }).filter((f) => f.toLowerCase().endsWith(".twin"));
  return findCases(files.map((f) => ({ name: f, text: readFileSync(path.join(dir, f), "utf8") }))).tests.length > 0;
};
const left = only ? [] : ported.filter(evaluates);
if (left.length) console.error(`${left.length} test reproducer(s) with a [TestCase] Sub left out: they need debugger.evaluate (--only takes them)`);
const picked = ported.filter((r) => (only ? only.includes(r.slug) : !left.includes(r))).filter((_, i) => i % shards === shard - 1);

if (!picked.length) {
  console.error("no reproducer in this shard");
  process.exit(0);
}

const work = mkdtempSync(path.join(tmpdir(), "tbia-port-repro-"));
function verify(side, protocol) {
  const copy = path.join(work, side);
  mkdirSync(path.join(copy, "filed"), { recursive: true });
  for (const r of picked) cpSync(path.join(bugs, r.group, r.slug), path.join(copy, r.group, r.slug), { recursive: true });
  const env = { ...process.env, BUG_REPRO_BUGS: copy };
  if (protocol) {
    const hook = `--import ${pathToFileURL(path.join(here, "over-protocol.mjs")).href}`;
    Object.assign(env, { PORT_EXE: values.exe, NODE_OPTIONS: [process.env.NODE_OPTIONS, hook].filter(Boolean).join(" ") });
    if (values.args) env.PORT_ARGS = values.args;
  }
  const args = [path.join(docs, "scripts", "bug_repro.mjs"), "verify", ...picked.map((r) => r.slug), "--ide", IDE, "--jobs", "1"];
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, args, { env, cwd: docs, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code, stdout, stderr: stderr.trim(), ms: Date.now() - t0 }));
  });
}

// verify's text for each reproducer: from its line to the next one's, what belongs to the run left out.
function verdicts(text) {
  const found = new Map();
  let slug = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^([a-z0-9-]+)(?: \(filed[^)]*\))?: /.exec(line);
    if (m && picked.some((r) => r.slug === m[1])) found.set((slug = m[1]), []);
    else if (/^(?:filed: )?\d+ reproduce, /.test(line)) slug = null;
    if (slug) found.get(slug).push(line);
  }
  const plain = (s) =>
    s
      .replace(/((?:tbbuild|tbrun|bugrepro)[\\/]+)[\d-]+/gi, "$1<slot>")
      .replace(/(tbia-port-repro-\w+[\\/]+)(?:cdp|protocol)/g, "$1<side>")
      .replace(/\b\d+(?:\.\d+)?\s?(ms|s|secs?|seconds)\b/g, "# $1");
  return new Map([...found].map(([k, v]) => [k, plain(v.join("\n").trim())]));
}

const report = { started: new Date().toISOString(), cdpIde: IDE, protocolIde: values.exe, cases: [] };
let differ = 0;
try {
  const cdp = await verify("cdp", false);
  const pro = await verify("protocol", true);
  Object.assign(report, { cdp, protocol: pro });
  const [a, b] = [verdicts(cdp.stdout), verdicts(pro.stdout)];
  for (const { slug, mode } of picked) {
    const same = a.has(slug) && a.get(slug) === b.get(slug);
    if (!same) differ++;
    console.error(`${slug} (${mode}): ${same ? `the same: ${a.get(slug).split("\n")[0].slice(0, 160)}` : "DIFFERENT"}`);
    if (!same) console.error(`  CDP: ${a.get(slug) ?? "no verdict"}\n  protocol: ${b.get(slug) ?? "no verdict"}`);
    report.cases.push({ slug, mode, same, cdp: a.get(slug) ?? null, protocol: b.get(slug) ?? null });
  }
  console.error(`CDP in ${(cdp.ms / 1000).toFixed(0)} s, protocol in ${(pro.ms / 1000).toFixed(0)} s`);
  for (const [side, r] of Object.entries({ CDP: cdp, protocol: pro })) if (!r.stdout) console.error(`${side} printed nothing: ${r.stderr}`);
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
const out = values.out ?? path.join(process.cwd(), "out", "port", "compare-repro.json");
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
console.error(`${picked.length - differ} of ${picked.length} verdict(s) the same; the report is ${out}`);
process.exit(differ ? 1 : 0);
