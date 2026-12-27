// Framing (SPEC.md sections 2 and 10): an unknown method, a method not served, an unknown member,
// the id as written, a \r before the \n, invalidParams and its member, the names hello lists, and
// seq without a gap. One IDE serves every case; the seq case comes last, since it reads them all.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connect } from "./lib/client.mjs";
import { startIde, stopIde } from "./lib/ide.mjs";
import { methods, events, features } from "./lib/catalogue.mjs";

let ide = null;
let c = null;
let hello = null;

before(async () => {
  ide = await startIde();
  c = await connect(ide.pipe);
  hello = await c.event("hello");
  // an unknown member of configure is ignored
  const r = await c.request("configure", { zzzUnknown: 1 });
  assert.ok(r.result, JSON.stringify(r));
  await c.event("ready", { timeout: 60000 });
});

after(async () => {
  c?.close();
  await stopIde(ide);
});

test("an unknown method is unknownMethod", async () => {
  const r = await c.request("nothing.here");
  assert.equal(r.error?.code, "unknownMethod", JSON.stringify(r));
});

test("a method the protocol has and the IDE does not list is unsupported, naming the capability", async (t) => {
  const caps = new Set(hello.params.capabilities);
  const absent = [...methods].sort().find((m) => !caps.has(m));
  if (!absent) return t.skip("the IDE lists every method of the protocol");
  const r = await c.request(absent);
  assert.equal(r.error?.code, "unsupported", `${absent}: ${JSON.stringify(r)}`);
  assert.equal(typeof r.error.data?.capability, "string", `${absent}: ${JSON.stringify(r)}`);
});

test("every name hello lists is a method, an event or a feature token of the protocol", () => {
  const strange = hello.params.capabilities.filter((n) => !methods.has(n) && !events.has(n) && !features.has(n));
  assert.deepEqual(strange, []);
  const twice = hello.params.capabilities.filter((n, i, all) => all.indexOf(n) !== i);
  assert.deepEqual(twice, [], "a name is listed twice");
});

test("an unknown member is ignored", async () => {
  const r = await c.request("ide.get", { zzzUnknown: [1, 2] });
  assert.ok(r.result, JSON.stringify(r));
  c.sendLine('{"id":"envelope","method":"ide.get","zzzLater":{"a":1}}');
  const e = await c.take((m) => m.id === "envelope", { what: "the answer to a request with an unknown member" });
  assert.ok(e.result, JSON.stringify(e));
});

test("a \\r before the \\n is allowed", async () => {
  c.sendLine('{"id":"cr","method":"ide.get"}\r');
  const r = await c.take((m) => m.id === "cr", { what: "the answer to a line ended by \\r\\n" });
  assert.ok(r.result, JSON.stringify(r));
});

test("invalidParams names the member", async () => {
  for (const [method, params, member] of [
    ["subscribe", { events: "registry.changed" }, "events"],
    ["subscribe", {}, "events"],
    ["unsubscribe", { events: [7] }, "events"],
    ["wait.idle", { timeout: "soon" }, "timeout"],
    ["wait.idle", { timeout: -1 }, "timeout"],
    ["wait.idle", { for: ["zzzNoCondition"] }, "for"],
    ["wait.event", {}, "event"],
    ["wait.change", { view: "ide.get" }, "from"],
  ]) {
    const r = await c.request(method, params);
    assert.equal(r.error?.code, "invalidParams", `${method} ${JSON.stringify(params)}: ${JSON.stringify(r)}`);
    assert.equal(r.error.data?.member, member, `${method} ${JSON.stringify(params)}: ${JSON.stringify(r)}`);
  }
});

test("answers carry the id as written", async () => {
  for (const id of ["two", 3.5, { n: [1, "a,b"] }, -12]) {
    const r = await c.request("ide.get", undefined, { id });
    assert.deepEqual(r.id, id);
    assert.ok(r.result);
  }
  const at = c.raw.length;
  c.sendLine('{"method":"ide.get","id":1.50}');
  await c.take((m) => m.id === 1.5);
  assert.ok(c.raw.slice(at).some((l) => l.startsWith('{"id":1.50,')), c.raw.slice(at).join(" | "));
});

test("seq has no gap: hello is 1, and each event the next", async () => {
  const seqs = c.log.filter((m) => "event" in m).map((m) => m.seq);
  assert.deepEqual(
    seqs,
    seqs.map((_, i) => i + 1),
  );
});
