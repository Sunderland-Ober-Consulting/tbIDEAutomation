// Build batches of scripts/sweep_attributes.mjs's probes both ways, over CDP in twinBASIC.exe
// (the documentation's lib/tb-build.mjs) and over the protocol in an IDE that serves it
// (port/protocol-build.mjs), and report where the two answers differ.
//
//     node port/compare.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>]
//          [--names a,b,...] [--sites a,b,...] [--batch-size n] [--batches n] [--arch win32|win64]
//          [--out <file>]
//
// TB_DOCS names the documentation checkout. --exe is the IDE over the protocol, with --args its
// arguments' template (SPEC.md section 1's by default; tblaunch's is
// ["ide", "{project}", "--automation", "{pipe}", "--profile", "{profile}"]). --ide is the
// twinBASIC.exe the CDP side starts (default: the documentation's findIde, TB_IDE or the Desktop).
//
// The probes are the sweep's own: a baseline and the unknown name's control at every site, each
// name at every site in each of its stage-1 forms ("smart"), and the canaries in every batch,
// made with the documentation's modules. The batch staging repeats the sweep's stageBatch, which
// it does not export. Each batch is staged once and given to both sides: the CDP side opens its
// packed .twinproj, the protocol side its folder.
//
// The answers agree when the codes agree, the counts agree, the rows agree once each row's file
// is cut to its base name (the panel names twinbasic:/..., the protocol /...) and the rows of each
// file are in the same order, and every probe gets the same state from the sweep's classify. The
// order of the files is noted, not counted: the sweep's sortRows does not see it. The exit code is 0 when every batch agrees, 1
// when one differs, 2 for a usage error.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { compileProject as overProtocol } from "./protocol-build.mjs";

const docs = process.env.TB_DOCS;
const lib = async (name) => import(pathToFileURL(path.join(docs, "scripts", "lib", name)).href);
const { SITE_LIST, renderSite } = await lib("attribute-sites.mjs");
const { MAIN_TWIN, PROBE_FACTORY_TWIN, pad, settingsText, writeProbeResourcesSync } = await lib("attribute-probe-kit.mjs");
const { CANARY_SPECS, CONTROL_NAME, argsOf, classify, makeBatches, sortRows, stage1Forms } = await lib("attribute-sweep.mjs");
const { parseAttributes } = await lib("attributes-doc.mjs");
const { compileProject: overCdp } = await lib("tb-build.mjs");
const { leaseSlot } = await lib("tb-ide.mjs");
const { findIde } = await lib("tb-install.mjs");
const { packTree } = await lib("tb-project.mjs");
const { startTidy, finishTidy } = await lib("tb-registry.mjs");
const { readFileSync } = await import("node:fs");

const { values } = parseArgs({
  options: {
    exe: { type: "string" },
    args: { type: "string" },
    ide: { type: "string" },
    names: { type: "string", default: "Description,Hidden,ComExport,DllExport,MustBeQualified,PredeclaredId" },
    sites: { type: "string" },
    "batch-size": { type: "string", default: "60" },
    batches: { type: "string", default: "4" },
    arch: { type: "string", default: "win32" },
    out: { type: "string" },
  },
});
if (!values.exe) {
  console.error("usage: node port/compare.mjs --exe <protocol IDE> [--args <JSON>] [--ide <twinBASIC.exe>] [--names ...] [--batches n]");
  process.exit(2);
}
const IDE = findIde(values.ide || undefined);
// Both sides run this install's compiler: tblaunch picks its own by TB_IDE, else the newest BETA.
process.env.TB_IDE = IDE;
const PROTOCOL_IDE = { exe: values.exe, ...(values.args ? { args: JSON.parse(values.args) } : {}) };
const arch = values.arch;
const csv = (v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : null);
const SITES = SITE_LIST.filter((s) => !csv(values.sites) || csv(values.sites).includes(s.id));

