// port/protocol-operate.mjs, the helpers a lane test clicks, types and reads with: against one IDE, over
// the fixture ConformanceDemo opened as a lane opens it; and over scripted answers, for what the stand-in
// does not have (tool windows, an add-in's button, a box that goes). PORT_EXE and PORT_ARGS are as in
// selftest.test.mjs. PORT_IDE names the twinBASIC.exe whose install a tblaunch in PORT_EXE runs (default:
// the one the documentation's findIde picks). PORT_ADDINS names an add-ins folder that holds port/addin/NotifyAddin, built.
//
// A case skips when the IDE does not list what it needs, or has not the command it runs. So the stand-in
// skips the ones on Clean, Restart and the About box, and tblaunch 78.0 the ones on the editor and the menus.

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lf, mainPath, stageProject } from "../test/conformance/lib/project.mjs";
import { attachIde, launchIde, shutdownIdeAsync, waitForCompile } from "./protocol-lane.mjs";
import * as op from "./protocol-operate.mjs";
import { selectorOf } from "./lane/targets.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = (name) => import(pathToFileURL(path.join(process.env.TB_DOCS, "scripts", "lib", name)).href);
if (!process.env.PORT_EXE) throw new Error("PORT_EXE must name the IDE");

// What `check` returns once it is truthy, or null after `ms`.
async function until(check, ms) {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 50))) {
    const v = await check();
    if (v) return v;
    if (Date.now() >= end) return null;
  }
}

// ------------------------------------------------------------------ against the IDE

let stage;
let ide;
let c;
let main;
let install;

before(async () => {
  stage = stageProject();
  // beside the folder that launchIde adds
  if (process.env.PORT_ADDINS) process.env.PORT_ARGS = JSON.stringify([...JSON.parse(process.env.PORT_ARGS), "--addins", process.env.PORT_ADDINS]);
  // launchIde gives the IDE this path as TB_IDE, and the add-ins folder beside it
  install = process.env.PORT_ARGS ? process.env.PORT_IDE || (await docs("tb-install.mjs")).findIde() : process.env.PORT_EXE;
  ide = await launchIde({ exe: install, project: stage.open });
  c = await attachIde(ide);
  const first = await waitForCompile(c, { project: stage.open });
  assert.equal(first.code, undefined, JSON.stringify(first));
  main = await mainPath(c);
});
after(async () => {
  await shutdownIdeAsync(ide);
  stage?.remove();
});

const needs = (t, ...names) => {
  const lacking = names.filter((n) => !c.caps.has(n));
  if (lacking.length) t.skip(`the IDE does not list ${lacking.join(", ")}`);
  return lacking.length > 0;
};

// Skips when the IDE has not the command: it names every command of its own in command.list.
const needsCommand = async (t, id) => {
  if (needs(t, "command.execute", "command.get")) return true;
  const r = await c.request("command.get", { id });
  if (r.error?.code === "unknownCommand") return t.skip(`the IDE has no command ${id}`), true;
  assert.ok(r.result, JSON.stringify(r));
  return false;
};

// The first event `name` after `work`, within `ms`.
async function eventAfter(name, work, ms) {
  assert.deepEqual((await c.request("subscribe", { events: [name] })).result, {});
  const n = ide.c.log.length;
  await work();
  const e = await until(() => ide.c.log.slice(n).find((m) => m.event === name), ms);
  assert.ok(e, `no ${name} came`);
  return e.params;
}

test("an IDE starts with no project", async (t) => {
  if (needs(t, "project.get")) return;
  const none = await launchIde({ exe: install });
  try {
    assert.equal((await (await attachIde(none)).ask("project.get")).path, null);
  } finally {
    await shutdownIdeAsync(none);
  }
});

test("notifications reads an add-in's notification", async (t) => {
  if (!process.env.PORT_ADDINS) return t.skip("PORT_ADDINS names no folder with NotifyAddin");
  if (needs(t, "notification.list")) return;
  const text = "NotifyAddin: the project has loaded";
  const shown = await until(async () => (await op.notifications(c)).find((n) => n.trim() === text), 10000);
  assert.ok(shown, `notifications: ${JSON.stringify(await op.notifications(c))}`);
});

