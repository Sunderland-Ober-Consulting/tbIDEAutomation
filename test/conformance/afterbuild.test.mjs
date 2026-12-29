// A build with a [RunAfterBuild] procedure (SPEC.md section 5.10, "A build with a [RunAfterBuild]
// procedure"): build.ended comes once the build can no longer be refused, and run.started follows it.
// One case for each way that comes, each over a fixture project of its own opened on the command line:
//
//   AfterBuildPrints    at the procedure's first output, 3 s before its end
//   AfterBuildSilent    at the run's end, since the procedure prints nothing for 3 s
//   AfterBuildStops     at a pause, on an error raised before any output
//   AfterBuildRefused   at the refusal: LLVM refuses what the procedure reaches, and no run.* follows
//
// Each case starts an IDE, since a project's procedure is part of the project. An IDE that does not
// list what a case needs skips it, and once its hello is known, without starting another.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { stageProject } from "./lib/project.mjs";

const COMPILE_MS = 60000;
const BUILD_MS = 120000;
const RUN_MS = 60000;
// How long the fixtures' procedures pause, and what the cases take off it for the clocks' grain.
const PAUSE_MS = 3000;
const GRAIN_MS = 200;
// How long a case watches for an event that must not come.
const WATCH_MS = 1500;

const NEEDS = ["build.start", "build.get", "build.started", "build.ended", "run.started", "run.ended"];
const RAN = { what: "runAfterBuild" };

// The IDE's hello, once a case has seen it.
let seen = null;

