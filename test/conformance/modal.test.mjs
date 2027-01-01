// Modal states (SPEC.md sections 5.5 and 7, and section 11's first item), over the fixture project
// opened on the command line. With a message box of the IDE's own up (the save prompt that
// project.close without discard shows for a project with changes), ide.get, dialog.list and
// wait.idle {for: ["unlocked"]} answer within their limits, and dialog.answer closes the box. With
// the same prompt shown from File > Close Project, so that no action of the client's runs, a click
// on an element beneath it is covered. The handle of a dialog of the IDE's own is that of its element. With a native picker pending on the UI thread (File > Open
// Project...), the reads answer, a
// request that needs the UI is answered timeout, and the picker's caller gets the answer given:
// the project opens from the menu, from a packed file where run.mjs --picker-file gives one. A box shown
// while the command line's project loads is answered before ready. The controls of Manage Keyboard Shortcuts are listed alike by
// element.find and element.tree, and where the dialog has the suite's made-up ones, as the stand-in's has, they are checked. An IDE that does not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { checkMadeUp } from "./lib/controls.mjs";
import { BUILD_BUTTON, readyIde, stopIde, lacks, setUpFailed, skipsBefore, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject, mainPath } from "./lib/project.mjs";

// How long a read may take while a dialog is up: section 7 has it answered without the UI thread.
const READ_MS = 2000;
const OPEN_MS = 60000;

let stage = null;
let run = null;
let failed = null;

before(async () => {
  stage = stageProject();
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, "project.get").length) await loadedProject(run.c);
    assert.deepEqual((await run.c.request("subscribe", { events: ["dialog.*", "project.*"] })).result, {});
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
  return skipsFor(t, run?.hello, failed, "project.get", "dialog.list", "dialog.wait", "dialog.opened", "dialog.closed", ...names);
}

// A menu item's text as a menu path compares it (section 5.4): no white space at the ends, no
// mnemonic marker, lower case.
const pathName = (text) => text.trim().replaceAll("&&", "\u0000").replaceAll("&", "").replaceAll("\u0000", "&").toLowerCase();

// The File menu's item whose text begins with `prefix` (as a menu path compares it), as {file, item}
// with each one's text; null after t.skip when the IDE has no such menu or item.
async function fileItem(t, c, prefix) {
  const bar = (await c.request("menu.bar", {})).result.items;
  const file = bar.find((i) => pathName(i.text) === "file");
  if (!file) {
    t.skip(`the menu bar has no File: ${JSON.stringify(bar.map((i) => i.text))}`);
    return null;
  }
  const m = await c.request("menu.open", { path: [file.text] }, { timeout: 15000 });
  assert.ok(m.result, `menu.open File: ${JSON.stringify(m)}`);
  const item = m.result.items.find((i) => !i.separator && !i.submenu && pathName(i.text).startsWith(prefix));
  assert.deepEqual((await c.request("menu.close", {}, { timeout: 15000 })).result, {});
  if (!item) {
    t.skip(`the File menu has no item that begins ${prefix}: ${JSON.stringify(m.result.items.map((i) => i.text))}`);
    return null;
  }
  return { file: file.text, item: item.text };
}

