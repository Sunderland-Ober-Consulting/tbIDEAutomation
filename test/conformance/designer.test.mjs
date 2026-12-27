// The designer (SPEC.md section 5.13): designer.get's controls and version; designer.select of one
// control and of none, and a name no control has; designer.setProperty of a text property and back,
// and its errors; the Properties panel's rows and the Toolbox's tiles. The cases that need a
// designer open skip when designer.get shows none. An IDE that does not list what a case needs
// skips it. Each case puts back what it changed.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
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

async function view() {
  const r = await run.c.request("designer.get", {});
  assert.ok(r.result, JSON.stringify(r));
  return r.result;
}

// The designer's view, or null after t.skip when none is open.
async function openDesigner(t) {
  const v = await view();
  if (v.kind === null) {
    t.skip("the IDE shows no designer");
    return null;
  }
  if (!v.controls.length) {
    t.skip("the designer has no control");
    return null;
  }
  return v;
}

function treeRow(r) {
  assert.ok(Array.isArray(r.path) && r.path.at(-1) === r.name, JSON.stringify(r));
  for (const k of ["value", "type"]) assert.equal(typeof r[k], "string", JSON.stringify(r));
  for (const k of ["expanded", "hasChildren", "editable"]) assert.equal(typeof r[k], "boolean", JSON.stringify(r));
  for (const c of r.children ?? []) treeRow(c);
}

test("designer.get gives the designer's kind, its controls with their properties, and the version", async (t) => {
  if (skipUnless(t, "designer.get")) return;
  const v = await view();
  assert.ok(["form", "report", "custom", null].includes(v.kind), JSON.stringify(v));
  assert.ok(Array.isArray(v.controls), JSON.stringify(v));
  assert.equal(typeof v.zoom, "number", JSON.stringify(v));
  assert.equal(typeof v.grid, "boolean", JSON.stringify(v));
  assert.equal(typeof v.id, "string", JSON.stringify(v));
  assert.ok(Number.isInteger(v.version) && v.version >= 0, JSON.stringify(v));
  if (v.kind === null) assert.deepEqual(v.controls, []);
  for (const c of v.controls) {
    assert.equal(typeof c.name, "string", JSON.stringify(c));
    assert.equal(typeof c.type, "string", JSON.stringify(c));
    assert.equal(typeof c.properties, "object", JSON.stringify(c));
    assert.equal(typeof c.selected, "boolean", JSON.stringify(c));
    if (c.bounds !== null) for (const k of ["x", "y", "w", "h"]) assert.equal(typeof c.bounds[k], "number", JSON.stringify(c));
  }
});

test("designer.select selects exactly the controls named, none for an empty list, and a name no control has is noSuchElement", async (t) => {
  if (skipUnless(t, "designer.get", "designer.select")) return;
  const v = await openDesigner(t);
  if (!v) return;
  const before = v.controls.filter((c) => c.selected).map((c) => c.name);
  const one = v.controls[0].name;
  try {
    let r = await act("designer.select", { names: [one] });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    let now = await view();
    assert.deepEqual(now.controls.filter((c) => c.selected).map((c) => c.name), [one]);
    assert.ok(now.version > v.version, `version ${v.version} then ${now.version}`);
    r = await act("designer.select", { names: [] });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    now = await view();
    assert.deepEqual(now.controls.filter((c) => c.selected), []);
    r = await act("designer.select", { names: ["tbiaNoSuchControl"] });
    assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
    assert.deepEqual(r.error.data, { name: "tbiaNoSuchControl" });
  } finally {
    await act("designer.select", { names: before });
  }
});

test("designer.setProperty sets a property and puts it back, and checks the control, the property and the value", async (t) => {
  if (skipUnless(t, "designer.get", "designer.setProperty")) return;
  const v = await openDesigner(t);
  if (!v) return;
  const control = v.controls.find((c) => Object.entries(c.properties).some(([k, x]) => k !== "Name" && typeof x === "string"));
  if (!control) return t.skip("no control has a text property but its name");
  const [name, was] = Object.entries(control.properties).find(([k, x]) => k !== "Name" && typeof x === "string");
  try {
    let r = await act("designer.setProperty", { control: control.name, name, value: "tbia" });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
    const now = (await view()).controls.find((c) => c.name === control.name);
    assert.equal(now.properties[name], "tbia", JSON.stringify(now));
    r = await act("designer.setProperty", { control: "tbiaNoSuchControl", name, value: "x" });
    assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
    assert.deepEqual(r.error.data, { control: "tbiaNoSuchControl" });
    r = await act("designer.setProperty", { control: control.name, name: "tbiaNoSuchProperty", value: "x" });
    assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
    assert.deepEqual(r.error.data, { name: "tbiaNoSuchProperty" });
    r = await act("designer.setProperty", { control: control.name, name, value: 12 });
    assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
    assert.equal(r.error.data?.member, "value", JSON.stringify(r));
  } finally {
    const r = await act("designer.setProperty", { control: control.name, name, value: was });
    assert.deepEqual(r.result, {}, JSON.stringify(r));
  }
});

test("designer.properties gives the Properties panel's rows, and designer.toolbox the Toolbox's tiles", async (t) => {
  if (skipUnless(t, "designer.properties", "designer.toolbox")) return;
  let r = await run.c.request("designer.properties", {});
  assert.ok(Array.isArray(r.result?.rows), JSON.stringify(r));
  assert.equal(typeof r.result.alphabetic, "boolean", JSON.stringify(r));
  for (const row of r.result.rows) treeRow(row);
  r = await run.c.request("designer.toolbox", {});
  assert.ok(Array.isArray(r.result?.tiles), JSON.stringify(r));
  for (const tile of r.result.tiles) {
    assert.equal(typeof tile.name, "string", JSON.stringify(tile));
    assert.equal(typeof tile.group, "string", JSON.stringify(tile));
    assert.ok(tile.bounds === null || typeof tile.bounds.w === "number", JSON.stringify(tile));
  }
});
