// The embedded browsers (SPEC.md section 5.16, web.*): web.frames' members; web.devtools' allow-list,
// refusing what is not on it with webRefused, its param checks, and DOM.getDocument passed through;
// web.subscribe's checks; and web.navigate of the Webpage pane, with the browser's events as
// web.event while the frame's list holds them and none once it is empty, and its refusal of a frame
// of another kind. An IDE that does not list what a case needs skips it, as does one with no frame
// of the kind a case needs. Each case puts back what it changed.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, setUpFailed, skipsFor } from "./lib/ide.mjs";

const ACTION_MS = 60000;
const KINDS = ["webpagePane", "toolWindow", "addinElement"];
// Methods SPEC.md names as refused, and names of allowed ones in the wrong case.
const REFUSED = [
  "Runtime.evaluate",
  "Debugger.enable",
  "Network.enable",
  "Fetch.enable",
  "Page.navigate",
  "Page.reload",
  "Page.addScriptToEvaluateOnNewDocument",
  "Emulation.setDeviceMetricsOverride",
  "DOM.setAttributeValue",
  "DOM.setOuterHTML",
  "DOM.removeNode",
  "DOM.setNodeValue",
  "DOM.setFileInputFiles",
  "DOM.resolveNode",
  "DOM.requestNode",
  "dom.getDocument",
  "DOM.GetDocument",
];

let run = null;
let failed = null;

before(async () => {
  try {
    run = await readyIde();
  } catch (e) {
    failed = await setUpFailed(e, run);
  }
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
});

function skipUnless(t, ...names) {
  return skipsFor(t, run?.hello, failed, ...names);
}

async function frames() {
  const r = await run.c.request("web.frames", {});
  assert.ok(Array.isArray(r.result?.frames), JSON.stringify(r));
  return r.result.frames;
}

// A frame, of the kind when given, or null after skipping the case.
async function someFrame(t, kind) {
  const f = (await frames()).find((x) => !kind || x.kind === kind);
  if (!f) t.skip(kind ? `the IDE shows no frame of kind ${kind}` : "the IDE shows no frame");
  return f ?? null;
}

const devtools = (frame, method, params) =>
  run.c.request("web.devtools", params === undefined ? { frame, method } : { frame, method, params });

test("web.frames gives each frame's id, host, url, bounds and kind, the ids distinct", async (t) => {
  if (skipUnless(t, "web.frames", "web")) return;
  const list = await frames();
  for (const f of list) {
    assert.equal(typeof f.id, "string", JSON.stringify(f));
    assert.ok(Number.isInteger(f.host), JSON.stringify(f));
    assert.equal(typeof f.url, "string", JSON.stringify(f));
    assert.ok(KINDS.includes(f.kind), JSON.stringify(f));
    if (f.bounds !== null) for (const k of ["x", "y", "w", "h"]) assert.equal(typeof f.bounds[k], "number", JSON.stringify(f));
  }
  assert.equal(new Set(list.map((f) => f.id)).size, list.length, JSON.stringify(list));
});

test("web.devtools refuses a method outside the allow-list with webRefused {method}", async (t) => {
  if (skipUnless(t, "web.frames", "web.devtools")) return;
  const f = await someFrame(t);
  if (!f) return;
  for (const method of REFUSED) {
    const r = await devtools(f.id, method, {});
    assert.equal(r.error?.code, "webRefused", `${method}: ${JSON.stringify(r)}`);
    assert.deepEqual(r.error.data, { method });
  }
});

test("web.devtools checks frame, method and params", async (t) => {
  if (skipUnless(t, "web.frames", "web.devtools")) return;
  const none = await devtools("tbia-no-such-frame", "DOM.getDocument");
  assert.equal(none.error?.code, "noSuchElement", JSON.stringify(none));
  assert.deepEqual(none.error.data, { frame: "tbia-no-such-frame" });
  const f = await someFrame(t);
  if (!f) return;
  const noMethod = await run.c.request("web.devtools", { frame: f.id });
  assert.equal(noMethod.error?.code, "invalidParams", JSON.stringify(noMethod));
  assert.deepEqual(noMethod.error.data, { member: "method" });
  const noFrame = await run.c.request("web.devtools", { method: "DOM.getDocument" });
  assert.equal(noFrame.error?.code, "invalidParams", JSON.stringify(noFrame));
  assert.deepEqual(noFrame.error.data, { member: "frame" });
  const badParams = await devtools(f.id, "DOM.getDocument", [1]);
  assert.equal(badParams.error?.code, "invalidParams", JSON.stringify(badParams));
  assert.deepEqual(badParams.error.data, { member: "params" });
});

