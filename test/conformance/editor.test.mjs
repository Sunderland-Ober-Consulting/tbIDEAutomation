// The editor and the language service (SPEC.md section 5.8), over the fixture project opened on the
// command line: editor.open, get and tabs; the text and its versions through replace, undoTo and
// editor.changed; the cursor and the selection; find, positionRect and decorations; the params'
// errors; the focus, which what is typed next needs; the language requests' shapes; signature help,
// folded and expanded; and closing a tab. An IDE that does not list what a case
// needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks, setUpFailed, skipsBefore, skipsFor } from "./lib/ide.mjs";
import { stageProject, loadedProject, mainPath, lf } from "./lib/project.mjs";

let stage = null;
let run = null;
let failed = null;
let main = null;

before(async () => {
  stage = stageProject();
  try {
    run = await readyIde({}, { project: stage.open });
    if (!lacks(run.hello, "project.get", "project.files", "editor.open").length) {
      await loadedProject(run.c);
      main = await mainPath(run.c);
      const r = await run.c.request("editor.open", { file: main }, { timeout: 30000 });
      assert.ok(r.result, `editor.open: ${JSON.stringify(r)}`);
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
  return skipsFor(t, run?.hello, failed, "project.get", "project.files", "editor.open", ...names);
}

// Line n of the fixture's Main.twin, from 1.
const line = (n) => lf(stage.main).split("\n")[n - 1];

test("editor.open opens a file at a place, and editor.get and editor.tabs agree", async (t) => {
  if (skipUnless(t, "editor.get", "editor.tabs")) return;
  const { c } = run;
  const r = await c.request("editor.open", { file: main, line: 2, column: 5 }, { timeout: 30000 });
  assert.equal(r.result?.file, main, JSON.stringify(r));
  assert.equal(r.result.line, 2);
  assert.equal(r.result.column, 5);
  assert.equal(r.result.lineText, line(2));
  const g = (await c.request("editor.get", {})).result;
  assert.equal(g.file, main);
  assert.equal(g.line, 2);
  assert.equal(g.kind, "code");
  assert.ok(Number.isInteger(g.version) && g.lineCount >= 5, JSON.stringify(g));
  const tabs = (await c.request("editor.tabs", {})).result;
  const tab = tabs.tabs.find((x) => x.file === main);
  assert.ok(tab?.selected, JSON.stringify(tabs));
  assert.ok(Number.isInteger(tab.handle), JSON.stringify(tab));
});

test("editor.text gives the text and its version, and an unknown file is noSuchElement", async (t) => {
  if (skipUnless(t, "editor.text")) return;
  const { c } = run;
  const r = await c.request("editor.text", { file: main });
  assert.equal(lf(r.result?.text ?? ""), lf(stage.main), JSON.stringify(r));
  assert.ok(Number.isInteger(r.result.version));
  const none = await c.request("editor.text", { file: `${main}.nope` });
  assert.equal(none.error?.code, "noSuchElement", JSON.stringify(none));
});

test("editor.replace answers a new version, editor.changed tells of it, and editor.undoTo goes back", async (t) => {
  if (skipUnless(t, "editor.text", "editor.replace", "editor.undoTo", "editor.changed")) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["editor.changed"] })).result, {});
  const before = (await c.request("editor.text", { file: main })).result;
  const r = await c.request(
    "editor.replace",
    { range: { start: { file: main, line: 1, column: 1 }, end: { file: main, line: 1, column: 7 } }, text: "Private Module" },
    { timeout: 30000 },
  );
  assert.ok(Number.isInteger(r.result?.version), JSON.stringify(r));
  assert.notEqual(r.result.version, before.version);
  const changed = await c.take((m) => m.event === "editor.changed" && m.params?.version === r.result.version, {
    what: "editor.changed of the edit",
  });
  assert.equal(changed.params.file, main);
  const edited = (await c.request("editor.text", { file: main })).result;
  assert.equal(edited.version, r.result.version);
  assert.equal(lf(edited.text).split("\n")[0], "Private Module Main");
  const u = await c.request("editor.undoTo", { version: before.version }, { timeout: 30000 });
  assert.equal(u.result?.version, before.version, JSON.stringify(u));
  assert.equal(lf((await c.request("editor.text", { file: main })).result.text), lf(before.text));
});

