// The registry tree (SPEC.md sections 3.2, 3.3 and 5.1): the tree configure gives is the registry
// registry.read returns, with each value type; names compare without regard to case; registry.write
// sets and deletes; types outside the list and trees with two names differing in case are
// invalidParams; and nothing reaches the real registry. An IDE that does not list registry skips
// the cases.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { connect } from "./lib/client.mjs";
import { readyIde, startIde, stopIde, lacks } from "./lib/ide.mjs";

// A key no other run uses, so that the real registry can be checked for it.
const LEAF = `tbia-conformance-${process.pid}`;
const KEY = `HKEY_CURRENT_USER\\Software\\${LEAF}`;
const SEED = {
  "": {
    Text: "plain",
    Expand: { type: "REG_EXPAND_SZ", data: "%TEMP%\\x" },
    Dword: { type: "REG_DWORD", data: 4294967295 },
    Qword: { type: "REG_QWORD", data: "18446744073709551615" },
    Binary: { type: "REG_BINARY", data: "AAEC/w==" },
    Multi: { type: "REG_MULTI_SZ", data: ["one", "", "three"] },
  },
  Sub: { "": { Inner: "in" } },
};
const TREE = { HKEY_CURRENT_USER: { Software: { [LEAF]: SEED } } };

let run = null;
let missing = [];

before(async () => {
  run = await readyIde((hello) => (lacks(hello, "registry").length ? {} : { registry: { tree: TREE } }));
  missing = lacks(run.hello, "registry", "registry.read", "registry.write");
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
});

function skipUnlessServed(t) {
  if (missing.length) {
    t.skip(`the IDE does not serve ${missing.join(", ")}`);
    return true;
  }
  return false;
}

// A value with its type written out: a plain string is a REG_SZ (section 3.3).
const typed = (v) => (typeof v === "string" ? { type: "REG_SZ", data: v } : v);

// A RegistryKey with every value typed and every name lower case, so that two keys compare as the
// registry would compare them.
function canonical(key) {
  const out = {};
  for (const [name, member] of Object.entries(key)) {
    if (name === "") {
      out[""] = Object.fromEntries(Object.entries(member).map(([n, v]) => [n.toLowerCase(), typed(v)]));
    } else {
      out[name.toLowerCase()] = canonical(member);
    }
  }
  out[""] ??= {};
  return out;
}

async function read(key) {
  const r = await run.c.request("registry.read", key === undefined ? {} : { key });
  assert.ok(r.result?.tree, JSON.stringify(r));
  return r.result.tree;
}

test("registry.read returns the key configure gave, with every value type", async (t) => {
  if (skipUnlessServed(t)) return;
  assert.deepEqual(canonical(await read(KEY)), canonical(SEED));
  const whole = await read();
  const software = Object.entries(whole).find(([n]) => n.toLowerCase() === "hkey_current_user")?.[1];
  assert.ok(software, `no HKEY_CURRENT_USER in ${JSON.stringify(whole)}`);
});

test("key names compare without regard to case", async (t) => {
  if (skipUnlessServed(t)) return;
  assert.deepEqual(canonical(await read(KEY.toUpperCase())), canonical(SEED));
  assert.deepEqual(canonical(await read(`${KEY.toLowerCase()}\\SUB`)), canonical(SEED.Sub));
});

test("registry.write sets a value, makes a key, and deletes with null", async (t) => {
  if (skipUnlessServed(t)) return;
  const { c } = run;
  const w = (key, name, value) => c.request("registry.write", { key, name, value });
  for (const [name, value] of [
    ["NewText", "x"],
    ["NewDword", { type: "REG_DWORD", data: 7 }],
    ["", "default"],
  ]) {
    const r = await w(KEY, name, value);
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const values = canonical(await read(KEY))[""];
    assert.deepEqual(values[name.toLowerCase()], typed(value), `${name}: ${JSON.stringify(values)}`);
  }
  // a value written under a name differing in case replaces it
  assert.deepEqual((await w(KEY, "newtext", "y")).result, {});
  const values = (await read(KEY))[""];
  const names = Object.keys(values).filter((n) => n.toLowerCase() === "newtext");
  assert.equal(names.length, 1, JSON.stringify(values));
  assert.deepEqual(typed(values[names[0]]), typed("y"));
  // a key that does not exist yet
  assert.deepEqual((await w(`${KEY}\\Made\\Deep`, "v", "d")).result, {});
  assert.deepEqual(canonical(await read(`${KEY}\\Made\\Deep`))[""], { v: typed("d") });
  // null deletes
  assert.deepEqual((await w(KEY, "NewText", null)).result, {});
  assert.equal(canonical(await read(KEY))[""].newtext, undefined);
});

test("a value type outside the list is invalidParams", async (t) => {
  if (skipUnlessServed(t)) return;
  for (const value of [
    { type: "REG_NONE", data: "" },
    { type: "REG_LINK", data: "x" },
    { type: "REG_DWORD", data: "7" },
    { type: "REG_QWORD", data: 7 },
    { type: "REG_MULTI_SZ", data: "one" },
    7,
  ]) {
    const r = await run.c.request("registry.write", { key: KEY, name: "bad", value });
    assert.equal(r.error?.code, "invalidParams", `${JSON.stringify(value)}: ${JSON.stringify(r)}`);
  }
  assert.equal(canonical(await read(KEY))[""].bad, undefined);
});

test("nothing reaches the real registry", async (t) => {
  if (skipUnlessServed(t)) return;
  assert.deepEqual((await run.c.request("registry.write", { key: KEY, name: "Real", value: "no" })).result, {});
  const q = spawnSync("reg", ["query", `HKCU\\Software\\${LEAF}`], { encoding: "utf8" });
  assert.notEqual(q.status, 0, `the real registry has the key:\n${q.stdout}`);
});

test("a tree with two names differing only in case is invalidParams", { timeout: 120000 }, async (t) => {
  if (skipUnlessServed(t)) return;
  for (const tree of [
    { HKEY_CURRENT_USER: { Software: { [LEAF]: { "": { Same: "a", SAME: "b" } } } } },
    { HKEY_CURRENT_USER: { Software: { [LEAF]: {}, [LEAF.toUpperCase()]: {} } } },
  ]) {
    const ide = await startIde();
    try {
      const c = await connect(ide.pipe);
      await c.event("hello");
      const r = await c.request("configure", { registry: { tree } });
      assert.equal(r.error?.code, "invalidParams", `${JSON.stringify(tree)}: ${JSON.stringify(r)}`);
      c.close();
    } finally {
      await stopIde(ide);
    }
  }
});
