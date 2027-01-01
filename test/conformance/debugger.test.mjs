// The debugger (SPEC.md section 5.12), over the fixture project BuildDemo, opened on the command line, its
// Main.twin given two Subs through editor.setText: Count, with a Long and an array, and Fails, which
// raises an error. debugger.get's shape at rest; breakpoints answered once the margin shows them;
// watches added and cleared; the requests that need a pause refused without one; and a run of Count
// that stops at a breakpoint, its stack, variables (an array expanded), an edit of a local, its
// hover, watch, evaluation and memory, then continues to its end; and a run of Fails that stops on
// its error, whose panel's Stop ends the run; and console.execute of Fails, answered at the error's
// pause with the line printed before it. An IDE that does not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject, mainPath, BUILD_PROJECT } from "./lib/project.mjs";

const COMPILE_MS = 60000;
const RUN_MS = 60000;

// Main.twin as the cases give it. Line numbers from 1: Count's Dim n is line 7, Debug.Print n is
// line 10, Fails' Err.Raise is line 15.
const TEXT = [
  "Module Main",
  "    Public Sub Hello()",
  '        Debug.Print "Hello"',
  "    End Sub",
  "",
  "    Public Sub Count()",
  "        Dim n As Long = 41",
  "        Dim a(2) As Long",
  '        Debug.Print "counting"',
  "        Debug.Print n",
  "    End Sub",
  "",
  "    Public Sub Fails()",
  '        Debug.Print "failing"',
  "        Err.Raise 5",
  "    End Sub",
  "End Module",
  "",
].join("\r\n");
const COUNT_LINE = 6;
const PRINT_N_LINE = 10;

let stage = null;
let run = null;
let failed = null;
let main = null;

const BASE = ["project.get", "project.files", "editor.open", "editor.setText", "debugger.get"];

before(async () => {
  stage = stageProject(BUILD_PROJECT);
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, ...BASE).length) {
      const { c } = run;
      await loadedProject(c);
      main = await mainPath(c);
      let r = await c.request("editor.open", { file: main }, { timeout: 30000 });
      assert.ok(r.result, `editor.open: ${JSON.stringify(r)}`);
      r = await c.request("editor.setText", { text: TEXT }, { timeout: COMPILE_MS });
      assert.ok(r.result, `editor.setText: ${JSON.stringify(r)}`);
      if (!lacks(run.hello, "compiler.get").length) {
        r = await c.request("wait.idle", { for: ["compiler"], timeout: COMPILE_MS }, { timeout: COMPILE_MS + 5000 });
        assert.equal(r.result?.idle, true, JSON.stringify(r));
      }
      assert.deepEqual((await c.request("subscribe", { events: ["debugger.*", "run.*", "console.line"] })).result, {});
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
  return skipsFor(t, run?.hello, failed, ...BASE, ...names);
}

const get = async (c) => (await c.request("debugger.get", {})).result;

