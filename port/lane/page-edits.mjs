// The edits (port/lane/edits.mjs says what one is) of lane tests that read a few things from the page by
// themselves: the hover, the completion list, the language service, an export, and what an add-in has put in
// the IDE. What stands for the page's code is in port/lane/kit.mjs.

const KIT = 'import * as port from "port:kit.mjs";';
const after = (line) => [line, `${line}\n${KIT}`];

// What completion-before-edit and folding-before-breakpoint share: a client of the compiler's, beside the IDE.
const OWN_CLIENT = [
  after('import { connect, frame } from "./compiler-client.mjs";'),
  ['c.evaluate("lspSocket.webSocket?.url")', "port.languageUrl(c)"],
  ['await c.evaluate("editor.getModel().getValue()")', '(await c.ask("editor.text", { file: FILE })).text'],
];

// What console-space and console-completion share: a run stopped at a breakpoint, and the focus in the console.
const AT_A_BREAKPOINT = [
  [{ from: "const STATE_JS = ", until: "const sleep = " }, ""],
  [
    `    await c.evaluate("debugConsoleEntry.focus()");
    assert.ok(
      await waitFor(c, () => c.evaluate("!context.focusedTextEditorInput.value")),
      "the code editor kept the focus",
    );
`,
    `    assert.ok(await port.focusConsole(c), "the code editor kept the focus");
`,
  ],
  ["await c.evaluate(STATE_JS);\n        return s.paused && s.line === BREAK;", 'await c.ask("debugger.get");\n        return s.paused && s.place?.line === BREAK;'],
  ['!(await c.evaluate("context.codeExecuting.value"))', '!(await c.ask("debugger.get")).running'],
];

