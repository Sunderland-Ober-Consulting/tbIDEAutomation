// Subscriptions (SPEC.md section 2): nothing is delivered until subscribed to, a name or
// "<domain>.*" subscribes, unsubscribe stops it, events come in the order they happened, and an
// unknown name is invalidParams. registry.write raises the events, so the cases need the registry
// tree (section 3.3); an IDE that does not serve it skips them. One IDE serves every case.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { readyIde, stopIde, lacks } from "./lib/ide.mjs";

const KEY = "HKEY_CURRENT_USER\\Software\\tbia-conformance";
const TREE = { HKEY_CURRENT_USER: { Software: { "tbia-conformance": { "": { seed: "s" } } } } };
// How long the cases wait for an event that must not come, once the request that would raise it is
// answered.
const QUIET_MS = 500;

let run = null;
let missing = [];
let serial = 0;

before(async () => {
  run = await readyIde((hello) => (lacks(hello, "registry").length ? {} : { registry: { tree: TREE } }));
  missing = lacks(run.hello, "registry", "registry.write", "registry.changed");
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
});

// Writes a value of its own into KEY; answers the name written.
async function write(value = "v") {
  const name = `n${++serial}`;
  const r = await run.c.request("registry.write", { key: KEY, name, value });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  return name;
}

// The registry.changed lines delivered for `name`.
const deliveredFor = (name) => run.c.log.filter((m) => m.event === "registry.changed" && m.params?.name === name);

function skipUnlessServed(t) {
  if (missing.length) {
    t.skip(`the IDE does not serve ${missing.join(", ")}`);
    return true;
  }
  return false;
}

test("nothing is delivered before subscribe", async (t) => {
  if (skipUnlessServed(t)) return;
  const name = await write();
  await sleep(QUIET_MS);
  assert.deepEqual(deliveredFor(name), []);
});

test("an event subscribed to by name is delivered with its params, and unsubscribe stops it", async (t) => {
  if (skipUnlessServed(t)) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["registry.changed"] })).result, {});
  const name = await write("one");
  const e = await c.take((m) => m.event === "registry.changed" && m.params?.name === name, {
    what: "registry.changed",
  });
  assert.equal(e.params.key.toLowerCase(), KEY.toLowerCase());
  assert.deepEqual(e.params.value, "one");
  assert.deepEqual((await c.request("unsubscribe", { events: ["registry.changed"] })).result, {});
  const after = await write();
  await sleep(QUIET_MS);
  assert.deepEqual(deliveredFor(after), []);
});

test("<domain>.* subscribes every event of the domain", async (t) => {
  if (skipUnlessServed(t)) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["registry.*"] })).result, {});
  const name = await write();
  await c.take((m) => m.event === "registry.changed" && m.params?.name === name, { what: "registry.changed" });
  assert.deepEqual((await c.request("unsubscribe", { events: ["registry.*"] })).result, {});
  const after = await write();
  await sleep(QUIET_MS);
  assert.deepEqual(deliveredFor(after), []);
});

test("a deletion is delivered with value null", async (t) => {
  if (skipUnlessServed(t)) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["registry.changed"] })).result, {});
  try {
    const name = await write();
    await c.take((m) => m.event === "registry.changed" && m.params?.name === name, { what: "registry.changed" });
    const r = await c.request("registry.write", { key: KEY, name, value: null });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const gone = await c.take((m) => m.event === "registry.changed" && m.params?.name === name, {
      what: "registry.changed for the deletion",
    });
    assert.equal(gone.params.value, null);
  } finally {
    await c.request("unsubscribe", { events: ["registry.changed"] });
  }
});

test("events come in the order they happened", async (t) => {
  if (skipUnlessServed(t)) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["registry.changed"] })).result, {});
  try {
    // sent without waiting, so that the IDE takes them as one run
    const names = [1, 2, 3, 4, 5].map(() => `n${++serial}`);
    const answers = names.map((name, i) => c.request("registry.write", { key: KEY, name, value: String(i) }));
    for (const a of await Promise.all(answers)) assert.deepEqual(a.result, {}, JSON.stringify(a));
    const got = [];
    for (const name of names) {
      got.push(await c.take((m) => m.event === "registry.changed" && m.params?.name === name, { what: name }));
    }
    const seqs = got.map((m) => m.seq);
    assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b), `seq ${seqs.join(", ")} for ${names.join(", ")}`);
  } finally {
    await c.request("unsubscribe", { events: ["registry.changed"] });
  }
});

test("subscribe and unsubscribe refuse a name the protocol has not", async () => {
  for (const method of ["subscribe", "unsubscribe"]) {
    for (const name of ["zzz.nothing", "zzz.*", "registry"]) {
      const r = await run.c.request(method, { events: [name] });
      assert.equal(r.error?.code, "invalidParams", `${method} ${name}: ${JSON.stringify(r)}`);
      assert.equal(r.error.data?.member, "events");
    }
  }
});

test("seq has no gap over every event delivered", () => {
  const seqs = run.c.log.filter((m) => "event" in m).map((m) => m.seq);
  assert.deepEqual(
    seqs,
    seqs.map((_, i) => i + 1),
  );
});
