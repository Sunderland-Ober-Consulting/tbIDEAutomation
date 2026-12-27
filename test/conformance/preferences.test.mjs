// The options, keymap and theme (SPEC.md section 5.14): options.get's rows and differs, options.set
// and options.reset with options.changed and the version, and their errors; keymap.get's groups,
// keymap.setActive, and keymap.bind in a custom group and its removal; theme.get and theme.list
// agreeing, theme.set with theme.changed, and an unknown theme. An IDE that does not list what a
// case needs skips it. Each case puts back what it changed.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { readyIde, stopIde, setUpFailed, skipsFor } from "./lib/ide.mjs";

const ACTION_MS = 30000;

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

const act = (method, params) => run.c.request(method, params, { timeout: ACTION_MS });

async function options() {
  const r = await run.c.request("options.get", {});
  assert.ok(r.result, JSON.stringify(r));
  return r.result;
}

// An option the cases can change: one whose default is a number or a boolean, with no enum.
function changeable(rows) {
  return rows.find(
    (o) => (typeof o.default === "number" || typeof o.default === "boolean") && !Array.isArray(o.schema?.enum),
  );
}

const otherValue = (o) => (typeof o.value === "boolean" ? !o.value : o.value + 1);

test("options.get gives each option with its default, differs as the two compare, and the version", async (t) => {
  if (skipUnless(t, "options.get")) return;
  const r = await options();
  assert.ok(Array.isArray(r.options), JSON.stringify(r));
  assert.ok(Number.isInteger(r.version) && r.version >= 0, JSON.stringify(r));
  for (const o of r.options) {
    assert.equal(typeof o.name, "string", JSON.stringify(o));
    assert.ok("value" in o && "default" in o, JSON.stringify(o));
    assert.equal(o.differs, !isDeepStrictEqual(o.value, o.default), JSON.stringify(o));
    if ("schema" in o) assert.equal(typeof o.schema, "object", JSON.stringify(o));
  }
  const names = r.options.map((o) => o.name);
  assert.equal(new Set(names).size, names.length, "an option is listed twice");
});

test("options.set applies a value, names it in options.changed and moves the version; options.reset puts it back", async (t) => {
  if (skipUnless(t, "options.get", "options.set", "options.reset", "options.changed")) return;
  const before = await options();
  const o = changeable(before.options);
  if (!o) return t.skip("the IDE has no option of a number or a boolean to change");
  assert.deepEqual((await run.c.request("subscribe", { events: ["options.changed"] })).result, {});
  try {
    const want = otherValue(o);
    let r = await act("options.set", { values: { [o.name]: want } });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const e = await run.c.take((m) => m.event === "options.changed" && m.params.names.includes(o.name), {
      what: `options.changed naming ${o.name}`,
    });
    assert.ok(Array.isArray(e.params.names), JSON.stringify(e));
    const after = await options();
    const now = after.options.find((x) => x.name === o.name);
    assert.deepEqual(now.value, want, JSON.stringify(now));
    assert.equal(now.differs, !isDeepStrictEqual(want, now.default), JSON.stringify(now));
    assert.ok(after.version > before.version, `version ${before.version} then ${after.version}`);
    r = await act("options.reset", {});
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const reset = await options();
    for (const x of reset.options) assert.equal(x.differs, false, JSON.stringify(x));
  } finally {
    await run.c.request("unsubscribe", { events: ["options.changed"] });
  }
});

test("options.set of an option the IDE has not is noSuchElement, and values is required", async (t) => {
  if (skipUnless(t, "options.get", "options.set")) return;
  let r = await act("options.set", { values: { "tbia.no.such.option": 1 } });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
  assert.deepEqual(r.error.data, { name: "tbia.no.such.option" });
  r = await act("options.set", {});
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.equal(r.error.data?.member, "values", JSON.stringify(r));
});

async function groups() {
  const r = await run.c.request("keymap.get", {});
  assert.ok(Array.isArray(r.result?.groups), JSON.stringify(r));
  return r.result.groups;
}