test("editor.setSelection selects the text, and editor.setCursor moves the cursor and drops it", async (t) => {
  if (skipUnless(t, "editor.setSelection", "editor.setCursor")) return;
  const { c } = run;
  let r = await c.request("editor.setSelection", { range: { start: { line: 1, column: 1 }, end: { line: 1, column: 7 } } });
  assert.equal(r.result?.selectedText, "Module", JSON.stringify(r));
  assert.equal(r.result.selection.start.line, 1);
  r = await c.request("editor.setCursor", { line: 3, column: 9 });
  assert.equal(r.result?.line, 3, JSON.stringify(r));
  assert.equal(r.result.column, 9);
  assert.equal(r.result.selection, null);
  assert.equal(r.result.lineText, line(3));
});

test("editor.get gives a range for each cursor, the main one's first, and an empty one for a cursor that selects nothing", async (t) => {
  if (skipUnless(t, "editor.get", "editor.setSelection", "editor.setCursor") || skipsBefore(t, run.hello, 11, "selections")) return;
  const { c } = run;
  const get = async () => (await c.request("editor.get", {})).result;
  await c.request("editor.setCursor", { line: 3, column: 9 }, { timeout: 30000 });
  const at = { file: main, line: 3, column: 9 };
  assert.deepEqual((await get()).selections, [{ start: at, end: at }]);
  const column = line(2).indexOf("Sub") + 1;
  const range = { start: { file: main, line: 2, column }, end: { file: main, line: 2, column: column + 3 } };
  const s = (await c.request("editor.setSelection", { range }, { timeout: 30000 })).result;
  assert.deepEqual([s.selection, s.selections], [range, [range]]);

  // the twinBASIC IDE's id; the command answers once it is dispatched
  const known = run.hello.params.capabilities.includes("command.get") && (await c.request("command.get", { id: "tbEditor_SelectAllMatches" })).result;
  if (!known) return t.diagnostic("no tbEditor_SelectAllMatches: one cursor alone was checked");
  const r = await c.request("command.execute", { id: "tbEditor_SelectAllMatches" }, { timeout: 30000 });
  assert.ok(r.result, JSON.stringify(r));
  const text = lf((await c.request("editor.text", { file: main })).result.text).split("\n");
  const count = text.join("\n").split("Sub").length - 1;
  let many = await get();
  for (const end = Date.now() + 10000; many.selections.length < count && Date.now() < end; many = await get()) await new Promise((next) => setTimeout(next, 100));
  assert.equal(many.selections.length, count, JSON.stringify(many));
  assert.deepEqual(many.selections[0], many.selection);
  for (const { start, end } of many.selections) {
    assert.equal(start.line, end.line);
    assert.equal(text[start.line - 1].slice(start.column - 1, end.column - 1), "Sub");
  }
  assert.equal(new Set(many.selections.map((x) => JSON.stringify(x))).size, count);
  const one = (await c.request("editor.setCursor", { line: 1, column: 1 }, { timeout: 30000 })).result;
  assert.equal(one.selections.length, 1, JSON.stringify(one));
});

test("editor.open, setCursor and setSelection give the editor the focus: what is typed next goes in", async (t) => {
  if (skipUnless(t, "editor.setCursor", "editor.setSelection", "editor.text", "editor.undoTo", "input.text")) return;
  if (skipsBefore(t, run.hello, 5, "the focus after them")) return;
  const { c } = run;
  const { version } = (await c.request("editor.text", { file: main })).result;
  const start = { line: 4, column: 1 };
  for (const [method, params, want] of [
    ["editor.open", { file: main, ...start }, `7${line(4)}`],
    ["editor.setCursor", start, `7${line(4)}`],
    ["editor.setSelection", { range: { start, end: { line: 4, column: 5 } } }, `7${line(4).slice(4)}`],
  ]) {
    const r = await c.request(method, params, { timeout: 30000 });
    assert.equal(r.result?.focused, true, `${method}: ${JSON.stringify(r)}`);
    assert.deepEqual((await c.request("input.text", { text: "7" }, { timeout: 30000 })).result, {});
    const { text } = (await c.request("editor.text", { file: main })).result;
    assert.equal(lf(text).split("\n")[3], want, method);
    const u = await c.request("editor.undoTo", { version }, { timeout: 30000 });
    assert.equal(u.result?.version, version, JSON.stringify(u));
  }
});

