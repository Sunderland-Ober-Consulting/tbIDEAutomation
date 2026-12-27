// Framing (SPEC.md section 2): an unknown method, an unknown member, the id as written, and seq
// without a gap. One IDE serves every case.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connect } from "./lib/client.mjs";
import { startIde, stopIde } from "./lib/ide.mjs";

let ide = null;
let c = null;

before(async () => {
  ide = await startIde();
  c = await connect(ide.pipe);
  await c.event("hello");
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

test("an unknown member is ignored", async () => {
  const r = await c.request("ide.get", { zzzUnknown: [1, 2] });
  assert.ok(r.result, JSON.stringify(r));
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