// ------------------------------------------------------------------ probes, as the sweep makes them
const docEntries = parseAttributes(readFileSync(path.join(docs, "docs", "Reference", "Attributes.md"), "utf8"));
const byLower = new Map(docEntries.map((e) => [e.name.toLowerCase(), e]));
let nextId = 1;
function makeProbe(kind, site, name, form) {
  const id = nextId++;
  const tag = `S${pad(id, 6)}`;
  return { id, kind, name, site, form, attr: name === null ? null : `[${name}${argsOf(form, name, id)}]`, tag };
}
const siteById = (id) => SITE_LIST.find((s) => s.id === id);
const canariesFor = () =>
  CANARY_SPECS.map(([k, siteId, attr]) => ({ ...makeProbe(`canary:${k}`, siteById(siteId), null, "bare"), attr }));

const probes = [
  ...SITES.map((s) => makeProbe("baseline", s, null, "bare")),
  ...SITES.map((s) => makeProbe("control", s, CONTROL_NAME, "bare")),
];
for (const name of csv(values.names)) {
  const u = { name: byLower.get(name.toLowerCase())?.name ?? name, doc: byLower.get(name.toLowerCase()) ?? null, token: false };
  for (const form of stage1Forms(u, "smart")) for (const s of SITES) probes.push(makeProbe("attr", s, u.name, form));
}
const batches = makeBatches(probes, Number(values["batch-size"])).slice(0, Number(values.batches));

// ------------------------------------------------------------------ staging, as the sweep's stageBatch
const SUPPORT_TWIN =
  "' The enum [TypeHint] names. One shared declaration, so no probe has to carry its own.\n\n" +
  "Public Module SweepSupport\n    Public Enum SweepHintEnum\n        SweepHintValue = 1\n    End Enum\nEnd Module\n";
const workRoot = mkdtempSync(path.join(tmpdir(), "tbia-port-compare-"));
function stageBatch(all, index) {
  const dir = path.join(workRoot, `b${index}`);
  const src = path.join(dir, "Sources");
  mkdirSync(src, { recursive: true });
  const name = `AttrSweep${index}`;
  writeFileSync(
    path.join(dir, "Settings"),
    settingsText({
      "project.name": name,
      "project.appTitle": "Attribute sweep",
      "project.description": "Generated by tbIDEAutomation's port/compare.mjs. A diagnostic is an answer, not a defect.",
      "project.id": `{7B247600-0000-4000-9000-7B2477${index.toString(16).padStart(6, "0")}}`,
      "project.buildPath": path.join(dir, `${name}.exe`).split("/").join("\\"),
    }),
    "utf8",
  );
  const crlf = (t) => t.replace(/\r\n?/g, "\n").replace(/\n/g, "\r\n");
  const put = (file, text) => writeFileSync(path.join(src, file), crlf(text), "utf8");
  put("_ProbeMain.twin", MAIN_TWIN);
  put("_ProbeFactory.twin", PROBE_FACTORY_TWIN);
  put("_ProbeSupport.twin", SUPPORT_TWIN);
  writeProbeResourcesSync(dir);
  const files = new Map();
  for (const p of all) {
    put(`${p.tag}.twin`, renderSite(p.site, p.tag, p.attr));
    files.set(`${p.tag}.twin`.toLowerCase(), p);
  }
  const proj = path.join(workRoot, `b${index}.twinproj`);
  packTree(proj, dir);
  return { dir, proj, files };
}