test("editor.find, editor.positionRect and editor.decorations read the active editor", async (t) => {
  if (skipUnless(t, "editor.find", "editor.positionRect", "editor.decorations")) return;
  const { c } = run;
  const f = (await c.request("editor.find", { text: "Hello" })).result;
  assert.ok(f.places.length >= 2, JSON.stringify(f));
  assert.ok(f.places.every((p) => p.file === main), JSON.stringify(f));
  assert.deepEqual((await c.request("editor.find", { text: "Hello", nth: 1 })).result.places, [f.places[1]]);
  const pr = (await c.request("editor.positionRect", { line: 1, column: 1 })).result;
  assert.ok(pr.rect.w > 0 && pr.rect.h > 0 && pr.visible === true, JSON.stringify(pr));
  const d = (await c.request("editor.decorations", { firstLine: 1, lastLine: 2 })).result;
  assert.deepEqual(
    d.lines.map((l) => l.line),
    [1, 2],
  );
  for (const k of ["breakpoint", "excluded", "folded", "bookmark"]) assert.equal(typeof d.lines[0][k], "boolean", k);
  assert.ok(Array.isArray(d.lines[0].classes));
});

test("bad params are invalidParams, and an unknown tab is noSuchElement", async (t) => {
  if (skipUnless(t, "editor.setCursor", "editor.replace", "editor.closeTab", "editor.tabs")) return;
  const { c } = run;
  let r = await c.request("editor.setCursor", { line: 0, column: 1 });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.equal(r.error.data?.member, "line");
  r = await c.request("editor.replace", {
    range: { start: { file: "/a", line: 1, column: 1 }, end: { file: "/b", line: 1, column: 1 } },
    text: "",
  });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  const handles = (await c.request("editor.tabs", {})).result.tabs.map((x) => x.handle);
  const unknown = Math.max(0, ...handles) + 1000;
  r = await c.request("editor.closeTab", { handle: unknown });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
  assert.deepEqual(r.error.data, { handle: unknown });
});

test("the language requests answer in their shapes", async (t) => {
  if (skipUnless(t, "language.hover", "language.completion", "language.definition", "language.signatureHelp", "language.pending")) return;
  const { c } = run;
  const at = { file: main, line: 3, column: 9 };
  const h = await c.request("language.hover", at, { timeout: 30000 });
  assert.ok(h.result && (h.result.markdown === null || typeof h.result.markdown === "string"), JSON.stringify(h));
  const co = await c.request("language.completion", at, { timeout: 30000 });
  assert.ok(Array.isArray(co.result?.items) && typeof co.result.incomplete === "boolean", JSON.stringify(co));
  const de = await c.request("language.definition", at, { timeout: 30000 });
  assert.ok(Array.isArray(de.result?.places), JSON.stringify(de));
  const s = await c.request("language.signatureHelp", at, { timeout: 30000 });
  assert.ok(Array.isArray(s.result?.signatures) && Number.isInteger(s.result.active), JSON.stringify(s));
  const p = await c.request("language.pending", {});
  assert.ok(Number.isInteger(p.result?.count) && p.result.count >= 0, JSON.stringify(p));
});

test("a completion says where its name is declared, and a signature has its documentation", async (t) => {
  if (skipUnless(t, "language.completion", "language.signatureHelp")) return;
  if (skipsBefore(t, run.hello, 10, "declaredAt and documentation")) return;
  const { c } = run;
  const at = { file: main, line: 3, column: 9 };
  const co = await c.request("language.completion", { ...at, lazy: true }, { timeout: 30000 });
  for (const { declaredAt: p, label } of co.result.items) {
    assert.ok(p === null || (typeof p.file === "string" && p.line >= 1 && p.column >= 1), `${label}: ${JSON.stringify(p)}`);
  }
  const { signatures, documentation } = (await c.request("language.signatureHelp", at, { timeout: 30000 })).result;
  assert.equal(documentation.length, signatures.length);
  assert.ok(documentation.every((d) => d === null || typeof d === "string"), JSON.stringify(documentation));
});

