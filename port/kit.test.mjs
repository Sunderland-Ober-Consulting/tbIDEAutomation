// port/lane/kit.mjs, what the shared kits of the lane tests read and do, over scripted answers with no IDE;
// and what a lane's start and end make of a missing project and a crash. port/edits.test.mjs checks that the
// kits' edits fit the documentation. TB_DOCS names the documentation's checkout.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { methods } from "../test/conformance/lib/catalogue.mjs";
import { openDialog, openToolWindow } from "./controls.mjs";
import * as customising from "./lane/customising.mjs";
import * as help from "./lane/help.mjs";
import * as kit from "./lane/kit.mjs";
import * as menus from "./lane/menus.mjs";
import { nextIde, takeNext } from "./lane/next.mjs";
import { ideArgs } from "./protocol-build.mjs";
import { connection, makeTemp, readCrash, removeTemp, waitForCompile } from "./protocol-lane.mjs";

// A connection whose answers are `byMethod`'s, a value or a function of the params; one with `code` is an error.
// `asked` has each request, and `raise` gives the client an event.
function fake(byMethod = {}) {
  const client = { log: [], waiters: new Set() };
  const asked = [];
  return {
    ide: { c: client },
    caps: new Set(["dialog.opened", "project.opening", "shell.requested"]),
    asked,
    async request(method, { timeout, ...params }) {
      asked.push([method, params]);
      const a = byMethod[method];
      const r = (typeof a === "function" ? a(params) : a) ?? {};
      return r.code ? { error: r } : { result: r };
    },
    raise(event, params) {
      client.log.push({ event, params });
      for (const w of [...client.waiters]) w();
    },
  };
}
const native = (handle, picker) => ({ dialog: { handle, kind: "native", picker, title: "", text: "", buttons: [] } });
const R = (x, y, w, h) => ({ x, y, w, h });

