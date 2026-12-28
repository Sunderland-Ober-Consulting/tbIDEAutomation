// The console domain (SPEC.md section 5.11), over the fixture project opened on the command line,
// whose Sub Hello prints "Hello": console.lines' shape and its since and count; console.execute of
// Hello, answered with the lines it added, one of them "Hello" exactly, each raised as console.line;
// console.wait for a line, for quiet, and with nothing at its timeout; console.clear, with
// console.cleared carrying the lines erased and the ids going on after it; console.setTimestamps;
// and console.input. An IDE that does not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { stageProject } from "./lib/project.mjs";

const COMPILE_MS = 60000;
const RUN_MS = 60000;
const KINDS = ["print", "ide", "error", "link", "input", "other"];

let stage = null;
let run = null;
let failed = null;

before(async () => {
  stage = stageProject();
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, "console.lines", "console.line").length) {
      projectReady();
      assert.deepEqual((await run.c.request("subscribe", { events: ["console.*"] })).result, {});
      if (!lacks(run.hello, "compiler.get").length) {
        const r = await run.c.request("wait.idle", { for: ["compiler"], timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
        assert.equal(r.result?.idle, true, JSON.stringify(r));
      }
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

// ready waits for a project named on the command line to load (SPEC.md 3.4), and names it.
function projectReady() {
  assert.ok(typeof run.ready?.project === "string" && run.ready.project !== "", `ready names no project: ${JSON.stringify(run.ready)}`);
}

function skipUnless(t, ...names) {
  return skipsFor(t, run?.hello, failed, "console.lines", "console.line", ...names);
}

function shapeOfLine(l) {
  assert.ok(Number.isInteger(l.id) && l.id >= 1, JSON.stringify(l));
  assert.ok(KINDS.includes(l.kind), JSON.stringify(l));
  assert.equal(typeof l.time, "string", JSON.stringify(l));
  assert.equal(typeof l.text, "string", JSON.stringify(l));
}

const lines = async (c, params = {}) => (await c.request("console.lines", params)).result;

// Runs Hello in the console and answers console.execute's lines.
async function hello(c) {
  const r = await c.request("console.execute", { text: "Hello" }, { timeout: RUN_MS });
  assert.ok(Array.isArray(r.result?.lines), JSON.stringify(r));
  return r.result.lines;
}

test("console.lines answers lines with ids in order, first, last, cleared and version", async (t) => {
  if (skipUnless(t)) return;
  const v = await lines(run.c);
  assert.ok(Array.isArray(v.lines), JSON.stringify(v));
  v.lines.forEach(shapeOfLine);
  for (let i = 1; i < v.lines.length; i++) assert.ok(v.lines[i].id > v.lines[i - 1].id, JSON.stringify(v.lines));
  for (const k of ["first", "last", "cleared", "version"]) assert.ok(Number.isInteger(v[k]), `${k}: ${JSON.stringify(v)}`);
  if (v.lines.length) {
    assert.equal(v.first, v.lines[0].id);
    assert.equal(v.last, v.lines.at(-1).id);
  }
  assert.deepEqual((await lines(run.c, { since: v.last })).lines, []);
});

test("console.execute answers the lines the run added, Hello's print among them, each raised as console.line", async (t) => {
  if (skipUnless(t, "console.execute")) return;
  const { c } = run;
  const mark = (await lines(c)).last;
  const from = c.log.length;
  const r = await c.request("console.execute", { text: "Hello" }, { timeout: RUN_MS });
  assert.ok(Array.isArray(r.result?.lines), JSON.stringify(r));
  if (run.hello.params.protocol.minor >= 3) {
    // a run that ends (SPEC.md 5.11; paused and reason are protocol 1.3's)
    assert.equal(r.result.paused, false, JSON.stringify(r.result));
    assert.equal(r.result.reason, null, JSON.stringify(r.result));
  }
  const got = r.result.lines;
  got.forEach(shapeOfLine);
  assert.ok(got.every((l) => l.id > mark), JSON.stringify({ mark, got }));
  assert.ok(got.some((l) => l.kind === "print" && l.text === "Hello"), JSON.stringify(got));
  const raised = c.log.slice(from).filter((m) => m.event === "console.line").map((m) => m.params.line.id);
  for (const l of got) assert.ok(raised.includes(l.id), `line ${l.id} was not raised as console.line: ${JSON.stringify(raised)}`);
  const after = await lines(c, { since: mark });
  assert.ok(after.lines.length >= got.length, JSON.stringify(after));
  const page = await lines(c, { since: mark, count: 1 });
  assert.equal(page.lines.length, 1, JSON.stringify(page));
  assert.equal(page.lines[0].id, after.lines[0].id);
});

test("console.wait answers the line that comes, quiet once none comes, and nothing at its timeout", async (t) => {
  if (skipUnless(t, "console.execute", "console.wait")) return;
  const { c } = run;
  const mark = (await lines(c)).last;
  const waiting = c.request("console.wait", { since: mark, pattern: "Hello", timeout: RUN_MS }, { timeout: RUN_MS + 5000 });
  await hello(c);
  const w = (await waiting).result;
  assert.equal(w?.quiet, false, JSON.stringify(w));
  shapeOfLine(w.line);
  assert.ok(w.line.id > mark && w.line.text.includes("Hello"), JSON.stringify(w));
  const last = (await lines(c)).last;
  const q = (await c.request("console.wait", { since: last, quietMs: 300, timeout: 10000 }, { timeout: 15000 })).result;
  assert.deepEqual(q, { line: null, quiet: true });
  const n = (await c.request("console.wait", { since: last, pattern: "no line holds this", timeout: 500 }, { timeout: 5000 })).result;
  assert.deepEqual(n, { line: null, quiet: false });
  const bad = await c.request("console.wait", { pattern: "Hello" });
  assert.equal(bad.error?.code, "invalidParams", JSON.stringify(bad));
  assert.equal(bad.error.data?.member, "since");
});

test("console.clear raises console.cleared with the lines erased, and ids go on after it", async (t) => {
  if (skipUnless(t, "console.execute", "console.clear", "console.cleared")) return;
  const { c } = run;
  await hello(c);
  const held = await lines(c);
  assert.ok(held.lines.length > 0, JSON.stringify(held));
  const from = c.log.length;
  const r = await c.request("console.clear", {}, { timeout: 30000 });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  const cleared = c.log.slice(from).find((m) => m.event === "console.cleared");
  assert.ok(cleared, `no console.cleared came:\n${c.raw.slice(from).join("\n")}`);
  assert.equal(cleared.params.by, "command");
  assert.deepEqual(cleared.params.lines.map((l) => l.id), held.lines.map((l) => l.id));
  const empty = await lines(c);
  assert.deepEqual(empty.lines, [], JSON.stringify(empty));
  assert.equal(empty.cleared, held.cleared + 1);
  assert.equal(empty.last, held.last);
  assert.ok(empty.version > held.version);
  const got = await hello(c);
  assert.ok(got.length && got[0].id > held.last, JSON.stringify({ last: held.last, got }));
});

test("console.setTimestamps answers once the console shows them, and wants on", async (t) => {
  if (skipUnless(t, "console.setTimestamps")) return;
  const { c } = run;
  for (const on of [true, false]) {
    const r = await c.request("console.setTimestamps", { on }, { timeout: 30000 });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
  }
  const bad = await c.request("console.setTimestamps", {});
  assert.equal(bad.error?.code, "invalidParams", JSON.stringify(bad));
  assert.equal(bad.error.data?.member, "on");
});

test("console.input answers the input's text and its completion list or null", async (t) => {
  if (skipUnless(t, "console.input")) return;
  const r = (await run.c.request("console.input", {})).result;
  assert.equal(typeof r?.text, "string", JSON.stringify(r));
  if (r.completion !== null) {
    assert.ok(Array.isArray(r.completion.rows) && r.completion.rows.every((x) => typeof x === "string"), JSON.stringify(r));
    assert.ok(r.completion.selected === null || Number.isInteger(r.completion.selected), JSON.stringify(r));
  }
});