// The project with a change of the client's: a comment line put before Main.twin's first line.
async function makeDirty(c) {
  const main = await mainPath(c);
  const o = await c.request("editor.open", { file: main }, { timeout: 30000 });
  assert.ok(o.result, `editor.open: ${JSON.stringify(o)}`);
  const at = { file: main, line: 1, column: 1 };
  const r = await c.request("editor.replace", { range: { start: at, end: at }, text: "' a change\n" }, { timeout: 30000 });
  assert.ok(r.result, `editor.replace: ${JSON.stringify(r)}`);
  const deadline = Date.now() + 10000;
  while (!(await c.request("project.get", {})).result.dirty) {
    assert.ok(Date.now() < deadline, "the project is not dirty after an edit");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// The project loaded again, opened as the client would, when it is not.
async function reopen(c) {
  if ((await c.request("project.get", {})).result.loaded) return;
  const r = await c.request("project.open", { path: stage.open }, { timeout: OPEN_MS });
  assert.deepEqual(r.result, {}, `project.open: ${JSON.stringify(r)}`);
  // its events, taken so that a later case reads only its own
  await c.event("project.opening", { timeout: OPEN_MS });
  await c.event("project.opened", { timeout: OPEN_MS });
  await loadedProject(c);
  // an IDE can show a box while it loads, which would cover what the next case presses
  await unlocked(c);
}

// The event of the dialog `handle`: a box of the IDE's own, such as one it shows as it loads, has events too.
const dialogEvent = (c, name, handle) =>
  c.take((m) => m.event === name && (m.params.dialog?.handle ?? m.params.handle) === handle, { what: `${name} of the dialog ${handle}` });

// A read answered within READ_MS, and its result.
async function quickRead(c, method, params = {}) {
  const started = Date.now();
  const r = await c.request(method, params, { timeout: READ_MS + 3000 });
  assert.ok(r.result, `${method}: ${JSON.stringify(r)}`);
  assert.ok(Date.now() - started <= READ_MS, `${method} took ${Date.now() - started} ms with a dialog up`);
  return r.result;
}

// wait.idle for unlocked, which must not hold while the dialog is up.
async function notUnlocked(c) {
  const r = await c.request("wait.idle", { for: ["unlocked"], timeout: 500 }, { timeout: 5000 });
  assert.equal(r.result?.idle, false, `wait.idle {for: ["unlocked"]} with a dialog up: ${JSON.stringify(r)}`);
  assert.ok(r.result.pending.includes("unlocked"), JSON.stringify(r));
}

async function unlocked(c) {
  const r = await c.request("wait.idle", { for: ["unlocked"], timeout: 10000 }, { timeout: 15000 });
  assert.equal(r.result?.idle, true, `wait.idle {for: ["unlocked"]} once the dialog is gone: ${JSON.stringify(r)}`);
}

// The dialog the IDE shows next, of the IDE's own: a case skips when the save prompt is a native call.
async function ownDialog(t, c) {
  const w = await c.request("dialog.wait", { timeout: 10000 }, { timeout: 15000 });
  assert.ok(w.result?.dialog, `the save prompt did not come: ${JSON.stringify(w)}`);
  const d = w.result.dialog;
  if (d.kind === "native") {
    await c.request("dialog.answer", { handle: d.handle });
    t.skip("the IDE's save prompt is a native call, not a dialog of its own");
    return null;
  }
  assert.ok(d.kind === "messageBox" || d.kind === "dialog", JSON.stringify(d));
  assert.equal(d.modal, true, JSON.stringify(d));
  return d;
}

test("with the IDE's own message box up, ide.get, dialog.list and wait.idle answer, and dialog.answer closes it", { timeout: 180000 }, async (t) => {
  if (skipUnless(t, "project.close", "project.open", "dialog.answer", "editor.open", "editor.replace", "project.files")) return;
  const { c } = run;
  await makeDirty(c);
  const closing = c.request("project.close", { timeout: 60000 }, { timeout: 65000 });
  const d = await ownDialog(t, c);
  if (!d) return;
  await dialogEvent(c, "dialog.opened", d.handle);
  await quickRead(c, "ide.get");
  const list = await quickRead(c, "dialog.list");
  assert.ok(list.dialogs.some((x) => x.handle === d.handle), `dialog.list: ${JSON.stringify(list)}`);
  await notUnlocked(c);
  const button = d.buttons.find((b) => b.default) ?? d.buttons[0];
  assert.ok(button, `the box has no button: ${JSON.stringify(d)}`);
  const caption = button.caption.trim();
  const a = await c.request("dialog.answer", { handle: d.handle, button: caption }, { timeout: 30000 });
  assert.deepEqual(a.result, {}, `dialog.answer: ${JSON.stringify(a)}`);
  const closed = await dialogEvent(c, "dialog.closed", d.handle);
  assert.deepEqual(closed.params, { handle: d.handle, answer: caption });
  const after = await quickRead(c, "dialog.list");
  assert.ok(!after.dialogs.some((x) => x.handle === d.handle), `dialog.list after the answer: ${JSON.stringify(after)}`);
  const r = await closing;
  assert.ok(r.result || r.error, `project.close: ${JSON.stringify(r)}`);
  await unlocked(c);
  await reopen(c);
});

test("with the save prompt shown from the menu, a click on an element beneath it is covered", { timeout: 180000 }, async (t) => {
  if (skipUnless(t, "dialog.close", "editor.open", "editor.replace", "project.files", "element.find", "element.click", "menu.bar", "menu.open", "menu.invoke", "menu.close")) return;
  if (skipsBefore(t, run.hello, 5, "a selector's command")) return;
  const { c } = run;
  const found = await c.request("element.find", { selector: BUILD_BUTTON });
  if (!found.result) {
    t.skip(`the IDE has no Build button: ${JSON.stringify(found)}`);
    return;
  }
  const close = await fileItem(t, c, "close project");
  if (!close) return;
  await makeDirty(c);
  const r = await c.request("menu.invoke", { path: [close.file, close.item] }, { timeout: 30000 });
  assert.deepEqual(r.result, {}, `menu.invoke: ${JSON.stringify(r)}`);
  const d = await ownDialog(t, c);
  if (!d) return;
  const click = await c.request("element.click", { selector: BUILD_BUTTON, waitMs: 500 }, { timeout: 15000 });
  assert.equal(click.error?.code, "covered", `element.click beneath the box: ${JSON.stringify(click)}`);
  assert.equal(typeof click.error.data?.by?.handle, "number", JSON.stringify(click));
  const x = await c.request("dialog.close", { handle: d.handle }, { timeout: 30000 });
  assert.deepEqual(x.result, {}, `dialog.close: ${JSON.stringify(x)}`);
  await dialogEvent(c, "dialog.closed", d.handle);
  await unlocked(c);
  assert.equal((await c.request("project.get", {})).result.loaded, true, "a cancelled save prompt closes the project");
});

// Shows a dialog of the IDE's own: the save prompt, or Project Settings on its references where the IDE serves no
// editor to change the project with. {d, closing}, `closing` the project.close that waits for the prompt; null after t.skip.
const REFERENCES = "tbProject_ShowReferences";
async function showDialog(t, c) {
  if (!lacks(run.hello, "project.close", "editor.open", "editor.replace", "project.files").length) {
    await makeDirty(c);
    const closing = c.request("project.close", { timeout: 60000 }, { timeout: 65000 });
    const d = await ownDialog(t, c);
    return d && { d, closing };
  }
  if (skipUnless(t, "command.get", "command.execute")) return null;
  const known = await c.request("command.get", { id: REFERENCES });
  if (!known.result) {
    t.skip(`the IDE has neither an editor nor the command ${REFERENCES}: ${JSON.stringify(known)}`);
    return null;
  }
  const r = await c.request("command.execute", { id: REFERENCES }, { timeout: 30000 });
  assert.ok(r.result, `command.execute ${REFERENCES}: ${JSON.stringify(r)}`);
  // a progress box can come first
  const w = await c.request("dialog.wait", { kind: "dialog", timeout: 30000 }, { timeout: 35000 });
  assert.ok(w.result?.dialog, `Project Settings did not come: ${JSON.stringify(w)}`);
  return { d: w.result.dialog, closing: null };
}

test("a dialog's handle is its element's: element.describe gives the role dialog, where dialog.list says the dialog is", { timeout: 180000 }, async (t) => {
  if (skipUnless(t, "dialog.close", "element.describe", "element.tree")) return;
  const { c } = run;
  const shown = await showDialog(t, c);
  if (!shown) return;
  let handle = shown.d.handle;
  let failure = null;
  try {
    const near = (a, b) => ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) <= 1);
    // An IDE can put up one box before the dialog itself, and draw the dialog for a while yet: so the topmost
    // dialog is read until its handle and its element have agreed for a second.
    let agreed = null;
    for (const end = Date.now() + 10000; ; await sleep(200)) {
      const top = (await quickRead(c, "dialog.list")).dialogs.findLast((x) => x.kind === "dialog" || x.kind === "messageBox");
      const r = top && (await c.request("element.describe", { handle: top.handle }, { timeout: 15000 }));
      const n = r?.result?.node;
      const same = n?.role === "dialog" && n.visible && near(n.bounds, top.bounds);
      if (top) handle = top.handle;
      if (!same || agreed?.handle !== handle) agreed = same ? { handle, since: Date.now() } : null;
      if (agreed && Date.now() - agreed.since >= 1000) break;
      const { title, bounds } = top ?? {};
      assert.ok(Date.now() < end, `dialog.list gives ${JSON.stringify(top ? { handle, title, bounds } : null)}, and element.describe of its handle ${JSON.stringify(r)}`);
    }
    // so what the dialog holds is found under its handle
    const tree = await c.request("element.tree", { root: handle }, { timeout: 30000 });
    assert.ok(tree.result?.nodes.length > 1, `element.tree of the dialog holds nothing: ${JSON.stringify(tree).slice(0, 500)}`);
  } catch (e) {
    failure = e;
  }
  // The dialog closed, whatever was found.
  const x = await c.request("dialog.close", { handle }, { timeout: 30000 });
  if (failure) throw failure;
  assert.deepEqual(x.result, {}, `dialog.close: ${JSON.stringify(x)}`);
  for (const name of ["dialog.opened", "dialog.closed"]) await dialogEvent(c, name, handle);
  await shown.closing;
  await unlocked(c);
});

