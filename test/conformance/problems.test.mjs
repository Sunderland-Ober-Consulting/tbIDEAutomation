// The problems and compiler views (SPEC.md section 5.9), over the fixture project opened on the
// command line: compiler.get's shape and the compiler condition; problems.get after compile.ended,
// with counts equal to the rows (section 11, determinism); an edit that calls an undefined procedure
// gives an error row at its line, and undoing it takes the row away; problems.setFilters; and
// compiler.restart and compiler.setTarget, each answered after a compile. An IDE that does not list
// what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject, mainPath, lf } from "./lib/project.mjs";

const COMPILE_MS = 60000;

let stage = null;
let run = null;
let failed = null;
let main = null;

before(async () => {
  stage = stageProject();
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, "project.get", "project.files", "compile.ended", "compiler.get").length) {
      await loadedProject(run.c);
      main = await mainPath(run.c);
      assert.deepEqual((await run.c.request("subscribe", { events: ["compile.started", "compile.ended"] })).result, {});
      if (!lacks(run.hello, "editor.open").length) {
        // editor.undoTo works on the active editor
        const r = await run.c.request("editor.open", { file: main }, { timeout: 30000 });
        assert.ok(r.result, `editor.open: ${JSON.stringify(r)}`);
      }
      await compilerIdle(run.c);
    }
  } catch (e) {
    failed = await setUpFailed(e, run);
  }
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
  stage?.remove();
});

function skipUnless(t, ...names) {
  return skipsFor(t, run?.hello, failed, "project.get", "project.files", "compile.ended", "compiler.get", ...names);
}

