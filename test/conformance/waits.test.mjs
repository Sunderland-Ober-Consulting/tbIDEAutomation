// Waits and time limits (SPEC.md sections 2, 5.15 and 6): a wait that can say what it waited for
// did not come answers with that result at its timeout; any other request past its timeout is
// answered timeout with the ide view; wait.event sees an event the client has not subscribed to;
// reads run beside a wait; each view read twice between two wait.idle is identical (section 11,
// determinism). One IDE serves every case.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks } from "./lib/ide.mjs";

const KEY = "HKEY_CURRENT_USER\\Software\\tbia-conformance";
// How late an answer may come after its timeout: room for a loaded machine, not for the IDE.
const LATE_MS = 5000;

let run = null;

before(async () => {
  run = await readyIde((hello) => (lacks(hello, "registry").length ? {} : { registry: { tree: {} } }));
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
});

// A request and how long its answer took.
async function timed(method, params, options = {}) {
  const started = Date.now();
  const r = await run.c.request(method, params, { timeout: (params?.timeout ?? 30000) + LATE_MS, ...options });
  return { r, ms: Date.now() - started };
}

function skipUnless(t, ...names) {
  const missing = lacks(run.hello, ...names);
  if (missing.length) {
    t.skip(`the IDE does not serve ${missing.join(", ")}`);
    return true;
  }
  return false;
}

test("wait.event answers timedOut at its timeout", async () => {
  const { r, ms } = await timed("wait.event", { event: "ide.internalError", timeout: 500 });
  assert.deepEqual(r.result, { timedOut: true }, JSON.stringify(r));
  assert.ok(ms >= 450, `answered after ${ms} ms`);
});

test("wait.event sees an event the client has not subscribed to, which is not delivered", async (t) => {
  if (skipUnless(t, "registry", "registry.write", "registry.changed")) return;
  const { c } = run;
  let answered = null;
  const waiting = c
    .request("wait.event", { event: "registry.changed", timeout: 10000 }, { timeout: 10000 + LATE_MS })
    .then((r) => (answered = r));
  // SPEC.md does not say the wait is taken before a write sent after it, so write until it answers
  for (let n = 1; !answered && n <= 40; n++) {
    const w = await c.request("registry.write", { key: KEY, name: `waited${n}`, value: "w" });
    assert.deepEqual(w.result, {}, JSON.stringify(w));
    await Promise.race([waiting, new Promise((resolve) => setTimeout(resolve, 250))]);
  }
  const r = await waiting;
  assert.equal(r.result?.event, "registry.changed", JSON.stringify(r));
  assert.match(r.result.params.name, /^waited\d+$/);
  assert.deepEqual(r.result.params.value, "w");
  assert.equal(
    c.log.filter((m) => m.event === "registry.changed").length,
    0,
    "registry.changed was delivered unsubscribed",
  );
});

test("a request past its timeout is answered timeout, with the ide view", async (t) => {
  if (skipUnless(t, "wait.frames")) return;
  // no IDE presents a million frames in half a second
  const { r, ms } = await timed("wait.frames", { count: 1000000, timeout: 500 });
  assert.equal(r.error?.code, "timeout", JSON.stringify(r));
  assert.equal(r.error.data?.state?.ready, true, JSON.stringify(r));
  assert.equal(typeof r.error.data.state.responsive, "boolean", JSON.stringify(r));
  assert.ok(ms >= 450, `answered after ${ms} ms`);
});

test("wait.idle holds for ui once a still IDE is ready", async () => {
  const { r } = await timed("wait.idle", { for: ["ui"], quietMs: 100, timeout: 20000 });
  assert.ok(r.result, JSON.stringify(r));
  assert.equal(r.result.idle, true, JSON.stringify(r));
  assert.ok(Number.isInteger(r.result.frame), JSON.stringify(r));
  assert.deepEqual(r.result.pending, []);
});

test("wait.change answers at once for a version that is not the view's, and changed false at its timeout", async () => {
  const first = await timed("wait.change", { view: "ide.get", from: -1, timeout: 5000 });
  assert.equal(first.r.result?.changed, true, JSON.stringify(first.r));
  assert.ok(Number.isInteger(first.r.result.version), JSON.stringify(first.r));
  assert.ok(first.ms < 4000, `answered after ${first.ms} ms`);
  const { r, ms } = await timed("wait.change", { view: "ide.get", from: first.r.result.version, timeout: 500 });
  // a still IDE's ide view does not change in half a second
  assert.deepEqual(r.result, { version: first.r.result.version, changed: false }, JSON.stringify(r));
  assert.ok(ms >= 450, `answered after ${ms} ms`);
});

test("a read is answered while a wait runs", async () => {
  const { c } = run;
  const since = Date.now();
  const waiting = c.request("wait.event", { event: "ide.internalError", timeout: 3000 }, { timeout: 3000 + LATE_MS });
  const read = await c.request("ide.get");
  assert.ok(read.result, JSON.stringify(read));
  assert.ok(Date.now() - since < 2000, `ide.get waited:\n${c.traffic(since)}`);
  const w = await waiting;
  const answers = c.log.filter((m) => "id" in m && !("event" in m));
  const at = (id) => answers.findIndex((m) => m.id === id);
  assert.ok(at(read.id) < at(w.id), `ide.get was answered after wait.event:\n${c.traffic(since)}`);
});

// The reads a still IDE answers the same way each time, when it serves them, with no project open.
const VIEWS = ["ide.get", "window.get", "registry.read", "settings.get", "options.get", "keymap.get", "theme.get", "theme.list", "layout.get", "dialog.list", "notification.list", "command.list", "menu.bar", "menu.items", "element.tree"];

test("each view read twice between two wait.idle is identical", async () => {
  const { c } = run;
  const views = VIEWS.filter((v) => !lacks(run.hello, v).length);
  const idle = async () => {
    const { r } = await timed("wait.idle", { for: ["ui"], quietMs: 100, timeout: 20000 });
    assert.equal(r.result?.idle, true, JSON.stringify(r));
  };
  const readAll = async () => {
    const out = {};
    for (const v of views) {
      const r = await c.request(v, {});
      assert.ok(r.result, `${v}: ${JSON.stringify(r)}`);
      out[v] = r.result;
    }
    return out;
  };
  await idle();
  const first = await readAll();
  const second = await readAll();
  await idle();
  for (const v of views) assert.deepEqual(second[v], first[v], `${v} changed between two reads of a still IDE`);
});
