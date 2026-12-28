// The designer (SPEC.md section 5.13), over the fixture project DesignerDemo opened on the command
// line, whose Form1 has a CommandButton, Command1, and a TextBox, Text1: no designer open before one
// is asked for; editor.open of Form1.tbform, whose answer means designer.get has the form
// (section 5.8); the open designer being the active tab's; designer.select of one control and of
// none, and a name no control has; designer.setProperty of a caption and back, and its errors; the
// Properties panel's rows and the Toolbox's tiles. An IDE that does not list what a case needs skips
// it. Each case opens the designer itself and puts back what it changed.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject, filePath, mainPath, DESIGNER_PROJECT } from "./lib/project.mjs";

const ACTION_MS = 30000;
// An open waits for the compiler to send the form.
const OPEN_MS = 60000;
const NEEDS = ["project.get", "project.files", "editor.open", "designer.get"];

let stage = null;
let run = null;
let failed = null;
let form = null;
let main = null;

before(async () => {
  stage = stageProject(DESIGNER_PROJECT);
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, ...NEEDS).length) {
      await loadedProject(run.c);
      form = await filePath(run.c, "Form1.tbform");
      main = await mainPath(run.c);
    }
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
  return skipsFor(t, run?.hello, failed, ...NEEDS, ...names);
}

const act = (method, params) => run.c.request(method, params, { timeout: ACTION_MS });

async function view() {
  const r = await run.c.request("designer.get", {});
  assert.ok(r.result, JSON.stringify(r));
  return r.result;
}

// Opens Form1 in its designer; answers designer.get's view as it is right after, with no wait.
async function openDesigner() {
  const r = await run.c.request("editor.open", { file: form }, { timeout: OPEN_MS });
  assert.ok(r.result, `editor.open: ${JSON.stringify(r)}`);
  assert.equal(r.result.file, form, JSON.stringify(r));
  assert.equal(r.result.kind, "designer", JSON.stringify(r));
  const v = await view();
  assert.equal(v.kind, "form", JSON.stringify(v));
  assert.equal(v.file, form, JSON.stringify(v));
  return v;
}

const controlOf = (v, name) => {
  const c = v.controls.find((x) => x.name === name);
  assert.ok(c, `the designer has no ${name}: ${JSON.stringify(v.controls.map((x) => x.name))}`);
  return c;
};

function treeRow(r) {
  assert.ok(Array.isArray(r.path) && r.path.at(-1) === r.name, JSON.stringify(r));
  for (const k of ["value", "type"]) assert.equal(typeof r[k], "string", JSON.stringify(r));
  for (const k of ["expanded", "hasChildren", "editable"]) assert.equal(typeof r[k], "boolean", JSON.stringify(r));
  for (const c of r.children ?? []) treeRow(c);
}

test("with no designer open, designer.get gives none and designer.select is refused", async (t) => {
  if (skipUnless(t)) return;
  const v = await view();
  const { version, ...rest } = v;
  assert.ok(Number.isInteger(version), JSON.stringify(v));
  assert.deepEqual(rest, { kind: null, file: null, controls: [], zoom: 1, grid: false, id: "" });
  if (lacks(run.hello, "designer.select").length) return;
  const r = await act("designer.select", { names: [] });
  assert.equal(r.error?.code, "refused", JSON.stringify(r));
});

test("editor.open of a form's designer file opens its designer, with its controls and their properties", async (t) => {
  if (skipUnless(t)) return;
  const v = await openDesigner();
  assert.ok(Array.isArray(v.controls), JSON.stringify(v));
  assert.equal(typeof v.zoom, "number", JSON.stringify(v));
  assert.equal(typeof v.grid, "boolean", JSON.stringify(v));
  assert.equal(typeof v.id, "string", JSON.stringify(v));
  assert.ok(Number.isInteger(v.version) && v.version >= 0, JSON.stringify(v));
  const button = controlOf(v, "Command1");
  assert.equal(button.type, "CommandButton", JSON.stringify(button));
  assert.equal(button.properties.Caption, "Command1", JSON.stringify(button));
  assert.ok(button.bounds?.w > 0 && button.bounds.h > 0, JSON.stringify(button));
  assert.equal(controlOf(v, "Text1").type, "TextBox");
  for (const c of v.controls) {
    assert.equal(typeof c.name, "string", JSON.stringify(c));
    assert.equal(typeof c.type, "string", JSON.stringify(c));
    assert.equal(typeof c.properties, "object", JSON.stringify(c));
    assert.equal(typeof c.selected, "boolean", JSON.stringify(c));
    if (c.bounds !== null) for (const k of ["x", "y", "w", "h"]) assert.equal(typeof c.bounds[k], "number", JSON.stringify(c));
  }
});

test("the open designer is the active tab's: none with a code tab active, and the form again after", async (t) => {
  if (skipUnless(t)) return;
  const v = await openDesigner();
  const r = await run.c.request("editor.open", { file: main }, { timeout: OPEN_MS });
  assert.equal(r.result?.kind, "code", JSON.stringify(r));
  const none = await view();
  assert.equal(none.kind, null, JSON.stringify(none));
  assert.deepEqual(none.controls, []);
  assert.ok(none.version > v.version, `version ${v.version} then ${none.version}`);
  const again = await openDesigner();
  assert.deepEqual(again.controls.map((c) => c.name), v.controls.map((c) => c.name));
});

test("designer.select selects exactly the controls named, none for an empty list, and a name no control has is noSuchElement", async (t) => {
  if (skipUnless(t, "designer.select")) return;
  const v = await openDesigner();
  const before = v.controls.filter((c) => c.selected).map((c) => c.name);
  const one = "Command1";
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
  if (skipUnless(t, "designer.setProperty")) return;
  // the caption by name: many of a control's text properties are enumerations ("vbAppear3d"),
  // which take no other text
  const name = "Caption";
  const control = controlOf(await openDesigner(), "Command1");
  const was = control.properties[name];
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
  await openDesigner();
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