// Runs `body` with a client of an IDE that has the fixture project named open and is ready to build.
async function withProject(t, name, body) {
  if (seen && lacks(seen, ...NEEDS).length) return void skipsFor(t, seen, null, ...NEEDS);
  const stage = stageProject(name);
  let run = null;
  let failed = null;
  try {
    try {
      run = await readyIde({}, { project: stage.open });
    } catch (e) {
      failed = await setUpFailed(e);
    }
    seen ??= run?.hello ?? failed?.hello;
    if (skipsFor(t, run?.hello, failed, ...NEEDS)) return;
    const { c } = run;
    assert.ok(run.ready?.project, `ready names no project: ${JSON.stringify(run.ready)}`);
    const events = ["build.*", "run.*"];
    if (serves("console.line")) events.push("console.line");
    assert.deepEqual((await c.request("subscribe", { events })).result, {});
    const conditions = ["compiler", "licence", "unlocked"];
    const r = await c.request("wait.idle", { for: conditions, timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
    assert.equal(r.result?.idle, true, JSON.stringify(r));
    await body(c);
  } finally {
    run?.c.close();
    await stopIde(run?.ide);
    stage.remove();
  }
}

const serves = (...names) => lacks(seen, ...names).length === 0;

// Starts a build and answers its build.ended's params, checked against build.get's last.
async function build(c) {
  const r = await c.request("build.start", {}, { timeout: BUILD_MS });
  assert.deepEqual(r.result, { started: true }, JSON.stringify(r));
  await c.event("build.started", { timeout: BUILD_MS });
  const ended = (await c.event("build.ended", { timeout: BUILD_MS })).params;
  const { phases, ...last } = (await c.request("build.get", {})).result.last;
  assert.ok(Array.isArray(phases));
  assert.deepEqual(last, ended);
  return ended;
}

// Where the event stands among the lines read, and when it was read; the event must have come once.
function indexOf(c, name) {
  const at = c.log.flatMap((m, i) => (m.event === name ? [i] : []));
  assert.equal(at.length, 1, `${name} came ${at.length} times: ${c.raw.join(" | ")}`);
  return at[0];
}
const timeOf = (c, name) => c.at[indexOf(c, name)];
const runEvents = (c) => c.log.filter((m) => m.event?.startsWith("run."));
const lineIndex = (c, text) => c.log.findIndex((m) => m.event === "console.line" && m.params.line.text === text);

// A build that was not refused: its file is there, and its log holds none of the procedure's lines.
function shapeOfSuccess(ended) {
  assert.equal(ended.kind, "build", JSON.stringify(ended));
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.equal(ended.refusal, null, JSON.stringify(ended));
  assert.ok(ended.output && existsSync(ended.output), `the build's output ${ended.output} does not exist`);
  assert.ok(ended.log.length > 0 && !ended.log.some((l) => l.includes("after:")), JSON.stringify(ended.log));
}

// The run's events came once each, after build.ended and in order, with `what` runAfterBuild.
function runFollowed(c) {
  assert.ok(indexOf(c, "build.ended") < indexOf(c, "run.started"), c.raw.join(" | "));
  assert.ok(indexOf(c, "run.started") < indexOf(c, "run.ended"), c.raw.join(" | "));
}

function ofTheProcedure(event) {
  assert.equal(event.params.what, RAN.what, JSON.stringify(event));
}

test("a [RunAfterBuild] procedure that prints ends the build at its first output, before its run ends", async (t) => {
  await withProject(t, "AfterBuildPrints", async (c) => {
    shapeOfSuccess(await build(c));
    ofTheProcedure(await c.event("run.started", { timeout: RUN_MS }));
    ofTheProcedure(await c.event("run.ended", { timeout: RUN_MS }));
    runFollowed(c);
    // the procedure pauses between its first line and its last
    const ms = timeOf(c, "run.ended") - timeOf(c, "build.ended");
    assert.ok(ms >= PAUSE_MS / 2, `build.ended came only ${ms} ms before run.ended`);
    if (serves("console.line")) {
      const last = await c.take((m) => m.event === "console.line" && m.params.line.text === "after: last", { timeout: RUN_MS, what: "the procedure's last line" });
      assert.equal(last.params.line.kind, "print");
      assert.ok(lineIndex(c, "after: first") >= 0, c.raw.join(" | "));
      assert.ok(indexOf(c, "build.ended") < lineIndex(c, "after: last"), c.raw.join(" | "));
    }
  });
});

test("a [RunAfterBuild] procedure that prints nothing holds build.ended until its run ends", async (t) => {
  await withProject(t, "AfterBuildSilent", async (c) => {
    shapeOfSuccess(await build(c));
    ofTheProcedure(await c.event("run.started", { timeout: RUN_MS }));
    ofTheProcedure(await c.event("run.ended", { timeout: RUN_MS }));
    runFollowed(c);
    const ms = timeOf(c, "build.ended") - timeOf(c, "build.started");
    assert.ok(ms >= PAUSE_MS - GRAIN_MS, `build.ended came ${ms} ms after build.started, before the procedure's ${PAUSE_MS} ms were over`);
  });
});

test("a [RunAfterBuild] procedure that pauses on an error ends the build at the pause, and its run stays open", async (t) => {
  await withProject(t, "AfterBuildStops", async (c) => {
    shapeOfSuccess(await build(c));
    ofTheProcedure(await c.event("run.started", { timeout: RUN_MS }));
    await sleep(WATCH_MS);
    assert.equal(runEvents(c).length, 1, `the run ended while it was paused: ${JSON.stringify(runEvents(c))}`);
    if (serves("debugger.get")) {
      const g = (await c.request("debugger.get", {})).result;
      assert.equal(g?.paused, true, JSON.stringify(g));
      assert.equal(g.reason, "error", JSON.stringify(g));
    }
    if (!serves("command.execute")) return;
    const r = await c.request("command.execute", { id: "tbDebug_Stop" });
    assert.deepEqual(r.result, { dispatched: true }, JSON.stringify(r));
    ofTheProcedure(await c.event("run.ended", { timeout: RUN_MS }));
    runFollowed(c);
  });
});

test("a build refused when its [RunAfterBuild] procedure starts ends with ok false and the refusal, and no run", async (t) => {
  await withProject(t, "AfterBuildRefused", async (c) => {
    const ended = await build(c);
    await sleep(WATCH_MS);
    // a later LLVM may take the statement: then the procedure runs, and nothing is refused
    if (lineIndex(c, "after: last") >= 0) return void t.skip("this compiler does not refuse AfterBuildRefused");
    assert.equal(ended.kind, "build", JSON.stringify(ended));
    assert.equal(ended.ok, false, JSON.stringify(ended));
    assert.ok(typeof ended.refusal === "string" && ended.refusal !== "", JSON.stringify(ended));
    assert.ok(ended.output && existsSync(ended.output), `output names the file written before the refusal: ${JSON.stringify(ended)}`);
    assert.deepEqual(runEvents(c), []);
    assert.equal(lineIndex(c, "after: first"), -1, c.raw.join(" | "));
  });
});
