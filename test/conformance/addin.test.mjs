// compiler.get's add-in folders (SPEC.md section 5.9, and section 11's add-ins item): an IDE
// started with --addins <dir> names that folder in addinsRoots, as a full path without a trailing
// separator, and addinsRoot is its subfolder of the compiler's arch. The stand-in names it too,
// though it loads no add-in. Each add-in listed names the folder it was loaded from (root) and its
// file, where the IDE can tell; the suite's add-in is the only one in the folder.
//
// An add-in's keyboard shortcut (SPEC.md sections 1, 5.3 and 5.9, and section 11's input item): an
// IDE started with --addins <dir> loads the suite's add-in (addin/ConformanceAddin, which the
// conformance job builds into <dir>\win32 and <dir>\win64; run.mjs --addins gives the folder as
// TBIA_ADDINS), and once the fixture project has loaded, a key pair pressed with input.key fires the
// shortcut the add-in registered: Shift+F1 prints "[ConformanceAddin] fired {shift}f1" to the
// Debug Console.
//
// An add-in's toolbar button (SPEC.md section 4, and section 11's input item): the element
// addin/<add-in>/<id>, by the add-in's name in compiler.get and the id it gave the button (or addin//<id>), is a
// button, and element.click on it prints "[ConformanceAddin] clicked ConformanceAddinButton". An IDE
// that serves no elements is still held to loading the add-in, which prints its first line once
// it has added the button.
//
// An add-in's CodeLens entry (SPEC.md section 4, and section 11's input item): the add-in gives each code file
// one entry, "Conformance lens", a link inside the editor, and element.click on it runs the add-in's command,
// which prints "[ConformanceAddin] executed" and the entry's arguments.
//
// The controls that an add-in makes (SPEC.md section 4): the add-in's second toolbar button, ConformanceAddinControls, opens a
// tool window with the suite's made-up controls (lib/controls.mjs), written as HTML with its role and aria-* attributes.
//
// The cases skip without TBIA_ADDINS, and when the IDE lists no add-in in
// compiler.get once its compiler is idle (the stand-in loads none: an add-in needs the IDE's host).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { checkMadeUp } from "./lib/controls.mjs";
import { readyIde, stopIde, lacks, setUpFailed, skipsBefore, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject, mainPath } from "./lib/project.mjs";

const ADDINS = process.env.TBIA_ADDINS;
const NAME = "ConformanceAddin";
const BUTTON = "ConformanceAddinButton";
const COMPILE_MS = 60000;

let stage = null;
let run = null;
let failed = null;