test("web.devtools passes DOM.getDocument through and answers the browser's result", async (t) => {
  if (skipUnless(t, "web.frames", "web.devtools")) return;
  const f = await someFrame(t);
  if (!f) return;
  const r = await devtools(f.id, "DOM.getDocument", { depth: 1 });
  assert.equal(r.result?.result?.root?.nodeType, 9, JSON.stringify(r));
  const bare = await devtools(f.id, "DOM.getDocument");
  assert.equal(bare.result?.result?.root?.nodeType, 9, JSON.stringify(bare));
});

test("web.subscribe takes events of the allow-list's domains, and refuses others with webRefused", async (t) => {
  if (skipUnless(t, "web.frames", "web.subscribe")) return;
  const f = await someFrame(t);
  if (!f) return;
  const { c } = run;
  try {
    for (const method of ["Runtime.consoleAPICalled", "Network.*", "Debugger.paused", "DOM", "DOM.", "*"]) {
      const r = await c.request("web.subscribe", { frame: f.id, events: [method] });
      assert.equal(r.error?.code, "webRefused", `${method}: ${JSON.stringify(r)}`);
      assert.deepEqual(r.error.data, { method });
    }
    const missing = await c.request("web.subscribe", { frame: f.id });
    assert.equal(missing.error?.code, "invalidParams", JSON.stringify(missing));
    assert.deepEqual(missing.error.data, { member: "events" });
    const none = await c.request("web.subscribe", { frame: "tbia-no-such-frame", events: [] });
    assert.equal(none.error?.code, "noSuchElement", JSON.stringify(none));
    assert.deepEqual(none.error.data, { frame: "tbia-no-such-frame" });
    const ok = await c.request("web.subscribe", { frame: f.id, events: ["DOM.*", "Page.loadEventFired", "CSS.*"] });
    assert.deepEqual(ok.result, {}, JSON.stringify(ok));
  } finally {
    await c.request("web.subscribe", { frame: f.id, events: [] });
  }
});

test("web.navigate takes the Webpage pane to the url, its events come as web.event while subscribed, and none after", async (t) => {
  if (skipUnless(t, "web.frames", "web.subscribe", "web.navigate", "web.event")) return;
  const f = await someFrame(t, "webpagePane");
  if (!f) return;
  const { c } = run;
  const url = "data:text/html,<title>tbia</title>";
  await c.request("subscribe", { events: ["web.event"] });
  try {
    const sub = await c.request("web.subscribe", { frame: f.id, events: ["Page.loadEventFired"] });
    assert.deepEqual(sub.result, {}, JSON.stringify(sub));
    const r = await c.request("web.navigate", { frame: f.id, url }, { timeout: ACTION_MS });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const e = await c.take((m) => m.event === "web.event" && m.params?.frame === f.id, { what: "a web.event of the pane" });
    assert.equal(e.params.method, "Page.loadEventFired", JSON.stringify(e));
    assert.equal(typeof e.params.params, "object", JSON.stringify(e));
    const now = (await frames()).find((x) => x.id === f.id);
    assert.equal(now?.url, url, JSON.stringify(now));
    assert.deepEqual((await c.request("web.subscribe", { frame: f.id, events: [] })).result, {});
    const seen = c.log.length;
    const back = await c.request("web.navigate", { frame: f.id, url: f.url }, { timeout: ACTION_MS });
    assert.deepEqual(back.result, {}, JSON.stringify(back));
    const late = c.log.slice(seen).filter((m) => m.event === "web.event" && m.params?.frame === f.id);
    assert.deepEqual(late, []);
  } finally {
    await c.request("web.subscribe", { frame: f.id, events: [] });
    await c.request("unsubscribe", { events: ["web.event"] });
    const cur = (await frames()).find((x) => x.id === f.id);
    if (cur && cur.url !== f.url) await c.request("web.navigate", { frame: f.id, url: f.url }, { timeout: ACTION_MS });
  }
});

test("web.navigate refuses a frame other than the Webpage pane, and an empty url", async (t) => {
  if (skipUnless(t, "web.frames", "web.navigate")) return;
  const { c } = run;
  const other = (await frames()).find((x) => x.kind !== "webpagePane");
  if (other) {
    const r = await c.request("web.navigate", { frame: other.id, url: "about:blank" }, { timeout: ACTION_MS });
    assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
    assert.deepEqual(r.error.data, { member: "frame" });
  }
  const pane = await someFrame(t, "webpagePane");
  if (!pane) return;
  const empty = await c.request("web.navigate", { frame: pane.id, url: "" }, { timeout: ACTION_MS });
  assert.equal(empty.error?.code, "invalidParams", JSON.stringify(empty));
  assert.deepEqual(empty.error.data, { member: "url" });
});