test("the controls of a dialog are listed in one request, with the rows, states and tooltips that an add-in put there", { timeout: 120000 }, async (t) => {
  if (skipUnless(t, "command.list", "command.execute", "dialog.close", "element.find", "element.tree", "element.click", "element.describe")) return;
  if (skipsBefore(t, run.hello, 16, "the rule on a dialog's controls")) return;
  const { c } = run;
  const id = "tbKeyboardShortcuts_ShowManageKeyboardShortcuts";
  if (!(await c.request("command.list", {})).result.commands.some((x) => x.id === id && x.enabled)) {
    t.skip(`the IDE has no command ${id}`);
    return;
  }
  const x = await c.request("command.execute", { id }, { timeout: 15000 });
  assert.ok(x.result, `command.execute: ${JSON.stringify(x)}`);
  const w = await c.request("dialog.wait", { kind: "dialog", timeout: 10000 }, { timeout: 15000 });
  assert.ok(w.result?.dialog, `the dialog did not open: ${JSON.stringify(w)}`);
  const { handle } = w.result.dialog;
  try {
    if (!(await checkMadeUp(c, handle))) t.diagnostic("the dialog has none of the suite's made-up controls: only the two lists were compared");
  } finally {
    const closed = await c.request("dialog.close", { handle }, { timeout: 30000 });
    assert.deepEqual(closed.result, {}, `dialog.close: ${JSON.stringify(closed)}`);
  }
  for (const name of ["dialog.opened", "dialog.closed"]) await dialogEvent(c, name, handle);
  await unlocked(c);
});