export const PAGE_EDITS = {
  // hover.mjs is shared by integration-toggle, integration, widgets and help
  "test/addin/hover.mjs": [
    after('import { waitFor } from "../../scripts/lib/tb-operate.mjs";'),
    [
      { from: "export const widgets = (c) =>", until: "/** Where a position in the code editor" },
      `export const widgets = (c) => port.addinWidgets(c);

`,
    ],
    [
      { from: "export const pointOf = (c, line, column) =>", until: "/** The text of the hover Monaco shows" },
      `export const pointOf = (c, line, column) => port.pointOf(c, Number(line), Number(column));

`,
    ],
    [
      { from: "export const hoverText = (c) =>", until: "/**\n * The centre of the link in the shown hover" },
      `export const hoverText = (c) => port.hoverText(c);

`,
    ],
    [
      { from: "export const hoverLink = (c, text) =>", until: "/**\n * Move the mouse to the page's corner" },
      `export const hoverLink = (c, text) => port.hoverLink(c, text);

`,
    ],
  ],

  "test/addin/integration-toggle.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [
      { from: "            const ran = await c.evaluate(", until: "            const id = (await lines(mark))" },
      `            const ran = await port.editorCommand(c, commandId, "again");
`,
    ],
    // the ids the page keeps have no counterpart: that the command is gone is what running it says
    ["`${ran} [${ids}] ${id}`", "`${ran}: ${id}`"],
    [
      `"Error: command 'tbaddin.probeCmd.1' not found [tbaddin.probeCmd.1] one cmd True tbaddin.probeCmd.1 True"`,
      `"not found: one cmd True tbaddin.probeCmd.1 True"`,
    ],
  ],

  "test/addin/integration.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [{ from: "// The CodeLens items Monaco draws in the code editor", until: "// ------------------------------------------------------------------ the tests\n" }, ""],
    ["c.evaluate(LENSES_JS)", "port.lenses(c)"],
    // an alert of the page's is a native message box, which the guard records
    ["    c = await lane.open(HOST);\n", "    c = await lane.open(HOST);\n    await port.guard(c);\n    await port.allowServer(c, `http://127.0.0.1:${port}`);\n"],
    ["const takeDialogs = () => c.dialogs.splice(0).map((d) => `${d.type}: ${d.message}`);", "const takeDialogs = async () => (await port.pageAlerts(c)).map((d) => `alert: ${d.message}`);"],
    ["    takeDialogs();\n", "    await takeDialogs();\n"],
    ["styleDialogs = takeDialogs();", "styleDialogs = await takeDialogs();"],
    // the IDE restarts its compiler by itself when the models change; one that does not is told to
    [
      { from: "    await c.evaluate(`liveIDEOptions.aiModels = ", until: "    await waitLine(mark, /^loaded/, 30 * 1000);\n  }" },
      `    const mark = await consoleMark(c);
    if (!(await port.setAiModels(c, list.map((m) => m())))) await lane.restartCompiler();
`,
    ],
    // the hover's HTML is what it draws: its texts, each bold or not
    ["const html = await c.evaluate(HOVER_HTML_JS);", "const html = await port.hoverRuns(c);"],
    ["assert.match(html, /<strong>ProbeHover1<\\/strong>/);", 'assert.ok(html.some((r) => r.bold && r.text === "ProbeHover1"), J(html));'],
    ["assert.match(html, /<p>ProbeHover2 html<\\/p>/);", 'assert.ok(html.some((r) => !r.bold && r.text === "ProbeHover2 html"), J(html));'],
    [
      'await c.evaluate(`editor.getModel().applyEdits([{ range: new monaco.Range(7, 11, 7, 11), text: " " }])`);',
      'await c.ask("editor.replace", { range: { start: { file: MAIN, line: 7, column: 11 }, end: { file: MAIN, line: 7, column: 11 } }, text: " " });',
    ],
    [
      'await c.evaluate(`editor.getModel().applyEdits([{ range: new monaco.Range(7, 11, 7, 12), text: "" }])`);',
      'await c.ask("editor.replace", { range: { start: { file: MAIN, line: 7, column: 11 }, end: { file: MAIN, line: 7, column: 12 } }, text: "" });',
    ],
    [
      { from: "    const stack = () =>\n      c.evaluate(", until: '    assert.deepEqual(await press("IntegPane2"' },
      '    const stack = () => port.paneStack(c, "IntegProbePane", "IntegProbePane2");\n',
    ],
    [{ from: "    const ran = await c.evaluate(\n", until: "    t.diagnostic(ran);" }, '    const ran = await port.editorCommand(c, commandId, "page");\n'],
    ["assert.equal(ran, `Error: command '${commandId}' not found`);", 'assert.equal(ran, "not found");'],
  ],

  // The page in the frame is read through web.devtools. What an inline handler leaves in the IDE's own page, and an
  // element's onclick there, have no counterpart (LEFT in edits.mjs).
  "test/addin/panes.test.mjs": [
    ['import { listen } from "../../scripts/lib/tb-cdp.mjs";\n', ""],
    ['import { frameEval, frameOf, serveLoopback } from "./pages.mjs";', 'import { serveLoopback } from "./pages.mjs";'],
    after('import { scenario } from "./scenario.mjs";'),
    [
      { from: "const rectOf = (c, css) =>", until: "// Click an element of the page in the frame" },
      `const rectOf = (c, css) => port.elementRect(c, { toolWindow: W, css });

`,
    ],
    [
      { from: "  const e = await frameEval(\n", until: "  await clickAt(c, f.x + e.x, f.y + e.y);" },
      `  const e = await port.frameElement(c, origin, css);
`,
    ],
    // an exception that the IDE's page does not catch is ide.internalError
    ["  const exceptions = [];\n", "  const exceptions = () => port.pageErrors(c);\n"],
    [
      { from: '    await c.send("Runtime.enable");', until: "  });\n\n  test(\"the add-in loads" },
      `    await port.guard(c);
    // the frame's page is this test's own server's
    await port.allowServer(c, origin);
`,
    ],
    [/const n = exceptions\.length;/g, "const n = (await exceptions()).length;"],
    ["waitFor(c, () => exceptions.length > n)", "waitFor(c, async () => (await exceptions()).length > n)"],
    ["assert.match(exceptions[n], ", "assert.match((await exceptions())[n], "],
    ["assert.deepEqual(exceptions.slice(n), []);", "assert.deepEqual((await exceptions()).slice(n), []);"],
    [
      { from: "    assert.equal(\n      await c.evaluate(`toolWindowsById[${JSON.stringify(W)}].bodyElement.querySelector(\"#p4bold\")", until: "    // The <img>'s onerror ran" },
      `    assert.ok(await port.isBold(c, { toolWindow: W, css: "#p4bold" }), "the <b> of the innerHTML is not drawn bold");
`,
    ],
    // the display that the page gives the root is the page's own: the window shows, and the frame fills it
    [
      { from: '    assert.equal(await c.evaluate(`toolWindowsById[${JSON.stringify(W)}].bodyElement.style.display`), "block");', until: '    const frame = await rectOf(c, "#p3frame");' },
      `    assert.equal((await toolWindow(c, W)).visible, true);
    const body = await port.toolWindowBody(c, W);
`,
    ],
    [/\bframeOf\(c, origin\)/g, "port.frameOf(c, origin)"],
    ['(await frameEval(c, origin, "document.readyState")) === "complete"', '(await port.frameTitle(c, origin)) === "Fixture A"'],
    ['await frameEval(c, origin, "document.title")', "await port.frameTitle(c, origin)"],
    ['(await frameEval(c, origin, "scrollY")) > 0', "(await port.frameScroll(c, origin)) > 0"],
    ['    await frameEval(c, origin, "scrollTo(0, 0)");\n', `    await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: -4000 });
    assert.ok(await waitFor(c, async (c) => (await port.frameScroll(c, origin)) === 0), "the page did not scroll back");
`],
    ['frameEval(c, origin, "document.hasFocus()")', 'port.hasFocus(c, { toolWindow: W, css: "#p3frame" })'],
    ['waitFor(c, (c) => frameEval(c, origin, "document.title"))', 'waitFor(c, async (c) => (await port.frameTitle(c, origin)) || null)'],
    // the pages draw a dark background where prefers-color-scheme is dark
    ['await frameEval(c, origin, `matchMedia("(prefers-color-scheme: dark)").matches`)', '(await port.frameStyle(c, origin, "body", "background-color")) === "rgb(17, 17, 17)"'],
    ['await c.evaluate("getBaseThemeName()")', '(await c.ask("theme.get")).group'],
    [
      { from: "      await c.evaluate(`Object.entries(toolWindowsById)", until: '      [{ id: "", title: "NO ID 2"' },
      "      await port.otherToolWindows(c, W, /^noid/),\n",
    ],
  ],

  "test/addin/references.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    // the References page: what its rows and lists are read by, opening it, and a tick in it
    [{ from: "// ---------------------------------------------------------------- the References page", until: 'scenario("P20: ' }, ""],
    [
      `    await openReferences(c);
    await click(c, { css: "div", text: "Available Packages" });
    const r = await tick(c, "WebView2 Package", { ticked: false, list: AVAILABLE });
    assert.deepEqual(sorted(r.after), sorted([...r.before, "WebView2Package"]));
    const applied = await apply();
`,
      `    const before = await port.references(c);
    assert.ok(!before.includes(WEBVIEW2), "control: the package is referenced already");
    await port.openReferences(c);
    await click(c, { css: "div", text: "Available Packages" });
    await port.tickReference(c, "WebView2 Package");
    const applied = await apply();
    // the page's unsaved copy has no counterpart: these are the references once applied
    assert.deepEqual(sorted(await port.references(c)), sorted([...before, WEBVIEW2]));
`,
    ],
    [
      `    await openReferences(c);
    const r = await tick(c, "WebView2Package", { ticked: true, list: INSTALLED });
    assert.deepEqual(sorted(r.after), sorted(r.before.filter((s) => s !== "WebView2Package")));
    const applied = await apply();
`,
      `    const before = await port.references(c);
    assert.ok(before.includes(WEBVIEW2), "control: the package is not referenced");
    await port.openReferences(c);
    await port.tickReference(c, "WebView2Package");
    const applied = await apply();
    assert.deepEqual(sorted(await port.references(c)), sorted(before.filter((id) => id !== WEBVIEW2)));
`,
    ],
    ["  // -------------------------------------------------------------- adding and removing a reference\n", `  // -------------------------------------------------------------- adding and removing a reference
  // the id of WebView2 Package, which a project's settings name it by
  const WEBVIEW2 = "{5D19653F-F49E-41F2-ABF8-16E473A89A7C}";
`],
    ['    await click(c, { css: "#SAVEBTN" });\n', '    await port.answer(c, "Apply Changes");\n'],
    ["boxes.push(...(await messageBoxes(c)));", "boxes.push(...(await port.questions(c)));"],
    ["!(await c.evaluate(`!!${CONFIG_JS}`))", "!(await port.settingsOpen(c))"],
  ],

  "test/addin/keys.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [
      { from: "const blurAll = (c) =>", until: 'scenario("P1 and P2' },
      `const blurAll = (c) => port.focusNothing(c);
const menuOpen = (c) => port.menuOpen(c);
// Monaco binds F1 to its command palette, whose box takes the focus from the code.
const paletteOpen = async (c) => !(await editorState(c))?.focused;

`,
    ],
    // the page's table of the add-ins' shortcuts, and the help add-in's own mark in the page: the keys pressed after say what fires
    [{ from: '    assert.deepEqual((await c.evaluate("Object.keys(addinKeys)")).sort(), [', until: "    if (withHelp) {\n      assert.ok(" }, ""],
    ['    assert.equal(await c.evaluate("!!window.tbDocsAddinKeys"), true, "window.tbDocsAddinKeys is not set");\n', ""],
    [
      { from: "    await c.evaluate(\n      `window.dispatchEvent(new KeyboardEvent(\"keydown\"", until: "    await sleep(700);" },
      '    const held = { key: "d", code: "KeyD", modifiers: { ctrl: true } };\n    await c.ask("input.key", { action: "down", ...held });\n',
    ],
    [
      { from: "    await c.evaluate(\n      `window.dispatchEvent(new KeyboardEvent(\"keyup\"", until: '    await pressKey(c, "q");\n    assert.ok(await waitFired(c, mark, "q"));' },
      '    await c.ask("input.key", { action: "up", ...held });\n',
    ],
    ["await c.evaluate(`editor.getModel().setValue(${JSON.stringify(text)})`)", 'await c.ask("editor.setText", { text })'],
    ['(c) => c.evaluate("context.activeSignatureHelp.value === true")', 'async () => !!(await c.ask("editor.widgets")).signatureHelp'],
    [/c\.evaluate\("sigHelpIsExpanded"\)/g, "port.signatureExpanded(c)"],
  ],

  "test/ide/object-browser.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    // the page's settings are the registry tree's, its clipboard the private one, and what is drawn is read by port.obState
    [{ from: "// Keeps OBJECT_BROWSER in the page, blocks", until: 'scenario("object-browser"' }, ""],
    ["c.evaluate(STATE_JS)", "port.obState(c)"],
    ['c.evaluate("!!window.__twinBasicObjectBrowser")', "port.obOpen(c)"],
    ["c.evaluate(EDITOR_JS)", "port.editorPlace(c)"],
    ["    await c.evaluate(GUARD_JS);\n", ""],
    // editor.setCursor, which follows each, gives the focus
    [/^    await c\.evaluate\("editor\.focus\(\)"\);\n/gm, ""],
    [
      `    const p = await c.evaluate(ROW_JS(label, name));
    assert.ok(p, \`the \${label} list has no row \${name}\`);
    await clickAt(c, p.x, p.y, { clickCount });
`,
      `    assert.ok(await port.obClickRow(c, label, name, { clickCount }), \`the \${label} list has no row \${name}\`);
`,
    ],
    [
      { from: "  async function clickOn(css, n = 0) {", until: "  async function waitOpen(" },
      `  async function clickOn(part) {
    assert.ok(await port.obClick(c, part), \`the Object Browser shows no \${part}\`);
    await sleep(300);
  }
`,
    ],
    [{ from: "    const p = await c.evaluate(`(() => {\n      const s = window.", until: "    assert.ok(p, `the Project / Library box" }, "    const p = await port.obSetLibrary(c, text);\n"],
    [
      { from: "    const p = await c.evaluate(`(() => {\n      const i = [...document", until: "    await sleep(300);\n  }\n  const openList" },
      "    assert.ok(await port.obClickOption(c, setting), `the open list has no box for ${setting}`);\n",
    ],
    [{ from: "  const openList = () =>", until: "  before(async () => {" }, "  const openList = () => port.obMenuText(c);\n\n"],
    // the parts by their names
    [/"\.tbob-dialog \.tbob-viewbutton", 0/g, '"Browse"'],
    [/"\.tbob-dialog \.tbob-viewbutton", 1/g, '"Results"'],
    [/"\.tbob-dialog input\[type=search\]"/g, '"Search components and members"'],
    [/clickOn\(MEMBER_FILTER, 1\)/g, 'clickOn("Filter member types")'],
    ['".tbob-dialog .tbob-sortbutton", 1', '"Sort members"'],
    [/"\.tbob-dialog \.tbob-searchcase"/g, '"Match case"'],
    [/"\.tbob-dialog \.tbob-iconbutton", 0/g, '"Back"'],
    [/"\.tbob-dialog \.tbob-iconbutton", 1/g, '"Forward"'],
    [/"#obGoToDefinition"/g, '"Go to Definition"'],
    ['".modalDialogContainer .msgBoxButton:not(#obGoToDefinition)"', '"Close"'],
    ['    await clickOn(".modalDialogContainer .modalTitleBarCloseBtn");\n', "    await port.closeBox(c);\n"],
    // whether a row is in italics has no counterpart: the base class's name beside it says the same
    [/(?<=\)) italic(?=")/g, ""],

    // View > Object Browser
    [
      { from: '    await clickOn("#rootMenuView");', until: "    t.diagnostic(J(items));\n    const item = items.find(" },
      `    await c.ask("menu.open", { path: ["View"] });
    const items = (await port.menuItems(c)).map(({ text, cls, x, y }) => ({ text, disabled: !!cls, x, y }));
`,
    ],
    [{ from: "    const at = await c.evaluate(", until: "    await clickAt(c, at.x, at.y);" }, ""],
    ["await clickAt(c, at.x, at.y);", "await clickAt(c, item.x, item.y);"],
    [{ from: "    const title = await c.evaluate(", until: "    const s = await state();\n    t.diagnostic(J({ title, s }));" }, "    const title = (await port.boxes(c)).map((b) => b.title);\n"],

    // Rename Symbol
    [{ from: "    const rename = await c.evaluate(", until: "    t.diagnostic(J({ s, rename }));" }, "    const rename = await port.renameBoxShown(c);\n"],
    [{ from: "    assert.ok(\n      rename.every(", until: "  });" }, '    assert.equal(rename, false, "the rename box shows");\n'],
    ['const before = await c.evaluate("editor.getModel().getValue()");', 'const before = (await c.ask("editor.text", { file: HELPERS })).text;'],
    [
      { from: "    const p = await c.evaluate(`(() => {\n      const r = editor.getDomNode()", until: '    for (const type of ["mouseMoved", "mousePressed"' },
      '    const p = await port.pointOf(c, TWICE, HELPERS_SRC[TWICE - 1].indexOf("Twice") + 3);\n',
    ],
    [{ from: "    const items = await c.evaluate(", until: "    t.diagnostic(J(items));\n    assert.ok(items.includes(" }, "    const open = await port.menuItems(c);\n    const items = open.map((i) => i.text);\n"],
    [{ from: "    const item = await c.evaluate(`(() => {", until: "    await clickAt(c, item.x, item.y);\n    await sleep(2000);" }, '    const item = open.find((i) => i.text === "Rename Symbol F2");\n'],
    [
      { from: "    const after = await c.evaluate(`(() => ({", until: "    t.diagnostic(J({ box: after.box" },
      `    const after = {
      box: await port.renameBoxShown(c),
      focus: (await editorNow()).focused,
      text: (await c.ask("editor.text", { file: HELPERS })).text,
    };
`,
    ],

    [{ from: "    const text = await c.evaluate(\n", until: "    t.diagnostic(J({ e, text }));" }, '    const { file, lineText, lineCount } = await c.ask("editor.get");\n    const text = { file, lineText, lineCount };\n'],

    // the copy button
    ['    await c.evaluate("window.__copies.length = 0");\n', "    const copies = [];\n"],
    [/await clickOn\("\.tbob-dialog \.tbob-desc-copy"\)/g, "copies.push(await port.obCopy(c))"],
    ['    const copies = await c.evaluate("window.__copies");\n', ""],

    // what is remembered
    ['await c.evaluate(AT_JS(".tbob-dialog .tbob-splitter", 0))', 'await port.obAt(c, "Drag to resize component and member panes")'],
    ['JSON.parse(await c.evaluate("window.__obSetting"))', "await port.obSaved(c)"],
    ["    await c.evaluate(`window.__obSetting = \"\"`);\n", ""],

    // Tab
    [
      { from: "    const where = async () =>\n      c.evaluate(", until: "    const seen = [];" },
      `    const NAMES = { "Match case": "Aa", comboBox: "Project / Library" };
    const where = async () => {
      const { focus } = await state();
      return NAMES[focus] ?? focus;
    };
`,
    ],
  ],

  // P17 puts JavaScript in the page: Monaco's hover provider, and a listener for the click. Its three cases end where they
  // register the first one; what the first of them checks before, the IDE's own hover, is checked.
  "test/addin/widgets.test.mjs": [
    [
      { from: "// A selector of \"*\" matches every language", until: 'scenario("P16 and P17' },
      `const register = (c) => c.evaluate("a hover provider registered in the page");

`,
    ],
    [/^    await c\.evaluate\("window\.p17Provider\.dispose\(\), true"\);\n/gm, ""],
    [{ from: "    // Record what is opened, and take the click", until: "  });\n});" }, ""],
  ],

  "test/ide/packages.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    // the page's working copy of the settings, its wait for the lists, and its stand-ins for the picker and the file
    [{ from: "// The open Settings editor's working copy", until: 'scenario("Import from file... in the Packages dialog"' }, ""],
    [
      `    await openReferences(c);
    await click(c, { css: "div", text: "Available Packages" });
    await c.evaluate(stubsJs(pack, readFileSync(pack).toString("base64")));
    await click(c, { css: "div", text: "Import from file..." });

    const answers = await waitFor(c, async () => {
      const a = await c.evaluate("window.__importAnswers");
      return a.length ? a : null;
    });
    assert.ok(answers, "the compiler never answered the import");
`,
      `    await port.openReferences(c);
    await click(c, { css: "div", text: "Available Packages" });
    const answer = await port.importPackage(c, pack);
    assert.ok(answer, "the compiler never answered the import");
`,
    ],
    ["assert.equal(answers[0].success, true);", "assert.equal(answer.success, true);"],
    ["assert.deepEqual(answers[0].body, {", "assert.deepEqual(answer.body, {"],
    [
      { from: "    const listed = await waitFor(c, (c) =>", until: "  });\n\n  // The NOTE on" },
      `    const listed = await waitFor(c, async () => {
      const rows = await port.packagesShown(c, "DocProbePkg");
      return rows.length ? rows : null;
    });
    assert.ok(listed, "DocProbePkg is not in the Available Packages list");
    assert.deepEqual(listed.map((r) => r.ticked), [false], "the imported package is now ticked");
`,
    ],
    [
      { from: "    // A folder's children are not listed until it is opened", until: "    const copied = await waitFor(" },
      `    const packages = async () => {
      const all = await port.projectPaths(c);
      return ["Packages/DocProbePkg", "Packages/DocProbePkg/Settings", "Packages/DocProbePkg/Sources"].filter((p) => all.includes("/PackagesProbe/" + p));
    };
`,
    ],
    ['    await click(c, { css: "div", text: "Cancel" });\n', '    await port.answer(c, "Cancel");\n'],
    [/!\(await c\.evaluate\(`!!\$\{CONFIG_JS\}`\)\)/g, "!(await port.settingsOpen(c))"],
    ['await c.evaluate(`!!fs.tree.resolvePath("twinbasic:/PackagesProbe/Sources/Startup.twin")`)', 'await port.exists(c, "/PackagesProbe/Sources/Startup.twin")'],

    // the second scenario: the page's rows and lists, a tick, an import, and Apply
    [{ from: "// The References page's rows, for a failure message", until: 'const DESCRIPTION = "' }, ""],
    [{ from: "  // Click the tick box of the row in `list`", until: "  // Import a package through Available Packages" }, ""],
    [
      { from: "    await c.evaluate(stubsJs(file, ", until: "  }\n\n  // Click Apply" },
      `    const answer = await port.importPackage(c, file);
    assert.ok(answer?.success, "the compiler did not accept the import");
`,
    ],
    ['    await click(c, { css: "#SAVEBTN" });\n', '    await port.answer(c, "Apply Changes");\n'],
    [/await tick\(DESCRIPTION, \{ ticked: false, list: AVAILABLE \}\)/g, "await port.toggleReference(c, DESCRIPTION, { ticked: false })"],
    ['await tick("DocProbePkg", { ticked: true, list: INSTALLED })', 'await port.toggleReference(c, "DocProbePkg", { ticked: true })'],
    [/await openReferences\(c\)/g, "await port.openReferences(c)"],
    ["await c.evaluate(`editor.getModel().setValue(${JSON.stringify(RUN_MAIN)})`)", 'await c.ask("editor.setText", { text: RUN_MAIN })'],
    // asked once, as in the page: the run has usually ended by then, and Stop is off
    ['c.evaluate(`executeIdeCommand("tbDebug_Stop")`).catch(', 'c.ask("command.execute", { id: "tbDebug_Stop" }).catch('],
  ],

  "test/addin/reload.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [{ from: "const IDE_STATE_JS = `", until: "const ideState = " }, ""],
    ["c.evaluate(IDE_STATE_JS)", "port.addinState(c)"],
    // the page's table of the add-ins' shortcuts: the key pressed beside each of these says the same
    [/^ *assert\.deepEqual\(state\.shortcuts, .*\n/gm, ""],
  ],

  "test/addin/sample15.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [
      { from: "const results = (c) =>", until: "const matchCount = " },
      `const results = (c) => port.searchResults(c, W);