// The IDE's own command folds and expands it, where the IDE has that command.
const TOGGLE = "tbHelp_ToggleExpandSignatureHelp";

test("signature help says whether it is expanded", async (t) => {
  if (skipUnless(t, "editor.widgets", "editor.text", "editor.setText", "editor.undoTo", "editor.setCursor", "input.key", "language.completion", "language.signatureHelp")) return;
  if (skipsBefore(t, run.hello, 12, "expanded")) return;
  const { c } = run;
  const ask = async (method, params = {}) => {
    const r = await c.request(method, params, { timeout: 30000 });
    assert.ok(r.result, `${method}: ${JSON.stringify(r)}`);
    return r.result;
  };
  const press = (key, code, modifiers = {}) => ask("input.key", { action: "press", key, code, modifiers });
  const shown = async (fits) => {
    for (const end = Date.now() + 5000; ; await new Promise((r) => setTimeout(r, 100))) {
      const s = (await ask("editor.widgets")).signatureHelp;
      if ((s && fits(s)) || Date.now() >= end) return s;
    }
  };
  const { version } = await ask("editor.text", { file: main });
  // a procedure of the case's own, since the fixture references no package
  const call = '        Greet("x")';
  const greet = "    Public Sub Greet(ByVal who As String)\n    End Sub\n";
  try {
    await ask("editor.setText", { text: lf(stage.main).replace(line(3), call).replace("End Module", `${greet}End Module`) });
    const at = { line: 3, column: call.indexOf("(") + 2 };
    // an IDE with no language service behind the requests, as the stand-in, names nothing at all; any other has to know Greet
    const { items } = await ask("language.completion", { file: main, line: 3, column: 9 });
    if (!items.length) return t.skip("the IDE offers no completions, so it has no signatures to show");
    const { signatures } = await ask("language.signatureHelp", { file: main, ...at });
    assert.equal(signatures.length, 1, `the signatures of a call of Greet: ${JSON.stringify(signatures)}`);
    await ask("editor.setCursor", at);
    await press(" ", "Space", { ctrl: true });
    const first = await shown(() => true);
    assert.equal(typeof first?.expanded, "boolean", `signature help: ${JSON.stringify(first)}`);
    if (lacks(run.hello, "command.get", "command.execute").length || !(await c.request("command.get", { id: TOGGLE })).result) return;
    for (const expanded of [!first.expanded, first.expanded]) {
      await ask("command.execute", { id: TOGGLE });
      assert.equal((await shown((s) => s.expanded === expanded))?.expanded, expanded, "the command did not fold or expand it");
    }
  } finally {
    await press("Escape", "Escape");
    await ask("editor.undoTo", { version });
  }
});

test("an editor command that the editor does not have is unknownCommand", async (t) => {
  if (skipUnless(t, "editor.command") || skipsBefore(t, run.hello, 10, "the code of an unknown editor command")) return;
  const r = await run.c.request("editor.command", { id: "tbia.noSuchCommand" }, { timeout: 30000 });
  assert.equal(r.error?.code, "unknownCommand", JSON.stringify(r));
  assert.deepEqual(r.error.data, { id: "tbia.noSuchCommand" });
});

test("editor.closeTab closes the tab and lists its file among the recently closed", async (t) => {
  if (skipUnless(t, "editor.closeTab", "editor.tabs")) return;
  const { c } = run;
  const tab = (await c.request("editor.tabs", {})).result.tabs.find((x) => x.file === main);
  const r = await c.request("editor.closeTab", { handle: tab.handle }, { timeout: 30000 });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  const after = (await c.request("editor.tabs", {})).result;
  assert.ok(!after.tabs.some((x) => x.file === main), JSON.stringify(after));
  assert.equal(after.recentlyClosed[0], main);
});
