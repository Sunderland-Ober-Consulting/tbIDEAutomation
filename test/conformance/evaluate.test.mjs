// debugger.evaluate in the `test` context (SPEC.md section 5.12), over the fixture project TestDemo,
// opened on the command line, whose module Cases holds the test cases: one that passes; a failed
// assertion and a run-time error, answered with their line, each ending its own case only, with
// no pause and no run.* event; a Sub that is not there, answered with a message and no error; and
// one that outlasts its timeout, which keeps every later action busy until it ends; a breakpoint in a
// case, which does not pause it; and, last, one that does not end, which compiler.restart ends. An IDE
// that does not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { filePath, stageProject, TEST_PROJECT } from "./lib/project.mjs";

const COMPILE_MS = 60000;
const RUN_MS = 30000;
// The lines of Cases.twin that fail, and how long its case Lasts pauses.
const ASSERT_LINE = 11;
const RAISE_LINE = 18;
const PASSES_LINE = 5;
const LASTS_MS = 3000;
// The time limits a case is given to outlast, one try after another, each well within LASTS_MS.
const SHORT_MS = [500, 1000, 1500];

let stage = null;
let run = null;
let failed = null;

before(async () => {
  stage = stageProject(TEST_PROJECT);
  try {
    run = await readyIde({}, { project: stage.open });
    if (lacks(run.hello, "debugger.evaluate").length) return;
    const { c } = run;
    const events = ["run.started", "run.ended", "debugger.stopped", "debugger.errorPanel", "console.line"];
    const served = events.filter((n) => !lacks(run.hello, n).length);
    if (served.length) assert.deepEqual((await c.request("subscribe", { events: served })).result, {});
    if (!lacks(run.hello, "compiler.get").length) {
      const r = await c.request("wait.idle", { for: ["compiler"], timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
      assert.equal(r.result?.idle, true, JSON.stringify(r));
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

const skipUnless = (t, ...names) => skipsFor(t, run?.hello, failed, "debugger.evaluate", ...names);

const evaluate = (c, expression, more = {}) =>
  c.request("debugger.evaluate", { expression, context: "test", ...more }, { timeout: RUN_MS });

// The result of the case `name`, which exists: sent again, up to twice, when the compiler was busy
// and the case did not run.
async function runCase(c, name) {
  for (let again = 2; ; again--) {
    const r = await evaluate(c, name);
    assert.ok(r.result, JSON.stringify(r));
    if (r.result.ok || r.result.error || again === 0) return r.result;
    await sleep(500);
  }
}

// Runs the case `name`, which outlasts every one of SHORT_MS, and then Passes: {held, next}, the id of the
// request answered timeout and the answer to Passes, which is `busy` while the case runs. On a loaded
// machine the time can run out before the case has begun. The IDE is then done with the request, and
// Passes runs: that try says nothing, and the next has a longer limit. An IDE that never holds the
// actions fails the caller's check of `next` after the last try.
async function outlast(c, name) {
  let held;
  let next;
  for (const timeout of SHORT_MS) {
    let r;
    for (let again = 2; ; again--) {
      r = await evaluate(c, name, { timeout });
      // the compiler was busy, and the case did not run
      if (!r.result?.message || again === 0) break;
      await sleep(500);
    }
    assert.equal(r.error?.code, "timeout", JSON.stringify(r));
    held = r.id;
    next = await evaluate(c, "Cases.Passes");
    if (!next.result) break;
  }
  return { held, next };
}

function failedAt(result, line) {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.ok(typeof result.error?.description === "string" && result.error.description !== "", JSON.stringify(result));
  if ("lineNumber" in result.error) assert.equal(result.error.lineNumber, line, JSON.stringify(result));
}

const printed = (c, text) => c.log.some((m) => m.event === "console.line" && m.params.line.text === text);

test("a test case that passes answers ok, and what it prints goes to the console", async (t) => {
  if (skipUnless(t)) return;
  const { c } = run;
  assert.deepEqual(await runCase(c, "Cases.Passes"), { ok: true });
  if (lacks(run.hello, "console.line").length) return;
  await c.take((m) => m.event === "console.line" && m.params.line.text === "case: passes", { timeout: RUN_MS, what: "the case's line" });
});

test("a failed assertion and a run-time error answer their error, end their own case only and pause nothing", async (t) => {
  if (skipUnless(t)) return;
  const { c } = run;
  failedAt(await runCase(c, "Cases.Asserts"), ASSERT_LINE);
  failedAt(await runCase(c, "Cases.Raises"), RAISE_LINE);
  assert.deepEqual(await runCase(c, "Cases.Passes"), { ok: true });
  // an event of the cases would come by then
  await sleep(500);
  assert.ok(!printed(c, "case: after the assertion") && !printed(c, "case: after the error"), c.raw.join(" | "));
  assert.deepEqual(c.log.filter((m) => /^(run|debugger)\./.test(m.event ?? "")), []);
  if (lacks(run.hello, "debugger.get").length) return;
  const g = (await c.request("debugger.get", {})).result;
  assert.equal(g?.paused, false, JSON.stringify(g));
  assert.equal(g.errorPanel, null, JSON.stringify(g));
});

test("a test case that does not exist answers a message and no error", async (t) => {
  if (skipUnless(t)) return;
  const r = await evaluate(run.c, "Cases.NoSuchCase");
  assert.equal(r.result?.ok, false, JSON.stringify(r));
  assert.ok(typeof r.result.message === "string" && r.result.message !== "", JSON.stringify(r));
  assert.ok(!("error" in r.result), JSON.stringify(r));
});

test("a test case that outlasts its timeout is answered timeout, and keeps actions busy until it ends", async (t) => {
  if (skipUnless(t)) return;
  const { c } = run;
  const { held, next } = await outlast(c, "Cases.Lasts");
  let r = next;
  assert.equal(r.error?.code, "busy", JSON.stringify(r));
  assert.equal(r.error.data?.id, held, JSON.stringify(r));
  // a read is answered meanwhile
  assert.ok((await c.request("ide.get", {})).result);
  const deadline = Date.now() + RUN_MS;
  while (r.error?.code === "busy" && Date.now() < deadline) {
    await sleep(100);
    r = await evaluate(c, "Cases.Passes");
  }
  assert.ok(r.result, `the actions stayed busy: ${JSON.stringify(r)}`);
  assert.deepEqual(await runCase(c, "Cases.Passes"), { ok: true });
});

test("a breakpoint in a test case does not pause it", async (t) => {
  if (skipUnless(t, "project.files", "debugger.setBreakpoint", "debugger.clearBreakpoints", "debugger.get")) return;
  const { c } = run;
  const r = await c.request("debugger.setBreakpoint", { file: await filePath(c, "Cases.twin"), line: PASSES_LINE });
  assert.equal(r.result?.breakpoints.length, 1, JSON.stringify(r));
  try {
    assert.deepEqual(await runCase(c, "Cases.Passes"), { ok: true });
    const g = (await c.request("debugger.get", {})).result;
    assert.equal(g?.paused, false, JSON.stringify(g));
  } finally {
    await c.request("debugger.clearBreakpoints", {});
  }
});

test("compiler.restart ends a test case that has timed out, and the next case runs in the new compiler", async (t) => {
  if (skipUnless(t, "compiler.restart")) return;
  const { c } = run;
  let { next: r } = await outlast(c, "Cases.Hangs");
  assert.equal(r.error?.code, "busy", JSON.stringify(r));
  r = await c.request("compiler.restart", { timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
  assert.ok(r.result && "pid" in r.result, JSON.stringify(r));
  assert.deepEqual(await runCase(c, "Cases.Passes"), { ok: true });
});