// ------------------------------------------------------------------ comparing
const baseRow = (r) => r.replace(/^(\{\w+\}) (\S+) \[/, (_, l, f) => `${l} ${f.split(/[\\/]/).pop()} [`);
const states = (r, staged, all) => {
  const { byFile, strays } = sortRows(r.rows, staged.files, all);
  return { byProbe: new Map(all.map((p) => [p.tag, classify(p, byFile.get(p), new Map()).state])), strays };
};

const report = { started: new Date().toISOString(), arch, cdpIde: IDE, protocolIde: PROTOCOL_IDE, batches: [] };
const tidy = startTidy({ prefixes: [workRoot] });
const slot = await leaseSlot({ tag: "tbia-port compare" });
let differ = 0;
try {
  for (const [i, batch] of batches.entries()) {
    const all = [...batch, ...canariesFor()];
    const staged = stageBatch(all, i);
    const cdp = await overCdp({ project: staged.proj, ide: IDE, slot, arch });
    const pro = await overProtocol({ project: staged.dir, ide: PROTOCOL_IDE, slot, arch });
    const diffs = [];
    const notes = [];
    if (cdp.code !== pro.code) diffs.push(`code: CDP ${cdp.code}, protocol ${pro.code}`);
    if (cdp.counts.join("/") !== pro.counts.join("/")) diffs.push(`counts: CDP ${cdp.counts.join("/")}, protocol ${pro.counts.join("/")}`);
    const a = cdp.rows.map(baseRow);
    const b = pro.rows.map(baseRow);
    const onlyCdp = a.filter((r) => !b.includes(r));
    const onlyPro = b.filter((r) => !a.includes(r));
    if (onlyCdp.length || onlyPro.length) diffs.push(`rows: ${onlyCdp.length} only over CDP, ${onlyPro.length} only over the protocol`);
    else if (a.join("\n") !== b.join("\n")) {
      // The sweep sorts rows into the probes' files, so only an order within a file can change an answer.
      const byFile = (rows) => {
        const m = new Map();
        for (const r of rows) {
          const f = / (\S+) \[/.exec(r)?.[1] ?? "";
          m.set(f, [...(m.get(f) ?? []), r]);
        }
        return m;
      };
      const fa = byFile(a);
      const fb = byFile(b);
      const within = [...fa.keys()].filter((f) => fa.get(f).join("\n") !== fb.get(f)?.join("\n"));
      if (within.length) diffs.push(`rows: the same rows, in another order within ${within.length} file(s): ${within.slice(0, 5).join(", ")}`);
      else notes.push("the same rows, the files in another order, which the sweep's sortRows does not see");
    }
    if (cdp.crashFiles.join() !== pro.crashFiles.join()) diffs.push(`crash files: CDP ${cdp.crashFiles}, protocol ${pro.crashFiles}`);
    const sc = states(cdp, staged, all);
    const sp = states(pro, staged, all);
    const stateDiffs = all.filter((p) => sc.byProbe.get(p.tag) !== sp.byProbe.get(p.tag)).map((p) => ({
      probe: p.tag,
      attr: p.attr,
      site: p.site.id,
      cdp: sc.byProbe.get(p.tag),
      protocol: sp.byProbe.get(p.tag),
    }));
    if (stateDiffs.length) diffs.push(`states: ${stateDiffs.length} probe(s) classified differently`);
    if (diffs.length) differ++;
    console.error(`batch ${i}: ${all.length} probes, CDP ${cdp.code} ${cdp.counts.join("/")}, protocol ${pro.code} ${pro.counts.join("/")}: ${diffs.length ? diffs.join("; ") : "the same"}${notes.length ? ` (${notes.join("; ")})` : ""}`);
    for (const r of onlyCdp.slice(0, 3)) console.error(`  only over CDP:      ${r}`);
    for (const r of onlyPro.slice(0, 3)) console.error(`  only over protocol: ${r}`);
    report.batches.push({
      index: i,
      probes: all.length,
      cdp: { code: cdp.code, message: cdp.message, counts: cdp.counts, rows: cdp.rows.length, crashFiles: cdp.crashFiles },
      protocol: { code: pro.code, message: pro.message, counts: pro.counts, rows: pro.rows.length, crashFiles: pro.crashFiles, exit: pro.exit },
      diffs,
      notes,
      onlyCdp: onlyCdp.slice(0, 20),
      onlyProtocol: onlyPro.slice(0, 20),
      stateDiffs: stateDiffs.slice(0, 40),
    });
  }
} finally {
  await slot.release();
  finishTidy(tidy);
  rmSync(workRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
report.ended = new Date().toISOString();
report.differ = differ;
const out = values.out ?? path.join(process.cwd(), "out", "port", `compare-${arch}.json`);
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
console.error(`${batches.length - differ} of ${batches.length} batch(es) the same; the report is ${out}`);
process.exit(differ ? 1 : 0);