test("with a native picker pending, the reads answer, a request that needs the UI times out, and the caller gets the answer", { timeout: 180000 }, async (t) => {
  if (skipUnless(t, "project.close", "project.opening", "project.opened", "menu.bar", "menu.open", "menu.invoke", "menu.close", "dialog.answer")) return;
  const { c } = run;
  const open = await fileItem(t, c, "open project");
  if (!open) return;
  if ((await c.request("project.get", {})).result.loaded) {
    const r = await c.request("project.close", { discard: true }, { timeout: 30000 });
    assert.deepEqual(r.result, {}, `project.close: ${JSON.stringify(r)}`);
  }
  const invoking = c.request("menu.invoke", { path: [open.file, open.item], timeout: 60000 }, { timeout: 65000 });
  const w = await c.request("dialog.wait", { kind: "native", timeout: 15000 }, { timeout: 20000 });
  assert.ok(w.result?.dialog, `the picker did not come: ${JSON.stringify(w)}`);
  const d = w.result.dialog;
  assert.equal(d.picker, "openProject", JSON.stringify(d));
  assert.equal(d.bounds, null, JSON.stringify(d));
  assert.equal(typeof d.pickerArgs, "object", JSON.stringify(d));
  await quickRead(c, "ide.get");
  const list = await quickRead(c, "dialog.list");
  const listed = list.dialogs.find((x) => x.handle === d.handle);
  assert.equal(listed?.kind, "native", `dialog.list: ${JSON.stringify(list)}`);
  assert.equal(list.dialogs.at(-1).handle, d.handle, "a native call is listed above the IDE's dialogs");
  await notUnlocked(c);
  // the menu bar is the UI's, and the case has asked for menu.bar already
  const held = await c.request("menu.bar", { timeout: 1000 }, { timeout: 10000 });
  assert.equal(held.error?.code, "timeout", `a request that needs the UI while the picker waits: ${JSON.stringify(held)}`);
  const a = await c.request("dialog.answer", { handle: d.handle, path: stage.picked }, { timeout: 30000 });
  assert.deepEqual(a.result, {}, `dialog.answer: ${JSON.stringify(a)}`);
  const closed = await dialogEvent(c, "dialog.closed", d.handle);
  assert.deepEqual(closed.params, { handle: d.handle, answer: stage.picked });
  const opening = await c.event("project.opening", { timeout: OPEN_MS });
  assert.deepEqual(opening.params, { path: stage.picked, source: "menu" });
  await c.event("project.opened", { timeout: OPEN_MS });
  assert.equal((await loadedProject(c)).loaded, true);
  const inv = await invoking;
  assert.deepEqual(inv.result, {}, `menu.invoke: ${JSON.stringify(inv)}`);
  await unlocked(c);
});