test("messageBoxes reads two boxes, the one on top last, and answerMessageBox closes one at a time", async (t) => {
  const about = "tbHelp_ShowAboutWindow";
  if (needs(t, "dialog.list", "dialog.answer") || (await needsCommand(t, about))) return;
  assert.deepEqual(await op.messageBoxes(c), []);
  const count = (n) => until(async () => (await op.messageBoxes(c)).length === n, 10000);
  await op.command(c, about);
  assert.ok(await count(1), "the box did not come");
  const [box] = await op.messageBoxes(c);
  assert.ok(box.title && box.text && box.buttons.includes("Close"), JSON.stringify(box));
  await op.command(c, about);
  assert.ok(await count(2), "the second box did not come");
  await op.answerMessageBox(c, "Close");
  assert.ok(await count(1), "the box on top did not go");
  await op.answerMessageBox(c, "Close");
  assert.ok(await count(0), "the lower box did not go");
});

test("openFile puts the cursor at the place, and a file the project has not is named", async (t) => {
  if (needs(t, "editor.open", "editor.get")) return;
  await op.openFile(c, `twinbasic:${main}`, { line: 3, column: 9 });
  const s = await op.editorState(c);
  assert.deepEqual(
    { ...s, lines: null },
    {
      file: main, line: 3, column: 9, selection: { startLine: 3, startColumn: 9, endLine: 3, endColumn: 9 },
      selectedText: "", lineText: '        Debug.Print "Hello"', lines: null, focused: true,
    },
  );
  assert.equal(lf(await op.editorText(c)), lf(stage.main));
  await assert.rejects(op.openFile(c, "/ConformanceDemo/Sources/None.twin"), /the project has no file \/ConformanceDemo\/Sources\/None\.twin/);
});

test("typeText and pressKey write at the cursor and over a selection", async (t) => {
  if (needs(t, "editor.open", "editor.setCursor", "editor.setSelection", "input.key", "input.text", "wait.idle")) return;
  await op.openFile(c, main);
  await op.setCursor(c, 3, 1);
  await op.pressKey(c, "End");
  await op.typeText(c, '\nDebug.Print "A+b!"');
  assert.equal(await op.waitForEditAnswer(c), true);
  assert.equal(await op.afterReveal(c), true);
  // an editor may indent the new line
  const s = await op.editorState(c);
  assert.equal(s.line, 4);
  assert.equal(s.lineText.trim(), 'Debug.Print "A+b!"');

  const from = s.lineText.indexOf("A+b!") + 1;
  await op.select(c, { startLine: 4, startColumn: from, endLine: 4, endColumn: from + 4 });
  assert.equal((await op.editorState(c)).selectedText, "A+b!");
  await op.pressKey(c, "Z");
  assert.equal((await op.editorState(c)).lineText.trim(), 'Debug.Print "Z"');
  await op.pressKey(c, "Backspace");
  assert.equal((await op.editorState(c)).lineText.trim(), 'Debug.Print ""');
  await op.pressKey(c, "ArrowUp");
  assert.equal((await op.editorState(c)).line, 3);
  await op.pressKey(c, "a", { ctrl: true });
  assert.equal(lf((await op.editorState(c)).selectedText), lf(await op.editorText(c)));
});

test("elementRect gives the Build button's place", async (t) => {
  if (needs(t, "element.find")) return;
  const r = await op.elementRect(c, "buildIcon");
  assert.ok(r.width > 0 && r.height > 0, JSON.stringify(r));
});

test("click on the page's Build button runs its command", async (t) => {
  if (needs(t, "build.ended") || (await needsCommand(t, "tbBuild_Start"))) return;
  const ended = await eventAfter("build.ended", () => op.click(c, "buildIcon"), 20000);
  assert.equal(ended.kind, "build");
});

test("click on the page's Clean button runs its command", async (t) => {
  if (needs(t, "build.ended") || (await needsCommand(t, "tbBuild_Clean"))) return;
  const ended = await eventAfter("build.ended", () => op.click(c, "trashIcon"), 20000);
  assert.equal(ended.kind, "clean", JSON.stringify(ended));
});

