// port/protocol-tests.mjs: runTest over the fixture project TestDemo in an IDE, with the cases that
// the documentation's findCases reads from its sources, in tbrun's order; and over scripted answers,
// for what the stand-in cannot do (a busy compiler, one that goes down). PORT_EXE, PORT_ARGS and
// PORT_ARCH are as in selftest.test.mjs. The project is given as a folder, since the stand-in opens
// no packed one, so tbrun itself is not run here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageProject, TEST_PROJECT } from "../test/conformance/lib/project.mjs";
import { NEEDS, compileFor, endIde, firstCompile, openIde } from "./protocol-build.mjs";
import { runTest } from "./protocol-tests.mjs";

const { findCases } = await import(pathToFileURL(path.join(process.env.TB_DOCS, "scripts", "lib", "tb-tests.mjs")).href);
const here = path.dirname(fileURLToPath(import.meta.url));
if (!process.env.PORT_EXE) throw new Error("PORT_EXE must name the IDE");
const ide = { exe: process.env.PORT_EXE, ...(process.env.PORT_ARGS ? { args: JSON.parse(process.env.PORT_ARGS) } : {}) };
const arch = process.env.PORT_ARCH ?? "win32";
const LIMIT_MS = 10000;
const HANG_MS = 1000;

test("the test cases of a project, one after another: passed, failed with its line, missing, and out of time", async (t) => {
  const file = path.join(here, "..", "test", "conformance", "fixture", "TestDemo", "Sources", "Cases.twin");
  const text = readFileSync(file, "utf8");
  const { tests, problems } = findCases([{ name: "Cases.twin", text }]);
  assert.deepEqual(problems, []);
  assert.deepEqual(tests.map((c) => c.name), ["Passes", "Asserts", "Raises", "Lasts", "Hangs"]);
  const lineOf = (what) => text.split(/\r?\n/).findIndex((l) => l.includes(what)) + 1;

  const s = stageProject(TEST_PROJECT);
  let open = null;
  try {
    open = await openIde({ project: s.open, ide, needs: NEEDS });
    if (!open.caps.has("debugger.evaluate")) return void t.skip("the IDE does not list debugger.evaluate");
    const at = await firstCompile(open, { project: s.open });
    assert.equal(at.code, undefined, JSON.stringify(at));
    const found = await compileFor(open, { project: s.open, arch });
    assert.equal(found.counts?.[0], 0, JSON.stringify(found));

    const got = {};
    for (const c of tests) got[c.name] = await runTest(open, c, c.name === "Hangs" ? HANG_MS : LIMIT_MS);
    assert.deepEqual(got.Passes, { pass: true, detail: "" });
    for (const [name, what] of [["Asserts", "Assert.Strict"], ["Raises", "Err.Raise"]]) {
      assert.equal(got[name].pass, false);
      assert.ok(!("timedOut" in got[name]), JSON.stringify(got[name]));
      assert.match(got[name].detail, new RegExp(`^\\S.* \\(line ${lineOf(what)}\\)$`));
    }
    // it takes 3 s, within the limit
    assert.deepEqual(got.Lasts, { pass: true, detail: "" });
    assert.deepEqual(got.Hangs, { pass: false, detail: "no answer from the compiler after 1 s", timedOut: true });
  } finally {
    if (open) await endIde(open);
    s.remove();
  }
});

test("a case that is not there fails with the compiler's message", async (t) => {
  const s = stageProject(TEST_PROJECT);
  let open = null;
  try {
    open = await openIde({ project: s.open, ide, needs: NEEDS });
    if (!open.caps.has("debugger.evaluate")) return void t.skip("the IDE does not list debugger.evaluate");
    await firstCompile(open, { project: s.open });
    await compileFor(open, { project: s.open, arch });
    const r = await runTest(open, { fixture: "Cases", name: "NoSuchCase" }, LIMIT_MS);
    assert.equal(r.pass, false);
    assert.notEqual(r.detail, "");
    assert.doesNotMatch(r.detail, /\(line \d+\)$/);
    assert.ok(!("timedOut" in r));
  } finally {
    if (open) await endIde(open);
    s.remove();
  }
});

// An IDE that gives `answer` to every request.
const never = new Promise(() => {});
const scripted = (answer, { caps = ["debugger.evaluate"], crashed = never } = {}) => {
  const asked = [];
  const c = { request: (method, params, o) => (asked.push({ method, params, o }), Promise.resolve(answer)) };
  return { c, caps: new Set(caps), crashed, asked };
};
const CASE = { fixture: "F", name: "T" };

test("scripted: the request, and each answer's form", async () => {
  const passed = scripted({ result: { ok: true } });
  assert.deepEqual(await runTest(passed, CASE, 2000), { pass: true, detail: "" });
  assert.equal(passed.asked[0].method, "debugger.evaluate");
  assert.deepEqual(passed.asked[0].params, { expression: "F.T", context: "test", timeout: 2000 });
  assert.ok(passed.asked[0].o.timeout > 2000);
  const of = (answer) => runTest(scripted(answer), CASE, 2000);
  assert.deepEqual(await of({ result: { ok: false, error: { description: " two \r\n  lines ", lineNumber: 7 } } }), { pass: false, detail: "two lines (line 7)" });
  assert.deepEqual(await of({ result: { ok: false, error: { description: "no line" } } }), { pass: false, detail: "no line" });
  assert.deepEqual(await of({ result: { ok: false, message: "main thread is busy" } }), { pass: false, detail: "main thread is busy" });
  assert.deepEqual(await of({ error: { code: "timeout" } }), { pass: false, detail: "no answer from the compiler after 2 s", timedOut: true });
});

test("scripted: a compiler that goes down ends the cases, and any other refusal throws", async () => {
  const down = { pass: false, detail: "no answer: the compiler went down", timedOut: true };
  assert.deepEqual(await runTest(scripted({ error: { code: "compilerDown" } }), CASE, 2000), down);
  const silent = scripted(null, { crashed: Promise.resolve({ event: "compiler.crashed" }) });
  silent.c.request = () => never;
  assert.deepEqual(await runTest(silent, CASE, 60000), down);
  // the pipe closed, and no crash
  assert.deepEqual(await runTest(scripted({ result: { ok: true } }, { crashed: Promise.resolve(null) }), CASE, 2000), { pass: true, detail: "" });
  await assert.rejects(runTest(scripted({ error: { code: "busy" } }), CASE, 2000), /debugger\.evaluate of F\.T: .*busy/);
  await assert.rejects(runTest(scripted(null, { caps: [] }), CASE, 2000), /does not serve debugger\.evaluate/);
});
