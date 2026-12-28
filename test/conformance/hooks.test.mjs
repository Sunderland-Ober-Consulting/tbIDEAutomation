// The test hooks (SPEC.md section 5.17), over the fixture project opened on the command line:
// test.showNotification and the notification it shows; test.setRecentlyClosedTabs and
// editor.tabs; test.holdStage's check, and the loadProject and startCompiler holds, each released
// by test.releaseStage while the action it holds runs; test.compilerEndpoints; test.holdResponse's
// checks and test.releaseResponses; and, last, since a compiler it ends restarts, test.killCompiler,
// refused for a compiler with no pid.
// An IDE that does not list what a case needs skips it, and a stage it cannot hold skips that case.
// Each case puts back what it changed.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject } from "./lib/project.mjs";

const ACTION_MS = 60000;
// How long a held action is watched to see that it does not finish.
const HELD_MS = 500;
const CHANNELS = ["root", "fs", "debugger", "language", "formImage", "liveBackup"];

let stage = null;
let run = null;
let failed = null;

before(async () => {
  stage = stageProject();
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, "project.get").length) await loadedProject(run.c);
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
  return skipsFor(t, run?.hello, failed, ...names);
}

const act = (method, params) => run.c.request(method, params, { timeout: ACTION_MS });

// Whether the answer to the request with this id has come.
const answered = (id) => run.c.log.some((m) => m.id === id && !("method" in m));

// Holds the stage, or skips the case when the IDE cannot hold it; true when held.
async function hold(t, stageName) {
  const r = await act("test.holdStage", { stage: stageName });
  if (r.error?.code === "refused") {
    t.skip(`the IDE cannot hold ${stageName}: ${r.error.message}`);
    return false;
  }
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  return true;
}

test("test.showNotification shows a notification that notification.list gives, and text is required", async (t) => {
  if (skipUnless(t, "test.showNotification", "notification.list", "notification.dismiss", "notification.shown")) return;
  const { c } = run;
  await c.request("subscribe", { events: ["notification.shown"] });
  let handle = null;
  try {
    const r = await act("test.showNotification", { text: "tbia notice", buttons: ["tbia OK"] });
    assert.ok(Number.isInteger(r.result?.handle), JSON.stringify(r));
    handle = r.result.handle;
    const e = await c.event("notification.shown");
    assert.deepEqual(e.params, { handle, text: "tbia notice" });
    const list = (await c.request("notification.list", {})).result.notifications;
    const n = list.find((x) => x.handle === handle);
    assert.ok(n, JSON.stringify(list));
    assert.equal(n.text, "tbia notice");
    assert.deepEqual(n.buttons, ["tbia OK"]);
    const bad = await act("test.showNotification", {});
    assert.equal(bad.error?.code, "invalidParams", JSON.stringify(bad));
    assert.deepEqual(bad.error.data, { member: "text" });
  } finally {
    await c.request("unsubscribe", { events: ["notification.shown"] });
    if (handle !== null) await act("notification.dismiss", { handle });
  }
  const after = (await c.request("notification.list", {})).result.notifications;
  assert.ok(!after.some((x) => x.handle === handle), JSON.stringify(after));
});

test("test.setRecentlyClosedTabs sets editor.tabs' recentlyClosed, and files is required", async (t) => {
  if (skipUnless(t, "test.setRecentlyClosedTabs", "editor.tabs")) return;
  const { c } = run;
  const was = (await c.request("editor.tabs", {})).result.recentlyClosed;
  try {
    const files = ["/tbia/One.twin", "/tbia/Two.twin"];
    let r = await act("test.setRecentlyClosedTabs", { files });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    assert.deepEqual((await c.request("editor.tabs", {})).result.recentlyClosed, files);
    r = await act("test.setRecentlyClosedTabs", {});
    assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
    assert.deepEqual(r.error.data, { member: "files" });
  } finally {
    await act("test.setRecentlyClosedTabs", { files: was });
  }
});

test("test.holdStage takes only the stages of section 5.17, and test.releaseStage with nothing held answers", async (t) => {
  if (skipUnless(t, "test.holdStage", "test.releaseStage")) return;
  let r = await act("test.holdStage", { stage: "tbiaNoSuchStage" });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.deepEqual(r.error.data, { member: "stage" });
  r = await act("test.holdStage", {});
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  r = await act("test.releaseStage", {});
  assert.deepEqual(r.result, {}, JSON.stringify(r));
});