before(async () => {
  if (!ADDINS) return;
  stage = stageProject();
  try {
    run = await readyIde({}, { project: stage.open, addins: ADDINS });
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

// The add-in as compiler.get lists it, once the compiler is idle; null when it lists none.
async function listedAddin(c) {
  const idle = await c.request("wait.idle", { for: ["compiler"], timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
  assert.equal(idle.result?.idle, true, `wait.idle for the compiler: ${JSON.stringify(idle)}`);
  const g = await c.request("compiler.get", {});
  assert.ok(g.result, `compiler.get: ${JSON.stringify(g)}`);
  const all = g.result.addins ?? [];
  if (!all.length) return null;
  const mine = all.find((a) => a.name === NAME || /conformanceaddin/i.test(a.file ?? ""));
  assert.ok(mine, `compiler.get lists add-ins, but not ${NAME}: ${JSON.stringify(all)}`);
  return mine;
}

// The first console line after line id `since` that holds `text`, within `timeout`.
async function consoleLine(c, since, text, timeout) {
  const r = await c.request("console.wait", { since, pattern: text, timeout }, { timeout: timeout + 5000 });
  assert.ok(r.result, `console.wait: ${JSON.stringify(r)}`);
  assert.ok(r.result.line, `no console line holding ${JSON.stringify(text)} within ${timeout} ms`);
  return r.result.line;
}

test("compiler.get's addinsRoots names the --addins folder, and addinsRoot its subfolder of the arch", async (t) => {
  if (!ADDINS) {
    t.skip("no add-in was built for the suite: run.mjs --addins <dir>");
    return;
  }
  if (skipsFor(t, run?.hello, failed, "compiler.get")) return;
  if (run.hello.params.protocol.minor < 2) {
    t.skip(`the IDE speaks protocol 1.${run.hello.params.protocol.minor}; addinsRoots is 1.2's`);
    return;
  }
  const g = (await run.c.request("compiler.get", {})).result;
  assert.ok(g, "compiler.get answered no result");
  // Windows paths: the case of a letter is not part of a path.
  const want = path.resolve(ADDINS).replace(/[\\/]+$/, "").toLowerCase();
  assert.ok(Array.isArray(g.addinsRoots), `addinsRoots: ${JSON.stringify(g)}`);
  assert.deepEqual(g.addinsRoots.map((r) => r.toLowerCase()), [want], JSON.stringify(g.addinsRoots));
  assert.equal(g.addinsRoot.toLowerCase(), `${want}\\${g.arch}`, JSON.stringify(g));
});

test("an add-in in compiler.get names the --addins folder it came from, and its file lies there", { timeout: 300000 }, async (t) => {
  if (!ADDINS) {
    t.skip("no add-in was built for the suite: run.mjs --addins <dir>");
    return;
  }
  if (skipsFor(t, run?.hello, failed, "compiler.get")) return;
  if (run.hello.params.protocol.minor < 4) {
    t.skip(`the IDE speaks protocol 1.${run.hello.params.protocol.minor}; an add-in's root is 1.4's`);
    return;
  }
  const addin = await listedAddin(run.c);
  if (!addin) {
    t.skip("the IDE loaded no add-in from --addins");
    return;
  }
  const g = (await run.c.request("compiler.get", {})).result;
  // null and "" say that the IDE cannot tell
  assert.ok(addin.root === null || g.addinsRoots.includes(addin.root), `root is none of addinsRoots: ${JSON.stringify(g)}`);
  assert.equal(typeof addin.file, "string", JSON.stringify(addin));
  if (addin.file) {
    assert.ok(addin.root, `a file and no root: ${JSON.stringify(addin)}`);
    const under = `${addin.root}\\${g.arch}\\`.toLowerCase();
    assert.ok(addin.file.toLowerCase().startsWith(under), `the file is not under ${under}: ${JSON.stringify(addin)}`);
  }
});

test("a key pair fires the shortcut an add-in loaded from --addins registered", { timeout: 300000 }, async (t) => {
  if (!ADDINS) {
    t.skip("no add-in was built for the suite: run.mjs --addins <dir>");
    return;
  }
  if (skipsFor(t, run?.hello, failed, "project.get", "compiler.get", "console.lines", "console.wait", "input.key")) return;
  const { c } = run;
  const addin = await listedAddin(c);
  if (!addin) {
    t.skip("the IDE loaded no add-in from --addins");
    return;
  }
  assert.equal(addin.loaded, true, `the add-in did not load: ${JSON.stringify(addin)}`);
  await consoleLine(c, 0, `[${NAME}] registered`, COMPILE_MS);
  const last = (await c.request("console.lines", {})).result.last;
  const r = await c.request("input.key", { action: "press", key: "F1", code: "F1", modifiers: { shift: true } }, { timeout: 15000 });
  assert.deepEqual(r.result, {}, `input.key: ${JSON.stringify(r)}`);
  const line = await consoleLine(c, last, `[${NAME}] fired {shift}f1`, 15000);
  assert.ok(line.text.includes("fired {shift}f1"), JSON.stringify(line));
});

test("an add-in's toolbar button is addin/<add-in>/<id>, and a click on it reaches the add-in", { timeout: 300000 }, async (t) => {
  if (!ADDINS) {
    t.skip("no add-in was built for the suite: run.mjs --addins <dir>");
    return;
  }
  if (skipsFor(t, run?.hello, failed, "project.get", "compiler.get", "console.lines", "console.wait")) return;
  const { c } = run;
  const addin = await listedAddin(c);
  if (!addin) {
    t.skip("the IDE loaded no add-in from --addins");
    return;
  }
  assert.equal(addin.loaded, true, `the add-in did not load: ${JSON.stringify(addin)}`);
  await consoleLine(c, 0, `[${NAME}] registered`, COMPILE_MS);
  if (skipsFor(t, run.hello, failed, "element.wait", "element.click")) return;
  if (run.hello.params.protocol.minor < 5) {
    t.skip(`the IDE speaks protocol 1.${run.hello.params.protocol.minor}; an add-in's button id is 1.5's`);
    return;
  }
  const wait = (selector) => c.request("element.wait", { selector, state: "visible", timeout: 10000 }, { timeout: 15000 });
  let selector = { id: `addin/${addin.name}/${BUTTON}` };
  let w = await wait(selector);
  if (!w.result?.node && run.hello.params.protocol.minor >= 10) {
    // an IDE that cannot tell whose the button is leaves the name out
    selector = { id: `addin//${BUTTON}` };
    w = await wait(selector);
  }
  assert.ok(w.result?.node, `no ${selector.id}: ${JSON.stringify(w)}`);
  assert.equal(w.result.node.id, selector.id);
  assert.equal(w.result.node.role, "button", JSON.stringify(w.result.node));
  assert.equal(w.result.node.enabled, true, JSON.stringify(w.result.node));
  const last = (await c.request("console.lines", {})).result.last;
  const r = await c.request("element.click", { selector }, { timeout: 15000 });
  assert.ok(r.result, `element.click: ${JSON.stringify(r)}`);
  await consoleLine(c, last, `[${NAME}] clicked ${BUTTON}`, 15000);
});

test("an add-in's CodeLens entry is a link in the editor, and a click on it runs its command", { timeout: 300000 }, async (t) => {
  if (!ADDINS) {
    t.skip("no add-in was built for the suite: run.mjs --addins <dir>");
    return;
  }
  const needs = ["project.get", "project.files", "compiler.get", "console.lines", "console.wait", "editor.open", "element.wait", "element.click"];
  if (skipsFor(t, run?.hello, failed, ...needs)) return;
  if (skipsBefore(t, run.hello, 14, "a CodeLens entry's element")) return;
  const { c } = run;
  const addin = await listedAddin(c);
  if (!addin) {
    t.skip("the IDE loaded no add-in from --addins");
    return;
  }
  await consoleLine(c, 0, `[${NAME}] registered`, COMPILE_MS);
  const o = await c.request("editor.open", { file: await mainPath(c) }, { timeout: 30000 });
  assert.ok(o.result, `editor.open: ${JSON.stringify(o)}`);
  const selector = { role: "link", text: "Conformance lens" };
  const w = await c.request("element.wait", { selector, state: "visible", timeout: 15000 }, { timeout: 20000 });
  assert.ok(w.result?.node, `no CodeLens entry: ${JSON.stringify(w)}`);
  const last = (await c.request("console.lines", {})).result.last;
  const r = await c.request("element.click", { selector }, { timeout: 15000 });
  assert.ok(r.result, `element.click: ${JSON.stringify(r)}`);
  await consoleLine(c, last, `[${NAME}] executed <["lens",7]>`, 15000);
});

test("the controls an add-in puts in its tool window are listed, with their rows, states and tooltips", { timeout: 300000 }, async (t) => {
  if (!ADDINS) {
    t.skip("no add-in was built for the suite: run.mjs --addins <dir>");
    return;
  }
  const needs = ["compiler.get", "console.lines", "console.wait", "toolWindow.list", "element.wait", "element.find", "element.tree", "element.click", "element.describe"];
  if (skipsFor(t, run?.hello, failed, ...needs)) return;
  if (skipsBefore(t, run.hello, 16, "the rule on an add-in's controls")) return;
  const { c } = run;
  const addin = await listedAddin(c);
  if (!addin) {
    t.skip("the IDE loaded no add-in from --addins");
    return;
  }
  await consoleLine(c, 0, `[${NAME}] registered`, COMPILE_MS);
  let button = null;
  for (const id of [`addin/${addin.name}/ConformanceAddinControls`, "addin//ConformanceAddinControls"]) {
    button ??= (await c.request("element.wait", { selector: { id }, state: "visible", timeout: 5000 }, { timeout: 10000 })).result?.node ?? null;
  }
  assert.ok(button, "the add-in's button ConformanceAddinControls is not there");
  const last = (await c.request("console.lines", {})).result.last;
  const r = await c.request("element.click", { handle: button.handle }, { timeout: 15000 });
  assert.ok(r.result, `element.click: ${JSON.stringify(r)}`);
  await consoleLine(c, last, `[${NAME}] shown ConformanceControls`, 15000);
  const w = (await c.request("toolWindow.list", {})).result.windows.find((x) => x.id === "ConformanceControls");
  assert.ok(w, "toolWindow.list has no ConformanceControls");
  assert.ok(await checkMadeUp(c, w.root), "the tool window's row is no element");
});