// debugger.get once `fits` holds of it; fails after `timeout`.
async function debuggerWhen(c, fits, what, timeout = RUN_MS) {
  const r = await c.request("wait.idle", { for: ["debugger"], timeout }, { timeout: timeout + 5000 });
  assert.ok(r.result, JSON.stringify(r));
  const deadline = Date.now() + timeout;
  for (;;) {
    const g = await get(c);
    if (fits(g)) return g;
    if (Date.now() >= deadline) assert.fail(`${what} did not come within ${timeout} ms: ${JSON.stringify(g)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// Starts the Sub whose header is on line `line`, as F6 with the cursor in it does; F5 runs the project's start-up object.
async function startAt(c, line) {
  let r = await c.request("editor.open", { file: main, line: line + 1, column: 9 }, { timeout: 30000 });
  assert.ok(r.result, `editor.open: ${JSON.stringify(r)}`);
  r = await c.request("command.execute", { id: "tbDebug_RunOrPreview" });
  assert.deepEqual(r.result, { dispatched: true }, JSON.stringify(r));
}

const rowNamed = (rows, name) => rows.find((r) => r.name === name);

test("debugger.get at rest: not running, no place, no panel, an empty stack and a version", async (t) => {
  if (skipUnless(t)) return;
  const g = await get(run.c);
  assert.equal(g.running, false, JSON.stringify(g));
  assert.equal(g.paused, false);
  assert.equal(g.place, null);
  assert.equal(g.reason, null);
  assert.equal(g.errorPanel, null);
  assert.deepEqual(g.callStack, []);
  assert.equal(typeof g.stackReady, "boolean");
  assert.ok(Number.isInteger(g.version), JSON.stringify(g));
});

test("a breakpoint set and cleared is answered once the margin shows it", async (t) => {
  if (skipUnless(t, "debugger.setBreakpoint", "debugger.clearBreakpoint", "debugger.clearBreakpoints", "debugger.breakpoints")) return;
  const { c } = run;
  let r = await c.request("debugger.setBreakpoint", { file: main, line: PRINT_N_LINE });
  assert.ok(r.result?.breakpoints, JSON.stringify(r));
  assert.ok(r.result.breakpoints.some((b) => b.file === main && b.line === PRINT_N_LINE && b.column === 1), JSON.stringify(r));
  r = await c.request("debugger.breakpoints", {});
  assert.ok(r.result.breakpoints.some((b) => b.file === main && b.line === PRINT_N_LINE), JSON.stringify(r));
  r = await c.request("debugger.setBreakpoint", { file: main, line: 9 });
  assert.equal(r.result?.breakpoints.length, 2, JSON.stringify(r));
  r = await c.request("debugger.clearBreakpoint", { file: main, line: 9 });
  assert.ok(!r.result.breakpoints.some((b) => b.line === 9), JSON.stringify(r));
  r = await c.request("debugger.clearBreakpoints", {});
  assert.deepEqual(r.result, { breakpoints: [] }, JSON.stringify(r));
  r = await c.request("debugger.setBreakpoint", { file: main, line: 0 });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  r = await c.request("debugger.setBreakpoint", { file: main, line: 9999 });
  assert.equal(r.error?.code, "refused", JSON.stringify(r));
  r = await c.request("debugger.setBreakpoint", { file: main.replace(/[^/]+$/, "None.twin"), line: 1 });
  assert.equal(r.error?.code, "refused", JSON.stringify(r));
  assert.deepEqual((await c.request("debugger.breakpoints", {})).result, { breakpoints: [] });
});

test("a watch added shows in the Watches panel, and clearWatches empties it", async (t) => {
  if (skipUnless(t, "debugger.addWatch", "debugger.watches", "debugger.clearWatches")) return;
  const { c } = run;
  let r = await c.request("debugger.addWatch", { expression: "n" });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  r = await c.request("debugger.watches", {});
  const row = rowNamed(r.result.rows, "n");
  assert.ok(row, JSON.stringify(r));
  assert.deepEqual(row.path, ["n"]);
  for (const k of ["value", "type"]) assert.equal(typeof row[k], "string", JSON.stringify(row));
  for (const k of ["expanded", "hasChildren", "editable"]) assert.equal(typeof row[k], "boolean", JSON.stringify(row));
  r = await c.request("debugger.clearWatches", {});
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  assert.deepEqual((await c.request("debugger.watches", {})).result.rows, []);
});

test("setValue and hover need a pause, and errorPanel.press a panel", async (t) => {
  if (skipUnless(t, "debugger.setValue", "debugger.hover", "debugger.errorPanel.press")) return;
  const { c } = run;
  let r = await c.request("debugger.setValue", { panel: "variables", path: ["n"], value: "1" });
  assert.equal(r.error?.code, "refused", JSON.stringify(r));
  r = await c.request("debugger.hover", { file: main, line: PRINT_N_LINE, column: 21 });
  assert.equal(r.error?.code, "refused", JSON.stringify(r));
  r = await c.request("debugger.errorPanel.press", { button: "Stop" });
  assert.equal(r.error?.code, "refused", JSON.stringify(r));
});

// The memory pane's state (protocol 1.6), after memory.show of VarPtr(n) answered `shown`: the expression,
// every cell's state, and an expression the pane cannot show, which is no error and leaves the rows.
async function memoryState(c, shown) {
  assert.equal(shown.expression, "VarPtr(n)", JSON.stringify(shown));
  assert.equal(shown.valid, true);
  assert.match(shown.address, /^[1-9A-F][0-9A-F]*$/);
  for (const row of shown.rows) {
    assert.equal(row.cells.length, row.bytes.split(" ").length, JSON.stringify(row));
    assert.ok(row.cells.every((s) => ["read", "loading", "unreadable"].includes(s)), JSON.stringify(row));
  }
  assert.deepEqual(shown.rows[0].cells.slice(0, 4), Array(4).fill("read"));
  const r = await c.request("debugger.memory.show", { expression: "noSuchName" });
  assert.equal(r.result?.expression, "noSuchName", JSON.stringify(r));
  assert.equal(r.result.valid, false);
  assert.equal(r.result.address, shown.address);
  assert.deepEqual(r.result.rows.map((x) => x.address), shown.rows.map((x) => x.address));
  assert.deepEqual((await c.request("debugger.memory.get", {})).result, r.result);
}

test("a run stops at a breakpoint, its locals are read and edited, and it continues to its end", async (t) => {
  if (
    skipUnless(t, "command.execute", "debugger.setBreakpoint", "debugger.clearBreakpoints", "debugger.variables",
      "debugger.setValue", "debugger.hover", "debugger.addWatch", "debugger.watches", "debugger.clearWatches",
      "debugger.evaluate", "debugger.memory.show", "debugger.memory.get", "debugger.stopped", "run.ended", "console.line")
  )
    return;
  const { c } = run;
  let r = await c.request("debugger.setBreakpoint", { file: main, line: PRINT_N_LINE });
  assert.ok(r.result, JSON.stringify(r));
  await startAt(c, COUNT_LINE);
  const stopped = await c.event("debugger.stopped", { timeout: RUN_MS });
  assert.equal(stopped.params.place?.line, PRINT_N_LINE, JSON.stringify(stopped));
  assert.equal(stopped.params.place.file, main);
  const g = await debuggerWhen(c, (x) => x.paused && x.stackReady, "the pause");
  assert.equal(g.running, true, JSON.stringify(g));
  assert.equal(g.place.line, PRINT_N_LINE);
  assert.equal(typeof g.reason, "string");
  assert.ok(g.callStack.length >= 1, JSON.stringify(g));
  assert.equal(g.callStack[0].place?.line, PRINT_N_LINE, JSON.stringify(g.callStack));
  assert.ok(Number.isInteger(g.callStack[0].frame));

  // the variables, the array expanded
  r = await c.request("debugger.variables", { expand: [["a"]] });
  const n = rowNamed(r.result?.rows ?? [], "n");
  assert.equal(n?.value, "41", JSON.stringify(r));
  const a = rowNamed(r.result.rows, "a");
  assert.equal(a?.expanded, true, JSON.stringify(a));
  assert.equal(a.children?.length, 3, JSON.stringify(a));
  assert.deepEqual(a.children[0].path, ["a", a.children[0].name]);
  r = await c.request("debugger.variables", { expand: [["a", "nope"]] });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));

  // an edit, seen by the hover, a watch, an evaluation and the memory pane
  r = await c.request("debugger.setValue", { panel: "variables", path: ["n"], value: "42" });
  assert.equal(r.result?.row?.value, "42", JSON.stringify(r));
  r = await c.request("debugger.hover", { file: main, line: PRINT_N_LINE, column: 21 });
  assert.match(r.result?.text ?? "", /42/, JSON.stringify(r));
  assert.deepEqual((await c.request("debugger.addWatch", { expression: "n" })).result, {});
  r = await c.request("debugger.watches", {});
  assert.equal(rowNamed(r.result.rows, "n")?.value, "42", JSON.stringify(r));
  assert.deepEqual((await c.request("debugger.clearWatches", {})).result, {});
  r = await c.request("debugger.evaluate", { expression: "n", context: "repl" });
  assert.equal(r.result?.ok, true, JSON.stringify(r));
  assert.match(r.result.value ?? "", /42/);
  r = await c.request("debugger.memory.show", { expression: "VarPtr(n)" });
  assert.match(r.result?.rows?.[0]?.bytes ?? "", /^2A 00 00 00/i, JSON.stringify(r));
  if (run.hello.params.protocol.minor >= 6) await memoryState(c, r.result);

  // on to the end, which prints the value edited
  assert.deepEqual((await c.request("debugger.clearBreakpoints", {})).result, { breakpoints: [] });
  r = await c.request("command.execute", { id: "tbDebug_StartOrContinue" });
  assert.deepEqual(r.result, { dispatched: true }, JSON.stringify(r));
  await c.take((m) => m.event === "console.line" && m.params.line.text === "42", { timeout: RUN_MS, what: "the line 42" });
  await c.event("run.ended", { timeout: RUN_MS });
  const end = await debuggerWhen(c, (x) => !x.running, "the run's end");
  assert.equal(end.paused, false, JSON.stringify(end));
  assert.equal(end.place, null);
});

test("a run that raises an error stops with the error panel, and its Stop ends the run", async (t) => {
  if (skipUnless(t, "command.execute", "debugger.errorPanel.press", "debugger.errorPanel", "run.ended")) return;
  const { c } = run;
  await startAt(c, 13);
  const shown = await c.take((m) => m.event === "debugger.errorPanel" && m.params.shown === true, { timeout: RUN_MS, what: "the error panel" });
  assert.ok(shown);
  const g = await debuggerWhen(c, (x) => x.paused && x.errorPanel, "the error panel");
  assert.equal(g.place?.line, 15, JSON.stringify(g));
  assert.equal(typeof g.errorPanel.header, "string");
  assert.ok(g.errorPanel.buttons.includes("Stop"), JSON.stringify(g.errorPanel));
  assert.ok(Number.isInteger(g.errorPanel.frame));
  let r = await c.request("debugger.errorPanel.press", { button: "Nope" });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
  r = await c.request("debugger.errorPanel.press", { button: "Stop" });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  await c.take((m) => m.event === "debugger.errorPanel" && m.params.shown === false, { timeout: RUN_MS, what: "the panel's going" });
  await c.event("run.ended", { timeout: RUN_MS });
  const end = await debuggerWhen(c, (x) => !x.running, "the run's end");
  assert.equal(end.errorPanel, null, JSON.stringify(end));
});

test("console.execute of a Sub that raises an error answers at the pause, paused with reason error", async (t) => {
  if (skipUnless(t, "console.execute", "debugger.errorPanel.press")) return;
  if (run.hello.params.protocol.minor < 3) {
    t.skip(`the IDE speaks protocol 1.${run.hello.params.protocol.minor}; console.execute's paused is 1.3's`);
    return;
  }
  const { c } = run;
  const r = await c.request("console.execute", { text: "Fails" }, { timeout: RUN_MS });
  assert.ok(r.result, JSON.stringify(r));
  assert.equal(r.result.paused, true, JSON.stringify(r.result));
  assert.equal(r.result.reason, "error", JSON.stringify(r.result));
  assert.ok(r.result.lines.some((l) => l.kind === "print" && l.text === "failing"), JSON.stringify(r.result.lines));
  const g = await debuggerWhen(c, (x) => x.paused && x.errorPanel, "the error panel");
  assert.equal(g.place?.line, 15, JSON.stringify(g));
  const p = await c.request("debugger.errorPanel.press", { button: "Stop" });
  assert.deepEqual(p.result, {}, JSON.stringify(p));
  const end = await debuggerWhen(c, (x) => !x.running, "the run's end");
  assert.equal(end.paused, false, JSON.stringify(end));
});