// wait.idle for the compiler: no compile in flight, and the last one settled.
async function compilerIdle(c) {
  const r = await c.request("wait.idle", { for: ["compiler"], timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
  assert.equal(r.result?.idle, true, JSON.stringify(r));
}

// Once the compiler is idle: the last compile.ended read after the line count `from` of the
// client's log, every one of them taken.
async function settled(c, from) {
  await compilerIdle(c);
  const ended = [];
  c.log.forEach((m, i) => {
    if (i >= from && m.event === "compile.ended") {
      c.taken.add(i);
      ended.push(m);
    }
  });
  assert.ok(ended.length, `no compile.ended came:\n${c.raw.slice(from).join("\n")}`);
  return ended.at(-1);
}

const sum = (counts) => counts.errors + counts.warnings + counts.infos + counts.hints;

// How many of the rows that `counts` counts problems.get gives under `filters` (SPEC.md 5.9).
const shown = (counts, filters) => counts.errors + counts.warnings + (filters.infos ? counts.infos : 0) + (filters.hints ? counts.hints : 0);

// Shows hints and infos where the IDE serves it: SPEC.md names no default, and an IDE may start with
// either hidden.
async function showAll(c) {
  if (lacks(run.hello, "problems.setFilters").length) return;
  const r = await c.request("problems.setFilters", { hints: true, infos: true }, { timeout: 30000 });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  assert.deepEqual((await c.request("problems.get", {})).result.filters, { hints: true, infos: true });
}

// Replaces line 3 of Main.twin (the body of Sub Hello) with `text`; answers the version before.
async function replaceLine3(c, text) {
  const before = (await c.request("editor.text", { file: main })).result;
  const old = lf(before.text).split("\n")[2];
  const r = await c.request(
    "editor.replace",
    { range: { start: { file: main, line: 3, column: 1 }, end: { file: main, line: 3, column: old.length + 1 } }, text },
    { timeout: 30000 },
  );
  assert.ok(Number.isInteger(r.result?.version), JSON.stringify(r));
  return before;
}

async function undo(c, before) {
  const u = await c.request("editor.undoTo", { version: before.version }, { timeout: 30000 });
  assert.equal(u.result?.version, before.version, JSON.stringify(u));
}

test("compiler.get answers its shape, and the compiler is idle once the project has compiled", async (t) => {
  if (skipUnless(t)) return;
  const g = (await run.c.request("compiler.get", {})).result;
  assert.equal(g.state, "idle", JSON.stringify(g));
  assert.ok(g.pid === null || Number.isInteger(g.pid), JSON.stringify(g));
  assert.ok(["win32", "win64"].includes(g.arch), JSON.stringify(g));
  assert.ok(["operational", "limited", "unavailable"].includes(g.services?.state), JSON.stringify(g));
  assert.equal(typeof g.services.text, "string");
  assert.equal(typeof g.services.tooltip, "string");
  assert.equal(typeof g.licence?.set, "boolean");
  assert.ok(g.licence.edition === null || typeof g.licence.edition === "string");
  assert.ok(Number.isInteger(g.lastCompile?.seq) && g.lastCompile.seq >= 1, JSON.stringify(g));
  for (const k of ["errors", "warnings", "infos", "hints"]) assert.ok(Number.isInteger(g.lastCompile.counts?.[k]), k);
  assert.ok(Number.isInteger(g.lastCompile.ms));
  assert.ok(Array.isArray(g.addins));
  // started without --addins: no folder (SPEC.md 5.9; addinsRoots is protocol 1.2's)
  if (run.hello.params.protocol.minor >= 2) {
    assert.deepEqual(g.addinsRoots, [], JSON.stringify(g));
    assert.equal(g.addinsRoot, "");
  } else assert.equal(typeof g.addinsRoot, "string");
  assert.ok(Number.isInteger(g.version));
});

test("problems.get has counts equal to the rows, and the seq of the last compile", async (t) => {
  if (skipUnless(t, "problems.get")) return;
  const { c } = run;
  await showAll(c);
  const p = (await c.request("problems.get", {})).result;
  for (const k of ["hints", "infos"]) assert.equal(typeof p.filters?.[k], "boolean", JSON.stringify(p));
  assert.equal(p.rows.length, shown(p.counts, p.filters), JSON.stringify(p));
  const g = (await c.request("compiler.get", {})).result;
  assert.equal(p.seq, g.lastCompile.seq);
  assert.deepEqual(p.counts, g.lastCompile.counts);
  for (const row of p.rows) {
    assert.ok([1, 2, 3, 4].includes(row.severity), JSON.stringify(row));
    for (const k of ["code", "message", "file"]) assert.equal(typeof row[k], "string", k);
    assert.ok(Number.isInteger(row.line) && Number.isInteger(row.column), JSON.stringify(row));
  }
  assert.ok(Number.isInteger(p.version));
});

test("an edit that calls an undefined procedure gives an error at its line, and undoing it takes it away", async (t) => {
  if (skipUnless(t, "problems.get", "editor.text", "editor.replace", "editor.undoTo", "editor.open")) return;
  const { c } = run;
  const errorAt3 = (rows) => rows.some((r) => r.severity === 1 && r.file === main && r.line === 3);
  let from = c.log.length;
  const before = await replaceLine3(c, "        Call NoSuchProcedure");
  let ended = await settled(c, from);
  assert.ok(errorAt3(ended.params.rows), JSON.stringify(ended.params));
  assert.equal(ended.params.rows.length, sum(ended.params.counts));
  assert.ok(ended.params.files.includes(main), JSON.stringify(ended.params.files));
  let p = (await c.request("problems.get", {})).result;
  assert.ok(errorAt3(p.rows), JSON.stringify(p));
  assert.equal(p.rows.length, shown(p.counts, p.filters));
  assert.ok(p.counts.errors >= 1);
  from = c.log.length;
  await undo(c, before);
  ended = await settled(c, from);
  assert.ok(!errorAt3(ended.params.rows), JSON.stringify(ended.params));
  p = (await c.request("problems.get", {})).result;
  assert.ok(!errorAt3(p.rows), JSON.stringify(p));
});

test("problems.setFilters hides hints and infos from the rows, not from the counts", async (t) => {
  if (skipUnless(t, "problems.get", "problems.setFilters", "editor.text", "editor.replace", "editor.undoTo", "editor.open")) return;
  const { c } = run;
  await showAll(c);
  const from = c.log.length;
  const before = await replaceLine3(c, "        Dim untyped");
  await settled(c, from);
  try {
    const all = (await c.request("problems.get", {})).result;
    let r = await c.request("problems.setFilters", { hints: false, infos: false }, { timeout: 30000 });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const some = (await c.request("problems.get", {})).result;
    assert.deepEqual(some.filters, { hints: false, infos: false });
    assert.deepEqual(some.counts, all.counts);
    assert.ok(!some.rows.some((x) => x.severity >= 3), JSON.stringify(some.rows));
    assert.equal(some.rows.length, all.counts.errors + all.counts.warnings);
    assert.ok(some.version > all.version || all.counts.hints + all.counts.infos === 0, JSON.stringify([all, some]));
    r = await c.request("problems.setFilters", { hints: true }, { timeout: 30000 });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const hintsBack = (await c.request("problems.get", {})).result;
    assert.deepEqual(hintsBack.filters, { hints: true, infos: false });
    assert.equal(hintsBack.rows.length, all.counts.errors + all.counts.warnings + all.counts.hints);
    r = await c.request("problems.setFilters", { hints: "yes" });
    assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  } finally {
    await c.request("problems.setFilters", { hints: true, infos: true }, { timeout: 30000 });
    const from2 = c.log.length;
    await undo(c, before);
    await settled(c, from2);
  }
});

test("compiler.restart answers once the new compiler has compiled the project, from seq 1", async (t) => {
  if (skipUnless(t, "compiler.restart")) return;
  const { c } = run;
  const from = c.log.length;
  const r = await c.request("compiler.restart", {}, { timeout: COMPILE_MS });
  assert.ok(r.result && "pid" in r.result, JSON.stringify(r));
  assert.ok(r.result.pid === null || Number.isInteger(r.result.pid), JSON.stringify(r));
  const at = c.log.indexOf(r);
  const ended = c.log.slice(from, at).filter((m) => m.event === "compile.ended");
  assert.ok(ended.length >= 1, `no compile.ended before the answer:\n${c.raw.slice(from, at + 1).join("\n")}`);
  assert.equal(ended[0].params.seq, 1, JSON.stringify(ended[0]));
  await settled(c, from);
  const g = (await c.request("compiler.get", {})).result;
  assert.equal(g.state, "idle");
  assert.equal(g.pid, r.result.pid);
});

test("compiler.setTarget to the current target answers after a compile, and a bad target is invalidParams", async (t) => {
  if (skipUnless(t, "compiler.setTarget")) return;
  const { c } = run;
  let r = await c.request("compiler.setTarget", { target: "win128" });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.equal(r.error.data?.member, "target");
  const { target } = (await c.request("project.get", {})).result;
  assert.ok(["win32", "win64"].includes(target), target);
  r = await c.request("compiler.setTarget", { target }, { timeout: COMPILE_MS });
  assert.ok(r.result && "pid" in r.result, JSON.stringify(r));
  await compilerIdle(c);
  const g = (await c.request("compiler.get", {})).result;
  assert.equal(g.state, "idle");
  assert.equal(g.arch, target);
});
