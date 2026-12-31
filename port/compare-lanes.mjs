// Run lane tests of the documentation both ways, over CDP in twinBASIC.exe and over the protocol
// (port/protocol-lane.mjs), and report where a case's result differs.
//
//     node port/compare-lanes.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>]
//          --only <kind>:<name>,... [--cases <pattern>] [--out <file>]
//
// A lane is `ide:<name>` or `addin:<name>`, for test/<kind>/<name>.test.mjs. Each side runs the file with
// `node --test` in a lane of its own: a work folder in the temp folder and a slot the lane leases. It does
// not go through ide_test and addin_test, which hold the user's saved settings for lanes whose programs
// write some, so it refuses a lane that names `settings`. What the IDEs leave in the registry for the
// work folder goes at the end, as tbrun's does. --exe, --args and --ide are as in compare-tools.mjs.
//
// --cases runs only the cases whose names the pattern matches, for a test that an IDE can run in part.
//
// The exit code is 0 when every case has the same result, 1 when one differs, 2 for a usage error.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = process.env.TB_DOCS;
const load = (rel) => import(pathToFileURL(path.join(docs, rel)).href);
const { findIde } = await load("scripts/lib/tb-install.mjs");
const { startTidy, finishTidy } = await load("scripts/lib/tb-registry.mjs");

const { values } = parseArgs({
  options: { exe: { type: "string" }, args: { type: "string" }, ide: { type: "string" }, only: { type: "string" }, cases: { type: "string" }, out: { type: "string" } },
});
if (!values.exe || !values.only) {
  console.error("usage: node port/compare-lanes.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>] --only <kind>:<name>,... [--cases <pattern>]");
  process.exit(2);
}
const IDE = findIde(values.ide || undefined);
process.env.TB_IDE = IDE;
const LIMIT_MS = 15 * 60000;

const lanes = [];
for (const lane of values.only.split(",")) {
  const [kind, name] = lane.split(":");
  const known = ["ide", "addin"].includes(kind) ? (await load(`test/${kind}/lanes.mjs`)).default : [];
  const entry = known.find((l) => (l.name ?? l.file.replace(/\.test\.mjs$/, "")) === name);
  if (!entry || entry.settings?.length) {
    console.error(entry ? `${lane} writes saved settings, so only its own runner may run it` : `no such lane: ${lane}`);
    process.exit(2);
  }
  lanes.push({ lane, name, file: path.join(docs, "test", kind, entry.file) });
}

function run({ name, file }, protocol) {
  const work = mkdtempSync(path.join(tmpdir(), "tbia-port-lane-"));
  const tidy = startTidy({ prefixes: [work] });
  const env = { ...process.env, TB_ADDIN_LANE: JSON.stringify({ name, work, ide: IDE }) };
  if (protocol) {
    const hook = `--import ${pathToFileURL(path.join(here, "over-protocol.mjs")).href}`;
    Object.assign(env, { PORT_EXE: values.exe, NODE_OPTIONS: [process.env.NODE_OPTIONS, hook].filter(Boolean).join(" ") });
    if (values.args) env.PORT_ARGS = values.args;
  }
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, ["--test", "--test-reporter=tap", ...(values.cases ? [`--test-name-pattern=${values.cases}`] : []), file], { env, cwd: docs, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => p.kill(), LIMIT_MS);
    let out = "";
    for (const s of [p.stdout, p.stderr]) s.setEncoding("utf8").on("data", (d) => (out += d));
    p.on("error", reject);
    p.on("close", (code) => {
      clearTimeout(timer);
      finishTidy(tidy);
      rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
      const cases = new Map([...out.matchAll(/^ *(not ok|ok) \d+ - (.*?)( # (?:SKIP|TODO).*)?$/gm)].map((m) => [m[2], m[3] ? m[3].trim() : m[1]]));
      resolve({ code, ms: Date.now() - t0, cases, out });
    });
  });
}

const report = { cdpIde: IDE, protocolIde: values.exe, lanes: [] };
let differ = 0;
for (const l of lanes) {
  // each side has a work folder and a slot of its own, so the two run at once
  const [cdp, pro] = await Promise.all([run(l, false), run(l, true)]);
  console.error(`${l.lane}: CDP ${cdp.code} in ${(cdp.ms / 1000).toFixed(0)} s, protocol ${pro.code} in ${(pro.ms / 1000).toFixed(0)} s`);
  const names = [...new Set([...cdp.cases.keys(), ...pro.cases.keys()])];
  if (!names.length) differ++;
  for (const n of names) {
    const [a, b] = [cdp.cases.get(n) ?? "absent", pro.cases.get(n) ?? "absent"];
    if (a !== b) differ++;
    console.error(`  ${a === b ? `the same, ${a}` : `DIFFERENT, CDP ${a}, protocol ${b}`}: ${n}`);
  }
  for (const [side, r] of [["CDP", cdp], ["protocol", pro]])
    if (r.code !== 0) console.error([...r.out.matchAll(/^ *(?:error|message): .*(?:\n +.*){0,6}/gm)].map((m) => `  ${side}: ${m[0].trim()}`).filter((m) => !/was cancelled|subtests? failed/.test(m)).slice(0, 6).join("\n") || `  ${side}: ${r.out.slice(-1500)}`);
  report.lanes.push({ lane: l.lane, cdp: { ...cdp, cases: [...cdp.cases] }, protocol: { ...pro, cases: [...pro.cases] } });
}
const out = values.out ?? path.join(process.cwd(), "out", "port", "compare-lanes.json");
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
console.error(`${differ ? `${differ} difference(s)` : "every case the same"}; the report is ${out}`);
process.exit(differ ? 1 : 0);