test("keymap.get gives the groups, and keymap.setActive makes exactly the groups given active", async (t) => {
  if (skipUnless(t, "keymap.get", "keymap.setActive")) return;
  const before = await groups();
  for (const g of before) {
    assert.equal(typeof g.name, "string", JSON.stringify(g));
    assert.equal(typeof g.active, "boolean", JSON.stringify(g));
    assert.equal(typeof g.custom, "boolean", JSON.stringify(g));
    for (const b of g.bindings) {
      assert.equal(typeof b.command, "string", JSON.stringify(b));
      assert.equal(typeof b.keys, "string", JSON.stringify(b));
    }
  }
  const active = before.filter((g) => g.active).map((g) => g.name);
  const all = before.map((g) => g.name);
  try {
    let r = await act("keymap.setActive", { groups: all });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    assert.ok((await groups()).every((g) => g.active), "a group given is not active");
    r = await act("keymap.setActive", { groups: ["tbia no such group"] });
    assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
    assert.deepEqual(r.error.data, { group: "tbia no such group" });
  } finally {
    const r = await act("keymap.setActive", { groups: active });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
  }
  const after = await groups();
  assert.deepEqual(after.filter((g) => g.active).map((g) => g.name), active);
});

test("keymap.bind binds a command in a custom group, and keys \"\" removes it", async (t) => {
  if (skipUnless(t, "keymap.get", "keymap.bind")) return;
  const all = await groups();
  const mine = all.find((g) => g.custom);
  if (!mine) return t.skip("the IDE has no custom group of shortcuts");
  const command = all.flatMap((g) => g.bindings).find((b) => !mine.bindings.some((m) => m.command === b.command))?.command;
  if (!command) return t.skip("no command is bound outside the custom group");
  const keys = "Ctrl+Alt+Shift+F12";
  let r = await act("keymap.bind", { group: mine.name, command, keys });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  let now = (await groups()).find((g) => g.name === mine.name);
  const bound = now.bindings.find((b) => b.command === command);
  assert.ok(bound, JSON.stringify(now));
  assert.equal(bound.keys.toLowerCase(), keys.toLowerCase());
  r = await act("keymap.bind", { group: mine.name, command, keys: "" });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  now = (await groups()).find((g) => g.name === mine.name);
  assert.ok(!now.bindings.some((b) => b.command === command), JSON.stringify(now));
  const own = all.find((g) => !g.custom);
  if (own) {
    r = await act("keymap.bind", { group: own.name, command, keys });
    assert.equal(r.error?.code, "refused", JSON.stringify(r));
  }
});

test("theme.get and theme.list agree, theme.set shows a theme and raises theme.changed, and an unknown theme is noSuchElement", async (t) => {
  if (skipUnless(t, "theme.get", "theme.list", "theme.set", "theme.changed")) return;
  let r = await run.c.request("theme.get", {});
  const first = r.result;
  assert.ok(first, JSON.stringify(r));
  assert.ok(["dark", "light"].includes(first.group), JSON.stringify(first));
  assert.equal(typeof first.colours, "object", JSON.stringify(first));
  r = await run.c.request("theme.list", {});
  const themes = r.result?.themes;
  assert.ok(Array.isArray(themes), JSON.stringify(r));
  for (const th of themes) {
    assert.ok(["dark", "light"].includes(th.group), JSON.stringify(th));
    assert.equal(typeof th.custom, "boolean", JSON.stringify(th));
  }
  const listed = themes.find((th) => th.name === first.name);
  assert.ok(listed, `theme.list lacks ${first.name}`);
  assert.equal(listed.group, first.group);
  const other = themes.find((th) => th.name !== first.name);
  r = await act("theme.set", { name: "tbia no such theme" });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
  assert.deepEqual(r.error.data, { name: "tbia no such theme" });
  if (!other) return;
  assert.deepEqual((await run.c.request("subscribe", { events: ["theme.changed"] })).result, {});
  try {
    r = await act("theme.set", { name: other.name });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const e = await run.c.event("theme.changed");
    assert.deepEqual(e.params, { name: other.name, group: other.group });
    r = await run.c.request("theme.get", {});
    assert.equal(r.result?.name, other.name, JSON.stringify(r));
    assert.equal(r.result.group, other.group, JSON.stringify(r));
  } finally {
    r = await act("theme.set", { name: first.name });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    await run.c.request("unsubscribe", { events: ["theme.changed"] });
  }
});
