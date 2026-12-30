// The lines of a lane test that hold JavaScript for the page, and what stands for each over the protocol.
// port/over-protocol.mjs makes these edits as it loads the test. They are what the test's own file needs
// once it is ported; a test with no such line runs as it is.
//
// RULES are made in every file under test/ide and test/addin, wherever they fit. EDITS are one test's own,
// made before the rules, and each has to fit exactly once. port/edits.test.mjs checks them against
// the documentation's sources with no IDE.
//
// In a test, `c.ask(method, params)` is a request's result, or a throw that names the error, and
// `c.command(id)` runs an IDE command once it is enabled (port/protocol-lane.mjs).

/** [what it is, pattern, replacement] */
export const RULES = [
  ["an IDE command", /\bc\.evaluate\(`executeIdeCommand\("(\w+)"\)(?:, null)?`\)/g, 'c.command("$1")'],
  ["a watch added", /\bc\.evaluate\(`addNewWatchExpression\(("[^"`]*")\)`\)/g, 'c.ask("debugger.addWatch", { expression: $1 })'],
];

// A line entered in the DEBUG CONSOLE by a test that is about its answer, not about the typing.
const ENTER = [
  `    await c.evaluate("debugConsoleEntry.focus()");
    await typeText(c, text);
    await pressKey(c, "Enter");`,
  `    await c.ask("console.execute", { text });`,
];

export const EDITS = {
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
};

/** Whether `rel`, a path from the documentation's root, is a file the edits and the rules are for. */
export const isLaneFile = (rel) => /^test\/(?:ide|addin)\/[^/]+\.mjs$/.test(rel);

/** The source of the file `rel` as it runs over the protocol. Throws when an edit does not fit exactly once. */
export function ported(rel, text) {
  // a checkout can have CR LF line ends, and an edit can be of several lines
  let source = text.replaceAll("\r\n", "\n");
  for (const [from, to] of EDITS[rel] ?? []) {
    if (source.split(from).length !== 2) throw new Error(`${rel}: port/lane/edits.mjs no longer fits: ${from}`);
    source = source.replace(from, () => to);
  }
  for (const [, pattern, to] of RULES) source = source.replace(pattern, to);
  return source;
}