`,
    ],
    [
      { from: "const options = (c) =>", until: 'scenario("Sample 15' },
      `const options = (c) => port.checkBoxes(c, W);

`,
    ],
  ],

  "test/addin/symbols.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [{ from: "// One request over the compiler's language socket", until: "const doc = {" }, ""],
    [
      { from: "const hover = async (c, text, word) =>", until: "// P15: the names of Described.twin" },
      `const hover = (c, text, word) => port.languageHover(c, doc.uri, at(text, word));
const definition = (c, text, word) => port.languageDefinition(c, doc.uri, at(text, word));

`,
    ],
    [
      { from: "const hoverDescribed = async (c, text, word) =>", until: "// The heading a procedure's documentation" },
      `const hoverDescribed = (c, text, word) =>
  port.languageHover(c, "twinbasic:/SymbolsProbe/Sources/Described.twin", atDescribed(text, word));

`,
    ],
    [
      { from: "  const r = await c.evaluate(\n    `new Promise((resolve) => {\n    const node", until: "}\n\n// A package's own source" },
      `  return port.languageSignatures(c, doc.uri, { line, character });
`,
    ],
    ["await c.evaluate(`!!fs.tree.resolvePath(${JSON.stringify(d.uri)})`)", 'await port.exists(c, d.uri.replace("twinbasic:", ""))'],
    [
      { from: "    const r = await c.evaluate(\n      `new Promise((resolve) => {", until: '    assert.ok(r, "no Add among' },
      `    const r = await port.completionDeclaration(c, doc.uri, { line, character }, "Add");
`,
    ],
  ],

  // the line's kind stands for the class the page gives it, and its colour is the one it is drawn in
  "test/addin/console-colour.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [
      { from: "const probeRows = (c) =>", until: 'scenario("DebugConsole.PrintText' },
      `const probeRows = (c) => port.consoleColours(c, PREFIX);

`,
    ],
    ['rows.none?.cls, "debugConsoleOutputTextYELLOW"', 'rows.none?.kind, "ide"'],
    [/await c\.evaluate\("g_TraceMode"\)/g, '(await c.ask("project.get")).traceMode'],
  ],

  // A layout is made as a user makes one: the window put in its place, the layout saved by its command, and the
  // window left as the test had it, hidden and floating, by the default layout, which has it made again. The place
  // that the page keeps for a window has no counterpart, and the control that writes it is in LEFT.
  "test/addin/toolwindow-layouts.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [
      { from: "const win = (c) =>", until: "// A custom layout: the default's docked panels" },
      `const win = (c) => port.toolWindowState(c, ID);

`,
    ],
    [
      { from: "const addLayout = (c, name,", until: "// Drags one of the window's floating panel's" },
      `async function addLayout(c, name, { floating: [place] = [], dockWindow = false } = {}) {
  await pressButton(c, "Show", "shown");
  if (dockWindow) await port.dockToolWindow(c, ID);
  else await port.floatToolWindow(c, ID, place);
  await port.saveLayout(c, name);
  if (dockWindow) await port.floatToolWindow(c, ID, FLOATED);
  await pressButton(c, "Hide", "hidden");
  const mark = await consoleMark(c);
  await port.applyLayout(c, "<DEFAULT>");
  await waitLine(c, mark, "made again");
}
const applyLayout = (c, name) => port.applyLayout(c, name);

`,
    ],
    [
      { from: "  const r = await c.evaluate(`(() => {\n    const p = toolWindowsById", until: "  assert.ok(r, `the window's panel has no" },
      `  const r = await port.resizeEdge(c, ID, bar === "toolWindowResizeRight" ? "right" : "bottom");
`,
    ],
    [/^ *assert\.equal\((?:w|resized)\.place, .*\n/gm, ""],
  ],

  // the status line is the active tab's designer's, where the page's test counts those of every tab
  "test/addin/ico-cur.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [
      { from: "// The status line each designer tab's shadow root shows", until: 'scenario("ICO Designer' },
      `// The status line a designer shows.
const STATUS = /Imported ICO|Unsupported\\/corrupt ICO|New blank icon|Imported non-square/;

`,
    ],
    [
      { from: "    const before = (await c.evaluate(STATUSES_JS)).length;", until: "  }\n\n  before(async" },
      `    await c.ask("editor.open", { file: \`/AddinHost/Sources/\${name}\` });
    const status = await waitFor(
      c,
      async () => {
        const tab = await port.selectedTab(c);
        return tab?.name.endsWith(name) && tab.body ? (STATUS.exec(tab.body)?.[0] ?? null) : null;
      },
      { timeout: 20 * 1000, interval: 250 },
    );
    assert.ok(status, \`no status line from a designer for \${name}\`);
    return status;
`,
    ],
  ],

  // the size the page is drawn at is the font of the menu bar's text, for the page's --ide-fontsize and its body
  "test/ide/zoom.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [{ from: "// The size as the options hold it and as the page applies it", until: 'scenario("zoom"' }, ""],
    ["c.evaluate(STATE_JS)", "port.zoomState(c)"],
    [
      { from: '    const k = which === "+" ?', until: "  }\n  // A key press, then the state" },
      `    const k = which === "+" ? { key: "+", code: "NumpadAdd", vk: 107 } : { key: "-", code: "NumpadSubtract", vk: 109 };
    await c.ask("input.key", { action: "press", ...k, modifiers: ctrlAlt });
`,
    ],
    [
      { from: "      () =>\n        c.evaluate(\n          `(() => { try { return typeof liveIDEOptions", until: "      { timeout: 90 * 1000" },
      `      async () => (await port.boxes(c)).some((b) => b.title.includes("New / Open")),
`,
    ],
    [
      { from: "    const cancel = await c.evaluate(`(() => {", until: "    await sleep(800);\n" },
      `    await port.answer(c, "Cancel");
`,
    ],
    ["c.evaluate(SPY_JS)", "port.guard(c)"],
    [/^ *assert\.equal\(s1?\.body, .*\n/gm, ""],
    [/\bs\.variable\b/g, "s.drawn"],
    ["s1.variable", "s1.drawn"],
    ["assert.equal(Number(s1.scaling), 14 / 13, `--generalScaling is ${s1.scaling}`);", "assert.ok(Math.abs(s1.scaling - 14 / 13) < 1e-6, `the zoom is ${s1.scaling}`);"],
  ],

  // The code editor's own dragAndDrop has no counterpart: the option is what is compared.
  "test/ide/drag-drop-option.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [
      { from: "// The centre of the ... icon in the EDITOR", until: 'scenario("the Drag And Drop' },
      `// The option as the IDE holds it.
const readState = async (c) => ({ option: (await c.ask("options.get")).options.find((o) => o.name === "monaco.dragAndDrop").value });

`,
    ],
    ["await c.evaluate(ICON_JS)", "await port.panelMenuIcon(c, /^EDITOR/)"],
    [
      { from: "    const items = await waitFor(c, async () =>", until: '    assert.ok(items, "the menu did not open");' },
      `    const items = await waitFor(c, async () => {
      const open = await port.menuItems(c);
      return open.length ? open : null;
    }, { timeout: 5000 });
`,
    ],
    ['await c.evaluate("try { hideContextMenu() } catch {}");', 'await c.ask("menu.close");'],
    [/c\.evaluate\(STATE_JS\)/g, "readState(c)"],
    [/, editor: (?:true|false) \}/g, " }"],
  ],

  "test/ide/samples.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [{ from: "const STARTUP_SELECT = `", until: 'scenario("what Start does' }, 'const STARTUP = "Startup Object";\n\n'],
    [/c\.evaluate\(`!!\$\{STARTUP_SELECT\}`\)/g, "port.settingShown(c, STARTUP)"],
    ["await c.evaluate(`${STARTUP_SELECT}.value`)", "await port.settingShown(c, STARTUP)"],
    [/c\.evaluate\(`!\$\{STARTUP_SELECT\}`\)/g, "port.settingsOpen(c).then((open) => !open)"],
    ['click(c, { css: ".modalTitleBarCloseBtn" })', "port.closeBox(c)"],
    [
      { from: "    await c.evaluate(`(() => {\n      const s = ${STARTUP_SELECT};", until: "    assert.ok(\n" },
      `    await port.chooseSetting(c, STARTUP, "(none)");
    await port.answer(c, "Apply Changes");
`,
    ],
  ],

  "test/ide/vb6-import.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [
      { from: "const modals = (c) =>", until: "// Wait for a dialog whose title contains" },
      `const modals = async (c) => (await port.boxes(c)).map((b) => b.title);

`,
    ],
    [
      { from: "// The answer a native dialog would give, stood in for once", until: "// The code of a .frm, .ctl or .pag" },
      `// The answer the next native dialog of a kind gets, once: the page's word for it, OpenProjectVBP or SaveProjectAs.
async function standIn(c, method, value) {
  await port.guard(c);
  await port.setAnswer(c, method, [value]);
}

`,
    ],
    [
      { from: '      () =>\n        c.evaluate(\n          `[...document.querySelectorAll("#fp2root .fp2-cardName")]', until: "      { timeout: 30 * 1000 }" },
      `      async () => (await port.startItems(c)).some(([drawn]) => drawn.includes("Import from VBP...")),
`,
    ],
    ['click(c, "OKBTN")', 'port.answer(c, "Continue")'],
    [
      { from: '        () =>\n          c.evaluate(`[...document.querySelectorAll(".modalDialogContainer")].some((m) =>', until: "        { timeout: 60 * 1000 }" },
      `        async () => (await port.boxes(c)).some((b) => /HKEY_LOCAL_MACHINE/.test(b.text)),
`,
    ],
    [
      { from: "        (await c.evaluate(`/OPERATIONAL/", until: "      { timeout: 60 * 1000 }" },
      `        /OPERATIONAL/.test((await port.services(c)).badge) &&
        (await port.exists(c, \`/\${NAME}/Sources/clsAttrs.cls\`)),
`,
    ],
    [
      { from: "      async () =>\n        existsSync(saved) && (await c.evaluate(", until: "      { timeout: 60 * 1000 }" },
      `      async () => {
        if (!existsSync(saved)) return false;
        const { path: at, dirty } = await c.ask("project.get");
        return at === saved && !dirty;
      },
`,
    ],
  ],

  "test/ide/code-find.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [{ from: "// Blocks every call the flags do not guard", until: 'scenario("the Find / Replace panel"' }, ""],
    ["c.evaluate(PANEL_JS)", "port.findOptions(c)"],
    // a part of the panel is named by its caption
    [
      { from: "  async function clickElement(expr, what) {", until: "    await sleep(300);" },
      `  async function clickElement(caption) {
    await port.clickFindPanel(c, caption);
`,
    ],
    ["clickElement(`${F}.${BOXES[key]}`, `the box ${key}`)", "clickElement(port.FIND_OPTIONS[key])"],
    ['clickElement(`${F}.findWhatInput`, "Find What")', 'clickElement("Find What")'],
    ['clickElement(button("Find Next"), "the Find Next button")', 'clickElement("Find Next")'],
    ['clickElement(`${F}.findScopeProjectButton`, "Current Project")', 'clickElement("Current Project")'],
    ['clickElement(`${F}.replaceWithInput`, "Replace With")', 'clickElement("Replace With")'],
    ['clickElement(`${F}.replaceAllButton`, "the Replace All button")', 'clickElement("Replace All")'],
    // an alert of the page's is a native message box, which the guard records
    ["const alerts = c.dialogs.splice(0);", "const alerts = await port.pageAlerts(c);"],
    ["assert.equal(c.dialogs.splice(0).length, 0,", "assert.equal((await port.pageAlerts(c)).length, 0,"],
    [{ from: "    const at = await c.evaluate(`(() => {\n      editor.revealLineInCenter", until: "    assert.ok(at, `no point on line" }, "    const at = await port.clearPointOnLine(c, line);\n"],
    ["c.evaluate(QUICK_JS)", "port.quickState(c)"],
    // element.click waits out the widget's slide, and refuses a part that something covers
    [
      { from: "  async function clickWidget(selector, what) {", until: "  // Empties the box of Quick Find" },
      `  async function clickWidget(name) {
    await port.clickQuickFind(c, name);
  }

`,
    ],
    ['clickWidget(".codicon-regex", "the Use Regular Expression toggle")', 'clickWidget("Use Regular Expression")'],
    ['clickWidget(".codicon-find-replace-all", "the Replace All button")', 'clickWidget("Replace All")'],
    ["await c.evaluate(GUARD_JS);", "await port.guard(c);"],
    [
      `      await waitFor(c, () =>
        c.evaluate(\`typeof findReplacePanel === "object" && !!\${F} && !!(\${centreOf(\`\${F}.findWhatInput\`)})\`),
      ),
`,
      `      await waitFor(c, () => port.findOptions(c)),
`,
    ],
  ],

  "test/ide/console-completion.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    ...AT_A_BREAKPOINT,
    [
      { from: '    assert.ok(await c.evaluate(FOCUSED_JS), "the console', until: "    assert.ok(focused, `the console's input lost the focus" },
      `    assert.ok((await port.consoleInput(c)).focused, "the console's input does not have the focus");
    const { answered, focused, names } = await port.completeInConsole(c, text);
    assert.ok(answered, \`the console had no answer for \${JSON.stringify(text)}\`);
`,
    ],
  ],

  "test/ide/console-space.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    ...AT_A_BREAKPOINT,
    // the requests that wait for an answer are counted, where the page numbers the console's own
    [
      `await c.evaluate(FOCUSED_JS), "the console's input does not have the focus");
    await pressKey(c, "Escape");
    await c.evaluate(\`debugConsoleEntry.value = ""\`);
`,
      `(await port.consoleInput(c)).focused, "the console's input does not have the focus");
    await port.emptyConsole(c);
`,
    ],
    [
      { from: '        const asked = await c.evaluate("debugConsoleIntellisenseRequestId");', until: "      }\n    }\n    const { focused, value }" },
      `        assert.ok(await port.typeInConsole(c, ch), \`the console had no answer for \${JSON.stringify(ch)} in \${JSON.stringify(keys.join(""))}\`);
`,
    ],
    ["const { focused, value } = await c.evaluate(`({ focused: ${FOCUSED_JS}, value: debugConsoleEntry.value })`);", "const { focused, text: value } = await port.consoleInput(c);"],
    ['await c.evaluate(`liveIDEOptions.intellisenseMode = "MODERN"; changedIdeOptions();`);', 'await c.ask("options.set", { values: { intellisenseMode: "MODERN" } });'],
    ['await c.evaluate(`liveIDEOptions["intellisenseMode"]`)', '(await c.ask("options.get")).options.find((o) => o.name === "intellisenseMode").value'],
  ],

  "test/ide/hover-values.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [
      { from: "const STATE_JS = `", until: 'scenario("debug hover values"' },
      `const readState = async (c) => {
  const { paused, running, place } = await c.ask("debugger.get");
  return { paused, running, line: place?.line };
};
const readHover = async (c) => (await port.hoverText(c))?.replace(/\\xa0/g, " ").replace(/\\n{2,}/g, "\\n").trim() ?? null;
const readGlyphs = async (c) => (await c.ask("editor.decorations")).lines.filter((l) => l.breakpoint).map((l) => l.line);

`,
    ],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    [{ from: "    const p = await c.evaluate(`(() => {", until: "    assert.ok(p, `line" }, "    const p = await port.pointInView(c, line, column);\n"],
    ["c.evaluate(HOVER_JS)", "readHover(c)"],
    [/c\.evaluate\(GLYPHS_JS\)/g, "readGlyphs(c)"],
  ],

  "test/ide/debugging.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    // the IDE's settings are its profile's and its registry tree's, and a command it would run is an event, so there is no page to guard
    [
      { from: "// Blocks every call the flags do not guard", until: 'scenario("running and debugging"' },
      `const readState = async (c) => {
  const { paused, running, place, errorPanel } = await c.ask("debugger.get");
  return { paused, running, line: place?.line, panel: errorPanel && \`\${errorPanel.header}\\n\${errorPanel.text}\` };
};
const readBox = async (c) => (await port.variableBox(c))?.value ?? null;
const readHover = async (c) => (await port.hoverText(c))?.replace(/\\xa0/g, " ").replace(/\\n{2,}/g, "\\n").trim() ?? null;
const readGlyphs = async (c) => (await c.ask("editor.decorations")).lines.filter((l) => l.breakpoint).map((l) => l.line);

`,
    ],
    ["c.evaluate(STATE_JS)", "readState(c)"],
    [/c\.evaluate\(GLYPHS_JS\)/g, "readGlyphs(c)"],
    [/c\.evaluate\(EDIT_BOX_JS\)/g, "readBox(c)"],
    ["c.evaluate(HOVER_JS)", "readHover(c)"],
    ["c.evaluate(ROW_JS(name))", "port.localRow(c, name)"],
    ["c.evaluate(TOOLTIP_GONE_JS)", "port.tooltipGone(c)"],
    ['c.evaluate(`document.activeElement?.id === "renameInput"`)', "port.variableBox(c).then((b) => !!b?.focused)"],
    [
      '      await c.evaluate(`document.getElementById("renameInput").select()`);\n',
      '      await pressKey(c, "End");\n      await pressKey(c, "Home", { shift: true });\n',
    ],
    // the tests that use the console are about its answers, not about the typing
    [
      '    await c.evaluate(`(() => { const i = debugConsoleEntry; i.focus(); i.value = ${JSON.stringify(text)}; })()`);\n    await pressKey(c, "Enter");\n',
      '    await c.ask("console.execute", { text });\n',
    ],
    ["(await c.evaluate(`editor.getModel().getLineMaxColumn(${EDIT})`)) || 1", '(await c.ask("editor.get")).lineText.length + 1'],
    [
      '    assert.equal(await c.evaluate(GUARD_JS), true, "root.Shell could not be replaced: no test may click Search Online");\n',
      '    assert.ok(c.caps.has("shell.requested"), "the IDE does not record what it would run: no test may click Search Online");\n    await port.guard(c);\n',
    ],
    [{ from: "    const p = await c.evaluate(`(() => {", until: "    assert.ok(p, `line" }, "    const p = await port.pointInView(c, line, column);\n"],
    [
      { from: "    // Checked again just before the click", until: "    await click(c, { css:" },
      "    const before = (await port.shells(c)).length;\n",
    ],
    ["await c.evaluate(`window.__shell`)", "(await port.shells(c)).slice(before)"],
    [
      { from: "    await c.evaluate(\n      `editor.executeEdits(", until: "    // The compiler reports the line before F5." },
      `    const start = { file: FILE, line: DIRECT_END, column: 1 };
    await c.ask("editor.replace", { range: { start, end: start }, text: "        x = = 1\\n" });
`,
    ],
    [
      { from: "        c.evaluate(\n          `monaco.editor.getModelMarkers(", until: "      { timeout: 30 * 1000 },\n    );\n    t.diagnostic(`errors marked" },
      `        c.ask("editor.decorations").then(({ lines }) => lines.filter((l) => l.marker?.severity === 1).length),
`,
    ],
  ],

  "test/ide/forms.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    // the IDE's settings are its profile's and its registry tree's, so there is no page to guard
    ['const G = "getCurrentFormEditorGlobals()";\n', ""],
    [{ from: "// Blocks every call the flags do not guard", until: "const LEFT_DESCRIPTION = " }, ""],
    [{ from: "// The description line of the active designer: its text", until: "const near = " }, ""],
    ["    assert.equal(await c.evaluate(GUARD_JS), true);\n", ""],

    // reading the designer
    ["c.evaluate(SURFACE_JS)", "port.designerSurface(c)"],
    ["c.evaluate(STATE_JS)", "port.designerState(c)"],
    ["c.evaluate(SELECTED_JS)", "port.designerSelected(c)"],
    ["c.evaluate(TABS_JS)", "port.tabs(c)"],
    ["c.evaluate(MENU_OPEN_JS)", "port.menuOpen(c)"],
    ["c.evaluate(BOXES_JS)", "port.boxes(c)"],
    ["c.evaluate(PROPS_JS)", "port.designerProperties(c)"],
    ['const zoom = () => c.evaluate("zoomSelect.value");', "const zoom = async () => String(await port.designerZoom(c));"],
    ["c.evaluate(AT_JS(id))", "port.controlAt(c, id)"],
    [
      { from: "    const r = await c.evaluate(\n      `(() => { const r = ${G}.designer.getBoundingClientRect(); return { x: r.x + r.width * 0.97", until: "    await clickAt(r.x, r.y);" },
      `    const f = await port.formBounds(c);
    const r = { x: f.x + f.w * 0.97, y: f.y + f.h * 0.97 };
`,
    ],
    // the designer gives the controls selected in no order
    ["assert.deepEqual(await selected(), ids);", "assert.deepEqual(await selected(), [...ids].sort());"],
    [{ from: "  async function answer(caption) {", until: "  // ---------------------------------------------------------------- menus" }, "  const answer = (caption) => port.answer(c, caption);\n\n"],

    // the menus
    ["  const menuItems = (sub = false) => c.evaluate(MENU_ITEMS_JS(sub));\n", ""],
    [
      { from: "  // Clicks a menu of the IDE's menu bar open", until: "  // ---------------------------------------------------------------- designers and tabs" },
      "  const choose = (menu, item, sub = null) => port.choose(c, menu, item, sub);\n\n",
    ],

    // The designer's messages to the IDE are the page's own. Whether a change was sent shows in the tab's mark, in the
    // form as the IDE holds it and in what Ctrl+Z does, which the tests read beside them.
    [{ from: "  // The designer's messages since the last call", until: "  async function clickControl(" }, ""],
    ['    assert.deepEqual(await messages(), ["onChanged", "onSignificantChange"]);\n', ""],
    [/    assert\.deepEqual\(await messages\(\), \[\]\);\n/g, ""],
    ["    t.diagnostic(`messages: ${J(await messages())}`);\n", ""],
    ["    const sent = await messages();\n    t.diagnostic(J({ zoom: z, surface: s, state, sent }));", "    t.diagnostic(J({ zoom: z, surface: s, state }));"],
    ['    assert.equal(sent.filter((m) => m === "onSignificantChange").length, 2);\n', ""],
    ["      const sent = await messages();\n      const dirty = ", "      const dirty = "],
    ["        sent,\n        dirty,", "        dirty,"],
    ['if (dirty && sent.includes("onSignificantChange") && same) break;', "if (dirty && same) break;"],
    ['tries.some((x) => x.dirty && x.sent.includes("onSignificantChange") && x.same)', "tries.some((x) => x.dirty && x.same)"],
    ["      await messages();\n      await escapeThenMove();\n      const sent = await messages();\n", "      await escapeThenMove();\n"],
    ["tries.push({ moved, sent, undone });", "tries.push({ moved, undone });"],
    ['if (sent.includes("onSignificantChange") && near(undone, moved, 0.01)) break;', "if (near(undone, moved, 0.01)) break;"],
    ['x.moved > 10.5 && x.sent.includes("onSignificantChange") && near(', "x.moved > 10.5 && near("],

    // designers and tabs
    [
      { from: "    const ok = await waitFor(\n      c,\n      () =>\n        c.evaluate(\n          `(() => { const g = ${G}; return !!g && g.gotInitialFormData", until: "  // Opens a file as a double-click" },
      `    assert.ok(await port.designerReady(c), "the designer never showed its form");
  }
`,
    ],
    [{ from: "  const openNode = (file) =>\n", until: "  async function openDesigner(" }, "  const openNode = (file) => port.openRow(c, file);\n"],
    ["    assert.ok(await openNode(file), `the project has no file ${file}`);\n    await waitForDesigner();", "    await openFile(c, file);\n    await waitForDesigner();"],
    [
      { from: "  const TAB_CLOSE_JS = (name) => `(() => {", until: "  // Closes a tab with its close icon" },
      `  const tabClose = async (name) => {
    const t = await port.tabNamed(c, name);
    return t && { ...(t.close ?? { x: t.x, y: t.y }), icon: !!t.close };
  };
`,
    ],
    [/c\.evaluate\(TAB_CLOSE_JS\(name\)\)/g, "tabClose(name)"],

    // PROPERTIES and the panels
    [/c\.evaluate\(PROP_BOX_JS\((name|"\w+")\)\)/g, "PROP_BOX"],
    ["    const r = await PROP_BOX;\n    assert.ok(r, `PROPERTIES has no row ${name}`);", "    const r = await port.propertyBox(c, name);\n    assert.ok(r, `PROPERTIES has no row ${name}`);"],
    ["    const r = await PROP_BOX;\n    await clickAt(r.x, r.y);\n", '    const r = await port.propertyBox(c, "Caption");\n    await clickAt(r.x, r.y);\n'],
    ["    const r = await PROP_BOX;\n", '    const r = await port.propertyBox(c, "Left");\n'],
    ['c.evaluate(PROP_TOOLTIP_JS("Left"))', 'port.propertyTooltip(c, "Left")'],
    ['c.evaluate(`document.activeElement.tagName === "INPUT"`)', "port.focusedBox(c)"],
    ["c.evaluate(DESCRIPTION_LINE_JS)", "port.textLine(c, LEFT_DESCRIPTION)"],
    // What a box selects has no counterpart: a letter typed after Ctrl+A goes to the end, where End left the caret, or in the
    // place of what was selected.
    [
      { from: "    const box = await c.evaluate(\n", until: '    await pressKey(c, "Escape");\n    assert.deepEqual(box' },
      '    await typeText(c, "x");\n    const box = (await port.focusedBox(c))?.value;\n    await pressKey(c, "Backspace");\n',
    ],
    ['assert.deepEqual(box, { value: "Command1", start: 8, end: 8 });', 'assert.equal(box, "Command1x");'],
    ["c.evaluate(HISTORY_ROWS_JS)", "port.historyRows(c)"],
    [
      {
        from: "      await moveTo(r.x - 2, r.y);\n",
        until: "          `(no tooltip on",
      },
      "      tips.push(\n        (await port.tooltipAt(c, r)) ??\n",
    ],
    ["(await c.evaluate(`editor.getModel().getLineMaxColumn(${line})`)) || 1", '(await c.ask("editor.get")).lineText.length + 1'],
    [/c\.evaluate\(TOOLS_JS\("#bodyInner"\)\)/g, "port.toolboxTiles(c)"],
    ["c.evaluate(TOOLS_JS('.floatingPanel[id=\"TOOLBOX\"]'))", "port.toolboxTiles(c, { floating: true })"],

    // Lock Controls and the zoom box
    [/c\.evaluate\(`\$\{G\}\.lockedControls`\)/g, "port.designerLocked(c)"],
    ['await c.evaluate("zoomSelect.focus()");', "await port.focusZoomBox(c);"],
    ['await c.evaluate("[...zoomSelect.options].map((o) => o.value)")', "(await port.zoomChoices(c)).map(String)"],
    [
      { from: "    const r = await c.evaluate(\n      `(() => { const r = ${G}.designer.getBoundingClientRect(); return { x: r.right - 100", until: "    await moveTo(r.x, r.y);\n    await sleep(1000);" },
      `    const f = await port.formBounds(c);
    const r = { x: f.x + f.w - 100, y: f.y + f.h - 50 };
`,
    ],

    // The designer's pixels are reckoned from the twips of PROPERTIES, so the pixels here are those of the form's file.
    ["    assert.ok(near((await surface()).Command1.L, 30));\n", "    assert.ok(near((await formState()).controls.Command1.L, 30));\n"],
    ['assert.ok(near((await surface()).MyButton1.L, 40), "the typed 40', 'assert.ok(near((await formState()).controls.MyButton1.L, 40), "the typed 40'],

    // Add Windows Form and Add Windows Report
    [
      { from: "      c.evaluate(\n        `(() => { const a = document.activeElement; return a && a.tagName === \"INPUT\" && /\\\\.tbform$/", until: "    );\n    assert.ok(offered" },
      "      port.focusedBox(c).then((b) => (/\\.tbform$/.test(b?.value) ? b.value : null)),\n",
    ],
    [
      { from: "        c.evaluate(\n          `(() => { const a = document.activeElement; return a && a.tagName === \"INPUT\" && /\\\\.tbreport$/", until: "      ),\n      \"no name box\"" },
      "        port.focusedBox(c).then((b) => /\\.tbreport$/.test(b?.value)),\n",
    ],
    [
      { from: "    const found = await c.evaluate(`(() => {\n      const out = [];", until: "    assert.equal(found.length, 1" },
      "    const found = (await port.projectPaths(c)).filter((p) => p.split(\"/\").at(-1) === fileName);\n",
    ],
  ],

  "test/ide/language.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [{ from: "const GUARD_JS = `", until: 'scenario("language"' }, ""],
    ["c.evaluate(STATE_JS)", "port.languageState(c)"],
    // the messages are the compiler's rows, and the editor's marks are checked against them
    [
      `    if (JSON.stringify(s.markers) !== JSON.stringify(want)) return false;
    // A row is the code, the message and the position: "TB0024Unused local variable 'unused' [5,13]".
    const rows = s.rows.map((r) => r.replace(/ \\[\\d+,\\d+\\]$/, "").replace(/^(TB\\d{4})/, "$1: ")).sort();
    return JSON.stringify(rows) === JSON.stringify(want);
