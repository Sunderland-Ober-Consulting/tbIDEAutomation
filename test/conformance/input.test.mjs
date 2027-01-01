// Input (SPEC.md sections 5.2 to 5.4, and section 11's input item), over the fixture project opened
// on the command line: element.click on the Build button (found by its command) starts a build, as
// command.execute of that command does; no container's text is its children's; a CodeLens entry is a
// link inside its editor, read and not pressed, since an IDE's own can run anything; and a right
// click on the editor opens a context menu that menu.items reads and menu.close closes. A click on a
// covered element is in modal.test.mjs, beneath the IDE's own message box. A key pair that fires an
// add-in's shortcut waits for an add-in the suite can load. An IDE that does not list what a case
// needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { BUILD_BUTTON, readyIde, stopIde, lacks, setUpFailed, skipsBefore, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject, mainPath } from "./lib/project.mjs";

const COMPILE_MS = 60000;
const BUILD_MS = 120000;

let stage = null;
let run = null;
let failed = null;

before(async () => {
  stage = stageProject();
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, "project.get").length) await loadedProject(run.c);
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
  return skipsFor(t, run?.hello, failed, "project.get", "element.find", ...names);
}

// The element the selector names, or null after t.skip when the IDE has none.
async function element(t, c, selector) {
  const r = await c.request("element.find", { selector });
  if (r.error?.code === "noSuchElement") {
    t.skip(`the IDE has no element ${JSON.stringify(selector)}`);
    return null;
  }
  assert.ok(r.result?.nodes?.length === 1, `element.find ${JSON.stringify(selector)}: ${JSON.stringify(r)}`);
  return r.result.nodes[0];
}

