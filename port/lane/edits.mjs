// The lines of a lane test that hold JavaScript for the page, and what stands for each over the protocol.
// port/over-protocol.mjs makes these edits as it loads the test. They are what the test's own file needs
// once it is ported; a test with no such line runs as it is.
//
// RULES are made in every file under test/ide and test/addin, wherever they fit. EDITS are one test's own,
// made before the rules, and each has to fit exactly once. port/edits.test.mjs checks them against
// the documentation's sources with no IDE.
//
// An edit is [what is there, what replaces it]. What is there is a text, or { from, until }: from the one text
// up to the next of the other, which stays; or a RegExp, for every place it fits, at least one.
// port/lane/help-edits.mjs has those of help.test.mjs, port/lane/menus-edits.mjs those of menus.test.mjs, port/lane/customising-edits.mjs those of customising.test.mjs, port/lane/kit-edits.mjs those of the shared kits and of the tests that use them, and port/lane/page-edits.mjs
// those of the tests that read a few things from the page by themselves.
//
// In a test, `c.ask(method, params)` is a request's result, or a throw that names the error, and
// `c.command(id)` runs an IDE command once it is enabled (port/protocol-lane.mjs).

import { CUSTOMISING_EDITS } from "./customising-edits.mjs";
import { HELP_EDITS, HELP_LEFT } from "./help-edits.mjs";
import { KIT_EDITS, KIT_LEFT } from "./kit-edits.mjs";
import { MENUS_EDITS } from "./menus-edits.mjs";
import { PAGE_EDITS } from "./page-edits.mjs";