// The twinBASIC IDE warns, when it is not elevated, as it loads a project that registers in HKEY_LOCAL_MACHINE.
test("a box the command line's project shows as it loads is answered before ready, which then comes", { timeout: 180000 }, async (t) => {
  if (skipUnless(t, "dialog.answer") || skipsBefore(t, run.hello, 7, "an answer before ready")) return;
  if (process.env.TBIA_PROJECT_FILE) return t.skip("the case changes the project folder's Settings, and the project is a packed file");
  const own = stageProject();
  t.after(() => own.remove());
  const file = path.join(own.open, "Settings");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), "project.dllRegisterLocalMachine": true }, null, "\t"));
  const caption = "Continue Anyway";
  let answered = 0;
  const beforeReady = async (c) => {
    const isReady = () => c.log.some((m) => m.event === "ready");
    for (const end = Date.now() + OPEN_MS; !isReady() && Date.now() < end; await sleep(100)) {
      const list = await c.request("dialog.list", { timeout: 1000 }, { timeout: 10000 });
      const box = list.result?.dialogs.findLast((d) => d.buttons.some((b) => b.caption.trim() === caption));
      if (!box) continue;
      assert.ok(!isReady(), "ready came while the project's load waited for the box");
      const w = await c.request("dialog.wait", { title: box.title, timeout: 5000 }, { timeout: 10000 });
      assert.ok(w.result?.dialog, `dialog.wait: ${JSON.stringify(w)}`);
      const r = await c.request("dialog.answer", { handle: box.handle, button: caption }, { timeout: 35000 });
      assert.deepEqual(r.result, {}, `dialog.answer: ${JSON.stringify(r)}`);
      answered++;
    }
  };
  const other = await readyIde({}, { project: own.open, beforeReady });
  try {
    if (!answered) return t.skip("the IDE shows no box for such a project (it is elevated, or does not warn)");
    assert.ok(other.ready.project, `ready names no project: ${JSON.stringify(other.ready)}`);
    assert.equal((await other.c.request("project.get", {})).result.loaded, true);
  } finally {
    other.c.close();
    await stopIde(other.ide);
  }
});