test("click on the page's Restart button gives a new compiler, which compiles the project", async (t) => {
  if (needs(t, "compiler.get") || (await needsCommand(t, "tbCompiler_Restart"))) return;
  const from = (await c.request("compiler.get", {})).result.pid;
  const n = ide.c.log.length;
  await op.click(c, "restartIcon");
  const ended = await until(() => ide.c.log.slice(n).find((m) => m.event === "compile.ended" && m.params.pid !== from), 60000);
  assert.ok(ended, "no compile of a new compiler ended");
  assert.equal((await c.request("compiler.get", {})).result.pid, ended.params.pid);
});

test("click on a menu of the bar opens it", async (t) => {
  if (needs(t, "menu.open", "menu.items", "input.key")) return;
  await op.click(c, "rootMenuFile");
  assert.equal((await c.request("menu.items", {})).result.open.length, 1);
  await op.pressKey(c, "Escape");
  assert.deepEqual((await c.request("menu.items", {})).result.open, []);
});

test("clickAt and a test's own mouse events: the File menu, and the editor's context menu", async (t) => {
  if (needs(t, "input.pointer", "element.find", "menu.items", "editor.open")) return;
  const open = async () => (await c.request("menu.items", {})).result.open;
  const file = await op.elementRect(c, "rootMenuFile");
  await op.clickAt(c, file.x + file.width / 2, file.y + file.height / 2);
  assert.equal((await open()).length, 1);
  await op.pressKey(c, "Escape");
  assert.deepEqual(await open(), []);

  await op.openFile(c, main);
  const { nodes } = (await c.request("element.find", { selector: { role: "editor" } })).result;
  const { bounds: b } = nodes[0];
  const at = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: "none", buttons: 0 });
  for (const type of ["mousePressed", "mouseReleased"]) {
    await c.send("Input.dispatchMouseEvent", { type, ...at, button: "right", buttons: type === "mousePressed" ? 2 : 0, clickCount: 1 });
  }
  assert.equal((await open()).length, 1);
  await op.pressKey(c, "Escape");
  assert.deepEqual(await open(), []);
});