/** [what it is, pattern, replacement] */
export const RULES = [
  ["an IDE command", /\bc\.evaluate\(`executeIdeCommand\("(\w+)"\)(?:, null)?`\)/g, 'c.command("$1")'],
  ["a watch added", /\bc\.evaluate\(`addNewWatchExpression\(("[^"`]*")\)`\)/g, 'c.ask("debugger.addWatch", { expression: $1 })'],
  ["whether the project has changes", /\bc\.evaluate\("(!?)projectIsDirty"\)/g, 'c.ask("project.get").then((p) => $1p.dirty)'],
];

// A line entered in the DEBUG CONSOLE by a test that is about its answer, not about the typing.
const ENTER = [
  `    await c.evaluate("debugConsoleEntry.focus()");
    await typeText(c, text);
    await pressKey(c, "Enter");`,
  `    await c.ask("console.execute", { text });`,
];

export const EDITS = {
  ...KIT_EDITS,
  ...PAGE_EDITS,
  ...HELP_EDITS,
  ...MENUS_EDITS,
  ...CUSTOMISING_EDITS,

  "test/ide/restart-file-order.test.mjs": [
    [`await c.evaluate("buildConfigSelector.value")`, `(await c.request("project.get", {})).result.target`],
    ["await c.evaluate(`executeIdeCommand(\"tbProject_SaveAllChanges\")`)", `assert.deepEqual((await c.request("project.saveAll", {}, { timeout: 30000 })).result, {})`],
  ],

  "test/ide/assert.test.mjs": [
    [
      `const STATE_JS = \`(() => ({
  running: !!context.codeExecuting.value,
  panel: [...document.querySelectorAll(".errorWidgetButton")].map((b) => b.textContent.trim()),
}))()\`;
// Resolves once the page has drawn two more frames.
const TWO_FRAMES_JS = "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))";
`,
      `const readState = async (c) => {
  const { running, errorPanel } = await c.ask("debugger.get");
  return { running, panel: errorPanel?.buttons ?? [] };
};
`,
    ],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    // the click is debugger.errorPanel.press, which waits for the panel to stand still
    [
      `    assert.ok(await waitFor(c, () => c.evaluate("!awaitingDocumentDecorations")), "the file's decorations never came");
`,
      "",
    ],
    [
      `    await c.evaluate(TWO_FRAMES_JS, { awaitPromise: true });
`,
      "",
    ],
  ],

  "test/ide/debugger.test.mjs": [
    [
      `const STATE_JS = \`(() => ({
  paused: !!context.atBreakpoint.value,
  running: !!context.codeExecuting.value,
  line: activeDebuggingLine,
  panel: [...document.querySelectorAll(".errorWidgetButton")].map((b) => b.textContent.trim()),
}))()\`;`,
      `const readState = async (c) => {
  const { paused, running, place, errorPanel } = await c.ask("debugger.get");
  return { paused, running, line: place?.line, panel: errorPanel?.buttons ?? [] };
};`,
    ],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    // the panel's label DESCRIPTION: is the page's own drawing, which the protocol does not give
    [
      `const text = await c.evaluate(\`document.querySelector(".errorWidget").innerText\`);`,
      `const { header, text: description } = (await c.ask("debugger.get")).errorPanel;
    const text = \`\${header}\\n\${description}\\n\`;`,
    ],
    [
      String.raw`/^Run-time error 9 \(00000009\)\n\s*DESCRIPTION:\nSubscript out of range\n/`,
      String.raw`/^Run-time error 9 \(00000009\)\n\s*Subscript out of range\n/`,
    ],
  ],

  "test/ide/break-into.test.mjs": [
    [
      `const STATE_JS = \`(() => {
  const frames = liveStackTraceInfo[activeDebuggingThreadId];
  const enabled = (id) => !document.getElementById(id).classList.contains("disabledCommand");
  return {
    paused: !!context.atBreakpoint.value, running: !!context.codeExecuting.value, line: activeDebuggingLine,
    stack: Array.isArray(frames) ? frames.map((f) => f.name) : null,
    marked: editor.getModel().getAllDecorations()
      .filter((d) => (d.options.className || "").includes("activeDebugLineClass"))
      .map((d) => d.range.startLineNumber),
    stop: enabled("stopIcon"), pause: enabled("pauseIcon"),
  };
})()\`;`,
      `const readState = async (c) => {
  const { paused, running, place, stackReady, callStack } = await c.ask("debugger.get");
  const enabled = async (id) => (await c.ask("command.get", { id })).enabled;
  return {
    paused, running, line: place?.line,
    stack: stackReady ? callStack.map((f) => f.text) : null,
    marked: (await c.ask("editor.decorations")).lines
      .filter((l) => l.classes.some((k) => k.includes("activeDebugLineClass")))
      .map((l) => l.line),
    stop: await enabled("tbDebug_Stop"), pause: await enabled("tbDebug_BreakInto"),
  };
};`,
    ],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    ENTER,
    // The page keeps break mode after the crash; debugger.get says that the program has ended, so it has no line
    // to compare the mark with.
    ["    assert.equal(s.paused, true);\n    assert.equal(await file(), PACKAGE_FILE);", "    assert.equal(s.paused, false);\n    assert.deepEqual(s.stack ?? [], []);\n    assert.equal(await file(), PACKAGE_FILE);"],
    ["assert.deepEqual(s.marked, [s.line]);", "assert.equal(s.marked.length, 1);"],
  ],

  "test/ide/watches.test.mjs": [
    [
      `const STATE_JS = \`({ paused: !!context.atBreakpoint.value, running: !!context.codeExecuting.value,
  line: activeDebuggingLine })\`;`,
      `const readState = async (c) => {
  const { paused, running, place, version } = await c.ask("debugger.get");
  return { paused, running, line: place?.line, version };
};`,
    ],
    [
      `const WATCHES_JS = \`Object.fromEntries(Object.entries(watchPanel.tree.rootFolder.entries)
  .map(([name, e]) => [name, e.customRenderData ? [e.customRenderData.result, e.customRenderData.type] : null]))\`;`,
      `const readWatches = async (c) =>
  Object.fromEntries((await c.ask("debugger.watches")).rows.map((r) => [r.name, r.value || r.type ? [r.value, r.type] : null]));`,
    ],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    ["c.evaluate(WATCHES_JS)", "readWatches(c)"],
    // a new stop is known by the view's version, which grows with every change of it
    [`const was = await c.evaluate("activeDebuggingFrameId || 0");`, `const was = (await state()).version;`],
    [`(await c.evaluate("activeDebuggingFrameId || 0")) !== was`, `s.version !== was`],
    ENTER,
  ],

  "test/ide/breakpoints.test.mjs": [
    [
      `const GLYPHS_JS = \`editor.getModel().getAllDecorations()
  .filter((d) => (d.options.glyphMarginClassName || "").includes("breakpointActiveGlyph"))
  .map((d) => d.range.startLineNumber).sort((a, b) => a - b)\`;
const STATE_JS = \`({ paused: !!context.atBreakpoint.value, running: !!context.codeExecuting.value,
  line: activeDebuggingLine })\`;`,
      `const readGlyphs = async (c) => (await c.ask("editor.decorations")).lines.filter((l) => l.breakpoint).map((l) => l.line).sort((a, b) => a - b);
const readState = async (c) => {
  const { paused, running, place } = await c.ask("debugger.get");
  return { paused, running, line: place?.line };
};`,
    ],
    [
      `// window.__heldAnswer, which it sets when the answer arrives, is called.
const HOLD_ANSWER_JS = \`(() => {
  const real = lspSocket.request;
  window.__heldAnswer = null;
  lspSocket.request = function (method, params, done) {
    if (method !== "textDocument/didChangeV2" || params.contentChanges === null) return real.apply(this, arguments);
    lspSocket.request = real;
    return real.call(this, method, params, (answer) => {
      window.__heldAnswer = () => done(answer);
    });
  };
})()\`;`,
      `// test.releaseResponses. Answers with the wait for the answer's arrival, started before the edit.
const holdAnswer = async (c) => {
  await c.ask("test.holdResponse", { channel: "language", method: "textDocument/didChangeV2" });
  return { arrived: c.ask("wait.event", { event: "test.responseHeld" }) };
};`,
    ],
    ["c.evaluate(GLYPHS_JS)", "readGlyphs(c)"],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    [
      `    if (heldBack) await c.evaluate(HOLD_ANSWER_JS);
`,
      `    const held = heldBack ? await holdAnswer(c) : null;
    answerHeld = heldBack;
`,
    ],
    [`await waitFor(c, () => c.evaluate("!!window.__heldAnswer"))`, `(await held.arrived).event`],
    [
      `const deliverAnswer = () => c.evaluate("window.__heldAnswer()");`,
      `const deliverAnswer = async () => {
    assert.equal((await c.ask("test.releaseResponses")).released, 1);
    answerHeld = false;
    assert.ok(await waitForEditAnswer(c), "the IDE did not take the answer");
  };`,
    ],
    // A change of breakpoints alone is no edit to wait.idle's editor condition, and while an edit's answer is
    // held the editor is not idle. So F9's answer is known by the count of the requests that wait for one.
    // F9 sends its change from a timer: hence the pause before.
    [
      `  async function f9(line) {
    await setCursor(c, line, 9);
    await pressKey(c, "F9");
    assert.ok(await waitForEditAnswer(c), "the compiler never answered F9");
`,
      `  let answerHeld = false;
  async function f9(line) {
    await setCursor(c, line, 9);
    await pressKey(c, "F9");
    await sleep(500);
    const held = answerHeld ? 1 : 0;
    assert.ok(await waitFor(c, async () => (await c.ask("language.pending")).count === held), "the compiler never answered F9");
`,
    ],
  ],

  "test/ide/memory.test.mjs": [
    [
      `const STATE_JS = \`({ paused: !!context.atBreakpoint.value, running: !!context.codeExecuting.value })\`;`,
      `const readState = async (c) => {
  const { paused, running } = await c.ask("debugger.get");
  return { paused, running };
};`,
    ],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    // the IDE's settings are its profile's and its registry tree's, so there is no user's registry to guard
    [
      `    await c.evaluate(GUARD_JS);
`,
      "",
    ],
    [
      `const GUARD_JS = \`(() => {
  if (window.__guarded) return;
  window.__guarded = true;
  const blocked = new Set(["ChangeWindowSetting", "RemoveRecentsList"]);
  hostAppObject = new Proxy(hostAppObject, {
    get(target, key) {
      if (blocked.has(key)) return async () => undefined;
      return Reflect.get(target, key);
    },
  });
})()\`;
`,
      "",
    ],
    [
      `const PANE_JS = (rows) => \`(() => {
  const h = hexEditorPanel.outerDiv.querySelector(".hexedr");
  const box = h.querySelector(".addr-input");
  const trs = [...h.querySelectorAll("tbody tr")].slice(0, \${rows});
  const focused = document.activeElement && document.activeElement.closest ? document.activeElement.closest("td") : null;
  return {
    box: box.value,
    invalid: box.classList.contains("invalidExpression"),
    focusedAddr: focused && focused.dataset.addr ? BigInt(focused.dataset.addr).toString(16).toUpperCase() : null,
    rows: trs.map((tr) => ({
      addr: tr.querySelector("th.addr").textContent,
      cells: [...tr.querySelectorAll("td.cell")].map((td) => td.textContent),
      loading: tr.querySelectorAll("td.cell.loading").length,
      invalidMem: tr.querySelectorAll("td.cell.invalidMem").length,
    })),
  };
})()\`;`,
      `const readPane = async (c, rows) => {
  const m = await c.ask("debugger.memory.get");
  const count = (r, state) => r.cells.filter((s) => s === state).length;
  return {
    box: m.expression,
    invalid: !m.valid,
    focusedAddr: m.address,
    rows: m.rows.slice(0, rows).map((r) => ({
      addr: r.address, cells: r.bytes.split(" "), loading: count(r, "loading"), invalidMem: count(r, "unreadable"),
    })),
  };
};`,
    ],
    ["c.evaluate(PANE_JS(rows))", "readPane(c, rows)"],
    [
      `    await c.evaluate(
      \`(() => { const i = hexEditorPanel.outerDiv.querySelector(".addr-input"); i.focus(); i.select(); })()\`,
    );
    await typeText(c, text);
    await pressKey(c, "Enter");
`,
      `    await c.ask("debugger.memory.show", { expression: text });
`,
    ],
    [
      `    const view = await c.evaluate(
      \`(() => { const q = rootMenuView.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; })()\`,
    );
    await clickAt(c, view.x, view.y);
    await sleep(500);
    const item = await c.evaluate(\`(() => {
      const it = [...document.querySelectorAll("#contextMenu > *")].find((e) => e.innerText.replace(/\\\\s+/g, " ").trim().startsWith("MEMORY 1") && e.getBoundingClientRect().width);
      if (!it) return null;
      const q = it.getBoundingClientRect();
      return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
    })()\`);
    assert.ok(item, "the View menu has no item MEMORY 1");
    await clickAt(c, item.x, item.y);
    assert.ok(
      await waitFor(c, () => c.evaluate(\`!!hexEditorPanel.outerDiv.querySelector(".hexedr .addr-input")\`)),
      "the MEMORY 1 pane did not open",
    );`,
      `    const item = (await c.ask("menu.open", { path: ["View"] })).items.find((i) => i.text.trim().startsWith("MEMORY 1"));
    assert.ok(item, "the View menu has no item MEMORY 1");
    await c.ask("menu.invoke", { path: ["View", item.text] });
    assert.ok(
      await waitFor(c, async () => (await c.ask("layout.get")).panels.some((p) => p.shown && p.title.trim().startsWith("MEMORY 1"))),
      "the MEMORY 1 pane did not open",
    );`,
    ],
  ],
};

/** The lines for the page that stay in an edited test, since the protocol has nothing for them: the cases that reach one fail. */
export const LEFT = {
  ...KIT_LEFT,
  ...HELP_LEFT,
  "test/addin/panes.test.mjs": [
    // variables that the add-in's inline handlers set in the IDE's own page, and an element's onclick there
    '    assert.equal(await waitFor(c, (c) => c.evaluate("window.__p4error")), "object");',
    '    assert.equal(await waitFor(c, (c) => c.evaluate("window.__p4click")), "object");',
    "      await c.evaluate(`(() => { const e = toolWindowsById[${JSON.stringify(W)}].bodyElement",
  ],
  "test/addin/toolwindow-layouts.test.mjs": [
    // the place that the page keeps for a floating window, in floatingToolWindowsData
    "    await c.evaluate(`(() => {",
  ],
  "test/addin/widgets.test.mjs": [
    // nothing runs in the page through the protocol, so no hover provider is registered there
    'const register = (c) => c.evaluate("a hover provider registered in the page");',
  ],
  "test/ide/breakpoints.test.mjs": [
    // two commands in one task of the page, so that the timer between them cannot fire
    "    await c.evaluate(`(() => {",
  ],
};

/** A test's own connections to a window that an add-in opened by itself, outside the IDE: no lines for the IDE's page. */
export const OWN_WINDOW = { "test/addin/help.test.mjs": /\b(?:win|docs|conn)\.evaluate\(/g };

/** Whether `rel`, a path from the documentation's root, is a file the edits and the rules are for. */
export const isLaneFile = (rel) => /^test\/(?:ide|addin)\/[^/]+\.mjs$/.test(rel);

function fail(rel, from) {
  throw new Error(`${rel}: port/lane/edits.mjs no longer fits: ${from.from ?? from}`);
}

// The source with one edit made; null when it does not fit.
function edited(source, from, to) {
  if (from instanceof RegExp) return from.test(source) ? source.replace(from, () => to) : null;
  const start = from.from ?? from;
  if (source.split(start).length !== 2) return null;
  const at = source.indexOf(start);
  const end = from.until === undefined ? at + start.length : source.indexOf(from.until, at + start.length);
  return end < 0 ? null : source.slice(0, at) + to + source.slice(end);
}

/** The source of the file `rel` as it runs over the protocol. Throws when an edit does not fit exactly once. */
export function ported(rel, text) {
  // a checkout can have CR LF line ends, and an edit can be of several lines
  let source = text.replaceAll("\r\n", "\n");
  for (const [from, to] of EDITS[rel] ?? []) {
    source = edited(source, from, to) ?? fail(rel, from);
  }
  for (const [, pattern, to] of RULES) source = source.replace(pattern, to);
  return source;
}