test("every request the kits make is one of the protocol's", () => {
  const source = ["lane/kit", "lane/help", "lane/menus", "lane/customising", "controls"].map((name) => readFileSync(new URL(`./${name}.mjs`, import.meta.url), "utf8")).join("\n");
  const asked = [...source.matchAll(/\b(?:ask\(c, |act\(|c\.request\()"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(asked.length > 20);
  assert.deepEqual(asked.filter((m) => !methods.has(m)), []);
});

test("the guard answers each picker, every time, and Cancel when no answer was given; a message box it leaves", async () => {
  const c = fake();
  await kit.guard(c);
  assert.deepEqual(c.asked.splice(0), [["subscribe", { events: ["dialog.opened", "shell.requested", "project.opening"] }]]);
  c.raise("dialog.opened", native(1, "openProject"));
  await kit.setAnswer(c, "OpenProject", "C:\\a.twinproj");
  c.raise("dialog.opened", native(2, "openProject"));
  c.raise("dialog.opened", native(3, "openProject"));
  c.raise("dialog.opened", native(4, "messageBox"));
  const path = "C:\\a.twinproj";
  assert.deepEqual(c.asked, [["dialog.answer", { handle: 1 }], ["dialog.answer", { handle: 2, path }], ["dialog.answer", { handle: 3, path }]]);
  c.raise("shell.requested", { url: "https://x.test/" });
  assert.deepEqual(await kit.hostCalls(c), [["OpenProject", [], ""], ["OpenProject", [], path], ["OpenProject", [], path], ["Shell", ["https://x.test/"], ""]]);
  assert.deepEqual(await kit.hostCalls(c), [], "read once");
  assert.deepEqual(await kit.shells(c), ["https://x.test/"]);
  assert.deepEqual(await kit.shells(c), ["https://x.test/"], "kept");
});

test("a held open is recorded and cancelled, and what the guard could not answer is told", async () => {
  const c = fake({ "project.cancel": { code: "refused", message: "none is held" } });
  await kit.guard(c, { hold: true });
  c.raise("project.opening", { path: "$\\_Standard EXE", source: "startPage" });
  assert.deepEqual(c.asked.at(-1), ["project.cancel", {}]);
  await new Promise((r) => setTimeout(r, 10));
  await assert.rejects(kit.happened(c), /could not answer the IDE: project\.cancel: refused/);
});

test("what the IDE did, its settings and its requests, in the kits' words", async () => {
  const c = fake();
  await kit.guard(c);
  c.raise("project.closed", { path: "C:\\a.twinproj" });
  c.raise("dialog.opened", native(1, "openProjectVBP"));
  c.raise("project.opening", { path: "C:\\b.twinproj", source: "menu" });
  const key = "HKEY_CURRENT_USER\\Software\\VB and VBA Program Settings\\twinBASIC_IDE\\IDESettings";
  c.raise("registry.changed", { key, name: "NEWFRONTPAGE", value: "{}" });
  c.raise("registry.changed", { key, name: "PUBLISHER", value: "secret" });
  c.raise("registry.changed", { key: "HKEY_CURRENT_USER\\Software\\Other", name: "X", value: "1" });
  c.raise("network.requested", { url: "https://www.everythingaccess.com/list?key=1", method: "GET" });
  assert.deepEqual(await kit.happened(c), ["call closeProjectNow", "dialog OpenProjectVBP", "open C:\\b.twinproj"]);
  assert.deepEqual(await kit.settingSaves(c), [["NEWFRONTPAGE", "{}"], ["PUBLISHER", "(value not kept)"]]);
  assert.deepEqual(await kit.requests(c, /everythingaccess/), ["https://www.everythingaccess.com/list?..."]);
});

test("a box's text is all it shows, and the system's boxes are apart", async () => {
  const box = { handle: 5, kind: "messageBox", title: "twinBASIC", text: "Delete it?\nNo undo.", buttons: [{ caption: "Delete" }, { caption: "Cancel" }] };
  const system = { handle: 9, kind: "native", picker: "messageBox", title: "bad file format", text: "WARNING", buttons: [{ caption: "OK" }] };
  const c = fake({ "dialog.list": { dialogs: [box, system] } });
  assert.deepEqual(await kit.boxes(c), [{ title: "twinBASIC", text: "twinBASIC Delete it? No undo. Delete Cancel", buttons: ["Delete", "Cancel"] }]);
  assert.deepEqual(await kit.nativeBoxes(c), [{ handle: 9, title: "bad file format", texts: ["WARNING"], buttons: [{ text: "OK" }] }]);
  await kit.pressNative(c);
  assert.deepEqual(c.asked.at(-1), ["dialog.answer", { handle: 9, button: "OK" }]);
});

test("the explorer's rows, closed folders, and where a row is", async () => {
  const row = (path, type, more = {}) => ({ index: 0, text: path.split("/").pop(), visible: true, data: { path, type }, ...more });
  const tree = [row("/P", "folder", { expanded: true, children: [
    row("/P/Sources", "folder", { expanded: false, children: [row("/P/Sources/A.twin", "twin", { visible: false })] }),
    row("/P/Settings", "json"),
  ] })];
  const c = fake({ "explorer.get": { rows: tree, selected: ["/P/Settings"] }, "explorer.reveal": { bounds: R(10, 20, 200, 16) } });
  assert.deepEqual((await kit.rows(c)).map((r) => [r.path, r.collapsed, r.sel]), [["/P", false, false], ["/P/Sources", true, false], ["/P/Settings", false, true]]);
  assert.equal((await kit.rows(c, { all: true })).length, 4);
  assert.deepEqual(await kit.nodeAt(c, "/P/Sources"), { x: 40, y: 28 });
  assert.equal(await kit.nodeAt(c, "/P/Sources/A.twin"), null);
});

test("the files of the project: whether one is there, its text, its sources and resources", async () => {
  const paths = ["/P", "/P/Sources", "/P/Sources/A.twin", "/P/Sources/Sub", "/P/Sources/Sub/B.twin", "/P/Resources", "/P/Resources/CUSTOM", "/P/Resources/CUSTOM/"];
  const c = fake({
    "project.files": { items: paths.map((path) => ({ path })) },
    "project.readFile": ({ path }) => (path === "/P/Settings" ? { data: Buffer.from("{}").toString("base64") } : { code: "noSuchElement", message: "none" }),
  });
  assert.equal(await kit.exists(c, "/p/sources/a.TWIN"), true);
  assert.equal(await kit.exists(c, "/P/Sources/C.twin"), false);
  assert.equal(await kit.readUnderRoot(c, "Settings"), "{}");
  assert.equal(await kit.fileText(c, "/P/None"), null);
  assert.deepEqual(await kit.sources(c), ["A.twin", "Sub"]);
  assert.deepEqual(await kit.resources(c), [["CUSTOM", "", ""]]);
  const none = fake({ "project.files": { code: "noProject", message: "none" } });
  assert.deepEqual(await kit.projectPaths(none), []);
});

test("the New / Open Project dialog: its section, its selected item, the focus and the highlighted button", async () => {
  const node = (handle, role, text, bounds, more = {}) => ({ handle, role, text, bounds, visible: true, focused: false, states: [], ...more });
  const nodes = [
    node(1, "dialog", "", R(0, 0, 600, 400)),
    node(2, "listItem", "", R(0, 40, 100, 20), { states: ["selected"] }),
    node(3, "label", "New", R(5, 42, 40, 16)),
    node(4, "label", "Recent", R(5, 72, 40, 16)),
    node(5, "listItem", "", R(200, 40, 100, 100), { states: ["selected"] }),
    node(6, "label", "Standard EXE", R(210, 100, 80, 14)),
    node(7, "label", "(Console App)", R(210, 118, 80, 14)),
    node(8, "textBox", "", R(200, 5, 300, 20)),
  ];
  const c = fake({
    "dialog.list": { dialogs: [{ handle: 1, kind: "startPage", title: "New / Open Project", text: "", buttons: [{ caption: "Open", default: true }, { caption: "Cancel", default: false }] }] },
    "element.tree": { nodes, children: { 1: [2, 4, 5, 8], 2: [3], 5: [6, 7] } },
    "element.find": { nodes: [nodes[7]] },
    "dialog.startPage": { sections: [{ id: "new", title: "New", items: [{ name: "Standard EXE", path: "$\\_Standard EXE", bounds: R(200, 40, 100, 100), selected: true }] }, { id: "recent", title: "Recent", items: [] }], section: "new", search: "", focused: "item:$\\_Standard EXE" },
  });
  assert.deepEqual(await kit.startDialog(c), { rail: "New", search: "", selected: "Standard EXE", focus: "card:Standard EXE", hilite: ["Open"] });
  assert.deepEqual(await kit.startItems(c), [["Standard EXE | (Console App)", "$\\_Standard EXE"]]);
  assert.equal(await kit.startItemAt(c, /^Standard EXE$/), null, "a variant's badge is part of its text");
  assert.deepEqual(await kit.startItemAt(c, /^Standard EXE \(Console/), { x: 250, y: 90 });
  await kit.clickSearch(c);
  assert.deepEqual(c.asked.at(-1), ["input.pointer", { action: "click", x: 250, y: 15, button: "left", clickCount: 1 }]);
  assert.equal(await kit.startDialog(fake({ "dialog.list": { dialogs: [] } })), null);
});

test("a drag is seen half way: whether the row under it is marked, by itself or by what holds it", async () => {
  const answers = (states) => ({
    "element.hitTest": { node: { handle: 7, states: [] }, path: [7, 6, 1] },
    "element.describe": ({ handle }) => ({ node: { handle, states: handle === 6 ? states : [] } }),
  });
  const c = fake(answers(["selected", "dropTarget"]));
  assert.equal(await kit.drag(c, { x: 0, y: 0 }, { x: 60, y: 120 }), true);
  const pointer = c.asked.filter(([m]) => m === "input.pointer").map(([, p]) => p);
  assert.deepEqual(pointer.map((p) => p.action), ["move", "down", "move", "move", "move", "move", "move", "move", "up"]);
  assert.deepEqual(pointer.at(-2), { action: "move", x: 60, y: 120 });
  assert.equal(await kit.drag(fake(answers([])), { x: 0, y: 0 }, { x: 60, y: 120 }), false);
});

test("the name a Save As picker offers is told", async () => {
  const c = fake();
  await kit.guard(c);
  const d = native(1, "saveProjectAs");
  d.dialog.pickerArgs = { fileName: "NewProject", multi: false };
  c.raise("dialog.opened", d);
  assert.deepEqual(await kit.hostCalls(c), [["SaveProjectAs", ["NewProject"], ""]]);
});

test("a menu's item by the start of its text, and the check box of a row", async () => {
  const c = fake({
    "menu.open": { items: [{ text: "", separator: true }, { text: "&Close Project" }] },
    "dialog.list": { dialogs: [{ handle: 1, kind: "dialog", title: "Import", text: "", buttons: [] }] },
    "element.tree": {
      nodes: [[3, "checkBox", "", R(0, 0, 16, 16)], [5, "label", "Other.twin", R(30, 0, 80, 16)], [4, "checkBox", "", R(0, 20, 16, 16)], [2, "label", "Startup.twin", R(30, 20, 80, 16)]].map(
        ([handle, role, text, bounds]) => ({ handle, role, text, bounds, visible: true }),
      ),
      children: { 1: [3, 5, 4, 2] },
    },
  });
  await kit.menu(c, "File", "Close Project");
  assert.deepEqual(c.asked.at(-1), ["menu.invoke", { path: ["File", "&Close Project"] }]);
  await kit.tickRow(c, "Startup.twin");
  assert.deepEqual(c.asked.at(-1), ["element.click", { handle: 4 }]);
});

test("whether a row's file is linked and whether it is missing, and the row's tooltip", async () => {
  const row = { index: 0, text: "U.twin", visible: true, data: { path: "/P/U.twin", type: "twin", linked: true, missing: false } };
  const at = (tip) => {
    let over = false;
    return fake({
      "explorer.get": { rows: [row], selected: [] },
      "explorer.reveal": { bounds: R(0, 20, 60, 16) },
      "input.pointer": ({ y }) => void (over = y === 28),
      "element.find": () => (over ? { nodes: [{ handle: 9, role: "tooltip", visible: true, text: tip }] } : { code: "noSuchElement", message: "none" }),
    });
  };
  const linked = "/P/U.twin\n\nRelative path: \\U.twin\nAbsolute path: C:\\U.twin";
  assert.equal(await kit.rowTip(at(linked), "/P/U.twin"), linked);
  assert.deepEqual(await kit.linkState(at(linked), "/P/U.twin"), { isLinked: true, isError: false });
  assert.equal(await kit.linkState(at(""), "/P/None.twin"), null);
  delete row.data.linked;
  await assert.rejects(kit.linkState(at(""), "/P/U.twin"), /protocol 1\.8/);
});

test("the dialog that links a file: its title, labels, box and the place it resolves to", async () => {
  const node = (handle, role, text, more = {}) => ({ handle, role, text, visible: true, properties: {}, ...more });
  const nodes = [
    node(1, "dialog", ""), node(2, "label", "Change Link"), node(3, "label", "New linked file location"),
    node(4, "textBox", "", { properties: { value: "\\Sources\\" } }), node(5, "label", "Resolved file location"), node(6, "label", "C:\\P\\Sources\\U.twin"),
  ];
  const buttons = ["Browse...", "Change Link", "Cancel"].map((caption) => ({ caption }));
  const c = fake({
    "dialog.list": { dialogs: [{ handle: 1, kind: "dialog", title: "", text: "", buttons }] },
    "element.tree": { nodes, children: { 1: [2, 3, 4, 5, 6] } },
  });
  assert.deepEqual(await kit.linkDialog(c), {
    title: "Change Link",
    labels: ["New linked file location", "Resolved file location"],
    input: "\\Sources\\",
    preview: "C:\\P\\Sources\\U.twin",
    buttons: ["Browse...", "Change Link", "Cancel"],
  });
  assert.equal(await kit.linkDialog(fake({ "dialog.list": { dialogs: [] } })), null);
});

test("alerts are answered one after the other, and a question is left", async () => {
  const up = [
    { handle: 1, kind: "messageBox", text: "Sure?", buttons: [{ caption: "Delete" }, { caption: "Cancel" }] },
    { handle: 2, kind: "native", picker: "messageBox", text: "an  alert", buttons: [{ caption: "OK" }] },
  ];
  const c = fake({ "dialog.list": () => ({ dialogs: [...up] }), "dialog.answer": ({ handle }) => void up.splice(up.findIndex((d) => d.handle === handle), 1) });
  assert.deepEqual(await kit.alerts(c), ["an alert"]);
  assert.deepEqual(up.map((d) => d.handle), [1]);
});

test("Project Settings: the texts of a row, its tick box by a pattern, and whether Apply Changes can be pressed", async () => {
  const node = (handle, text, bounds) => ({ handle, role: "label", text, bounds, visible: true });
  const nodes = [node(3, "Other", R(40, 0, 200, 16)), node(4, "x", R(0, 20, 10, 16)), { ...node(5, "", R(20, 20, 16, 16)), role: "checkBox" }, node(2, "[LINKED-PACKAGE] Data Source", R(40, 20, 200, 16))];
  const c = fake({
    "dialog.list": { dialogs: [{ handle: 1, kind: "dialog", title: "P", text: "", buttons: [{ caption: "Apply Changes", enabled: false }] }] },
    "element.tree": { nodes, children: { 1: [3, 4, 5, 2] } },
  });
  assert.deepEqual(await kit.rowTexts(c, /Data Source/), ["x [LINKED-PACKAGE] Data Source"]);
  assert.equal(await kit.settingsOpen(c), true);
  assert.equal(await kit.buttonEnabled(c, "Apply Changes"), false);
  await kit.tickRow(c, /Data Source/);
  assert.deepEqual(c.asked.at(-1), ["element.click", { handle: 5 }]);
});

test("the object view's rows, a tab's text and its bar, the submenu's ticks and the box with the focus", async () => {
  const row = (text, more) => ({ index: 0, text, visible: true, bounds: R(0, 0, 100, 20), data: {}, ...more });
  const c = fake({
    "explorer.get": { mode: "object", rows: [row("Modules", { children: [row("Startup", { bounds: R(10, 20, 80, 20) })] })] },
    "editor.tabs": { tabs: [{ file: "/P/U.twin" }] },
    "editor.text": { text: "' U" },
    "element.find": ({ selector }) => ({ nodes: selector.role === "textBox" ? [{ focused: true, visible: true, properties: { value: ">u" } }] : [{ visible: true }] }),
    "menu.items": { open: [[], [{ text: "&Embedded In Project", checked: true, bounds: R(0, 0, 9, 9) }, { separator: true }, { text: "Linked File", bounds: R(0, 9, 9, 9) }]] },
  });
  assert.deepEqual(await kit.objectRow(c, "Startup"), { x: 50, y: 30 });
  assert.equal(await kit.objectRow(c, "None"), null);
  assert.deepEqual(await kit.tabText(c, "/P/u.twin"), { text: "' U", bar: "flex" });
  assert.equal((await kit.tabText(c, "/P/None.twin")).text, null);
  assert.deepEqual(await kit.submenuTicks(c), [["Embedded In Project", true], ["Linked File", false]]);
  assert.deepEqual(await kit.focusedBox(c), { value: ">u", focused: true });
});

test("a panel's ... icon is the nameless button nearest to its title, and a header without one has none", async () => {
  const node = (handle, role, text, x, y, more = {}) => ({ handle, role, text, name: text, visible: true, bounds: R(x, y, 20, 20), properties: {}, ...more });
  const nodes = [
    node(1, "window", "", 0, 0),
    node(2, "panel", "", 0, 0),
    node(3, "label", "OPEN EDITORS", 20, 0),
    node(4, "button", "", 60, 0),
    node(10, "panel", "", 100, 0),
    node(11, "button", "", 100, 0, { name: "Move (docked)" }),
    node(12, "label", "EDITOR 1", 120, 0),
    node(13, "button", "", 400, 0, { name: "Close this panel" }),
    node(14, "button", "", 380, 0),
    node(15, "button", "", 360, 0, { properties: { command: "tbOther" } }),
    node(16, "button", "", 140, 40),
    node(20, "panel", "", 500, 0),
    node(21, "button", "", 500, 0),
  ];
  const children = { 1: [2, 10, 20], 2: [3, 4], 10: [11, 12, 13, 14, 15, 16], 20: [21] };
  const tree = (list) => fake({ "element.tree": ({ root }) => ({ nodes: root ? list.filter((n) => children[root].includes(n.handle)) : list, children }) });
  assert.deepEqual(await kit.panelMenuIcon(tree(nodes), /^EDITOR/), { x: 390, y: 10 });
  assert.equal(await kit.panelMenuIcon(tree(nodes.filter((n) => n.handle !== 14)), /^EDITOR/), null);
  assert.equal(await kit.panelMenuIcon(tree(nodes), /^WATCHES/), null);

  const item = (text, checked, y) => ({ text, enabled: true, submenu: false, separator: false, checked, bounds: R(0, y, 100, 20) });
  const c = fake({ "menu.items": { open: [[item("Show CodeLens", false, 0), { text: "", separator: true }, item("Drag &And Drop", true, 20)]] } });
  assert.deepEqual((await kit.menuItems(c)).map((i) => [i.text, i.ticked]), [["Show CodeLens", false], ["Drag And Drop", true]]);
});

test("the compiler's badge and its tooltip, an item of a bar's menu, and the boxes with one button, left up", async () => {
  const c = fake({
    "compiler.get": { services: { text: "x", state: "unavailable", tooltip: "COMPILER: Disconnected\n  FS: Disconnected\n" } },
    "menu.open": { items: [{ text: "", separator: true }, { text: "Compiler services &TRACE mode: Disabled" }] },
    "dialog.list": { dialogs: [{ handle: 1, kind: "messageBox", text: "save  failed", buttons: [{ caption: "OK" }] }, native(2, "openProject").dialog] },
  });
  assert.deepEqual(await kit.services(c), { badge: "tB Services: UNAVAILABLE", tip: ["COMPILER: Disconnected", "FS: Disconnected"] });
  assert.equal(await kit.menuText(c, "Help", /TRACE/), "Compiler services TRACE mode: Disabled");
  assert.deepEqual(c.asked.at(-1), ["menu.close", {}]);
  assert.equal(await kit.menuText(c, "Help", /None/), null);
  assert.deepEqual(await kit.alertsShown(c), ["save failed"]);
  assert.ok(!c.asked.some(([m]) => m === "dialog.answer"));
});

test("while a native box waits, the compiler's badge is the last event's", async () => {
  const c = fake({ "dialog.list": { dialogs: [{ ...native(3, "messageBox").dialog, title: "shutdown", buttons: [{ caption: "OK" }] }] } });
  await kit.guard(c);
  c.raise("compiler.services", { state: "operational", text: "" });
  c.raise("compiler.services", { state: "limited", text: "" });
  assert.deepEqual(await kit.services(c), { badge: "tB Services: LIMITED", tip: [] });
  assert.ok(!c.asked.some(([m]) => m === "compiler.get"));
});

test("whether a file open in a tab holds a text; a tab with no file is passed over", async () => {
  const c = fake({ "editor.tabs": { tabs: [{ file: null }, { file: "/P/A.twin" }] }, "editor.text": { text: "' MARK" } });
  assert.equal(await kit.editorHas(c, "MARK"), true);
  assert.equal(await kit.editorHas(c, "OTHER"), false);
});

test("an add-in's designer: its tab, its file, what it draws, and the TOOLBOX's items", async () => {
  const node = (handle, text, bounds, states = []) => ({ handle, text, bounds, states, visible: true });
  const byHandle = { 1: node(1, "", R(0, 0, 800, 600), ["selected"]), 2: node(2, "", R(0, 0, 100, 20), ["selected"]), 3: node(3, "Change", R(10, 2, 50, 16)), 4: node(4, "", R(0, 20, 100, 20)) };
  const tab = { name: "Sample.prb", file: "/P/Sample.prb", selected: true, bounds: R(0, 0, 100, 20), closeBounds: R(80, 5, 10, 10) };
  const answers = {
    "editor.tabs": { tabs: [tab] },
    "editor.get": { kind: "designer" },
    "designer.get": { kind: "custom", file: "/P/Sample.prb" },
    "element.find": { nodes: [node(7, "", R(0, 0, 9, 9))] },
    "element.tree": { nodes: [node(7, ""), node(8, "Designers probe: "), node(9, "Probe Default#1")], children: { 7: [8, 9] } },
    "designer.toolbox": { tiles: [{ name: "Change", bounds: R(0, 0, 100, 20) }, { name: "Restore", bounds: R(0, 20, 100, 20) }] },
    "element.hitTest": ({ y }) => ({ path: y < 20 ? [3, 2, 1] : [4, 1] }),
    "element.describe": ({ handle }) => ({ node: byHandle[handle] }),
  };
  const c = fake(answers);
  assert.deepEqual(await kit.tabNamed(c, "Sample.prb"), { x: 50, y: 10, close: { x: 85, y: 10 } });
  assert.equal(await kit.tabNamed(c, "None"), null);
  assert.deepEqual(await kit.selectedTab(c), { name: "/P/Sample.prb", type: "UIDesigner", uri: "/P/Sample.prb", body: "Designers probe: Probe Default#1" });
  assert.deepEqual(await kit.toolbox(c), [{ caption: "Change", selected: true }, { caption: "Restore", selected: false }]);
  assert.deepEqual(await kit.toolAt(c, "Restore"), { x: 50, y: 30 });
  assert.equal(await kit.toolAt(c, "None"), null);
  const unnamed = fake({ ...answers, "editor.tabs": { tabs: [{ ...tab, name: "(unnamed)", file: null }] }, "designer.get": { kind: "custom", file: null } });
  assert.deepEqual(await kit.selectedTab(unnamed), { name: "(unnamed)", type: "UIDesigner", uri: "", body: "Designers probe: Probe Default#1" });
  const code = await kit.selectedTab(fake({ ...answers, "editor.get": { kind: "code" } }));
  assert.deepEqual([code.type, code.uri, code.body], ["TextEditor", null, null]);
});

test("what a test asks of the next IDE is taken once", () => {
  nextIde({ configure: { firstRun: true } });
  assert.deepEqual(takeNext(), { configure: { firstRun: true } });
  assert.deepEqual(takeNext(), {});
});

test("an IDE with no project gets no argument for one", () => {
  const at = { pipe: "p", profile: "C:\\f", project: null };
  assert.deepEqual(ideArgs(["ide", "{project}", "--automation", "{pipe}", "--profile", "{profile}"], at), ["ide", "--automation", "p", "--profile", "C:\\f"]);
  assert.deepEqual(ideArgs(["--automation", "{pipe}"], at), ["--automation", "p"]);
  assert.deepEqual(ideArgs(["--automation", "{pipe}"], { ...at, project: "C:\\a" }), ["C:\\a", "--automation", "p"]);
});

test("a crash counts until a command clears the console, not when a program or the page does", async () => {
  const crash = { event: "compiler.crashed", params: { file: "A.twin" } };
  const clear = (by) => ({ event: "console.cleared", params: { by, lines: [] } });
  const read = (...log) => readCrash({ ide: { c: { log } } });
  assert.deepEqual(await read(crash, clear("program")), { n: 1, files: ["A.twin"] });
  assert.equal(await read(crash, clear("command")), null);
  assert.deepEqual(await read(crash, clear("command"), crash), { n: 1, files: ["A.twin"] });
});

// ------------------------------------------------------------------ the tests that read a few things by themselves

test("page: the hover, a place in the editor and the completion list's rows", async () => {
  const rows = [{ label: "Alpha", kind: "variable", detail: "Long" }, { label: "Bravo", kind: "variable", detail: "" }];
  const c = fake({
    "editor.widgets": { hover: { text: "a constant", links: [], bounds: R(0, 0, 9, 9) }, completion: { rows, selected: 0, bounds: null }, addin: [] },
    "editor.positionRect": ({ line }) => ({ rect: R(100, 40, 1, 18), visible: line === 4 }),
  });
  assert.equal(await kit.hoverText(c), "a constant");
  assert.deepEqual(await kit.completionRows(c), [{ name: "Alpha", kind: "variable", type: "Long" }, { name: "Bravo", kind: "variable", type: "" }]);
  assert.deepEqual(await kit.pointOf(c, 4, 18), { x: 102, y: 49, top: 40, height: 18 });
  assert.equal(await kit.pointOf(c, 90, 1), null);
  const none = fake({ "editor.widgets": { addin: [] } });
  assert.equal(await kit.hoverText(none), null);
  assert.deepEqual(await kit.completionRows(none), []);
});

test("page: an editor command that is gone is told apart from one that fails", async () => {
  assert.equal(await kit.editorCommand(fake(), "a.b", "again"), "ran");
  assert.equal(await kit.editorCommand(fake({ "editor.command": { code: "unknownCommand", message: "no such command" } }), "a.b"), "not found");
  await assert.rejects(kit.editorCommand(fake({ "editor.command": { code: "refused", message: "x" } }), "a.b"), /refused/);
});

test("page: the language service is asked at a place counted from 1, and answers one counted from 0", async () => {
  const c = fake({
    "language.hover": { markdown: null },
    "language.definition": { places: [{ file: "/P/Sources/A.twin", line: 8, column: 5 }] },
    "language.signatureHelp": { signatures: ["Sub Add(x)", "Sub Add()"], documentation: ["**Add**", null], active: 0, parameter: 0 },
    "language.completion": { items: [{ label: "Add", declaredAt: { file: "/P/Sources/A.twin", line: 8, column: 1 } }, { label: "If", declaredAt: null }], incomplete: false },
  });
  const [uri, at] = ["twinbasic:/P/Sources/A.twin", { line: 0, character: 4 }];
  assert.equal(await kit.languageHover(c, uri, at), null);
  assert.deepEqual(c.asked.at(-1), ["language.hover", { file: "/P/Sources/A.twin", line: 1, column: 5 }]);
  assert.deepEqual(await kit.languageDefinition(c, uri, at), { uri, range: { start: { line: 7, character: 4 } } });
  assert.deepEqual(await kit.languageSignatures(c, uri, at), [{ label: "Sub Add(x)", doc: "**Add**" }, { label: "Sub Add()", doc: null }]);
  assert.deepEqual(await kit.completionDeclaration(c, uri, at, "Add"), { uri: "/P/Sources/A.twin", line: 7 });
  assert.equal(c.asked.at(-1)[1].lazy, true);
  assert.equal(await kit.completionDeclaration(c, uri, at, "None"), null);
  assert.equal(await kit.languageDefinition(fake({ "language.definition": { places: [] } }), uri, at), null);
});

test("page: a link in the hover, by a part of its label, and an add-in's widgets", async () => {
  const link = { handle: 5, role: "link", text: "Help: Run probe", visible: true, bounds: R(10, 400, 60, 14) };
  const answers = {
    "editor.widgets": { hover: { text: "x", links: [], bounds: R(0, 0, 9, 9) }, addin: [{ id: "w", bounds: R(0, 30, 90, 20), root: 4 }] },
    "element.find": { nodes: [{ ...link, handle: 9, visible: false }, link] },
    "element.scrollIntoView": { bounds: R(10, 100, 60, 14) },
    "element.hitTest": { node: { handle: 6, role: "label" }, path: [6, 5, 1] },
    "element.tree": { nodes: [{ handle: 4, role: "custom", text: "" }, { handle: 8, role: "label", text: "See " }, link], children: { 4: [8, 5] } },
  };
  const c = fake(answers);
  assert.deepEqual(await kit.hoverLink(c, "Run probe"), { x: 40, y: 107, top: true, at: "label", html: null });
  assert.equal(await kit.hoverLink(c, "No args"), null);
  assert.equal(await kit.hoverLink(fake({ ...answers, "editor.widgets": { addin: [] } }), "Run probe"), null);
  assert.deepEqual(await kit.addinWidgets(c), { active: 1, nodes: [{ text: "See Help: Run probe", top: 30, height: 20, link: { x: 40, y: 407 } }] });
});

test("page: the texts a hover draws, bold or not, and none of what lies outside it", async () => {
  const run = (text, weight, x = 20) => ({ text, bounds: R(x, 20, 40, 14), font: { family: "x", size: 13, weight, style: "normal" } });
  const c = fake({
    "editor.widgets": { hover: { text: "x", links: [], bounds: R(10, 10, 200, 60) }, addin: [] },
    "capture.text": { runs: [run("ProbeHover2  html", 400), run(" ", 400), run("ProbeHover1 ", 700), run("beside", 400, 200)] },
  });
  assert.deepEqual(await kit.hoverRuns(c), [{ text: "ProbeHover2 html", bold: false }, { text: "ProbeHover1", bold: true }]);
  assert.deepEqual(c.asked.at(-1), ["capture.text", { target: { rect: R(10, 10, 200, 60) } }]);
  assert.deepEqual(await kit.hoverRuns(fake({ "editor.widgets": { addin: [] } })), []);
});

test("page: the CodeLens entries of the editor, without the links of an open hover", async () => {
  const link = (handle, text, y, visible = true) => ({ handle, role: "link", text, visible, bounds: R(20, y, 80, 10) });
  const editor = { handle: 2, role: "editor", text: "", visible: true, bounds: R(0, 0, 500, 500) };
  const at = (hover) =>
    fake({
      "editor.widgets": { hover, addin: [] },
      "element.find": { nodes: [editor] },
      "element.tree": { nodes: [editor, link(3, " ProbeLens 1 ", 40), link(4, "Run probe", 200), link(5, "Gone", 60, false)], children: { 2: [3, 4, 5] } },
    });
  const own = [{ text: "ProbeLens 1", x: 60, y: 45, shown: true }, { text: "Gone", x: 60, y: 65, shown: false }];
  assert.deepEqual(await kit.lenses(at({ text: "x", links: [], bounds: R(10, 190, 300, 60) })), own);
  assert.equal((await kit.lenses(at(undefined))).length, 3);
});

test("page: the page in a tool window's frame: its title, an element's middle, its scroll and a style", async () => {
  const browser = {
    "DOM.getDocument": { root: { nodeId: 1 } },
    "DOM.querySelector": ({ selector }) => ({ nodeId: { title: 2, h1: 3, body: 4 }[selector] ?? 0 }),
    "DOM.getOuterHTML": { outerHTML: "<title>Fixture A</title>" },
    "DOM.getBoxModel": { model: { border: [8, 10, 108, 10, 108, 30, 8, 30] } },
    "Page.getLayoutMetrics": { cssLayoutViewport: { pageX: 0, pageY: 400 } },
    "CSS.getComputedStyleForNode": { computedStyle: [{ name: "color", value: "red" }, { name: "background-color", value: "rgb(17, 17, 17)" }] },
  };
  const origin = "http://localhost:5/";
  const at = (more = {}) =>
    fake({
      "web.frames": { frames: [{ id: "x", url: "http://localhost:9/" }, { id: "f", url: `${origin}a.html` }] },
      "web.devtools": ({ frame, method, params }) => {
        assert.equal(frame, "f");
        const a = { ...browser, ...more }[method];
        const r = typeof a === "function" ? a(params) : a;
        return r?.code ? r : { result: r ?? {} };
      },
    });
  assert.equal((await kit.frameOf(at(), origin)).url, `${origin}a.html`);
  assert.equal(await kit.frameTitle(at(), origin), "Fixture A");
  assert.equal(await kit.frameTitle(at({ "DOM.querySelector": { code: "refused", message: "no node" } }), origin), "");
  assert.deepEqual(await kit.frameElement(at(), origin, "h1"), { x: 58, y: 20 });
  await assert.rejects(kit.frameElement(at(), origin, "#none"), /has no #none/);
  assert.equal(await kit.frameScroll(at(), origin), 400);
  assert.equal(await kit.frameStyle(at(), origin, "body", "background-color"), "rgb(17, 17, 17)");
  await assert.rejects(kit.frameScroll(at(), "http://other/"), /no frame on/);
  // every method is one that SPEC.md's allow-list has
  const spec = readFileSync(new URL("../spec/SPEC.md", import.meta.url), "utf8");
  const list = spec.slice(spec.indexOf("  The methods allowed, one by one:"), spec.indexOf("  Everything else is `webRefused`"));
  const source = ["kit", "help", "menus", "customising"].map((name) => readFileSync(new URL(`./lane/${name}.mjs`, import.meta.url), "utf8")).join("\n");
  const used = [...source.matchAll(/(?:devtools\(c, origin, |onFrame\(c, f, |\btools\()"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 12);
  assert.deepEqual(used.filter((m) => !list.includes(`\`${m}\``)), []);
});

test("page: an add-in's own elements: bold, focused, and those of a window with no id", async () => {
  const node = (handle, id, more = {}) => ({ handle, id, focused: false, bounds: R(1, 2, 3, 4), ...more });
  const at = (weight) =>
    fake({
      "toolWindow.list": { windows: [{ id: "W", title: "ONE", root: 1 }, { id: "", title: "NO ID 2", root: 5 }] },
      "element.find": { nodes: [node(2, "W/p", { focused: true })] },
      "element.describe": { node: node(1, "W") },
      "element.tree": { nodes: [node(5, "t"), node(6, "/noid2"), node(7, "/other"), node(8, "/noid1again")], children: { 5: [6, 7, 8] } },
      "capture.text": { runs: [{ text: "bold", font: { weight } }, { text: " ", font: { weight: 400 } }] },
    });
  const p = { toolWindow: "W", css: "#p" };
  const c = at(700);
  assert.equal(await kit.isBold(c, p), true);
  assert.deepEqual(c.asked.slice(-2), [["element.find", { selector: { id: "W/p" } }], ["capture.text", { target: { handle: 2 } }]]);
  assert.equal(await kit.isBold(at(400), p), false);
  assert.equal(await kit.hasFocus(c, p), true);
  assert.deepEqual(await kit.toolWindowBody(c, "W"), { x: 1, y: 2, width: 3, height: 4 });
  assert.deepEqual(await kit.otherToolWindows(c, "W", /^noid/), [{ id: "", title: "NO ID 2", divs: ["noid2", "noid1again"] }]);
});

test("page: the test's own server is allowed by its origin, and nothing else", async () => {
  const c = fake();
  await kit.allowServer(c, "http://localhost:5123/a.html");
  assert.deepEqual(c.asked, [["ide.setNetwork", { networkAllow: ["http://localhost:5123"] }]]);
});

test("page: the errors that the IDE's code did not catch are kept, one line each", async () => {
  const c = fake();
  c.caps.add("ide.internalError");
  await kit.guard(c);
  c.raise("ide.internalError", { message: "Uncaught TypeError: no x\n    at f", where: "main.js" });
  assert.deepEqual(await kit.pageErrors(c), ["TypeError: no x"]);
  assert.deepEqual(await kit.pageErrors(c), ["TypeError: no x"]);
});

test("page: two tool windows, one in front of the other, and the focus in the first", async () => {
  const win = (id, title, root) => ({ id, title, root });
  const panel = (title, z, more = {}) => ({ id: title, title, z, shown: true, docked: false, ...more });
  const at = (focused, second = panel("TWO", 8)) =>
    fake({
      "toolWindow.list": { windows: [win("a", "ONE", 4), win("b", "TWO", 5)] },
      "layout.get": { panels: [panel("ONE", 7), second] },
      "element.tree": { nodes: [{ handle: 4, focused: false }, { handle: 6, focused }], children: { 4: [6] } },
    });
  assert.deepEqual(await kit.paneStack(at(false), "a", "b"), { first: 7, second: 8, focusInFirst: false });
  assert.equal((await kit.paneStack(at(true), "a", "b")).focusInFirst, true);
  assert.equal((await kit.paneStack(at(false, panel("TWO", 8, { docked: true })), "a", "b")).second, null);
  assert.equal((await kit.paneStack(at(false), "a", "none")).second, null);
});

test("page: the AI models are set in the form the option has, and whether the IDE restarts its compiler for them", async () => {
  const models = [{ friendlyName: "Zo\u00eb", isEnabled: true }];
  const ide = (byDefault, restarts) => {
    let pid = 1;
    return fake({
      "options.get": { options: [{ name: "language", default: "en" }, { name: "aiModels", default: byDefault }] },
      "options.set": () => void (restarts && (pid = 2)),
      "compiler.get": () => ({ pid }),
      "wait.idle": { idle: true },
    });
  };
  const sent = (c) => c.asked.find(([m]) => m === "options.set")[1].values.aiModels;
  const list = ide([], true);
  assert.equal(await kit.setAiModels(list, models), true);
  assert.deepEqual(sent(list), models);
  const text = ide("", false);
  assert.equal(await kit.setAiModels(text, models, { timeout: 200 }), false);
  assert.deepEqual(JSON.parse(Buffer.from(sent(text), "base64").toString("utf8")), models);
  await assert.rejects(kit.setAiModels(fake({ "options.get": { options: [] } }), models), /no option aiModels/);
});

test("page: the console's lines with the colour each is drawn in, the pane floated first", async () => {
  const line = (id, text) => ({ id, kind: "ide", time: "", text });
  const run = (text, colour = "#ffff00") => ({ text, colour });
  const answers = (runs) => ({
    "layout.get": { panels: [{ id: "c", title: "DEBUG CONSOLE", shown: true, docked: true }] },
    "console.lines": { lines: [line(1, "other"), line(2, "[P] red"), line(3, "[P] reddish <b>bold</b>")] },
    "capture.text": { runs },
  });
  const c = fake(answers([run("[P] reddish <b>bold</b>"), run("[P] red", "#ff0000")]));
  assert.deepEqual(await kit.consoleColours(c, "[P] "), { red: { kind: "ide", colour: "#ff0000", html: false }, reddish: { kind: "ide", colour: "#ffff00", html: false } });
  assert.equal(c.asked[1][0], "layout.float");
  assert.equal((await kit.consoleColours(fake(answers([run("[P] red"), run("[P] reddish bold")])), "[P] ")).reddish.html, true);
  await assert.rejects(kit.consoleColours(fake(answers([run("[P] red")])), "[P] "), /draws no line/);
  await assert.rejects(kit.consoleColours(fake(answers([run("[P] red", null)])), "[P] "), /gives no colour/);
});

test("page: the language connection's address, and none to use when it asks for a key", async () => {
  const of = (channel) => fake({ "test.compilerEndpoints": { channels: [{ name: "root", url: "ws://localhost:1/" }, channel] } });
  assert.equal(await kit.languageUrl(of({ name: "language", url: "ws://localhost:2/x" })), "ws://localhost:2/x");
  await assert.rejects(kit.languageUrl(of({ name: "language", url: "ws://localhost:2/x", key: "k" })), /asks for a key/);
});

test("page: an export sets Export Verbose only when it differs, and leaves one that fails to the console", async () => {
  const answers = { "project.settings": { settings: { "project.name": "P" } }, "wait.idle": { idle: true } };
  const c = fake(answers);
  await kit.exportProject(c, "C:\\out", false);
  assert.deepEqual(c.asked.map(([m]) => m), ["project.settings", "project.export"]);
  await kit.exportProject(c, "C:\\out", true);
  assert.deepEqual(c.asked.find(([m]) => m === "project.setSettings")[1], { settings: { "project.name": "P", "project.exportVerbose": true } });
  await kit.exportProject(fake({ ...answers, "project.export": { code: "refused", message: "failed" } }), "C:\\out", false);
  await assert.rejects(kit.exportProject(fake({ ...answers, "project.export": { code: "unsupported", message: "x" } }), "C:\\out", false), /unsupported/);
});

test("page: an add-in's buttons and windows, loaded and gone", async () => {
  const node = (handle, text, visible) => ({ handle, text, visible, bounds: R(0, 0, 9, 9) });
  const state = (loaded) =>
    kit.addinState(
      fake({
        "element.find": loaded ? { nodes: [{ id: "toolbar.build", name: "Build" }, { id: "addin/ReloadProbe AddIn/ReloadProbe", name: "Reload probe A", text: "" }] } : { code: "noSuchElement", message: "none" },
        "toolWindow.list": { windows: [{ id: "", title: "B", root: 1 }, { id: "W", title: "A", root: 1 }] },
        "element.tree": { nodes: [node(1, "", true), node(2, "build A", loaded), node(3, "(currently unavailable)", !loaded)], children: { 1: [2, 3] } },
      }),
    );
  const w = (id, title, body, empty) => ({ id, title, body, text: "build A", empty, emptyText: "(currently unavailable)" });
  assert.deepEqual(await state(true), {
    buttons: [{ id: "addinButton-ReloadProbe", title: "Reload probe A" }],
    windows: [w("W", "A", "block", "none"), w("", "B", "block", "none")],
  });
  assert.deepEqual(await state(false), { buttons: [], windows: [w("W", "A", "none", "flex"), w("", "B", "none", "flex")] });
});

test("page: sample 15's options and results, whatever stands between the parts of an item's text", async () => {
  const answers = (sep) => ({
    "toolWindow.list": { windows: [{ id: "G", title: "GLOBAL SEARCH", root: 1 }] },
    "element.find": ({ selector }) =>
      selector.role === "checkBox" ? { nodes: [{ id: "G/matchCase", properties: { checked: true } }, { id: "G/words", properties: { checked: false } }] } : { nodes: [{ handle: 7 }] },
    "element.items": {
      items: [
        { text: ["twinbasic:/P/Sources/B.twin", "1 match", "Debug.Print x(1, 2)", "[5,21]"].join(sep) },
        { text: ["twinbasic:/P/Sources/A.twin", "2 matches", "' A needle.", "[2,25]", "needle = 1", "[4,9]"].join(sep) },
      ],
    },
  });
  for (const sep of ["", "\n", " "]) {
    const c = fake(answers(sep));
    assert.deepEqual(await kit.searchResults(c, "G"), [
      { path: "twinbasic:/P/Sources/A.twin", count: "2 matches", matches: [["' A needle.", "[2,25]"], ["needle = 1", "[4,9]"]] },
      { path: "twinbasic:/P/Sources/B.twin", count: "1 match", matches: [["Debug.Print x(1, 2)", "[5,21]"]] },
    ]);
    assert.deepEqual(await kit.checkBoxes(c, "G"), { matchCase: true, words: false });
  }
});

// An IDE with one add-in's tool window, which layout.* moves, and the box that asks for a layout's name.
function layoutIde({ inTree = true, saves = true } = {}) {
  const s = { root: 40, visible: true, docked: false, bounds: R(100.4, 80, 320, 240), active: "", saved: [], field: null, up: false };
  const c = fake({
    "toolWindow.list": () => ({ windows: [{ id: "W", title: "PROBE", addin: "P", visible: s.visible, docked: s.docked, bounds: s.bounds, root: s.root }] }),
    "layout.get": () => ({
      panels: [{ id: "DC", title: "DEBUG CONSOLE", shown: true, docked: true }, { id: "ADDIN_W", title: "PROBE", shown: s.visible, docked: s.docked, bounds: s.bounds }],
      active: s.active,
      saved: s.saved,
    }),
    "element.tree": () => ({ nodes: [{ handle: 1 }, ...(inTree ? [{ handle: s.root }] : [])], children: {} }),
    "command.execute": () => void (s.up = true),
    "dialog.list": () => ({ dialogs: s.up ? [{ handle: 9, kind: "dialog", buttons: [], fields: [{ id: "name", kind: "text", value: "" }] }] : [] }),
    "dialog.setField": ({ value }) => void (s.field = value),
    "input.key": () => {
      s.up = false;
      if (saves) [s.active, s.saved] = [s.field, [s.field]];
    },
  });
  return { c, s };
}

test("page: a tool window that floats, is hidden, is docked, or is lost from the IDE's window", async () => {
  const { c, s } = layoutIde();
  const box = { left: 100, top: 80, width: 320, height: 240 };
  assert.deepEqual(await kit.toolWindowState(c, "W"), { id: 40, inPage: true, floating: true, shown: true, box });
  assert.deepEqual(await kit.resizeEdge(c, "W", "right"), { x: 419, y: 200 });
  assert.deepEqual(await kit.resizeEdge(c, "W", "bottom"), { x: 260, y: 319 });
  s.docked = true;
  assert.deepEqual(await kit.toolWindowState(c, "W"), { id: 40, inPage: true, floating: false, shown: true, box: null });
  assert.equal(await kit.resizeEdge(c, "W", "right"), null);
  [s.docked, s.visible, s.bounds] = [false, false, null];
  assert.deepEqual(await kit.toolWindowState(c, "W"), { id: 40, inPage: true, floating: true, shown: false, box: null });
  assert.equal(await kit.toolWindowState(c, "none"), null);
  const lost = await kit.toolWindowState(layoutIde({ inTree: false }).c, "W");
  assert.deepEqual([lost.id, lost.inPage, lost.shown], [40, false, false]);
});

test("page: a layout is made by placing the window's panel and saving under a name, and applied by it", async () => {
  const { c } = layoutIde();
  const sent = (method) => c.asked.filter(([m]) => m === method).map(([, p]) => p);
  await kit.floatToolWindow(c, "W", { left: 1, top: 2, width: 3, height: 4 });
  assert.deepEqual(sent("layout.float"), [{ panel: "ADDIN_W", rect: R(1, 2, 3, 4) }]);
  await kit.dockToolWindow(c, "W");
  assert.deepEqual(sent("layout.dock"), [{ panel: "ADDIN_W", target: "DC", side: "right" }]);
  await kit.saveLayout(c, "Mine");
  assert.deepEqual(sent("command.execute"), [{ id: "tbPanels_SaveCurrentPanelLayoutAs" }]);
  assert.deepEqual(sent("dialog.setField"), [{ handle: 9, field: "name", value: "Mine" }]);
  assert.equal(sent("input.key")[0].key, "Enter");
  await kit.applyLayout(c, "Mine");
  await kit.applyLayout(c, "<DEFAULT>");
  assert.deepEqual(c.asked.slice(-2), [["layout.set", { name: "Mine" }], ["layout.reset", {}]]);
  await assert.rejects(kit.saveLayout(layoutIde({ saves: false }).c, "Mine", { timeout: 200 }), /was not saved/);
});

test("page: the IDE Font Size as the options hold it, as it is drawn, and the saves of the options alone", async () => {
  const c = fake({
    "options.get": { options: [{ name: "language", value: "en" }, { name: "fontSize", value: "14px" }] },
    "menu.bar": { items: [{ text: "&File" }, { text: "&Edit" }] },
    "capture.text": { runs: [{ text: "Files", font: { size: 9 } }, { text: "File", font: { size: 14 } }] },
    "element.find": { nodes: [{ handle: 3, bounds: R(0, 0, 17, 17.2) }] },
    "ide.get": { zoom: 14 / 13 },
  });
  c.caps.add("registry.changed");
  await kit.guard(c);
  const key = "HKEY_CURRENT_USER\\Software\\VB and VBA Program Settings\\twinBASIC_IDE";
  const saved = (name, k = key) => c.raise("registry.changed", { key: k, name, value: { type: "REG_SZ", data: "{}" } });
  const state = { option: "14px", drawn: "14px", scaling: 14 / 13, icon: 17.2, saves: 0 };
  assert.deepEqual(await kit.zoomState(c), state);
  assert.deepEqual(c.asked.find(([m]) => m === "element.find")[1], { selector: { command: "tbBuild_Start" } });
  saved("GENERAL");
  saved("GENERAL2");
  saved("GENERAL", `${key}\\Licence`);
  assert.equal((await kit.zoomState(c)).saves, 1);
  assert.equal((await kit.zoomState(c)).saves, 1, "counted from guard(), not from the last look");
});

test("Project Settings: what a row shows, by its label, and a value chosen in it", async () => {
  const fields = [{ id: "project.startupObject", label: "Startup Object\nwhat runs first", kind: "combo", value: "Default: (none)" }];
  const settings = { handle: 4, kind: "dialog", buttons: [{ caption: "Apply Changes" }], fields };
  const c = fake({ "dialog.list": { dialogs: [{ handle: 2, kind: "dialog", buttons: [], fields: [] }, settings] } });
  assert.equal(await kit.settingShown(c, "Startup Object"), "Default: (none)");
  assert.equal(await kit.settingShown(c, "Startup"), null);
  assert.equal(await kit.settingShown(fake({ "dialog.list": { dialogs: [] } }), "Startup Object"), null);
  await kit.chooseSetting(c, "Startup Object", "(none)");
  assert.deepEqual(c.asked.at(-1), ["dialog.setField", { handle: 4, field: "project.startupObject", value: "(none)" }]);
  await assert.rejects(kit.chooseSetting(c, "None", "x"), /has no row None/);
});

test("the compile of a project is waited for again in the same IDE, and is then the latest one", async () => {
  const project = "C:\\p\\P.twinproj";
  const ended = (errors) => ({ event: "compile.ended", params: { pid: 1, rows: [], counts: { errors, warnings: 0, hints: 0, infos: 0 } } });
  const log = [{ event: "ready", params: { project } }, ended(0)];
  const taken = new Set();
  const client = {
    log,
    async event(name) {
      const m = log.find((x) => x.event === name && !taken.has(x));
      if (!m) throw new Error(`${name} did not come`);
      taken.add(m);
      return m;
    },
    request: async () => ({ result: { idle: true } }),
  };
  const c = { ide: { c: client, caps: new Set(), crashed: new Promise(() => {}) } };
  assert.equal((await waitForCompile(c, { project })).counts[0], 0);
  log.push(ended(3));
  const again = await waitForCompile(c, { project });
  assert.equal(again.code, undefined, again.message);
  assert.equal(again.counts[0], 3);
});

test("the guard gives the answers of a list one each, then Cancel", async () => {
  const c = fake();
  await kit.guard(c);
  await kit.setAnswer(c, "SaveProjectAs", ["C:\\a.twinproj"]);
  c.raise("dialog.opened", native(1, "openProjectVBP"));
  c.raise("dialog.opened", native(2, "saveProjectAs"));
  c.raise("dialog.opened", native(3, "saveProjectAs"));
  assert.deepEqual(c.asked.slice(1), [["dialog.answer", { handle: 1 }], ["dialog.answer", { handle: 2, path: "C:\\a.twinproj" }], ["dialog.answer", { handle: 3 }]]);
});

test("page: the Find / Replace panel's boxes by their labels, and Quick Find's by their names in the editor", async () => {
  const node = (handle, role, more = {}) => ({ handle, role, name: "", text: "", visible: true, focused: false, properties: {}, bounds: R(0, 0, 10, 10), ...more });
  const box = (handle, name, value, more = {}) => node(handle, "textBox", { name, properties: { value }, ...more });
  const editor = [node(5, "editor"), box(6, "Editor content", ""), box(7, "Find", "apple"), box(8, "Replace", "pear", { focused: true }), node(9, "button", { name: "Replace (Enter)" }), node(10, "button", { name: "Replace All (Ctrl+Alt+Enter)", bounds: R(20, 0, 10, 10) })];
  const panel = [node(2, "label", { text: "Find What:" }), box(3, "", "banana"), node(4, "label", { text: "Replace With:" }), box(11, "", "")];
  const answers = (shown, quick) => ({
    "layout.get": { panels: [{ title: "FIND / REPLACE", shown }] },
    "element.find": { nodes: [node(5, "editor")] },
    "element.tree": ({ root }) =>
      root === 5
        ? { nodes: editor.map((n) => ({ ...n, visible: n.handle < 7 || quick })), children: { 5: [6, 7, 8, 9, 10] } }
        : { nodes: [node(1, "window"), ...editor, ...panel], children: { 1: [5, 2, 3, 4, 11], 5: [6, 7, 8, 9, 10] } },
    "editor.get": { file: "/F", selections: [[1, 5, 1, 11], [2, 1, 2, 1], [1, 11, 2, 3]].map(([a, b, x, y]) => ({ start: { line: a, column: b }, end: { line: x, column: y } })) },
    "editor.text": { text: "Dim banana!\r\nEnd" },
  });
  const selections = ["banana", "", "!\nEn"];
  const quick = { quickOpen: true, quickFocus: "replace", search: "apple", replace: "pear" };
  assert.deepEqual(await kit.findState(fake(answers(true, true))), { panelShown: true, panelFind: "banana", panelReplace: "", ...quick, selections });
  const none = { quickOpen: false, quickFocus: "elsewhere", search: null, replace: null };
  assert.deepEqual(await kit.findState(fake(answers(false, false))), { panelShown: false, panelFind: null, panelReplace: null, ...none, selections });
  assert.deepEqual((await kit.quickFind(fake(answers(true, true)))).replaceAll, { x: 25, y: 5 });
});

test("the References page: opened once its lists have loaded, a package ticked, and the references the settings hold", async () => {
  // as tblaunch 81.0 gives them: the dialog's handle is another element's, the tick a panel with no state, and the
  // check box that of the ActiveX controls
  const node = (handle, role, text, bounds, visible = true) => ({ handle, role, text, bounds, visible });
  const row = (h, y, name, symbol) => [
    node(h, "panel", "", R(393, y, 46, 39)), node(h + 1, "button", "⠿", R(400, y + 2, 12, 35)), node(h + 2, "label", name, R(439, y, 500, 39)),
    node(h + 3, "label", symbol, R(986, y + 10, 35, 17)), node(h + 4, "checkBox", "", R(2689, y + 11, 160, 15)),
  ];
  const tab = node(2, "button", "Available Packages", R(683, 232, 127, 32));
  const loaded = [node(1, "dialog", "", R(200, 96, 1201, 837)), tab, ...row(10, 349, "OLE Automation", "stdole"), ...row(20, 388, "twinBASIC - WebView2 Package", "WebView2Package")];
  let reads = 0;
  const pages = [[{ ...tab, visible: false }], loaded.slice(0, 2), loaded];
  const box = { handle: 8, kind: "dialog", title: "Project Settings", text: "", buttons: [{ caption: "Apply Changes" }], bounds: R(200.5, 96.5, 1201, 837) };
  const dialog = (handle, bounds, visible = true) => node(handle, "dialog", "", bounds, visible);
  const treeOf = (nodes) => ({ nodes, children: { 1: nodes.map((n) => n.handle).filter((h) => h !== 1) } });
  const answers = {
    "dialog.list": { dialogs: [box] },
    "element.find": { nodes: [dialog(30, R(200, 96, 1201, 837), false), dialog(1, R(200, 96, 1201, 837)), dialog(31, R(650, 472, 301, 85))] },
    "element.tree": ({ root }) => (root === 1 ? treeOf(pages[Math.min(reads++, 2)]) : { nodes: [node(8, "menu", "", R(0, 0, 1, 7), false)], children: {} }),
    "project.settings": { settings: { "project.references": [{ id: "{A}", name: "OLE Automation" }, { id: "{B}", symbolId: "B" }] } },
  };
  const c = fake(answers);
  await kit.openReferences(c, { quietMs: 150, timeout: 5000 });
  assert.deepEqual(c.asked[0], ["command.execute", { id: "tbProject_ShowReferences" }]);
  assert.ok(reads > 3, "it waited for the lists");
  // by its symbol, which stands further right, and by its name
  for (const name of ["WebView2Package", "WebView2 Package"]) {
    await kit.tickReference(c, name, { quietMs: 0, timeout: 5000 });
    assert.deepEqual(c.asked.at(-1), ["element.click", { handle: 20 }]);
  }
  assert.deepEqual(await kit.references(c), ["{A}", "{B}"]);
  const never = fake({ ...answers, "element.tree": treeOf(pages[0]) });
  await assert.rejects(kit.openReferences(never, { quietMs: 0, timeout: 200 }), /never finished loading/);

  const asked = { handle: 8, kind: "messageBox", title: "twinBASIC", text: "Save?", buttons: [{ caption: "OK" }] };
  const progress = { handle: 7, kind: "progress", title: "Please wait...", text: "", buttons: [] };
  assert.deepEqual(await kit.questions(fake({ "dialog.list": { dialogs: [box, progress, asked] } })), ["twinBASIC Save?"]);
});

test("the References page: a package's tick by its state, alone in changing, and an import with the compiler's answer", async () => {
  // as tblaunch 82.0 gives them: the tick is a check box, and so is the ActiveX controls' further right
  const node = (handle, role, text, bounds, properties = {}, visible = true) => ({ handle, role, text, bounds, properties, visible });
  const ticks = { 10: false, 20: true, 30: false, 40: false };
  const row = (h, y, name, symbol, visible = true) => [
    node(h, "checkBox", "", R(393, y, 46, 39), { checked: ticks[h] }, visible), node(h + 1, "button", "⠿", R(400, y + 2, 12, 35), {}, visible),
    node(h + 2, "label", name, R(439, y, 500, 39), {}, visible),
    // an embedded package that is ticked has a second tick, in the column Location
    ...(ticks[h] ? [node(h + 5, "checkBox", "", R(945, y + 10, 30, 17), { checked: true }, visible)] : []), node(h + 3, "label", symbol, R(986, y + 10, 35, 17), {}, visible),
    node(h + 4, "checkBox", "", R(2689, y + 11, 160, 15), { checked: true }, visible),
  ];
  const tree = () => {
    const nodes = [
      node(1, "dialog", "", R(200, 96, 1201, 837)), node(2, "button", "Available Packages", R(683, 232, 127, 32)),
      ...row(10, 349, "CustomControls", "CustomControls"), ...row(20, 388, "Probe.twinpack", "Probe"), ...row(30, 427, "Probe.twinpack", "Probe"),
      ...row(40, 349, "Probe.twinpack", "Probe", false),
    ];
    return { nodes, children: { 1: nodes.slice(1).map((n) => n.handle) } };
  };
  const box = { handle: 1, kind: "dialog", title: "Project Settings", text: "", buttons: [{ caption: "Apply Changes" }], bounds: R(200, 96, 1201, 837) };
  let also = null;
  const answers = {
    "dialog.list": { dialogs: [box] },
    "element.find": { nodes: [node(1, "dialog", "", R(200, 96, 1201, 837))] },
    "element.tree": tree,
    "element.click": ({ handle }) => {
      for (const h of [handle, also]) if (h in ticks) ticks[h] = !ticks[h];
      return {};
    },
  };
  const c = fake(answers);
  assert.deepEqual(await kit.packagesShown(c, "Probe"), [{ ticked: true, texts: ["⠿", "Probe.twinpack", "Probe"] }, { ticked: false, texts: ["⠿", "Probe.twinpack", "Probe"] }]);
  assert.equal((await kit.packagesShown(c)).length, 3, "the list that is not shown is left out");
  const quick = { quietMs: 0, timeout: 1000 };
  const clicked = () => c.asked.filter(([m]) => m === "element.click").map(([, p]) => p.handle);
  await Promise.all([
    (async () => {
      await kit.toggleReference(c, "Probe.twinpack", { ticked: false, ...quick });
      await kit.toggleReference(c, "Probe", { ticked: true, ...quick });
      assert.deepEqual(clicked(), [30, 20], "each by its state");
      also = 10; // the click ticks another package too
      await assert.rejects(kit.toggleReference(c, "Probe", { ticked: true, ...quick }), /after the click on Probe the rows are .*CustomControls/);
      await assert.rejects(kit.toggleReference(c, "Nothing", { ticked: false, ...quick }), /no unticked row for Nothing/);
    })(),
    (async () => {
      const importing = (answered) => {
        const i = fake({
          ...answers,
          "element.click": () => {
            i.raise("compiler.response", { channel: "debugger", id: 6, ok: false });
            i.raise("compiler.request", { channel: "debugger", id: 7, method: "importPackage" });
            i.raise("compiler.response", { channel: "fs", id: 7, ok: false });
            if (answered) i.raise("compiler.response", { channel: "debugger", id: 7, ok: true, body: { packageSymbol: "Probe" } });
            return {};
          },
        });
        return i;
      };
      const i = importing(true);
      assert.deepEqual(await kit.importPackage(i, "C:\\p.twinpack"), { success: true, body: { packageSymbol: "Probe" } });
      const order = i.asked.filter(([m]) => /tapDetail|queueAnswer|click/.test(m));
      assert.deepEqual(order, [
        ["compiler.tapDetail", { on: true }], ["dialog.queueAnswer", { picker: "openPackage", answer: "C:\\p.twinpack" }],
        ["element.click", { selector: { within: 1, text: "Import from file..." } }], ["compiler.tapDetail", { on: false }],
      ]);
      assert.equal(await kit.importPackage(importing(false), "C:\\p.twinpack", { timeout: 200 }), null);
    })(),
  ]);
});

test("Enabled Libraries: a row whose tick is a panel with the grip in it is ticked, and an untick takes it out", async () => {
  const node = (handle, role, text, bounds, properties = {}) => ({ handle, role, text, bounds, properties, visible: true });
  let rows = [["VB", 20, 399], ["AppGlobal", 30, 427], ["Probe", 40, 455]];
  const row = ([name, h, y]) => [
    node(h, "panel", "", R(393, y, 46, 27)), node(h + 1, "button", "\u283f", R(400, y + 2, 12, 23)), node(h + 2, "label", `${name} package`, R(439, y, 500, 27)),
    node(h + 3, "label", name, R(986, y + 5, 16, 17)), node(h + 4, "checkBox", "", R(2379, y, 160, 27), { checked: true }),
  ];
  const nodes = () => [node(1, "dialog", "", R(200, 96, 1201, 837)), node(2, "button", "Available Packages", R(683, 232, 127, 32)), node(3, "label", "Name", R(439, 276, 500, 27)), ...rows.flatMap(row)];
  const c = fake({
    "dialog.list": { dialogs: [{ handle: 1, kind: "dialog", title: "Project Settings", text: "", buttons: [{ caption: "Apply Changes" }], bounds: R(200, 96, 1201, 837) }] },
    "element.find": () => ({ nodes: nodes().slice(0, 1) }),
    "element.tree": () => ({ nodes: nodes(), children: { 1: nodes().slice(1).map((n) => n.handle) } }),
    "element.click": ({ handle }) => void (rows = rows.filter((r) => r[1] !== handle)),
  });
  assert.deepEqual((await kit.packagesShown(c)).map((r) => [r.ticked, r.texts[2]]), [[true, "VB"], [true, "AppGlobal"], [true, "Probe"]]);
  await kit.toggleReference(c, "Probe", { ticked: true, quietMs: 0, timeout: 1000 });
  assert.deepEqual(rows.map((r) => r[0]), ["VB", "AppGlobal"]);
});

test("whether signature help is expanded, and an IDE that does not say", async () => {
  const at = (signatureHelp) => fake({ "editor.widgets": { signatureHelp, addin: [] } });
  assert.equal(await kit.signatureExpanded(at({ signatures: ["f(n)"], expanded: false })), false);
  await assert.rejects(kit.signatureExpanded(at({ signatures: ["f(n)"] })), /protocol 1\.12/);
  await assert.rejects(kit.signatureExpanded(at(undefined)), /no signature help shows/);
});

test("the focus on nothing: left alone when nothing has it, else a press in the status bar's widest gap", async () => {
  const node = (role, bounds, focused = false, visible = true) => ({ role, bounds, focused, visible });
  let inEditor = false;
  let stays = false;
  const bar = [node("statusBar", R(0, 980, 1600, 20)), node("statusField", R(1300, 980, 300, 20)), node("statusField", R(0, 980, 100, 20)), node("statusField", R(500, 980, 0, 20)), node("statusField", R(600, 980, 50, 20), false, false)];
  const at = (strip) => fake({
    "element.tree": () => ({ nodes: [node("window", R(0, 0, 1600, 1000), !inEditor), node("editor", R(0, 100, 800, 600), inEditor), ...strip], children: {} }),
    "input.pointer": () => {
      inEditor = stays;
      return {};
    },
  });
  const c = at(bar);
  assert.equal(await kit.focusNothing(c), true);
  assert.deepEqual(c.asked, [["element.tree", {}]]);
  inEditor = true;
  assert.equal(await kit.focusNothing(c), true);
  const [, { x, y, action }] = c.asked.find(([m]) => m === "input.pointer");
  assert.deepEqual({ x, y, action }, { x: 700, y: 990, action: "click" });
  inEditor = stays = true;
  assert.equal(await kit.focusNothing(at(bar), { timeout: 150 }), false);
  await assert.rejects(kit.focusNothing(at([])), /no status bar/);
  await assert.rejects(kit.focusNothing(at([bar[0], node("statusField", R(0, 980, 1600, 20))])), /no empty place/);
});

test("the Object Browser: what it shows, a click on a row, a part and an option, a library, a copy and what it saved", async () => {
  const node = (handle, role, text, more = {}) => ({ handle, role, name: "", text, visible: true, enabled: true, focused: false, states: [], properties: {}, bounds: R(0, handle, 10, 10), ...more });
  const hidden = { visible: false };
  const row = (h, glyph, name, right, more) => [node(h, "listItem", "", more), [[node(h + 1, "label", glyph)], [node(h + 2, "label", name)], ...(right ? [[node(h + 3, "label", right)]] : [])]];
  // [node, children], as the browser stands in Browse
  const tree = [
    [node(2, "comboBox", "", { properties: { value: "Demo (project)" } })], [node(3, "textBox", "", { name: "Search components and members", properties: { value: "ir" }, focused: true })],
    [node(4, "button", "Aa", { name: "Match case" })], [node(5, "button", "", { name: "Back" })], [node(6, "button", "Browse", { name: "Browse components and their members", states: ["pressed"] })], [node(7, "button", "Results")],
    [node(8, "label", "Components")], [node(9, "label", "1 items")], [node(10, "list", "", { name: "Components", bounds: R(0, 0, 400.4, 99) }), [row(20, "C", "Circle", null, { states: ["selected"] })]],
    [node(11, "splitter", "", { name: "Drag to resize component and member panes", bounds: R(400, 0, 14, 100) })],
    [node(12, "list", "", { name: "Members" }), [row(30, "ƒ", "Area", "Shape"), row(40, "F", "Radius")]], [node(13, "list", "", { name: "Search results", ...hidden }), [row(50, "C", "Demo.Circle", "Class", hidden)]],
    [node(14, "label", "Description")], [node(15, "button", "", { name: "Copy selection or declaration" })], [node(16, "label", "Class")], [node(17, "label", "Circle  Public")],
    [node(18, "button", "Go to Definition", hidden)], [node(19, "button", "Close")],
  ];
  const flatTree = (root, kids) => {
    const nodes = [root];
    const children = {};
    (function add(parent, list) {
      children[parent] = list.map(([n]) => n.handle);
      for (const [n, below = []] of list) nodes.push(n), add(n.handle, below);
    })(root.handle, kids);
    return { nodes, children };
  };
  const menu = [[node(60, "label", "Sort members")], [node(61, "checkBox", "", { name: "Alphabetical" })], [node(62, "checkBox", "", { name: "Declaration order" })], [node(63, "label", "Declaration order")]];
  const box = { handle: 1, kind: "dialog", title: "Object Browser", text: "", buttons: [], bounds: R(0, 0, 9, 9), fields: [{ id: "lib", label: "Project / Library" }] };
  let copied = null;
  const answers = {
    "dialog.list": { dialogs: [box] },
    "element.tree": ({ root }) => (root === 1 ? flatTree(node(1, "dialog", ""), tree) : flatTree(node(100, "window", ""), [[node(1, "dialog", ""), tree], ...menu])),
    "element.items": { items: [{ text: "<All Libraries>" }, { text: "Demo (project)" }] },
    "element.click": ({ handle }) => {
      if (handle === 15) copied = "Demo.Circle";
      return {};
    },
    "clipboard.set": ({ text }) => {
      copied = text;
      return {};
    },
    "clipboard.get": () => ({ text: copied }),
    "registry.read": { tree: { "": { OBJECT_BROWSER: '{"viewMode":"results"}' } } },
  };
  const c = fake(answers);
  assert.deepEqual(await kit.obState(c), {
    library: "Demo (project)", libraries: ["<All Libraries>", "Demo (project)"], search: "ir", matchCase: false, view: "Browse",
    components: ["*C Circle"], members: ["ƒ Area (Shape)", "F Radius"], results: null, counts: ["1 items"], componentsWidth: 400,
    description: "Class Circle Public", goToDefinition: "hidden", focus: "search",
  });
  const last = () => c.asked.findLast(([m]) => m !== "dialog.list" && m !== "element.tree" && m !== "element.items");
  assert.equal(await kit.obClickRow(c, "Members", "Radius", { clickCount: 2 }), true);
  assert.deepEqual(last(), ["element.click", { handle: 40, clickCount: 2 }]);
  assert.equal(await kit.obClickRow(c, "Search results", "Demo.Circle"), false, "a list that does not show");
  assert.equal(await kit.obClick(c, "Match case"), true);
  assert.deepEqual(last(), ["element.click", { handle: 4 }]);
  assert.equal(await kit.obClick(c, "Go to Definition"), false, "hidden");
  assert.deepEqual(await kit.obAt(c, "Drag to resize component and member panes"), { x: 407, y: 50 });
  assert.equal(await kit.obMenuText(c), "Sort members Declaration order");
  assert.equal(await kit.obClickOption(c, "declared"), true);
  assert.deepEqual(last(), ["element.click", { handle: 62 }]);
  assert.equal(await kit.obClickOption(c, "showInherited"), false);
  assert.equal(await kit.obSetLibrary(c, "stdole"), false);
  assert.equal(await kit.obSetLibrary(c, "<All Libraries>"), true);
  assert.deepEqual(last(), ["dialog.setField", { handle: 1, field: "lib", value: "<All Libraries>" }]);
  assert.equal(await kit.obCopy(c), "Demo.Circle");
  assert.deepEqual(await kit.obSaved(c), { viewMode: "results" });
  assert.equal(await kit.obState(fake({ "dialog.list": { dialogs: [] } })), null);
  tree[4][0].states = [];
  await assert.rejects(kit.obState(c), /which of the Object Browser's buttons/);

  const inEditor = (more) => fake({ "editor.get": { line: 4, column: 1, focused: true }, "element.find": { nodes: [node(70, "editor", "", { states: ["readOnly"] })] }, "element.tree": flatTree(node(70, "editor", ""), more) });
  assert.deepEqual(await kit.editorPlace(inEditor([])), { line: 4, column: 1, readOnly: true, focused: true });
  assert.equal(await kit.renameBoxShown(inEditor([[node(71, "textBox", "", { name: "Find" })]])), false);
  assert.equal(await kit.renameBoxShown(inEditor([[node(72, "textBox", "", { name: "Rename input" })]])), true);
});

test("page: the Find / Replace panel's options by their captions, greyed or not, and a click on each of its parts", async () => {
  const node = (handle, role, text, bounds, more = {}) => ({ handle, role, name: "", text, visible: true, enabled: true, focused: false, properties: {}, bounds, ...more });
  // two options in one row, each box left of its caption; the boxes of the first row have names of their own
  const option = (handle, x, y, caption, checked, enabled = true) => [node(handle, "checkBox", "", R(x, y, 13, 13), { properties: { checked }, enabled }), node(handle + 1, "label", caption, R(x + 18, y, 60, 13))];
  const panel = [
    node(2, "label", "Find What:", R(0, 0, 50, 13)), node(3, "textBox", "", R(60, 0, 100, 13), { properties: { value: "total" } }),
    node(4, "label", "Replace With:", R(0, 20, 50, 13)), node(5, "textBox", "", R(60, 20, 100, 13), { properties: { value: "" } }),
    ...option(10, 0, 40, "Current File", false), ...option(12, 100, 40, "Selected Text", true, false), ...option(14, 200, 40, "Current Project", false),
    ...option(16, 0, 60, "Whole Word Only", true), ...option(18, 100, 60, "Match Case", false), ...option(20, 0, 80, "Pattern Matching", false),
    node(22, "checkBox", "", R(100, 80, 13, 13), { name: "Match Regular Expressions", properties: { checked: true } }),
    node(30, "button", "", R(300, 0, 60, 20), { properties: { value: "Find Next" } }), node(31, "button", "Replace All", R(300, 20, 60, 20)),
    // a button that the IDE gives as a text in something clicked
    node(32, "panel", "", R(300, 40, 60, 20)), node(33, "label", "Replace", R(310, 42, 40, 16)),
  ];
  // a control of the IDE's, before the panel, with a name like one of the panel's
  const before = [node(39, "button", "", R(0, 190, 9, 9), { name: "Find Next" })];
  const editor = [node(40, "editor", "", R(0, 200, 500, 300)), node(41, "button", "", R(0, 200, 9, 9), { name: "Replace All (Ctrl+Alt+Enter)" }), node(42, "label", "Match Case", R(0, 200, 9, 9))];
  const answers = (shown) => ({
    "layout.get": { panels: [{ title: "FIND / REPLACE", shown }] },
    "element.tree": { nodes: [node(1, "window", "", R(0, 0, 500, 500)), ...before, ...editor, ...panel], children: { 1: [39, 40, ...panel.map((n) => n.handle)], 40: [41, 42] } },
  });
  const c = fake(answers(true));
  assert.deepEqual(await kit.findOptions(c), { find: "total", whole: "x", mcase: "-", pattern: "-", regex: "x", file: "-", selected: "x(off)" });
  for (const [caption, handle] of [["Find What", 3], ["Replace With", 5], ["Current Project", 14], ["Match Case", 18], ["Match Regular Expressions", 22], ["Find Next", 30], ["Replace All", 31], ["Replace", 33]]) {
    await kit.clickFindPanel(c, caption);
    assert.deepEqual(c.asked.at(-1), ["element.click", { handle }], caption);
  }
  await assert.rejects(kit.clickFindPanel(c, "Find Never"), /shows no Find Never/);
  assert.equal(await kit.findOptions(fake(answers(false))), null);
});

test("page: Quick Find's state, its count as the widget says it, and a click on its toggle", async () => {
  const node = (handle, role, more = {}) => ({ handle, role, name: "", text: "", visible: true, focused: false, properties: {}, ...more });
  const at = (count, visible = true) => {
    const nodes = [
      node(5, "editor"), node(6, "textBox", { name: "Editor content", properties: { value: "" } }),
      node(7, "textBox", { name: "Find", properties: { value: "a.c" }, focused: true, visible }), node(8, "textBox", { name: "Replace", properties: { value: "" }, visible }),
      node(9, "checkBox", { name: "Match Case (Alt+C)", properties: { checked: false }, visible }), node(10, "checkBox", { name: "Use Regular Expression (Alt+R)", properties: { checked: true }, visible }),
      node(11, "label", { text: count, visible }),
    ];
    return fake({
      "element.find": { nodes: [node(5, "editor")] },
      "element.tree": { nodes, children: { 5: [6, 7, 8, 9, 10, 11] } },
      "editor.get": { file: "/F", selections: [{ start: { line: 1, column: 5 }, end: { line: 2, column: 3 } }] },
      "editor.text": { text: "Dim abc\r\nEnd" },
    });
  };
  const state = { open: true, replaceRow: true, focus: "find", search: "a.c", replace: "", regex: true, mcase: false, sel: "1:5-2:3", text: "abc\nEn" };
  for (const [said, count] of [["? of 1", 1], ["2 of 10", 10], ["No results", 0], ["", null]]) assert.deepEqual(await kit.quickState(at(said)), { ...state, count }, said);
  const closed = await kit.quickState(at("1 of 1", false));
  assert.deepEqual([closed.open, closed.replaceRow, closed.search, closed.count], [false, false, null, null]);
  const c = at("? of 1");
  await kit.clickQuickFind(c, "Use Regular Expression");
  assert.deepEqual(c.asked.at(-1), ["element.click", { handle: 10 }]);
});

test("page: an alert is told once, answered when it is still up, and a clear point of a line is one that is the editor's", async () => {
  const alert = { ...native(3, "messageBox").dialog, text: "Invalid RegExp:", buttons: [{ caption: "OK" }] };
  const c = fake({ "dialog.list": { dialogs: [alert] } });
  await kit.guard(c);
  c.raise("dialog.opened", { dialog: alert });
  assert.deepEqual(await kit.pageAlerts(c), [{ message: "Invalid RegExp:" }]);
  assert.deepEqual(c.asked.at(-1), ["dialog.answer", { handle: 3, button: "OK" }]);
  assert.deepEqual(await kit.pageAlerts(c), []);

  const point = (free) =>
    kit.clearPointOnLine(
      fake({
        "editor.get": { file: "/A.twin" },
        "editor.text": { text: "\n".repeat(11) + "abc" },
        "editor.positionRect": ({ column }) => ({ rect: R(100 + 10 * column, 300, 8, 20), visible: true }),
        "element.find": { nodes: [{ handle: 5, visible: true, bounds: R(50, 100, 800, 600) }] },
        "element.hitTest": ({ x }) => ({ node: { handle: x >= free ? 5 : 9 }, path: [] }),
      }),
      12,
    );
  assert.deepEqual(await point(0), { x: 160, y: 310 });
  assert.deepEqual(await point(700), { x: 700, y: 310 });
  assert.equal(await point(2000), null);
});

test("page: the console's input: the focus, the list, a key waited for until the compiler has answered it, and emptying it", async () => {
  // the box of the console is the lowest in its pane; `late` is a request that no answer ever comes for
  const it = { text: "", focused: false, pending: 1, asked: 0 };
  const box = (handle, y, more = {}) => ({ handle, visible: true, bounds: R(10, y, 200, 16), focused: false, ...more });
  const c = fake({
    "layout.get": { panels: [{ title: "PROBLEMS", bounds: R(0, 0, 400, 100) }, { title: "DEBUG CONSOLE", bounds: R(0, 100, 400, 200) }] },
    "element.find": () => ({ nodes: [box(2, 20), box(3, 110), box(4, 280, { focused: it.focused })] }),
    "element.click": ({ handle }) => void (it.focused = handle === 4),
    "editor.get": () => ({ focused: !it.focused }),
    "console.input": () => ({ text: it.text, completion: it.text ? { rows: ["total"], selected: 0 } : null }),
    "input.text": ({ text }) => {
      it.text += text;
      it.pending = 2;
    },
    "input.key": ({ key }) => {
      if (key === "Delete") it.text = "";
    },
    // answered at the third look
    "language.pending": () => {
      if (it.pending > 1 && ++it.asked === 3) it.pending = 1;
      return { count: it.pending };
    },
  });
  assert.equal((await kit.consoleInput(c)).focused, false);
  assert.equal(await kit.focusConsole(c, { timeout: 500 }), true);
  assert.deepEqual(await kit.consoleInput(c), { text: "", names: null, focused: true });
  assert.equal(await kit.typeInConsole(c, "t", { timeout: 1000 }), true);
  assert.equal(it.asked, 3, "it did not wait for the answer");
  assert.deepEqual(await kit.consoleInput(c), { text: "t", names: ["total"], focused: true });
  await kit.emptyConsole(c, { timeout: 500 });
  assert.equal(it.text, "");
  it.asked = 10; // no answer comes from here on
  assert.equal(await kit.typeInConsole(c, "t", { timeout: 200 }), false);
});

test("page: the console's list after a text: typed so that no space accepts an entry, asked for, and none when none opens", async () => {
  // a console whose list opens at a letter or a dot, and takes its entry for the word at a space
  const console_ = (offers) => {
    const it = { text: "", open: false, escapes: 0 };
    const c = fake({
      "layout.get": { panels: [{ title: "DEBUG CONSOLE", bounds: R(0, 100, 400, 200) }] },
      "element.find": { nodes: [{ handle: 4, visible: true, bounds: R(10, 280, 200, 16), focused: true }] },
      "language.pending": { count: 0 },
      "console.input": () => ({ text: it.text, completion: it.open ? { rows: ["total"], selected: 0 } : null }),
      "input.text": ({ text }) => {
        it.text = text === " " && it.open ? "WRONG" : it.text + text;
        it.open = /[a-z.]/i.test(text);
      },
      "input.key": ({ key, modifiers }) => {
        if (key === "Escape") it.open = false;
        if (key === "Delete") it.text = "";
        if (key === " " && modifiers.ctrl) it.open = offers;
      },
    });
    return Object.assign(c, { it });
  };
  const c = console_(true);
  c.it.text = "left over";
  assert.deepEqual(await kit.completeInConsole(c, "Touch tot", { late: 0 }), { answered: true, text: "Touch tot", names: ["total"], focused: true });
  assert.deepEqual(await kit.completeInConsole(console_(false), "? tot", { late: 0 }), { answered: true, text: "? tot", names: null, focused: true });
});

test("the VARIABLES panel: a local's value and where it is pressed, the box that edits it, and a tooltip", async () => {
  const pane = R(600, 700, 400, 200);
  const local = (name, value) => ({ path: ["Locals", name], name, value, type: "", expanded: false, hasChildren: false, editable: true });
  const node = (handle, role, text, bounds, more = {}) => ({ handle, role, name: "", text, bounds, visible: true, focused: false, states: [], properties: {}, ...more });
  const boxes = [];
  const tips = [];
  let rows = [{ path: ["Locals"], name: "Locals", children: [local("d", "2.5"), local("dt", "#1/2/2020#"), local("s", '"it\'s"')] }];
  const elements = {
    tree: [node(1, "tree", "", R(0, 0, 200, 500)), node(2, "tree", "", pane)],
    textBox: [node(20, "textBox", "", R(10, 10, 100, 20), { focused: true }), ...boxes],
  };
  const items = [node(3, "treeItem", "d", R(600, 700, 400, 20)), node(4, "treeItem", "Locals", R(600, 720, 400, 80)), node(5, "treeItem", "dt\t#1/2/2020#", R(600, 740, 400, 20)), node(6, "treeItem", "d  2.5", R(600, 960, 400, 40))];
  const c = fake({
    "layout.get": { panels: [{ title: "WATCHES", shown: true, bounds: R(0, 0, 1, 1) }, { title: "VARIABLES", shown: true, bounds: pane }] },
    "debugger.variables": () => ({ rows }),
    "element.find": ({ selector: { role } }) => {
      const nodes = role === "tooltip" ? tips : [...elements[role], ...(role === "textBox" ? boxes : [])];
      return nodes.length ? { nodes } : { code: "noSuchElement", message: "none" };
    },
    "element.tree": { nodes: [elements.tree[1], ...items], children: { 2: [3, 4], 4: [5, 6] } },
    "element.scrollIntoView": ({ handle }) => ({ bounds: { ...items.find((n) => n.handle === handle).bounds, y: 800 } }),
  });
  assert.deepEqual(await kit.localRow(c, "d"), { value: "2.5", x: 840, y: 810 }, "the row under Locals, not one before it, nor dt");
  assert.deepEqual(c.asked.at(-1), ["element.scrollIntoView", { handle: 6 }]);
  assert.deepEqual(c.asked.find(([m]) => m === "debugger.variables")[1], { expand: [["Locals"]] });
  assert.equal(await kit.localRow(c, "x"), null);
  await assert.rejects(kit.localRow(c, "s"), /draws no row s: \["d","Locals"/);
  rows = [];
  assert.equal(await kit.localRow(c, "d"), null, "no Locals");

  assert.equal(await kit.variableBox(c), null, "a box elsewhere is not the panel's");
  boxes.push(node(21, "textBox", "", R(700, 800, 100, 20), { focused: true, properties: { value: '"it' } }));
  assert.deepEqual(await kit.variableBox(c), { value: '"it', focused: true });

  assert.equal(await kit.tooltipGone(c), true);
  tips.push(node(30, "tooltip", "s = 1", R(1, 1, 1, 1)));
  assert.equal(await kit.tooltipGone(c), false);
});

test("page: a place in the code editor is brought into view only when it is out of it", async () => {
  const editor = (visible) => {
    const it = { visible };
    return fake({
      "editor.positionRect": () => ({ rect: R(100, 300, 8, 20), visible: it.visible }),
      "editor.revealLine": () => void (it.visible = true),
    });
  };
  const at = { x: 102, y: 310, top: 300, height: 20 };
  const [seen, hidden] = [editor(true), editor(false)];
  assert.deepEqual(await kit.pointInView(seen, 9, 4), at);
  assert.deepEqual(seen.asked, [["editor.positionRect", { line: 9, column: 4 }]]);
  assert.deepEqual(await kit.pointInView(hidden, 9, 4), at);
  assert.deepEqual(hidden.asked[1], ["editor.revealLine", { line: 9, at: "center" }]);
});

test("a lane's IDE has a temp folder of its slot, empty at each start and gone at the end", (t) => {
  const was = process.env.TEMP;
  const own = mkdtempSync(path.join(tmpdir(), "tbia-port-temp-"));
  t.after(() => {
    process.env.TEMP = was;
    rmSync(own, { recursive: true, force: true });
  });
  process.env.TEMP = own;
  const temp = makeTemp({ slot: 7 });
  assert.equal(temp, path.join(own, "tbbuild-tmp-7"));
  writeFileSync(path.join(temp, "left"), "x");
  assert.deepEqual(readdirSync(makeTemp({ slot: 7 })), []);
  removeTemp(temp);
  assert.equal(existsSync(temp), false);
  assert.equal(makeTemp(null), null);
  removeTemp(null);
});

test("page: what the IDE sends the compiler: the answered requests of a method, their versions, text and breakpoints", async () => {
  const c = fake();
  const sent = (id, method, params, channel = "language") => c.raise("compiler.request", { channel, id, method, ms: 0, params });
  const answer = (id, channel = "language") => c.raise("compiler.response", { channel, id, ok: true, ms: 1 });
  sent(1, "textDocument/foldingRange", { docVersion: 0 });
  answer(1);
  await kit.recordLanguage(c);
  assert.deepEqual(c.asked, [["compiler.tapDetail", { on: true }], ["subscribe", { events: ["compiler.request", "compiler.response"] }]]);
  const asks = () => kit.languageRequests(c, "textDocument/foldingRange", 1);
  assert.equal(asks(), null, "from before the recording");
  sent(2, "textDocument/foldingRange", { docVersion: 0 });
  answer(2, "root"); // another channel's answer of the same id
  assert.equal(asks(), null, "not answered yet");
  answer(2);
  assert.deepEqual(asks(), [{ method: "textDocument/foldingRange", version: 0, text: undefined, breakpoints: undefined, answered: true }]);
  sent(3, "textDocument/didChangeV2", { textDocument: { version: 2 }, contentChanges: null, simpleBreakpoints: [4] });
  sent(4, "textDocument/didChangeV2", { textDocument: { version: 4 }, contentChanges: "", simpleBreakpoints: [] });
  answer(4);
  answer(3);
  const changes = kit.languageRequests(c, "textDocument/didChangeV2", 2);
  assert.deepEqual(changes.map((r) => [r.version, r.text, r.breakpoints]), [[2, "none", [4]], [4, "whole", []]]);
  assert.equal(kit.languageRequests(c, "textDocument/didChangeV2", 3), null);
});

test("page: the IDE's language: its captions, the compiler's messages with the editor's marks, and a pack chosen from the menu", async () => {
  const bar = ["PFILE", "Edit", "PVIEW;WHOLE", "Project", "Format", "Debug", "Run", "Tools", "Add-&Ins", "&Window", "PHELP", "An add-in's"].map((text) => ({ text }));
  const problem = (line, code, message, file = "/F") => ({ severity: 1, code, message, file, line, column: 1 });
  // the two problems of line 7 have one mark
  const rows = [problem(7, "TB5179", "cut short"), problem(7, "TB5079", "no such 'x'"), problem(5, "TB0024", "unused")];
  const answers = (marks, problems = rows) => ({
    "menu.bar": { items: bar },
    "options.get": { options: [{ name: "fontSize", value: "13px" }, { name: "language", value: "zz-zz" }] },
    "problems.get": { rows: problems },
    "editor.get": { file: "/F" },
    "editor.decorations": { lines: [...marks.map(([line, message]) => ({ line, marker: { severity: 1, message } })), { line: 9 }] },
    "menu.open": ({ path: p }) => ({ items: p.length === 1 ? [{ text: "Panel Layouts" }, { text: "", separator: true }, { text: "&Language" }] : [{ text: "Probe Pack 2" }, { text: "Probe Pack" }] }),
  });
  const state = (...a) => kit.languageState(fake(answers(...a)));
  const good = [[5, "TB0024: unused"], [7, "no such 'x'"]];
  assert.deepEqual(await state(good), { language: "zz-zz", file: "PFILE", help: "PHELP", view: "PVIEW;WHOLE", rows: ["TB0024: unused", "TB5079: no such 'x'", "TB5179: cut short"], marked: true });
  assert.equal((await state([[5, "TB0024: unused"]])).marked, false, "a problem's line with no mark");
  assert.equal((await state([...good, [8, "TB0024: unused"]])).marked, false, "a mark on a line with no problem");
  assert.equal((await state([[5, "TB0024: not used"], good[1]])).marked, false, "a mark with another text");
  assert.equal((await state(good, [...rows, problem(3, "TB0001", "x", "/G")])).marked, true, "another file's problem has no mark here");

  const c = fake(answers(good));
  await kit.chooseLanguage(c, "Probe Pack");
  assert.deepEqual(c.asked.at(-1), ["menu.invoke", { path: ["&Window", "&Language", "Probe Pack"] }]);
  await assert.rejects(kit.chooseLanguage(c, "Klingon"), /has no item Klingon/);
});

test("page: the codes that language packs name, a later folder's pack in place of an earlier one's", (t) => {
  const own = mkdtempSync(path.join(tmpdir(), "tbia-port-packs-"));
  t.after(() => rmSync(own, { recursive: true, force: true }));
  const [a, b] = ["a", "b"].map((d) => path.join(own, d));
  for (const d of [a, b]) mkdirSync(d);
  writeFileSync(path.join(a, "en-gb.lang"), 'FriendlyName: "E";\r\nTB0024:\t"x";\r\n  TB5079 : "TB0001: y";\r\n');
  writeFileSync(path.join(a, "zz-zz.lang"), 'TB0001: "x";');
  writeFileSync(path.join(a, "notes.txt"), 'TB0002: "x";');
  writeFileSync(path.join(b, "zz-zz.lang"), 'MenuCaptionFile: "x";');
  assert.deepEqual(kit.packCodes(kit.languagePacks(a, b)), { "en-gb.lang": ["TB0024", "TB5079"], "zz-zz.lang": [] });
});

// ------------------------------------------------------------------ the form designer

const FORM = "/P/Sources/frmMain.tbform";
const element = (handle, role, text, bounds, more = {}) => ({ handle, role, name: "", text, bounds, visible: true, focused: false, states: [], properties: {}, ...more });
const absent = { code: "noSuchElement", message: "none" };
// frmMain at 50 %, the form drawn at 200,100: Frame1 holds Text2, and Command2 is an array of one. Frame1 was moved
// from 10 to 20 pixels, which its file does not have.
function designer(more = {}) {
  const control = (name, bounds, [L, T, W, H], { Index = -1, selected = false } = {}) => ({ name, type: "", bounds, selected, properties: { Name: name, Index, Left: L, Top: T, Width: W, Height: H } });
  const controls = [
    control("Text2", R(220, 165, 60, 12), [300, 450, 1800, 360], { selected: true }),
    control("Frame1", R(210, 150, 100, 65), ["300", "1500", "3000", "1950"]),
    control("Command2", R(325, 155, 50, 15), [3750, 1650, 1500, 450], { Index: 0, selected: true }),
  ];
  const file = [{
    Name: "frmMain", Width: 400, Height: 320, __IDEOptions: { lockedControls: ["Frame1"] },
    _children: [
      { Name: "Frame1", Index: -1, Left: 10, Top: 100, Width: 200, Height: 130, _children: [{ Name: "Text2", Left: 20, Top: 30, Width: 120, Height: 24 }] },
      { Name: "Command2", Index: 0, Left: 250, Top: 110, Width: 100, Height: 30 },
    ],
  }];
  return { "designer.get": { kind: "form", file: FORM, controls, zoom: 0.5 }, "project.readFile": { text: JSON.stringify(file) }, ...more };
}

test("the designer: its controls as shown and as the file holds them, those selected, and where the form is", async () => {
  const c = fake(designer());
  assert.deepEqual(await kit.designerSurface(c), { Text2: { L: 20, T: 30, W: 120, H: 24 }, Frame1: { L: 20, T: 100, W: 200, H: 130 }, "Command2(0)": { L: 250, T: 110, W: 100, H: 30 } });
  const state = await kit.designerState(c);
  assert.deepEqual(state.controls.Frame1, { L: 10, T: 100, W: 200, H: 130 });
  assert.deepEqual(Object.keys(state.controls), ["Frame1", "Text2", "Command2(0)"]);
  assert.deepEqual(state.locked, ["Frame1"]);
  assert.deepEqual(await kit.designerSelected(c), ["Command2(0)", "Text2"]);
  assert.deepEqual(await kit.controlAt(c, "Command2(0)"), { x: 350, y: 162.5 });
  assert.equal(await kit.controlAt(c, "Command2"), null);
  assert.deepEqual(await kit.formBounds(c), { x: 200, y: 100, w: 200, h: 160 }, "from Frame1, since Text2 is not on the form itself");

  await assert.rejects(kit.designerLocked(c), /protocol 1\.13's/);
  const locking = designer();
  for (const x of locking["designer.get"].controls) x.locked = x.name !== "Text2";
  assert.deepEqual(await kit.designerLocked(fake(locking)), ["Frame1", "Command2(0)"]);

  // an IDE that names a control of an array with its index
  const named = designer();
  named["designer.get"].controls[2].name = "Command2(0)";
  assert.deepEqual(Object.keys(await kit.designerSurface(fake(named))), ["Text2", "Frame1", "Command2(0)"]);

  const none = (kind) => fake({ "designer.get": { kind, file: null, controls: [], zoom: 1 } });
  assert.equal(await kit.designerSurface(none(null)), null);
  assert.deepEqual(await kit.designerSurface(none("form")), {});
  assert.deepEqual(await kit.designerSelected(none("form")), ["(form)"]);
});

test("the designer: ready once it shows the selected tab's file", async () => {
  const tab = (file) => ({ tabs: [{ file: "/P/A.twin", selected: false }, { file, selected: true }] });
  const idle = { "wait.idle": { idle: true } };
  assert.equal(await kit.designerReady(fake(designer({ "editor.tabs": tab(FORM), ...idle })), { timeout: 0 }), true);
  assert.equal(await kit.designerReady(fake(designer({ "editor.tabs": tab("/P/Sources/other.tbform"), ...idle })), { timeout: 0 }), false);
  assert.equal(await kit.designerReady(fake({ "editor.tabs": tab(FORM), "designer.get": { kind: null, file: null, controls: [] }, ...idle }), { timeout: 0 }), false);
});

test("the designer: a file opened from its row, whose folders are opened first", async () => {
  const row = (path, more = {}) => ({ text: path.split("/").at(-1), visible: true, expanded: true, data: { path, type: "folder" }, ...more });
  const rows = [row("/P", { children: [row("/P/Sources", { children: [row(FORM, { data: { path: FORM, type: "designer" } })] })] })];
  const c = fake({ "project.files": { items: [{ path: FORM }] }, "explorer.get": { rows, selected: [], mode: "object" }, "explorer.reveal": { bounds: R(0, 40, 200, 20) } });
  assert.equal(await kit.openRow(c, FORM), true);
  const acts = c.asked.filter(([m]) => /^(?:explorer\.(?:setMode|expand)|input\.)/.test(m));
  assert.deepEqual(acts.slice(0, 3), [["explorer.setMode", { mode: "file" }], ["explorer.expand", { path: "/P" }], ["explorer.expand", { path: "/P/Sources" }]]);
  assert.deepEqual(acts.slice(3).map(([, p]) => [p.x, p.y, p.clickCount]), [[30, 50, 1], [30, 50, 2]]);
  assert.equal(await kit.openRow(c, "/P/None"), false);
});

test("a menu's item and its submenu's, by the start of their texts; one that is greyed or missing is named", async () => {
  const item = (text, enabled = true) => ({ text, enabled });
  const c = fake({ "menu.open": ({ path }) => ({ items: path.length === 1 ? [item("&Align"), item("Lock Controls", false)] : [item("&Left"), item("Center (Horizontal)")] }) });
  await kit.choose(c, "Format", "Align", "Center (H");
  assert.deepEqual(c.asked.splice(0), [
    ["menu.open", { path: ["Format"] }], ["menu.open", { path: ["Format", "&Align"] }], ["menu.invoke", { path: ["Format", "&Align", "Center (Horizontal)"] }],
  ]);
  await assert.rejects(kit.choose(c, "Format", "Lock"), /Format > Lock is greyed: Align \| Lock Controls/);
  assert.equal(c.asked.at(-1)[0], "menu.close");
  await assert.rejects(kit.choose(c, "Format", "Align", "Top"), /Format > Align > Top is missing: Left \| Center/);
});

test("the designer's zoom box: what it offers, and the focus it takes with its list closed", async () => {
  const box = element(7, "comboBox", "", R(0, 0, 80, 20), { properties: { value: "100 %" } });
  let clicks = 0;
  const c = fake({
    "element.find": () => ({ nodes: [element(6, "comboBox", "", R(0, 0, 80, 20), { properties: { value: "win32" } }), { ...box, focused: clicks === 2 }] }),
    "element.items": ({ handle }) => ({ items: handle === 7 ? [{ text: "25 %" }, { text: "100 %" }] : [] }),
    "element.click": ({ handle }) => void (handle === 7 && clicks++),
  });
  assert.deepEqual(await kit.zoomChoices(c), [0.25, 1]);
  await kit.focusZoomBox(c);
  assert.equal(clicks, 2);
  await assert.rejects(kit.zoomChoices(fake({ "element.find": { nodes: [] } })), /shows no zoom box/);
});

test("PROPERTIES: its rows, the box beside a property's name, and the tooltip of a value", async () => {
  const pane = R(800, 300, 200, 300);
  const nodes = [
    element(1, "label", "Left", R(10, 320, 80, 20)), // the Format menu's item, outside the panel
    element(2, "textBox", "", R(100, 320, 80, 20)),
    element(3, "label", "Left", R(800, 900, 90, 20)), // scrolled out of view
    element(4, "textBox", "", R(900, 880, 100, 20)),
    element(5, "textBox", "", R(900, 900, 100, 20)),
    element(6, "label", "Top", R(800, 340, 90, 20)),
  ];
  const c = fake({
    "designer.properties": { rows: [{ name: "Font", value: "", children: [{ name: "FontSize", value: "9" }] }, { name: "Left", value: "150" }] },
    "layout.get": { panels: [{ title: "Properties - Command1", shown: true, docked: true, bounds: pane }] },
    "element.tree": { nodes, children: {} },
    "element.scrollIntoView": ({ handle }) => ({ bounds: handle === 5 ? R(900, 400, 100, 20) : null }),
    "element.find": () => (c.asked.at(-2)[1].x === 950 ? { nodes: [element(9, "tooltip", "Adjusts the left position", R(0, 0, 1, 1))] } : absent),
  });
  assert.deepEqual(await kit.designerProperties(c), [{ name: "Font", value: "" }, { name: "FontSize", value: "9" }, { name: "Left", value: "150" }]);
  assert.deepEqual(await kit.propertyBox(c, "Left"), { x: 950, y: 410 });
  assert.equal(await kit.propertyBox(c, "Width"), null);
  await assert.rejects(kit.propertyBox(c, "Top"), /no box beside Top/);
  assert.equal(await kit.propertyTooltip(c, "Left"), "Adjusts the left position");
  await assert.rejects(kit.propertyBox(fake({ "layout.get": { panels: [] } }), "Left"), /shows no PROPERTIES panel/);
});

test("a line of text: whether any point of it can be seen, its tooltip left out", async () => {
  const line = element(5, "label", "Adjusts", R(100, 500, 200, 20));
  const over = (path) => fake({
    "element.find": { nodes: [element(4, "tooltip", "Adjusts", R(0, 0, 9, 9)), line] },
    "element.hitTest": ({ x }) => (x > 200 ? { code: "invalidParams", message: "outside" } : { node: {}, path }),
  });
  assert.deepEqual(await kit.textLine(over([8, 5, 1]), "Adjusts"), { text: "Adjusts", shown: true, box: [100, 500, 200, 20] });
  assert.equal((await kit.textLine(over([8, 1]), "Adjusts")).shown, false);
  assert.deepEqual(await kit.textLine(fake({ "element.find": absent }), "Adjusts"), { text: null, shown: false });
});

test("the HISTORY panel's rows, and the TOOLBOX's tiles when it is docked or floats", async () => {
  const tree = [element(1, "treeItem", "frmMain.tbform\n12:00", R(600, 320, 300, 20)), element(2, "treeItem", "Sources", R(0, 320, 200, 20))];
  const panels = (docked) => ({ panels: [{ title: "HISTORY", shown: true, docked: false, bounds: R(600, 300, 300, 200) }, { title: "TOOLBOX", shown: true, docked, bounds: R(0, 0, 9, 9) }] });
  const at = (docked) => fake({
    "layout.get": panels(docked),
    "element.find": ({ selector: { role } }) => (role === "treeItem" ? { nodes: tree } : absent),
    "designer.toolbox": { tiles: [{ name: "Pointer", bounds: R(0, 0, 20, 20) }, { name: "Label", bounds: null }] },
  });
  assert.deepEqual(await kit.historyRows(at(true)), [{ text: "frmMain.tbform 12:00", x: 660, y: 330 }]);
  assert.equal(await kit.historyRows(fake({ "layout.get": { panels: [] } })), null);
  const pointer = [{ name: "Pointer", x: 10, y: 10 }];
  assert.deepEqual(await kit.toolboxTiles(at(true)), pointer);
  assert.deepEqual(await kit.toolboxTiles(at(false)), []);
  assert.deepEqual(await kit.toolboxTiles(at(false), { floating: true }), pointer);
});

// ------------------------------------------------------------------ the help add-in's pane (lane/help.mjs)

const HELP = "tbDocsHelpPane";
// A capture's PNG of a place, each pixel as `colourOf(x, y)` gives it, [r, g, b].
function pngOf({ x, y, w, h }, colourOf) {
  const chunk = (type, body) => {
    const b = Buffer.alloc(12 + body.length);
    b.writeUInt32BE(body.length, 0);
    b.write(type, 4, "latin1");
    body.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)), 8 + body.length);
    return b;
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  const rows = Array.from({ length: h }, (_, j) => [0, ...Array.from({ length: w }, (_, i) => [...colourOf(x + i, y + j), 255]).flat()]).flat();
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}
// The pane as an IDE gives it: at 100,100, 480 by 640, under a header of 20. `o` changes an element by its id.
function helpPane(o = {}, more = {}) {
  const part = (handle, id, role, bounds, rest = {}) => ({
    handle, id: id && `${HELP}/${id}`, role, name: "", text: "", visible: true, enabled: true, focused: false, states: [], properties: {}, bounds, ...rest, ...o[id],
  });
  const shut = { visible: false };
  const nodes = [
    part(1, "", "toolWindow", R(100, 120, 480, 620)),
    part(2, "helpWrap", "panel", R(100, 120, 480, 620)),
    part(3, "helpBar", "panel", R(100, 120, 480, 36)),
    part(4, "helpSearch", "textBox", R(106, 126, 200, 24), { properties: { value: "msgbo" } }),
    part(5, "helpBrowser", "button", R(312, 126, 100, 24)),
    part(6, "helpDetach", "button", R(418, 126, 60, 24), { text: "Detach" }),
    part(7, "helpSettingsWrap", "panel", R(484, 126, 28, 24)),
    part(8, "helpSettings", "button", R(484, 126, 28, 24), { name: "Settings" }),
    part(9, "helpSettingsPanel", "panel", R(352, 154, 160, 80), shut),
    part(10, "helpHoverLabel", "panel", R(362, 162, 100, 20), shut),
    part(11, "helpHover", "checkBox", R(362, 164, 14, 14), { ...shut, properties: { checked: false } }),
    part(12, "helpHoverText", "label", R(380, 162, 80, 20), { ...shut, text: "Hover help" }),
    part(13, "helpSettingsShade", "panel", R(100, 120, 480, 620), shut),
    part(14, "helpResults", "list", R(100, 156, 480, 44)),
    part(15, "helpSummary", "panel", R(100, 200, 480, 540), shut),
    part(16, "helpPage", "webContent", R(100, 200, 480, 540)),
    { ...part(17, "", "label", R(110, 210, 400, 20), { ...shut, text: "Sub Beep ( )" }), id: "x" },
    { ...part(18, "", "label", R(110, 240, 400, 20), { ...shut, text: "No description." }), id: "y" },
    { ...part(19, "", "label", R(110, 270, 400, 20), { ...shut, text: "Declared in Host.Cases" }), id: "z" },
  ];
  const children = { 1: [2], 2: [3, 13, 14, 15, 16], 3: [4, 5, 6, 7], 7: [8, 9], 9: [10], 10: [11, 12], 15: [17, 18, 19] };
  return fake({
    "element.find": ({ selector: { id } }) => {
      const n = nodes.find((x) => x.id === id);
      return n ? { nodes: [n] } : { code: "noSuchElement" };
    },
    "element.describe": ({ handle }) => ({ node: nodes.find((n) => n.handle === handle) }),
    "element.tree": { nodes, children },
    "toolWindow.list": { windows: [{ id: HELP, title: "TWINBASIC HELP", root: 1, visible: true }] },
    "layout.get": { panels: [{ id: "p1", title: "TWINBASIC HELP", shown: true, docked: false, bounds: R(100, 100, 480, 640) }] },
    "window.get": { clientSize: { w: 1600, h: 1000 } },
    ...more,
  });
}

test("help: the pane's search box, results, focus and boxes, and where it floats", async () => {
  const items = [22, 22].map((h, i) => ({ text: `r${i}`, bounds: R(100, 156 + 22 * i, 480, h) }));
  const list = (total) => ({ "element.items": { items, total } });
  const c = helpPane({ helpDetach: { text: "Detach", focused: true } }, list(2));
  assert.equal(await help.searchValue(c), "msgbo");
  assert.equal(await help.focusedId(c), "helpDetach");
  assert.equal(await help.focusedId(helpPane()), null);
  assert.equal(await help.isTicked(c, "helpHover"), false);
  assert.equal(await help.isTicked(c, "helpNone"), null);
  assert.equal(await help.labelOf(c, "helpHover"), "Hover help");
  assert.deepEqual(await help.resultsBox(c), { height: 44, row: 22, pane: 620, scrollbar: false });
  assert.equal((await help.resultsBox(helpPane({}, list(100)))).scrollbar, true);
  assert.equal(await help.resultsBox(helpPane({ helpResults: { visible: false } })), null);
  assert.deepEqual(await help.floatingBox(c), { left: 100, top: 100, width: 480, height: 640, page: [1600, 1000] });
  await help.paneAside(c);
  assert.deepEqual(c.asked.at(-1), ["layout.float", { panel: "p1", rect: { x: 1116, y: 100, w: 480, h: 640 } }]);
  assert.deepEqual(await help.settings(c), { panel: false, shade: false });
});

test("help: a summary in place of the page, and the page", async () => {
  assert.equal(await help.summary(helpPane()), null);
  assert.deepEqual(await help.pageState(helpPane()), { summary: false, frame: true, browserDisabled: false });
  const c = helpPane({ helpSummary: { visible: true }, helpPage: { visible: false }, helpBrowser: { enabled: false } });
  assert.deepEqual(await help.summary(c), { declaration: "Sub Beep ( )", description: "No description.", where: "Declared in Host.Cases", frameHidden: true, browserDisabled: true });
});

test("help: a colour is read from the pixels, and the line under the list from two of them", async () => {
  assert.deepEqual(["#FFF", "#1e1e1e", "rgb(1, 2, 3)", "", undefined].map(help.plainColour), ["rgb(255, 255, 255)", "rgb(30, 30, 30)", "rgb(1, 2, 3)", "", ""]);
  const text = { "capture.text": { runs: [{ text: "Detach", colour: "#c8c8c8", bounds: R(0, 0, 1, 1), font: {} }] } };
  const shot = (colourOf) => ({ ...text, "capture.raster": ({ target }) => ({ png: pngOf(target.rect, colourOf) }) });
  const LINE = [98, 98, 98]; // 0.4 * 200 + 0.6 * 30
  const lined = shot((_, y) => (y === 200 || y === 201 ? LINE : [30, 30, 30]));
  const plain = shot(() => [30, 30, 30]);
  const got = await help.separator(helpPane({}, lined));
  assert.deepEqual([got.listShown, got.want, got.line], [true, "rgb(98, 98, 98)", ["rgb(98, 98, 98)", "rgb(98, 98, 98)"]]);
  assert.equal(help.separatorFault(got), "");
  assert.match(help.separatorFault(await help.separator(helpPane({}, plain))), /^under the list is rgb\(30/);
  const hidden = { helpResults: { visible: false } };
  assert.equal(help.separatorFault(await help.separator(helpPane(hidden, plain))), "");
  assert.equal(help.separatorFault(await help.separator(helpPane(hidden, lined))), "the line shows without the list");
  const colours = { ...plain, "theme.get": { group: "dark", colours: { GeneralPanelBackColor: "#1E1E1E" } } };
  assert.deepEqual(await help.paneColours(helpPane({}, colours)), { theme: "rgb(30, 30, 30)", pane: "rgb(30, 30, 30)" });
});

test("help: the header, the bar and the settings panel, by their places and their pixels", async () => {
  const runs = [{ text: "TWINBASIC HELP", colour: "#c8c8c8", bounds: R(124, 103, 90, 14), font: { size: 13, weight: 400 } }];
  // a border of the Detach button, the gear and the panel, and the gear's drawing
  const at = (x, y) => (x === 418 || x === 484 || x === 352 ? [60, 60, 60] : x === 498 && y > 130 && y < 145 ? [200, 200, 200] : y < 120 ? [40, 40, 90] : [30, 30, 30]);
  const open = Object.fromEntries(["helpSettingsPanel", "helpHoverLabel", "helpHover", "helpHoverText", "helpSettingsShade"].map((id) => [id, { visible: true }]));
  const over = {
    "capture.raster": ({ target }) => ({ png: pngOf(target.rect, at) }),
    "capture.text": { runs },
    "element.hitTest": ({ y }) => (y < 234 ? { node: { handle: 12, id: "" }, path: [10, 9, 7] } : { node: { handle: 13, id: `${HELP}/helpSettingsShade` }, path: [2, 1] }),
  };
  const c = helpPane(open, over);
  assert.deepEqual(await help.paneHeader(c), { height: 20, look: { backgroundColor: "rgb(40, 40, 90)", color: "rgb(200, 200, 200)", fontSize: "13px", fontWeight: "400" } });
  assert.deepEqual(await help.bar(c), { order: ["helpSearch", "helpBrowser", "helpDetach", "helpSettingsWrap"], name: "Settings", drawn: true, sameHeight: true, sameBorder: true });
  const { want, got } = await help.settingsLook(c);
  assert.deepEqual(got, want);
  assert.notEqual(got.border, got.background);
  assert.deepEqual(await help.settingsPlace(c), { gear: [484, 126, 512, 150], panel: [352, 154, 512, 234], wrap: [100, 120, 580, 740], row: true, panelHit: "panel", pageHit: "helpSettingsShade" });
  assert.equal(await help.onShade(c, 300, 400), true);
  assert.equal(await help.onShade(c, 400, 200), false);
});

test("help: the page in the frame, its document, its theme, its chrome and a click on its link", async () => {
  const nodeIds = { html: 2, body: 3, "footer[role=contentinfo]": 4, ".breadcrumb-nav": 5, ".side-bar": 6, a: 7 };
  const style = { 3: { "background-color": "rgb(39, 38, 43)" }, 4: { display: "block" }, 5: { display: "block" }, 6: { display: "none" } };
  const browser = {
    "DOM.getDocument": () => ({ root: { nodeId: 1, backendNodeId: 77, documentURL: "http://localhost:5/tB/Print/?theme=dark&pane=1#print" } }),
    "DOM.querySelector": ({ selector }) => ({ nodeId: nodeIds[selector] ?? 0 }),
    "DOM.getAttributes": () => ({ attributes: ["lang", "data-pane", "data-theme", "dark", "data-pane", ""] }),
    "CSS.getComputedStyleForNode": ({ nodeId }) => ({ computedStyle: Object.entries(style[nodeId]).map(([name, value]) => ({ name, value })) }),
    "DOM.getBoxModel": () => ({ model: { border: [10, 20, 30, 20, 30, 40, 10, 40] } }),
  };
  const web = (url) => ({
    "web.frames": { frames: [{ id: "other", host: 99, url: "http://x/" }, { id: "f", host: 16, url, bounds: R(100, 200, 480, 540) }] },
    "web.devtools": ({ frame, method, params }) => (assert.equal(frame, "f"), { result: browser[method]?.(params) ?? {} }),
  });
  const c = helpPane({}, web("http://localhost:5/tB/Print"));
  const url = "http://localhost:5/tB/Print/?theme=dark&pane=1#print";
  assert.deepEqual(await help.framePage(c), { url, document: 77, ready: true });
  assert.equal(await help.frameUrl(helpPane({}, web("about:blank"))), null);
  assert.equal(await help.frameUrl(helpPane({}, { ...web(url), "web.devtools": { code: "refused" } })), null);
  assert.equal(help.samePage(url, url.replace("Print/?", "Print?")), true);
  assert.equal(help.samePage(url, url.replace("#print", "")), false);
  assert.deepEqual(await help.docsState(c, "light"), { url: "/tB/Print/?theme=dark&pane=1", ready: true, theme: "dark", pane: true, background: "dark", prefers: "light" });
  assert.deepEqual(await help.chrome(c), { sidebar: "none", header: "missing", breadcrumbs: "block", footer: "block" });
  await help.clickInFrame(c, "a");
  assert.deepEqual([c.asked.at(-1)[1].x, c.asked.at(-1)[1].y], [120, 230]);
  await assert.rejects(help.clickInFrame(c, "b"), /has no b/);
  await help.preferScheme(c, "light");
  assert.deepEqual(c.asked.at(-1)[1].params, { features: [{ name: "prefers-color-scheme", value: "light" }] });
});

test("help: the add-in's box in Manage Panel Layouts, a number given there, a layout's X and its text", async () => {
  const node = (handle, role, text, x, y, more = {}) => ({ handle, id: `n${handle}`, role, text, name: text, visible: true, bounds: R(x, y, 40, 20), states: [], properties: {}, ...more });
  const nodes = [
    node(1, "dialog", "", 0, 0),
    node(2, "label", "Apart", 10, 40), node(3, "button", "", 90, 40), node(4, "label", "Together", 10, 70), node(5, "button", "", 90, 70), node(6, "button", "", 300, 70),
    node(7, "label", "Left", 400, 10), node(8, "textBox", "", 450, 10, { properties: { value: "1" } }),
    node(9, "label", "With the Help Add-In", 400, 100),
    node(10, "button", "In this panel", 400, 130), node(11, "button", "In its own window", 450, 130, { states: ["pressed"] }),
    ...["Left", "Top", "Width", "Height"].flatMap((w, i) => [node(20 + 2 * i, "label", w, 400, 160 + 30 * i), node(21 + 2 * i, "textBox", "", 450, 160 + 30 * i, { properties: { value: String(10 * i - 5) } })]),
    node(40, "textBox", "", 0, 0, { visible: false, properties: { value: '{"floating": []}' } }),
  ];
  const dialog = (list) => fake({ "dialog.list": { dialogs: [{ handle: 1, kind: "other", title: "Manage Panel Layouts", text: "", buttons: [], fields: [] }] }, "element.tree": { nodes: list, children: { 1: list.slice(1).map((n) => n.handle) } } });
  const c = dialog(nodes);
  assert.deepEqual(await help.layoutBox(c), { pressed: ["In its own window"], place: [-5, 5, 15, 25] });
  assert.equal(await help.layoutBox(dialog(nodes.slice(0, 8))), null);
  assert.deepEqual(await help.layoutText(c), { floating: [] });
  c.asked.length = 0;
  await help.setPlace(c, "Top", 35);
  assert.deepEqual(c.asked.find(([m]) => m === "element.click")[1], { handle: 23 });
  c.asked.length = 0;
  await help.deleteLayout(c, "Together");
  assert.deepEqual(c.asked.at(-1), ["element.click", { handle: 5 }]);
  await assert.rejects(help.deleteLayout(c, "None"), /has no X/);
});

// ------------------------------------------------------------------ the add-ins' menus (lane/menus.mjs)

test("menus: what an open menu and its submenu draw, a hidden item left out, and whether one is open", async () => {
  const item = (text, more = {}) => ({ text, enabled: true, submenu: false, separator: false, bounds: R(10, 20, 100, 22), ...more });
  const top = [item("&Open"), item("", { separator: true, enabled: false, bounds: null }), item("P hidden", { bounds: null }), item("P checked", { enabled: false, checked: true })];
  const c = fake({ "menu.items": { open: [top, [item("P child 1")]] } });
  const shown = await menus.items(c);
  assert.deepEqual(shown.map((i) => [i.tag, i.text, i.disabled, i.checked]), [["div", "Open", false, null], ["hr", "", undefined, undefined], ["div", "P checked", true, true]]);
  assert.deepEqual([shown[0].x, shown[0].y, shown[0].left, shown[0].top], [60, 31, 10, 20]);
  assert.deepEqual((await menus.items(c, true)).map((i) => i.text), ["P child 1"]);
  assert.equal(await menus.isOpen(c), true);
  for (const open of [[], [[]]]) assert.equal(await menus.isOpen(fake({ "menu.items": { open } })), false);
  assert.deepEqual(await menus.items(fake({ "menu.items": { open: [] } }), true), []);
});

test("menus: the corner of the menu that is drawn, what the bar shows, and the colour of an item's picture", async () => {
  const c = fake({
    "element.find": { nodes: [{ visible: false, bounds: R(0, 0, 0, 0) }, { visible: true, bounds: R(300, 200, 90, 50) }] },
    "menu.bar": { items: [{ text: "&File", bounds: R(0, 0, 40, 20) }, { text: "ProbePopup", bounds: null }] },
    "capture.raster": ({ target }) => ({ png: pngOf(target.rect, (x, y) => (x === 14 && y === 24 ? [35, 139, 230] : [30, 30, 30])) }),
  });
  assert.deepEqual(await menus.corner(c), { left: 300, top: 200 });
  assert.deepEqual(await menus.bar(c), [{ text: "File", x: 20, y: 10 }]);
  assert.equal(await menus.draws(c, { bounds: R(10, 20, 30.5, 10) }, "#238BE6"), true);
  assert.equal(await menus.draws(c, { bounds: R(40, 20, 30, 10) }, "#238BE6"), false);
  await assert.rejects(menus.corner(fake({ "element.find": { nodes: [] } })), /no menu is drawn/);
});

test("menus: the theme's colours for add-ins, and those a tool window's box is drawn in", async () => {
  const c = fake({
    "element.find": ({ selector }) => (selector.id === "W/WTheme" ? { nodes: [{ handle: 5, bounds: R(100, 100, 50, 30) }] } : { code: "noSuchElement" }),
    "theme.get": { name: "High Contrast Dark", group: "dark", colours: { AddinBackColor: "#2b2b2b", AddinForeColor: "#EEE" } },
    "capture.raster": ({ target }) => ({ png: pngOf(target.rect, (x, y) => (x === 103 && y === 103 ? [43, 43, 43] : [0, 0, 0])) }),
    "capture.text": ({ target }) => ({ runs: target.handle === 5 ? [{ text: "theme box", colour: "#eeeeee" }] : [] }),
  });
  const want = ["rgb(43, 43, 43)", "rgb(238, 238, 238)"];
  assert.deepEqual(await menus.theme(c, "W", ["--themeAddinBackColor", "--themeAddinForeColor"]), { theme: "high contrast dark", root: want, box: want });
  assert.deepEqual(menus.colours(["#2B2B2B", "#eeeeee"]), want);
});

test("menus: the names in a folder of the project, and whether a row is selected", async () => {
  const c = fake({
    "project.files": { items: ["/P", "/P/Notes", "/P/Sources", "/P/Sources/Main.twin", "/P/Sources/Inner", "/P/Sources/Inner/B.prb"].map((path) => ({ path })) },
    "explorer.get": { rows: [], selected: [] },
  });
  assert.deepEqual(await menus.folder(c, "/P/Sources"), ["inner", "main.twin"]);
  assert.deepEqual(await menus.folder(c, "/P/Notes"), []);
  assert.equal(await menus.folder(c, "/P/None"), null);
  assert.equal(await menus.anySelected(c), false);
  assert.equal(await menus.anySelected(fake({ "explorer.get": { rows: [], selected: ["/P"] } })), true);
});

// ------------------------------------------------------------------ themes and the Manage dialogs (lane/customising.mjs)

test("customising: the theme applied, and the shortcut groups that are the user's own", async () => {
  const c = fake({
    "theme.get": { name: "AtStart", group: "light", colours: { MenuBackColor: "#008000" } },
    "keymap.get": { groups: [{ name: "Default", active: true, custom: false }, { name: "B", active: true, custom: true }, { name: "C", active: false, custom: true }] },
  });
  assert.deepEqual(await customising.themeState(c), { name: "AtStart", darkMode: false, menu: "rgb(0, 128, 0)" });
  assert.deepEqual(await customising.keyGroups(c), { groups: ["B", "C"], active: ["B"] });
});

// Manage Keyboard Shortcuts as an IDE gives it. `press` is what Add New... does to its text boxes.
function manageDialog(press, { focusOnClick = true } = {}) {
  const box = (handle, value, focused = false) => ({ handle, role: "textBox", text: "", visible: true, focused, enabled: true, bounds: R(20 * handle, 50, 10, 10), properties: { value } });
  const state = { boxes: [box(2, '{"a": 1}', true)] };
  const part = (handle, text, enabled) => ({ handle, role: "button", text, visible: true, enabled, focused: false, bounds: R(0, 0, 9, 9), properties: {} });
  const parts = [part(8, "Add New...", true), part(9, "Save Changes", false)];
  const c = fake({
    "dialog.list": { dialogs: [{ handle: 1, kind: "dialog", title: "Manage Keyboard Shortcuts", text: "", buttons: [{ caption: "Save Changes", enabled: true }], fields: [], bounds: null }] },
    "element.tree": () => ({ nodes: [...state.boxes, ...parts], children: { 1: [...state.boxes, ...parts].map((n) => n.handle) } }),
    "element.find": ({ selector }) => {
      const nodes = parts.filter((n) => n.text === selector.text);
      return nodes.length ? { nodes } : { code: "noSuchElement" };
    },
    "element.click": () => void press(state, box),
    "input.pointer": ({ x }) => void (focusOnClick && state.boxes.forEach((b) => (b.focused = x === b.bounds.x + 5))),
  });
  return c;
}

test("customising: a greyed button is known by its element, and Add New... by the name box that comes, stays or takes the focus", async () => {
  const comes = manageDialog((s, box) => void (s.boxes.length === 1 && s.boxes.push(box(3, ""))));
  assert.equal(await customising.isGreyed(comes, "Save Changes"), true, "the dialog lists it as enabled");
  assert.equal(await customising.addNew(comes), true);
  assert.deepEqual(comes.asked.find(([m]) => m === "element.click"), ["element.click", { selector: { within: 1, text: "Add New..." } }]);
  assert.equal(comes.asked.find(([m]) => m === "input.pointer")[1].x, 65);
  // the box of a name that was refused is still there, with the focus
  assert.equal(await customising.addNew(comes), true);
  const pressed = comes.asked.filter(([m]) => m === "input.pointer").length;
  assert.equal(pressed, 1, "a box that has the focus is left alone");
  // the text of the groups is no name box, though it has the focus
  assert.equal(await customising.addNew(manageDialog(() => {}), { timeout: 200 }), false);
  assert.equal(await customising.addNew(manageDialog((s, box) => s.boxes.push(box(3, "")), { focusOnClick: false }), { timeout: 200 }), false);
});

test("customising: the longest time the IDE did not answer, one that timed out included, and an error that is no delay", async () => {
  let beats = 0;
  const stalls = fake();
  const real = stalls.request;
  stalls.request = async (...a) => {
    if (++beats === 2) {
      await new Promise((r) => setTimeout(r, 300));
      return { error: { code: "timeout", message: "" } };
    }
    return real(...a);
  };
  const longest = customising.heartbeat(stalls);
  await new Promise((r) => setTimeout(r, 500));
  const ms = await longest();
  assert.ok(ms >= 290 && ms < 2000, `${ms} ms`);
  const after = beats;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(beats, after, "it has ended");
  await assert.rejects(customising.heartbeat(fake({ "element.hitTest": { code: "unsupported", message: "no" } }))(), /element\.hitTest: unsupported/);
});

// ------------------------------------------------------------------ the controls of a dialog (controls.mjs)

// A dialog with a row of two texts and a toggle, which a click draws again with a handle of its own.
function controlsDialog() {
  const node = (handle, role, text, more = {}) => ({ handle, role, text, name: text, visible: true, enabled: true, states: [], properties: {}, ...more });
  let toggle = node(5, "button", "Toggle");
  const c = fake({
    "dialog.list": { dialogs: [{ handle: 1, kind: "dialog", title: "Shortcuts" }, { handle: 90, kind: "native", title: "" }] },
    "toolWindow.list": { windows: [{ id: "W", root: 1 }] },
    "element.tree": () => ({
      nodes: [node(1, "dialog", ""), node(2, "listItem", "", { name: "Copy", properties: { tooltip: "Copies" } }), node(3, "label", "Ctrl+C"), node(4, "label", "hidden", { visible: false }), toggle, node(6, "textBox", "", { name: "Search", properties: { value: "x" } })],
      children: { 1: [2, toggle.handle, 6], 2: [3, 4] },
    }),
    "element.click": ({ handle }) => {
      if (handle === 6) return {};
      if (handle !== toggle.handle) return { code: "stale", message: "gone" };
      toggle = node(toggle.handle + 10, "button", "Toggle", { states: toggle.states.length ? [] : ["pressed"] });
      return {};
    },
  });
  return c;
}

test("controls: what a dialog holds, in order, each with its label, tooltip, value, and what holds it", async () => {
  const box = await openDialog(controlsDialog());
  const all = await box.controls();
  assert.deepEqual(all.map((k) => [k.role, k.label, k.tooltip, k.value]), [["listItem", "Copy", "Copies", null], ["label", "Ctrl+C", "", null], ["label", "hidden", "", null], ["button", "Toggle", "", null], ["textBox", "Search", "", "x"]]);
  const [row, key] = all;
  assert.equal(key.parent, row);
  assert.equal(row.parent, null);
  assert.deepEqual(row.all().map((k) => k.label), ["Ctrl+C", "hidden"]);
  assert.equal((await openToolWindow(controlsDialog(), "W")).root, 1);
  await assert.rejects(openDialog(controlsDialog(), "Other"), /no dialog Other is up/);
  await assert.rejects(openToolWindow(controlsDialog(), "X"), /no tool window X/);
});

test("controls: one is found by what it is, and after a click the controls are asked for again", async () => {
  const c = controlsDialog();
  const box = await openDialog(c, "Shortcuts");
  const old = await box.control({ role: "button", label: "Toggle" });
  await old.click();
  assert.deepEqual(c.asked.slice(-2).map(([m]) => m), ["element.click", "wait.idle"], "it waits until the IDE is still");
  const now = await box.control({ label: /^Tog/ });
  assert.deepEqual([now.states, now.handle !== old.handle], [["pressed"], true]);
  await assert.rejects(old.click(), (e) => e.code === "stale");
  await (await box.control({ role: "textBox" })).type("ab");
  assert.deepEqual(c.asked.slice(-4).map(([m]) => m), ["wait.idle", "input.key", "input.text", "wait.idle"]);
  await assert.rejects(box.control({ label: "hidden" }), /^Error: 0 controls fit \{"label":"hidden"\}/);
  await assert.rejects(box.control({ label: /./ }), /^Error: 4 controls fit/);
});

test("the size of the page that a lane test gives is the size of the IDE's window, asked for when it differs", async () => {
  const sent = [];
  const c = connection({ size: { w: 1600, h: 1000 }, caps: new Set(["window.setClientSize"]), c: { request: async (method, params) => (sent.push([method, params.w, params.h]), { result: {} }) } });
  for (const [width, height] of [[1600, 1000], [1600, 480], [1600, 480], [1600, 1000]]) await c.send("Emulation.setDeviceMetricsOverride", { width, height });
  assert.deepEqual(sent, [["window.setClientSize", 1600, 480], ["window.setClientSize", 1600, 1000]]);
  await assert.rejects(c.send("Emulation.setScrollbarsHidden", {}), /not ported to the protocol/);
});