`,
      `    return s.marked && JSON.stringify(s.rows) === JSON.stringify(want);
`,
    ],
    [{ from: "    const root = await c.evaluate(", until: "  }\n\n  // Types `lines` below" }, "    await port.chooseLanguage(c, name);\n"],
    ["    await c.evaluate(GUARD_JS);\n", ""],
    // the packs are files: the install's, and the one the test has put in the lane's APPDATA
    [
      "    const codes = await c.evaluate(PACK_CODES_JS);",
      '    const codes = port.packCodes(port.languagePacks(path.join(path.dirname(lane.copy()), "locale"), path.join(lane.appdataDir(), "twinBASIC", "locale")));',
    ],
    // the page's own table of the strings has no counterpart: TB0022's message below shows the same cut
    [
      { from: "    const read = await c.evaluate(`({", until: "    t.diagnostic(JSON.stringify({ help" },
      `    const read = { file: port.languagePacks(path.join(path.dirname(lane.copy()), "locale"))["en-gb.lang"].includes(TB0022_WHOLE) };
`,
    ],
    ["    assert.equal(read.table, TB0022_CUT);\n", ""],
    ["x.markers.find(", "x.rows.find("],
  ],

  "test/ide/quick-find-keys.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [{ from: "// Blocks every call the flags do not guard", until: 'scenario("keys of the Find' }, ""],
    ["c.evaluate(STATE_JS)", "port.findState(c)"],
    ["await c.evaluate(`${QUICK}.closeFindWidget()`)", 'await c.ask("editor.command", { id: "closeFindWidget" })'],
    ["await c.evaluate(`editor.getModel().setValue(${JSON.stringify(SOURCE)})`)", 'await c.ask("editor.setText", { text: SOURCE })'],
    ["    await c.evaluate(GUARD_JS);\n", ""],
    // the panel's boxes are read while it shows: a closed one may have no elements
    [
      `    await sleep(400);
    await pressKey(c, "Escape");
    await until((s) => !s.panelShown, "Esc did not close the panel");
    const s = await state();
`,
      `    await sleep(400);
    const s = await state();
    await pressKey(c, "Escape");
    await until((s) => !s.panelShown, "Esc did not close the panel");
`,
    ],
    [
      "const height = `${WIDGET}.querySelector(\".replace-part .input\").getBoundingClientRect().height`;",
      "const height = async () => (await port.quickFind(c)).replace.bounds.h;",
    ],
    ["const before = await c.evaluate(height);", "const before = await height();"],
    ["const grown = await c.evaluate(height);", "const grown = await height();"],
    ['await c.evaluate(centreOf(`${WIDGET}.querySelector(".codicon-find-replace-all")`))', "(await port.quickFind(c)).replaceAll"],
  ],

  "test/ide/export.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    ["c.evaluate(`exportProjectTo(${JSON.stringify(folder)}, ${verbose}), null`)", "port.exportProject(c, folder, verbose)"],
    [
      { from: "    const drawn = await c.evaluate(", until: '    assert.ok(drawn.length > 0, "the pane' },
      `    const drawn = await port.drawnTexts(c, "DONE: ");
`,
    ],
  ],

  "test/ide/hover-description.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [
      { from: "const POPUP_JS = `", until: 'scenario("the hover of a member' },
      `const popupText = async (c) => (await port.hoverText(c))?.replace(/\\s+/g, " ").trim() ?? null;

`,
    ],
    [
      { from: "    const reply = await c.evaluate(", until: "  }\n\n  // Rests the pointer" },
      `    return port.languageHover(c, URI, { line: line - 1, character: column - 1 });
`,
    ],
    [
      { from: "    const p = await c.evaluate(`(() => {", until: "    assert.ok(p, `line" },
      `    await c.ask("editor.revealLine", { line, at: "center" });
    const p = await port.pointOf(c, line, column);
`,
    ],
    ["c.evaluate(POPUP_JS)", "popupText(c)"],
  ],

  // The lazy index of a row, and whether it was asked for and answered, are the page's own. The row that was
  // never asked for is the one that shows no type.
  "test/ide/completion-row-zero.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    ['const LIST = "debugConsoleEntryIntellisenseList";\n', ""],
    [{ from: "// Each row: its name, its lazy index", until: 'scenario("the completion list' }, ""],
    ["const zero = () => rows.find((r) => r.i === 0);", "const untyped = () => rows.filter((r) => NAMES.includes(r.name) && !r.type);"],
    [/c\.evaluate\(ROWS_JS\)/g, "port.completionRows(c)"],
    [
      { from: "        const others = rows.filter(", until: "      },\n      { timeout: 30" },
      `        return rows.filter((r) => NAMES.includes(r.name) && r.type).length >= NAMES.length - 1;
`,
    ],
    ["rows.filter((x) => NAMES.includes(x.name) && x.i !== 0)", "rows.filter((x) => NAMES.includes(x.name) && x !== untyped()[0])"],
    ["      assert.match(await c.evaluate(drawn(r.name)), /variable ?Long$/);\n", '      assert.equal(r.kind, "variable", r.name);\n'],
    [
      { from: "    assert.ok(zero(), `no row has index 0", until: "  });\n\n  test(\"control: asked for that row" },
      `    assert.equal(untyped().length, 1, \`not one row without a type: \${JSON.stringify(rows)}\`);
    assert.equal(untyped()[0].kind, "variable");
`,
    ],
    [
      { from: "    const x = rows.indexOf(zero());", until: "  });\n});" },
      `    const { name } = untyped()[0];
    const { items } = await c.ask("language.completion", { file: FILE, line: LINE, column: "        Things.".length + 1, lazy: true });
    const own = items.filter((i) => i.label === name);
    assert.equal(own.length, 1);
    assert.equal(own[0].detail, "Long");
`,
    ],
  ],

  "test/ide/completion-before-edit.test.mjs": OWN_CLIENT,

  "test/ide/folding-before-breakpoint.test.mjs": [
    ...OWN_CLIENT,
    // the page's messages to the compiler are the tap's events
    [{ from: "// Records in __sent each message", until: 'scenario("a folding request' }, ""],
    ["await c.evaluate(RECORD_JS);", "await port.recordLanguage(c);"],
    ['(cc) => cc.evaluate(ANSWERED_JS("textDocument/foldingRange", 1))', '() => port.languageRequests(c, "textDocument/foldingRange", 1)'],
    ["JSON.parse(asked)[0]", "asked[0]"],
    ['(cc) => cc.evaluate(ANSWERED_JS("textDocument/didChangeV2", n))', '() => port.languageRequests(c, "textDocument/didChangeV2", n)'],
    ["JSON.parse(changes)[0]", "changes[0]"],
  ],
};