test("element.click on the Build button starts a build", { timeout: 300000 }, async (t) => {
  if (skipUnless(t, "element.click", "build.started", "build.ended")) return;
  if (skipsBefore(t, run.hello, 5, "a selector's command")) return;
  const { c } = run;
  const button = await element(t, c, BUILD_BUTTON);
  if (!button) return;
  assert.equal(button.role, "button", JSON.stringify(button));
  assert.equal(button.properties.command, BUILD_BUTTON.command, JSON.stringify(button));
  assert.deepEqual((await c.request("subscribe", { events: ["build.*"] })).result, {});
  if (!lacks(run.hello, "compiler.get").length) {
    const idle = await c.request("wait.idle", { for: ["compiler"], timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
    assert.equal(idle.result?.idle, true, JSON.stringify(idle));
  }
  const r = await c.request("element.click", { selector: BUILD_BUTTON }, { timeout: 30000 });
  assert.ok(r.result, `element.click: ${JSON.stringify(r)}`);
  assert.equal(r.result.node.handle, button.handle, JSON.stringify(r));
  assert.equal(typeof r.result.at?.x, "number", JSON.stringify(r));
  const b = button.bounds;
  assert.ok(r.result.at.x >= b.x && r.result.at.x < b.x + b.w && r.result.at.y >= b.y && r.result.at.y < b.y + b.h, `the press is outside the button: ${JSON.stringify(r)}`);
  const started = await c.event("build.started", { timeout: BUILD_MS });
  assert.deepEqual(started.params, { kind: "build" });
  const ended = await c.event("build.ended", { timeout: BUILD_MS });
  assert.equal(ended.params.kind, "build", JSON.stringify(ended));
});

test("command.execute of the Build button's command starts a build", { timeout: 300000 }, async (t) => {
  if (skipUnless(t, "command.execute", "command.get", "build.started", "build.ended")) return;
  if (skipsBefore(t, run.hello, 5, "a command's id")) return;
  const { c } = run;
  const id = BUILD_BUTTON.command;
  const cmd = await c.request("command.get", { id });
  assert.equal(cmd.result?.id, id, JSON.stringify(cmd));
  assert.deepEqual((await c.request("subscribe", { events: ["build.*"] })).result, {});
  const r = await c.request("command.execute", { id }, { timeout: 30000 });
  assert.deepEqual(r.result, { dispatched: true }, JSON.stringify(r));
  assert.deepEqual((await c.event("build.started", { timeout: BUILD_MS })).params, { kind: "build" });
  await c.event("build.ended", { timeout: BUILD_MS });
});

test("no container's text is its children's", async (t) => {
  if (skipUnless(t, "element.tree")) return;
  if (skipsBefore(t, run.hello, 5, "the rule for an element's text")) return;
  const { nodes, children } = (await run.c.request("element.tree", {}, { timeout: 30000 })).result;
  const textOf = new Map(nodes.map((n) => [n.handle, n.text.trim()]));
  for (const n of nodes) {
    const under = (children[n.handle] ?? []).map((h) => textOf.get(h)).filter(Boolean);
    // one child alone can show what its parent says too, as a dialog's label does
    if (under.length > 1) assert.ok(!under.every((x) => n.text.includes(x)), `${n.id} has the text of its children: ${JSON.stringify(n.text.slice(0, 200))}`);
  }
});

test("a CodeLens entry is a link inside its editor, with its title as text, and a press at its centre reaches it", { timeout: 60000 }, async (t) => {
  if (skipUnless(t, "project.files", "editor.open", "element.wait", "element.hitTest")) return;
  if (skipsBefore(t, run.hello, 14, "a CodeLens entry's element")) return;
  const { c } = run;
  const o = await c.request("editor.open", { file: await mainPath(c) }, { timeout: 30000 });
  assert.ok(o.result, `editor.open: ${JSON.stringify(o)}`);
  const ed = await element(t, c, { role: "editor" });
  if (!ed) return;
  const w = await c.request("element.wait", { selector: { role: "link", within: ed.handle }, state: "visible", timeout: 5000 }, { timeout: 10000 });
  const lens = w.result?.node;
  if (!lens) {
    t.skip("the editor shows no CodeLens entry");
    return;
  }
  assert.ok(lens.text.trim(), JSON.stringify(lens));
  const { x, y, w: width, h } = lens.bounds;
  const hit = (await c.request("element.hitTest", { x: x + width / 2, y: y + h / 2 })).result;
  assert.ok(hit?.node.handle === lens.handle || hit?.path.includes(lens.handle), JSON.stringify({ lens, hit }));
  assert.ok(hit.path.includes(ed.handle), `the entry is not inside the editor: ${JSON.stringify(hit)}`);
});

test("a right click on the editor opens a context menu, which menu.items reads and menu.close closes", { timeout: 120000 }, async (t) => {
  if (skipUnless(t, "project.files", "editor.open", "input.pointer", "menu.items", "menu.close")) return;
  const { c } = run;
  const main = await mainPath(c);
  const o = await c.request("editor.open", { file: main }, { timeout: 30000 });
  assert.ok(o.result, `editor.open: ${JSON.stringify(o)}`);
  const ed = await element(t, c, { role: "editor" });
  if (!ed) return;
  assert.deepEqual((await c.request("menu.items", {})).result, { open: [] }, "a menu is open before the right click");
  const x = Math.round(ed.bounds.x + ed.bounds.w / 2);
  const y = Math.round(ed.bounds.y + ed.bounds.h / 2);
  const r = await c.request("input.pointer", { action: "click", button: "right", x, y }, { timeout: 15000 });
  assert.deepEqual(r.result, {}, `input.pointer: ${JSON.stringify(r)}`);
  let open = [];
  const deadline = Date.now() + 5000;
  for (;;) {
    open = (await c.request("menu.items", {})).result.open;
    if (open.length || Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(open.length, 1, `menu.items after the right click: ${JSON.stringify(open)}`);
  const items = open[0].filter((i) => !i.separator);
  assert.ok(items.length > 0, JSON.stringify(open));
  for (const i of items) {
    assert.equal(typeof i.text, "string", JSON.stringify(i));
    assert.ok(i.bounds && i.bounds.w > 0 && i.bounds.h > 0, `an item of an open menu is drawn: ${JSON.stringify(i)}`);
  }
  assert.deepEqual((await c.request("menu.close", {}, { timeout: 15000 })).result, {});
  assert.deepEqual((await c.request("menu.items", {})).result, { open: [] });
});