test("click fails naming the target: one that is not there, and one the page alone can give", async (t) => {
  if (needs(t, "element.click")) return;
  await assert.rejects(op.click(c, { css: "div", text: "No Such Thing" }, { timeout: 200 }), /^Error: cannot click div with the text "No Such Thing": .*noSuchElement/);
  await assert.rejects(op.click(c, "SAVEBTN"), /not ported to the protocol: the page's element #SAVEBTN/);
});

// Last, since the project closes: the editor has changes, so the IDE asks.
test("messageBoxes reads the save prompt and answerMessageBox presses its button", async (t) => {
  if (needs(t, "dialog.list", "dialog.answer", "project.close", "editor.open")) return;
  await op.openFile(c, main);
  await op.pressKey(c, "Home");
  await op.typeText(c, " ");
  assert.deepEqual(await op.messageBoxes(c), []);
  const closing = c.request("project.close", {}, { timeout: 30000 });
  const box = await until(async () => (await op.messageBoxes(c)).at(-1), 10000);
  assert.ok(box?.buttons.includes("Cancel"), JSON.stringify(box));
  assert.ok(box.title && box.text, JSON.stringify(box));
  await op.answerMessageBox(c, "Cancel");
  assert.equal((await closing).error?.code, "refused");
  assert.deepEqual(await op.messageBoxes(c), []);
});

// ------------------------------------------------------------------ over scripted answers

// A connection whose requests `answers` gives: a result, or {error}. `asked` keeps what was sent.
function scripted(answers) {
  const asked = [];
  return {
    asked,
    async request(method, { timeout, ...params }) {
      asked.push([method, params]);
      const a = answers[method];
      const r = typeof a === "function" ? a(params) : a;
      return r?.error ? r : { result: r ?? {} };
    },
  };
}
const fails = (code, data) => ({ error: { code, message: code, data } });

test("what a target of the page becomes", () => {
  assert.deepEqual(selectorOf("addinButton-ShowToolWindow"), { addinButton: "ShowToolWindow" });
  assert.deepEqual(selectorOf("trashIcon"), { selector: { role: "button", command: "tbBuild_Clean" } });
  assert.deepEqual(selectorOf({ toolWindow: "W", css: "#myButton11" }), { selector: {}, own: "myButton11" });
  assert.deepEqual(selectorOf({ toolWindow: "W", css: ".colMatch", text: "Dim x" }), { selector: { text: "Dim x" }, toolWindow: "W" });
  assert.deepEqual(selectorOf({ css: ".msgBoxButton", text: "OK", last: true }), { selector: { role: "button", text: "OK", last: true } });
  assert.throws(() => selectorOf({ css: ".modalTitleBarCloseBtn" }), /not ported to the protocol: the page's element \.modalTitleBarCloseBtn/);
});

test("an add-in's toolbar button is found among the add-ins, by its own id", async () => {
  const s = scripted({
    "compiler.get": { addins: [{ name: "One" }, { name: "Two" }] },
    "element.find": ({ selector }) => (selector.id === "addin/Two/Show" ? { nodes: [{ handle: 5 }] } : fails("noSuchElement")),
  });
  await op.click(s, "addinButton-Show");
  assert.deepEqual(s.asked.at(-1)[1].selector, { id: "addin/Two/Show", role: "button" });
  const unnamed = (nodes) =>
    scripted({
      "compiler.get": { addins: [{ name: "One" }, { name: "Two" }] },
      "element.find": ({ selector }) => (selector.id === "addin//Show" ? { nodes } : fails("noSuchElement")),
      "element.click": {},
    });
  const u = unnamed([{ handle: 5 }]);
  await op.click(u, "addinButton-Show");
  assert.deepEqual(u.asked.at(-1), ["element.click", { ...u.asked.at(-1)[1], selector: { id: "addin//Show", role: "button" } }]);
  await assert.rejects(op.click(unnamed([{ handle: 5 }, { handle: 6 }]), "addinButton-Show"), /2 add-ins have a toolbar button Show/);
});

test("a command that is disabled is tried again until it is enabled", async () => {
  let n = 0;
  const s = scripted({ "command.execute": () => (++n < 3 ? fails("disabled") : { dispatched: true }) });
  await op.click(s, "restartIcon");
  assert.deepEqual(s.asked, Array(3).fill(["command.execute", { id: "tbCompiler_Restart" }]));
  await assert.rejects(op.click(scripted({ "command.execute": fails("disabled") }), "trashIcon", { timeout: 150 }), /command\.execute: disabled/);
});

test("a click on the error panel's button is errorPanel.press, tried again until the panel is there", async () => {
  let n = 0;
  const s = scripted({ "debugger.errorPanel.press": () => (++n < 3 ? fails("refused") : {}) });
  await op.click(s, { css: ".errorWidgetButton", text: "Stop" });
  assert.deepEqual(s.asked, Array(3).fill(["debugger.errorPanel.press", { button: "Stop" }]));
  const none = scripted({ "debugger.errorPanel.press": fails("noSuchElement") });
  await assert.rejects(op.click(none, { css: ".errorWidgetButton", text: "Nope" }, { timeout: 150 }), /debugger\.errorPanel\.press: noSuchElement/);
});

test("an add-in's own id is found under its window's id, or under the id of the window's element", async () => {
  const pressed = (ids) => scripted({
    "toolWindow.list": { windows: [{ id: "W", root: 7 }] },
    "element.describe": { node: { handle: 7, id: "toolWindow/W" } },
    "element.find": ({ selector }) => (ids.includes(selector.id) ? { nodes: [{ handle: 1 }] } : fails("noSuchElement")),
  });
  for (const [there, id] of [["W/myButton11", "W/myButton11"], ["toolWindow/W/myButton11", "toolWindow/W/myButton11"], ["none", "W/myButton11"]]) {
    const s = pressed([there]);
    await op.click(s, { toolWindow: "W", css: "#myButton11" });
    assert.deepEqual(s.asked.findLast(([m]) => m === "element.click")[1].selector, { id });
  }
});

test("a click in a tool window searches it, and searches again when it was drawn anew", async () => {
  let root = 7;
  const s = scripted({
    "toolWindow.list": () => ({ windows: [{ id: "W", root }] }),
    "element.click": ({ selector }) => (selector.within === 7 ? ((root = 8), fails("stale", { handle: 7 })) : {}),
  });
  await op.click(s, { toolWindow: "W", css: ".hit", text: "Collection.Add" }, { clickCount: 2 });
  const clicks = s.asked.filter(([m]) => m === "element.click").map(([, p]) => p);
  assert.deepEqual(clicks.map((p) => [p.selector, p.clickCount]), [
    [{ text: "Collection.Add", within: 7 }, 2],
    [{ text: "Collection.Add", within: 8 }, 2],
  ]);
  const none = scripted({ "toolWindow.list": { windows: [] } });
  await assert.rejects(op.click(none, { toolWindow: "W", css: ".hit", text: "x" }, { timeout: 150 }), /cannot click \.hit with the text "x" in tool window W: there is no such element/);
});

test("a tool window's text is its innermost elements', and a list's items their texts", async () => {
  const s = scripted({
    "toolWindow.list": { windows: [{ id: "W", title: "T", visible: true, root: 1 }] },
    "element.tree": { nodes: [{ handle: 1, text: "all of it" }, { handle: 2, text: "" }, { handle: 3, text: "11. ShowMessageBox" }, { handle: 4, text: "last" }], children: { 1: [2, 4], 2: [3] } },
    "element.find": { nodes: [{ handle: 5 }] },
    "element.items": { items: [{ index: 0, text: "one" }, { index: 1, text: "two" }], total: 2 },
  });
  assert.deepEqual(await op.toolWindow(s, "W"), { id: "W", title: "T", visible: true, text: "11. ShowMessageBox\nlast" });
  assert.equal(await op.toolWindow(s, "Other"), null);
  assert.deepEqual(await op.listViewItems(s, { toolWindow: "W", css: "#resultsList" }), [{ text: "one" }, { text: "two" }]);
  assert.equal(await op.listViewItems(scripted({ "element.find": fails("noSuchElement") }), "buildIcon"), null);
});

test("answerMessageBox takes the box on top that has the button, and tries again when it goes", async () => {
  const box = (handle, ...captions) => ({ handle, kind: "messageBox", title: "", text: "", buttons: captions.map((caption) => ({ caption })) });
  let dialogs = [box(1, "OK"), box(2, "OK"), box(3, "Close"), { ...box(4, "OK"), kind: "native" }];
  const s = scripted({
    "dialog.list": () => ({ dialogs }),
    "dialog.answer": ({ handle }) => (handle === 2 ? ((dialogs = [box(1, "OK")]), fails("stale")) : {}),
  });
  await op.answerMessageBox(s, "OK");
  assert.deepEqual(s.asked.filter(([m]) => m === "dialog.answer").map(([, p]) => p), [{ handle: 2, button: "OK" }, { handle: 1, button: "OK" }]);
});

test("setCursor and select throw when the editor has not the focus", async () => {
  const s = scripted({ "editor.get": { file: "/P/Sources/a.twin" }, "editor.setCursor": { focused: false }, "editor.setSelection": { focused: false } });
  await assert.rejects(op.setCursor(s, 1, 1), /has not taken the focus/);
  await assert.rejects(op.select(s, { startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }), /has not taken the focus/);
});

test("an IDE that does not serve a request is named by its answer", async () => {
  await assert.rejects(op.pressKey(scripted({ "input.key": fails("unsupported") }), "F9"), /input\.key: unsupported/);
});

// ------------------------------------------------------------------ against the documentation's own

test("a key's code and Shift are the ones the documentation's pressKey sends", async () => {
  const { pressKey } = await docs("tb-input.mjs");
  const names = ["Enter", "Tab", "ArrowUp", "Insert", "F1", "F12"];
  for (let i = 32; i < 127; i++) names.push(String.fromCharCode(i));
  for (const name of names) {
    const sent = [];
    await pressKey({ send: async (_, p) => void sent.push(p) }, name);
    const key = sent.filter((p) => p.type !== "keyUp").at(-1);
    assert.deepEqual(op.keyFor(name), { code: key.code, shift: key.modifiers === 8 }, name);
  }
  for (const name of ["é", "F13", "Nope"]) assert.throws(() => op.keyFor(name));
});

test("every helper the documentation's tb-operate gives reaches the IDE over the protocol, but waitFor", async () => {
  const theirs = Object.keys(await docs("tb-operate.mjs"));
  const shim = readFileSync(path.join(here, "lane", "tb-operate.mjs"), "utf8");
  const ours = [...shim.matchAll(/^export \{([^}]*)\}/gm)].flatMap((m) => m[1].split(",").map((n) => n.trim()).filter(Boolean));
  assert.deepEqual(theirs.filter((n) => !ours.includes(n)), ["waitFor"]);
  assert.deepEqual(ours.filter((n) => !theirs.includes(n)), []);
});
