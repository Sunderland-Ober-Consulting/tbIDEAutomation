// The build domain (SPEC.md section 5.10), over the fixture project BuildDemo, opened on the command line:
// build.get before any build; build.start answered {started: true}, with build.started and
// build.ended, and build.get's last equal to build.ended with its phases; a build of a project with
// an error ends with ok false and no output; a bad kind is invalidParams; and console.execute raises
// no run.* event. A build with a [RunAfterBuild] procedure is afterbuild.test.mjs's. An IDE that does
// not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { stageProject, mainPath, lf, BUILD_PROJECT } from "./lib/project.mjs";

const COMPILE_MS = 60000;
const BUILD_MS = 120000;

let stage = null;
let run = null;
let failed = null;
let main = null;

before(async () => {
  stage = stageProject(BUILD_PROJECT);
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, "build.start", "build.get", "build.started", "build.ended").length) {
      projectReady();
      if (!lacks(run.hello, "project.files").length) main = await mainPath(run.c);
      assert.deepEqual((await run.c.request("subscribe", { events: ["build.*"] })).result, {});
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

// ready waits for a project named on the command line to load (SPEC.md 3.4), and names it.
function projectReady() {
  assert.ok(typeof run.ready?.project === "string" && run.ready.project !== "", `ready names no project: ${JSON.stringify(run.ready)}`);
}

function skipUnless(t, ...names) {
  return skipsFor(t, run?.hello, failed, "build.start", "build.get", "build.started", "build.ended", ...names);
}

// wait.idle for what build.start needs: the compiler, and the licence, which can be validated after
// the first compile has settled, and no box over the UI.
async function compilerIdle(c) {
  const r = await c.request("wait.idle", { for: ["compiler", "licence", "unlocked"], timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
  assert.equal(r.result?.idle, true, JSON.stringify(r));
}

// Starts a build and answers its build.ended, once build.start has answered {started: true} and
// build.started has come.
async function build(c, kind = "build") {
  const r = await c.request("build.start", kind === "build" ? {} : { kind }, { timeout: BUILD_MS });
  assert.deepEqual(r.result, { started: true }, JSON.stringify(r));
  const started = await c.event("build.started", { timeout: BUILD_MS });
  assert.deepEqual(started.params, { kind });
  const ended = await c.event("build.ended", { timeout: BUILD_MS });
  assert.equal(ended.params.kind, kind, JSON.stringify(ended));
  return ended;
}

function shapeOfEnded(p) {
  assert.equal(typeof p.ok, "boolean", JSON.stringify(p));
  assert.ok(p.output === null || typeof p.output === "string", JSON.stringify(p));
  assert.ok(p.refusal === null || typeof p.refusal === "string", JSON.stringify(p));
  assert.ok(Array.isArray(p.log) && p.log.every((l) => typeof l === "string"), JSON.stringify(p));
}

test("build.get answers last: null before any build", async (t) => {
  if (skipUnless(t)) return;
  const r = await run.c.request("build.get", {});
  assert.deepEqual(r.result, { last: null }, JSON.stringify(r));
});

test("build.start with a kind it does not have is invalidParams", async (t) => {
  if (skipUnless(t)) return;
  const r = await run.c.request("build.start", { kind: "link" });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.equal(r.error.data?.member, "kind");
});

test("a build answers started, raises build.started and build.ended, and build.get gives it with its phases", async (t) => {
  if (skipUnless(t)) return;
  const { c } = run;
  const ended = await build(c);
  shapeOfEnded(ended.params);
  assert.equal(ended.params.ok, true, JSON.stringify(ended));
  assert.equal(typeof ended.params.output, "string", JSON.stringify(ended));
  assert.ok(existsSync(ended.params.output), `the build's output ${ended.params.output} does not exist`);
  assert.equal(ended.params.refusal, null);
  assert.ok(!("phases" in ended.params), JSON.stringify(ended));
  const last = (await c.request("build.get", {})).result.last;
  const { phases, ...rest } = last;
  assert.deepEqual(rest, ended.params);
  assert.ok(Array.isArray(phases), JSON.stringify(last));
  for (const p of phases) {
    assert.equal(typeof p.name, "string", JSON.stringify(p));
    assert.ok(Number.isInteger(p.ms) && p.ms >= 0, JSON.stringify(p));
  }
});

test("a clean answers started and ends with kind clean", async (t) => {
  if (skipUnless(t)) return;
  const ended = await build(run.c, "clean");
  shapeOfEnded(ended.params);
  const last = (await run.c.request("build.get", {})).result.last;
  assert.equal(last.kind, "clean");
});

test("a build of a project with an error ends with ok false and no output", async (t) => {
  if (skipUnless(t, "project.files", "editor.open", "editor.text", "editor.replace", "editor.undoTo")) return;
  const { c } = run;
  const o = await c.request("editor.open", { file: main }, { timeout: 30000 });
  assert.ok(o.result, `editor.open: ${JSON.stringify(o)}`);
  const before = (await c.request("editor.text", { file: main })).result;
  const old = lf(before.text).split("\n")[2];
  const r = await c.request(
    "editor.replace",
    { range: { start: { file: main, line: 3, column: 1 }, end: { file: main, line: 3, column: old.length + 1 } }, text: "        Call NoSuchProcedure" },
    { timeout: 30000 },
  );
  assert.ok(Number.isInteger(r.result?.version), JSON.stringify(r));
  try {
    await compilerIdle(c);
    const ended = await build(c);
    shapeOfEnded(ended.params);
    assert.equal(ended.params.ok, false, JSON.stringify(ended));
    assert.equal(ended.params.output, null, JSON.stringify(ended));
  } finally {
    const u = await c.request("editor.undoTo", { version: before.version }, { timeout: 30000 });
    assert.equal(u.result?.version, before.version, JSON.stringify(u));
    await compilerIdle(c);
  }
});

test("console.execute raises no run.started and no run.ended", async (t) => {
  if (skipUnless(t, "run.started", "run.ended", "console.execute")) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["run.*"] })).result, {});
  const r = await c.request("console.execute", { text: "Hello" }, { timeout: BUILD_MS });
  assert.ok(r.result?.lines?.some((l) => l.text === "Hello"), JSON.stringify(r));
  // the answer comes at the run's end; an event of the run would come by then or just after
  await sleep(500);
  const events = c.log.filter((m) => m.event?.startsWith("run."));
  assert.deepEqual(events, []);
});