test("test.holdStage loadProject holds project.open until test.releaseStage, which runs beside it", async (t) => {
  if (skipUnless(t, "test.holdStage", "test.releaseStage", "project.open", "project.get")) return;
  const { c } = run;
  const path = (await loadedProject(c)).path;
  if (!(await hold(t, "loadProject"))) return;
  const id = 990001;
  const opened = c.request("project.open", { path }, { id, timeout: ACTION_MS });
  try {
    await sleep(HELD_MS);
    assert.ok(!answered(id), "project.open finished while its stage was held");
  } finally {
    const r = await c.request("test.releaseStage", {});
    assert.deepEqual(r.result, {}, JSON.stringify(r));
  }
  const r = await opened;
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  assert.equal((await loadedProject(c)).path, path);
});

test("test.holdStage startCompiler holds compiler.restart, with compiler.get starting, until test.releaseStage", async (t) => {
  if (skipUnless(t, "test.holdStage", "test.releaseStage", "compiler.restart", "compiler.get")) return;
  const { c } = run;
  if (!(await hold(t, "startCompiler"))) return;
  const id = 990002;
  const restarted = c.request("compiler.restart", {}, { id, timeout: ACTION_MS });
  try {
    await sleep(HELD_MS);
    assert.ok(!answered(id), "compiler.restart finished while its stage was held");
    assert.equal((await c.request("compiler.get", {})).result.state, "starting");
  } finally {
    const r = await c.request("test.releaseStage", {});
    assert.deepEqual(r.result, {}, JSON.stringify(r));
  }
  const r = await restarted;
  assert.ok(r.result && "pid" in r.result, JSON.stringify(r));
});

test("test.compilerEndpoints gives the compiler's channels by name", async (t) => {
  if (skipUnless(t, "test.compilerEndpoints")) return;
  const r = await act("test.compilerEndpoints", {});
  assert.ok(Array.isArray(r.result?.channels), JSON.stringify(r));
  for (const ch of r.result.channels) {
    assert.ok(CHANNELS.includes(ch.name), JSON.stringify(ch));
    assert.equal(typeof ch.url, "string", JSON.stringify(ch));
    if ("key" in ch) assert.equal(typeof ch.key, "string", JSON.stringify(ch));
  }
});

test("test.holdResponse checks the channel, the method and the count, and test.releaseResponses with nothing held releases none", async (t) => {
  if (skipUnless(t, "test.holdResponse", "test.releaseResponses")) return;
  let r = await act("test.holdResponse", { channel: "tbiaNoSuchChannel", method: "x" });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.deepEqual(r.error.data, { member: "channel" });
  r = await act("test.holdResponse", { channel: "language", method: "" });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.deepEqual(r.error.data, { member: "method" });
  r = await act("test.holdResponse", { channel: "language", method: "x", count: 0 });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.deepEqual(r.error.data, { member: "count" });
  r = await act("test.releaseResponses", {});
  assert.deepEqual(r.result, { released: 0 }, JSON.stringify(r));
});

test("test.killCompiler is refused for a compiler with no pid, and ends one with a pid as a crash", async (t) => {
  if (skipUnless(t, "test.killCompiler", "compiler.get")) return;
  const { c } = run;
  const before = (await c.request("compiler.get", {})).result;
  if (before.pid === null) {
    t.diagnostic("the compiler has no pid: the refused path");
    const r = await act("test.killCompiler", {});
    assert.equal(r.error?.code, "refused", JSON.stringify(r));
    return;
  }
  if (skipUnless(t, "compiler.crashed")) return;
  await c.request("subscribe", { events: ["compiler.crashed"] });
  try {
    const r = await act("test.killCompiler", {});
    assert.deepEqual(r.result, { pid: before.pid }, JSON.stringify(r));
    const e = await c.event("compiler.crashed", { timeout: ACTION_MS });
    assert.equal(e.params.pid, before.pid, JSON.stringify(e));
    // Section 3.6: the crashes counted towards Safe Mode, this one included.
    assert.ok(Number.isInteger(e.params.restarts) && e.params.restarts >= 1, JSON.stringify(e));
    t.diagnostic(`killed the compiler with pid ${before.pid}: restarts ${e.params.restarts}`);
  } finally {
    await c.request("unsubscribe", { events: ["compiler.crashed"] });
  }
});
