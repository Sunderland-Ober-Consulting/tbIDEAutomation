// The edits (port/lane/edits.mjs says what one is) of the kits that lane tests share, building-kit.mjs,
// projects-kit.mjs, starting-kit.mjs and troubleshooting-kit.mjs of test/ide, and of the tests over them. A kit's functions keep their
// names and answers; what they read and do is port/lane/kit.mjs.
//
// A fresh page of starting-kit.mjs is a new IDE here.

const KIT = 'import * as port from "port:kit.mjs";';
const after = (line) => [line, `${line}\n${KIT}`];

const RENAME_BOX = [/c\.evaluate\(`!!document\.getElementById\("renameInput"\)`\)/g, "port.textBoxFocused(c)"];

export const KIT_EDITS = {
  // ---------------------------------------------------------------- the kits

  "test/ide/building-kit.mjs": [
    after('import { diskText } from "./projects-kit.mjs";'),
    [{ from: "const GUARD_JS = `", until: "/** Install the guard" }, ""],
    [
      { from: "  await c.evaluate(GUARD_JS);", until: "/** Every request to the package server" },
      `  await port.guard(c);
}

`,
    ],
    [
      { from: "export const serverRequests", until: "/** The message boxes showing" },
      `export const serverRequests = (c) => port.requests(c, SERVER);
export const pageErrors = (c) => port.internalErrors(c);
export const hostCalls = (c) => port.hostCalls(c);
export const shells = (c) => port.shells(c);
export const setAnswer = (c, name, value) => port.setAnswer(c, name, value);

`,
    ],
    [
      { from: "// The centre of the smallest visible element", until: "const END_RE" },
      `/** Click the element whose whole text is \`text\`. */
export const clickText = (c, text, { startsWith = false } = {}) => port.clickText(c, text, { startsWith });
/** Click the card of the New / Open Project dialog whose item is named \`name\`. */
export const clickCard = (c, name) => port.clickCard(c, name);
/** An item of a root menu (File, View, ...). */
export const menu = (c, root, item) => port.menu(c, root, item);

`,
    ],
    ['c.evaluate("licenceIsSet === true && !(lockUICount > 0)")', 'port.idle(c, ["licence", "unlocked"])'],
    [
      { from: "export const ideSettings", until: "/** The four parts of a project version" },
      `export const ideSettings = (c) => port.projectSettings(c);

`,
    ],
    [
      { from: "export const projectState", until: "export function mkdir" },
      `export const projectState = (c) => port.projectState(c);

`,
    ],
  ],

  "test/ide/projects-kit.mjs": [
    after('import { pressKey, typeText, waitFor } from "../../scripts/lib/tb-operate.mjs";'),
    [{ from: "const GUARD_JS = `", until: "/** The files of a project file on disk" }, ""],
    ["  const ev = (js, o) => c().evaluate(js, o);\n", ""],
    [
      { from: "  const guard = () => ev(GUARD_JS);", until: "  /** Wait for a modal box whose text matches" },
      `  const guard = () => port.guard(c());
  const setAnswer = (name, value) => port.setAnswer(c(), name, value);
  const hostCalls = () => port.hostCalls(c());
  const errors = () => port.internalErrors(c());
  const msgs = () => port.messages(c());
  const clip = () => port.clip(c());
  const lastTitle = () => port.lastTitle(c());
  const boxes = () => port.boxes(c());
  // The boxes shown but the progress box of a compiler restart, which asks nothing.
  const questions = async () => (await boxes()).filter((b) => b.title !== "Please wait...");
  const tabs = () => port.tabs(c());
  const run = (id) => c().command(id);

  /** Click a button of the top modal box by its caption. */
  const answer = (caption) => port.answer(c(), caption);
`,
    ],
    [
      { from: "  const rows = ({ all = false } = {}) =>", until: "  /**\n   * Wait until the tree shows" },
      `  const rows = (o) => port.rows(c(), o);
  const exists = (p) => port.exists(c(), p);
  const selection = async () => (await c().ask("explorer.get")).selected;
  const ideText = (p) => port.fileText(c(), p);
  const nodeAt = (p) => port.nodeAt(c(), p);

`,
    ],
    [
      { from: "    const n = await ev(\n      `(() => { const n = fs.tree", until: "  // ---------------------------------------------------------------- menus" },
      `    await port.expand(c(), p);
  }

`,
    ],
    [
      { from: "  const menuItems = (sub = false) =>", until: "  async function closeMenus" },
      `  const menuItems = (sub = false) => port.menuItems(c(), sub);
  const menuOpen = () => port.menuOpen(c());
`,
    ],
    [
      { from: "      const where = await ev(", until: '    await c().send("Input.dispatchMouseEvent", { type: "mouseMoved", x: add.left + 8' },
      `      assert.fail(\`no Add in the menu on \${p}: \${items.map((i) => i.text).join(" | ")}\`);
    }
`,
    ],
    [
      { from: '    await c().send("Input.setInterceptDrags", { enabled: true });', until: "    await sleep(1200);\n" },
      `    const zone = await port.drag(c(), a, b);
`,
    ],
  ],

  "test/ide/starting-kit.mjs": [
    after('import { diskText } from "./projects-kit.mjs";'),
    [{ from: "// Runs in the page, in every document", until: "/** The helpers, bound to one lane." }, ""],
    ["  let scriptId = null;\n  let gen = 0;\n", "  let start = () => lane.openNoProject();\n"],
    [
      { from: "  const ev = (js, o) => c.evaluate(js, o);", until: "  const key = async (name, mods)" },
      `  const box = async () => (await port.boxes(c)).map((b) => \`[\${b.title}] \${b.text.slice(0, 300)} {\${b.buttons.join("/")}}\`);
  const modals = async () => (await port.boxes(c)).map((b) => b.title);

  /** Press a button of the top box, or click what shows \`text\` in it. */
  async function clickInModal(text, selector = ".msgBoxButton") {
    await (selector === ".msgBoxButton" ? port.answer(c, text) : port.clickInDialog(c, text));
  }
`,
    ],
    [
      { from: "  /** The page again, with the guard", until: "  async function waitStartDialog" },
      `  /** A new IDE with no project and the guard, with what \`cfg\` says: the recent projects, an IDE's first start, opens that go no further. */
  async function fresh({ recents = "", vb6 = "", settings = {}, blockOpen = false } = {}, { wait = true } = {}) {
    const paths = (list) => list.split("?").filter(Boolean);
    await lane.closeProject();
    port.nextIde({
      configure: {
        recents: { projects: paths(recents), vb6: paths(vb6) },
        firstRun: settings.LICENCEAGREEMENTV3 === "",
        projectOpens: blockOpen ? "hold" : "honour",
      },
    });
    c = await start();
    await port.guard(c, { hold: blockOpen });
    if (wait) await waitStartDialog();
  }

`,
    ],
    ["const ok = await waitFor(c, () => ev(DIALOG_JS), { timeout, interval: 100 });", "const ok = await waitFor(c, () => port.startDialog(c), { timeout, interval: 100 });"],
    [
      { from: "  async function waitReady(timeout = 60 * 1000) {", until: "  const k = {" },
      `  async function waitReady(timeout = 60 * 1000) {
    const ok = await waitFor(c, () => port.openReady(c, { quietMs: 1000, timeout: 5000 }), { timeout, interval: 100 });
    assert.ok(ok, \`no project became ready: \${J(await port.openState(c))} \${J(await box())}\`);
  }

`,
    ],
    [
      { from: "    state: () => ev(STATE_JS),", until: "    /** Each card or row of the dialog" },
      `    state: () => port.openState(c),
    dialog: () => port.startDialog(c),
    searchRows: () => c.evaluate("the search's rows, with the marked words"),
`,
    ],
    [
      { from: "    items: () =>\n      ev(", until: "    /** The events recorded since" },
      `    items: () => port.startItems(c),
    sources: () => port.sources(c),
    resources: () => port.resources(c),
`,
    ],
    [
      { from: "    events: async () =>", until: "    /**\n     * Start an IDE with no project" },
      `    events: () => port.happened(c),
    saves: () => port.settingSaves(c),
    setAnswer: (name, value) => port.setAnswer(c, name, value),
    cmd: (id) => c.command(id),
    pageErrors: () => port.internalErrors(c),

`,
    ],
    [
      { from: "    async startIde(cfg = {}", until: "    /** A page with no project and no dialog. */" },
      `    async startIde(cfg = {}, { start: own } = {}) {
      if (own) start = own;
      await fresh(cfg);
    },
`,
    ],
    ["await ev(ITEM_AT_JS(re))", "await port.startItemAt(c, re)"],
    [
      { from: "    nameBox: () => ev(", until: "    async typeName(name)" },
      `    nameBox: () => port.nameBox(c),
    /** The labels of New Project Options' fields. */
    optionRows: () => port.fieldLabels(c),
    /** The name box of New Project Options selected. */
    selectName: () => port.selectName(c),
`,
    ],
    ["ev(READ_JS(rel), { awaitPromise: true })", "port.readUnderRoot(c, rel)"],
    [
      { from: "    async nativeBoxes() {", until: "    /** Open a damaged project" },
      `    nativeBoxes: () => port.nativeBoxes(c),
    /** Press the first button of the first native box. */
    pressNative: () => port.pressNative(c),
`,
    ],
    ["(await ev(READY_JS))", "(await port.openReady(c))"],
  ],

  "test/ide/troubleshooting-kit.mjs": [
    after('import { diskText, J, startingKit } from "./starting-kit.mjs";'),
    [{ from: "const SERVICES_JS = `", until: "/** The helpers of starting-kit.mjs and these" }, ""],
    [{ from: "  const ev = (js, o) => k.c.evaluate(js, o);", until: "  // A WebView2 window whose title" }, ""],
    ["ev(`monaco.editor.getModels().some((m) => m.getValue().includes(${J(mark)}))`)", "port.editorHas(k.c, mark)"],
    [
      { from: "    /** The next alert the page opens.", until: "    /** Run `fn` with the read-only flag" },
      `    /** The next box with one button, which an alert is here: its text, once its button is pressed. */
    async alert(timeout = 10 * 1000) {
      const shown = await waitFor(k.c, async (c) => (await port.alertsShown(c)).length > 0, { timeout, interval: 100 });
      assert.ok(shown, \`no alert: \${J(await k.box())}\`);
      return port.alerts(k.c);
    },
`,
    ],
    ["services: () => ev(SERVICES_JS),", "services: () => port.services(k.c),"],
    ['pid: () => ev("g_CurrentCompilerProcessId"),', 'pid: async () => (await k.c.ask("compiler.get")).pid,'],
    ['running: () => ev("!!context.codeExecuting.value"),', 'running: async () => (await k.c.ask("debugger.get")).running,'],
    // the answer can come after the box that says so, which is answered while the request runs
    [
      '      await ev(`buildConfigSelector.value = "nocompile"; buildConfigSelector.onchange(); 0`);\n',
      `      const set = k.c.ask("compiler.setTarget", { target: "nocompile" });
      set.catch(() => {});
`,
    ],
    [
      '      assert.equal(await ev("buildConfigSelector.value"), "nocompile");\n',
      `      await set;
      assert.equal((await k.c.ask("project.get")).target, "nocompile");
`,
    ],
    [
      '      await ev(`debugSocket.request("evaluate", { expression: ${J(name)}, context: "repl" }, () => {}); 0`);\n',
      `      await k.c.ask("console.execute", { text: name });
`,
    ],
    [
      { from: "      await ev(\n        `(() => { customKeyboardShortcutGroups", until: "      await press();" },
      `      await k.c.evaluate("DevTools opened, by a key bound in the page alone");
`,
    ],
    [
      "nativeBoxes: async () => boxesOn((await lane.leased()).desktop),",
      'nativeBoxes: async () => (await port.nativeBoxes(k.c)).map((b) => ({ ...b, text: b.texts.join("\\n") })),',
    ],
    ["await postWindowMessage((await lane.leased()).desktop, box.buttons[0].hwnd, BM_CLICK, 0, 0);", 'await k.c.ask("dialog.answer", { handle: box.handle, button: box.buttons[0].text });'],
    [
      { from: "    startWith: (flags) => async () => {", until: "  });\n}" },
      `    startWith: (flags) => async () => {
      throw new Error(\`not ported to the protocol: an IDE started with \${flags.at(-1)}\`);
    },
`,
    ],
  ],

  // ---------------------------------------------------------------- the building tests

  "test/ide/building.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [
      { from: "    await waitFor(\n      c,\n      () =>\n        c.evaluate(\n          `(() => { try { return typeof hostAppObject", until: "    await sleep(1500);\n" },
      `    await waitFor(c, async () => (await boxes(c)).some((b) => b.startsWith("[New / Open")), { timeout: 90 * 1000, interval: 250 });
`,
    ],
    ['c.evaluate(`typeof licenceIsSet !== "undefined" && licenceIsSet === true`)', 'port.idle(c, ["licence"])'],
  ],

  "test/ide/building-hklm.test.mjs": [
    [
      "    const answered = [];\n",
      `    const answered = [];
    const seen = new Set();
`,
    ],
    [
      { from: "            const { fresh, showing } = await cc.evaluate(", until: "            if (fresh) {" },
      `            const up = (await cc.ask("dialog.list")).dialogs.filter((d) => d.text.includes("HKEY_LOCAL_MACHINE")).map((d) => d.handle);
            const fresh = up.filter((h) => !seen.has(h)).length;
            const showing = up.length;
            for (const h of up) seen.add(h);
`,
    ],
  ],

  "test/ide/building-llvm-box.test.mjs": [
    [{ from: "// Each build progress event, as [percent", until: 'scenario("Building: a box' }, ""],
    [
      "    await c.evaluate(HOOK_JS);\n",
      `    await c.ask("subscribe", { events: ["dialog.closed"] });
`,
    ],
    [
      { from: "  const state = () =>\n    c.evaluate(", until: '  test("a box opened during an LLVM build' },
      `  // The Compiling... boxes since the last look, each with whether it has closed, and what is up now.
  let read = 0;
  const state = async () => {
    const events = c.ide.c.log.slice(read);
    read += events.length;
    const closed = new Set(events.filter((m) => m.event === "dialog.closed").map((m) => m.params.handle));
    return {
      compiling: events.filter((m) => m.event === "dialog.opened" && m.params.dialog.title === "Compiling...").map((m) => closed.has(m.params.dialog.handle)),
      modals: (await c.ask("dialog.list")).dialogs.map((d) => d.title),
      lock: (await c.ask("ide.get")).locked ? 1 : 0,
    };
  };

`,
    ],
    [
      { from: "    assert.ok(\n      s.progress.some(([p, m]) =>", until: "    assert.deepEqual(s.modals, []);" },
      `    assert.deepEqual(s.compiling, [true], J(s));
`,
    ],
  ],

  // ---------------------------------------------------------------- the project explorer's tests

  "test/ide/projects-loss.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    RENAME_BOX,
    ['await c.evaluate(`fs.tree.sectionRoot.querySelectorAll(".treeItem").length`)', "(await k.rows()).length"],
    // the damaged project never finishes loading, so with it on the command line `ready` never comes: it is opened by request
    ["    const run = await launchIde({\n      exe: lane.copy(),\n      project: copy,\n", "    const run = await launchIde({\n      exe: lane.copy(),\n"],
    [
      { from: "      const outcome = compileOutcome(await waitForCompile(c2", until: "    } finally {" },
      `      const outcome = await port.openWithin(c2, copy, ms);
      await sleep(Math.max(0, ms - (Date.now() - t0)));
      const shown = (await port.boxes(c2)).map((b) => b.text);
      const rows = await port.rows(c2).then((r) => r.length, (e) => e.message);
      return { outcome, shown, rows };
`,
    ],
    // by reading a file at each depth, since a list of the tree would have no end
    [
      { from: "    const depth = await c.evaluate(", until: "    const said = { msgs" },
      `    let depth = 0;
    while (depth < 50 && (await k.ideText(P(\`Sources/Helpers/\${"Helpers/".repeat(depth + 1)}Thing.twin\`))) !== null) depth++;
`,
    ],
    [
      { from: "    const found = await c.evaluate(", until: "    t.diagnostic(J({ said, found }));" },
      `    const found = (await port.projectPaths(c)).filter((p) => /util\\.twin/i.test(p.split("/").pop()));
`,
    ],
    [
      { from: "    const tick = await c.evaluate(", until: "    const m = await k.mark();\n    await k.answer(\"Import\");" },
      `    await port.tickRow(c, "Startup.twin");
`,
    ],
  ],

  "test/ide/projects.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    RENAME_BOX,
    [{ from: "// The open Settings editor's working copy", until: 'scenario("Project Explorer and Project Settings"' }, ""],
    ["c.evaluate(FILE_MODE_JS)", 'c.ask("explorer.get").then((e) => e.mode === "file")'],
    // a command stands for the click on Toggle file view
    [
      { from: "    const r = await c.evaluate(`(() => {\n      const b = [...document.querySelectorAll(\".sectionHeader", until: "    assert.ok(await waitFor(c, async () => (await fileMode()) === files)" },
      `    await c.ask("explorer.setMode", { mode: files ? "file" : "object" });
`,
    ],
    ['c.evaluate(OBJ_ROW_JS("Startup"))', 'port.objectRow(c, "Startup")'],
    ["c.evaluate(OBJ_ROW_JS(name))", "port.objectRow(c, name)"],
    // each alert holds the page until it is answered
    [
      { from: "    c.dialogs.length = 0;", until: "  });\n\n  test(\"control: in the object view, a double-click" },
      `    const seen = [];
    for (const id of ["tbProjectExplorer_ObjectList_RenameSelected", "tbProjectExplorer_ObjectList_DeleteSelected"]) {
      await k.run(id);
      seen.push(...(await port.alerts(c)));
    }
    assert.deepEqual(seen, ["tbProjectExplorer_ObjectList_RenameSelected", "tbProjectExplorer_ObjectList_DeleteSelected"]);
`,
    ],
    [
      { from: "    const s = await c.evaluate(\n      `(() => { const b = fs.searchBarEntry", until: '    await k.key("Escape");\n    await sleep(800);' },
      `    const s = await port.focusedBox(c);
`,
    ],
    [{ from: "    await c.evaluate(`(() => {\n      window.__keys = [];", until: "    const before = (await k.rows()).length;" }, ""],
    ["await c.evaluate(`(() => { const f = fs.tree.filterText; return f ? f.innerText : null; })()`)", '(await c.ask("explorer.get")).filter'],
    ['    t.diagnostic(J(await c.evaluate("window.__keys")));\n', ""],
    // the Settings node is no row that shows, whether or not the IDE lists it
    ["    const shown = (await k.rows()).length;\n", '    const shown = (await k.rows()).filter((r) => r.path !== P("Settings")).length;\n'],
    ["    const shown = await k.rows();\n", '    const shown = (await k.rows()).filter((r) => r.path !== P("Settings"));\n'],
    [{ from: "    const highlighted = await c.evaluate(", until: '    await k.key("Enter");\n    await sleep(1000);\n    const errors' }, ""],
    ["t.diagnostic(J({ last, sel, highlighted, errors }));", "t.diagnostic(J({ last, sel, errors }));"],
    ['await c.evaluate(`!!fs.tree.resolvePath("twinbasic:${P("Settings")}").domObject`)', '!!(await k.rows({ all: true })).find((r) => r.path === P("Settings"))?.shown'],
    [
      'await c.evaluate(`fs.tree.resolvePath("twinbasic:${P("Sources/Helpers/Thing2.twin")}").name`)',
      '(await k.rows({ all: true })).find((r) => /\\/thing2\\.twin$/i.test(r.path))?.name',
    ],
    // the private clipboard holds text alone, and the copy puts HTML there
    ["    assert.deepEqual(clip, [`text/html: twinbasic/uris;${P(\"Miscellaneous/v1.2/datafile\")}`]);\n", ""],
    ['c.evaluate(`document.getElementById("renameInput")?.value ?? null`)', "port.focusedBox(c).then((b) => b?.value ?? null)"],
    [/c\.evaluate\(`!!\$\{CONFIG_JS\}`\)/g, "port.settingsOpen(c)"],
    [
      { from: "    const r = await c.evaluate(`(() => {\n      const e = [...document.querySelectorAll(\".modalDialogContainer *\")]", until: "    await sleep(1000);\n  }\n  async function closeX()" },
      `    await port.clickInDialog(c, text);
`,
    ],
    [
      { from: "  async function closeX() {", until: "  const settingsFile = () =>" },
      `  const closeX = () => port.closeBox(c);
`,
    ],
    [
      { from: '    const r = await c.evaluate(`(() => {\n      const i = [...document.querySelectorAll("input")]', until: '    await k.key("End");' },
      `    await port.clickBoxHolding(c, "test/ide/projects.test.mjs");
`,
    ],
    [
      { from: '    const tick = await c.evaluate(TICK_JS("/Scripting Runtime/"));', until: "    await sleep(1000);" },
      `    await port.tickRow(c, /Scripting Runtime/);
`,
    ],
    ['await c.evaluate(`document.getElementById("SAVEBTN").className.includes("disabled")`)', '!(await port.buttonEnabled(c, "Apply Changes"))'],
    // the name in the settings that the box has not saved yet is the page's variable; the row is what shows
    [
      { from: "    const rows = await c.evaluate(\n", until: "    t.diagnostic(J({ calls" },
      `    const rows = await port.rowTexts(c, /Data Source/);
`,
    ],
    ["t.diagnostic(J({ calls: calls.map((x) => x[0]), rows, ref }));", "t.diagnostic(J({ calls: calls.map((x) => x[0]), rows }));"],
    ['    assert.deepEqual(ref, ["[IMPORTED] Microsoft Data Source Interfaces for ActiveX Data Binding Type Library"]);\n', ""],
  ],

  // ---------------------------------------------------------------- the tests of linked files

  "test/ide/projects-linked.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    RENAME_BOX,
    [{ from: "// The Store as Linked File / Change Link dialog, as the page shows it.", until: "const MODULE = (name, line) =>" }, ""],
    // the IDE runs nothing under shell: "intercept", a restarted compiler's included
    [/^ *assert\.equal\(await c\.evaluate\(SHELL_STUB_JS\), .*\n/gm, ""],
    [{ from: "    // Checked just before the click:", until: '    await k.pick("Reveal in Explorer");' }, ""],
    ['await c.evaluate("window.__rootShell.splice(0)")', '(await k.hostCalls()).filter(([name]) => name === "Shell").map(([, [line]]) => line)'],
    [
      { from: '    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 500 });', until: "  }\n  async function rightNode(p)" },
      `    await port.mouseAway(c);
`,
    ],
    ["c.evaluate(SUB_TICKS_JS)", "port.submenuTicks(c)"],
    [/c\.evaluate\(LINK_DIALOG_JS\)/g, "port.linkDialog(c)"],
    // the row's data says what its two icons show
    ["c.evaluate(MARKS_JS(p))", "port.linkState(c, p)"],
    [/, linkIcon: \w+, errorIcon: \w+/g, ""],
    ["c.evaluate(TIP_JS(p), { awaitPromise: true })", "port.rowTip(c, p)"],
    ["c.evaluate(TAB_TEXT_JS(p))", "port.tabText(c, p)"],
    ['assert.deepEqual(await k.hostCalls(), [["OpenFiles"', 'assert.deepEqual(await port.pickers(c), [["OpenFiles"'],
    [
      { from: "    assert.deepEqual(\n      c.dialogs.splice(0)", until: '  });\n\n  test("Rename of a linked file' },
      `    assert.deepEqual(await port.alerts(c), ["Sorry, you can't link to files within an existing project."]);
`,
    ],
  ],

  "test/ide/linked-watch.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    ['import { switchProject } from "../../scripts/lib/tb-session.mjs";\n', ""],
    ["await switchProject(c, lane.project);", "await port.switchProject(c, lane.project);"],
    // the menu of a row has File storage only for a file that some editor is offered for
    [
      "    c = await lane.open(PROJECT, { folder });\n",
      `    for (const arch of ["win32", "win64"]) lane.placeAddin(path.join(path.dirname(lane.ide), "addins", arch, "tbHexEditorAddin.dll"), { arch });
    c = await lane.open(PROJECT, { folder });
`,
    ],
    ['await c.evaluate("showLinkDialog(), true");', "await port.openLinkDialog(c, k, p);"],
    [
      { from: "  const linked = (p) =>", until: "  // The mouse off the tree" },
      `  const linked = async (p) => !!(await port.linkState(c, p))?.isLinked;
  const tabText = async (p) => (await port.tabText(c, p)).text;
`,
    ],
    [
      { from: '    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 500 });', until: "  }\n  async function openTab(p)" },
      `    await port.mouseAway(c);
`,
    ],
    [
      { from: "    await c.evaluate(\n      `(() => { fs.tree.resolvePath(\"twinbasic:/Brandnew/Sources\")", until: '    await s.cmd("tbFileSystem_LinkFile");' },
      `    await c.ask("explorer.select", { paths: ["/Brandnew/Sources"] });
`,
    ],
  ],

  // ---------------------------------------------------------------- the troubleshooting test

  "test/ide/troubleshooting.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    // an alert is a box here, which stays up until it is answered
    [/k\.c\.dialogs\.splice\(0\)/g, "await port.alertsShown(k.c)"],
    // the title bar's tooltip is the page's; the path is the project's, checked beside it
    [/^ *assert\.equal\(s\.tip, .*\n/gm, ""],
    [
      { from: "    const readRows = () =>\n", until: "    const rows = await waitFor(" },
      `    const readRows = async () => ((await port.settingsOpen(k.c)) ? [...new Set(await port.rowTexts(k.c, /DocProbe/))] : []);
`,
    ],
    // an IDE of a tool's sends no error report, and records each request that it would make
    [
      { from: "  const out = { hosts: [], stopped: 0, on: false };", until: "  /** Run Sub Crash" },
      `  let watched = 0;
  const watchReports = async () => void (watched = k.c.ide.c.log.length);
  const local = /^(https?|wss?):\\/\\/(localhost|127\\.0\\.0\\.1)[:/]|^(data|blob|devtools|file):/;
  const traceItem = () => port.menuText(k.c, "Help", /TRACE/);
`,
    ],
    [/k\.c\.evaluate\("g_TraceMode"\)/g, 'k.c.ask("project.get").then((p) => p.traceMode)'],
    [
      { from: '    const reports = await k.c.evaluate("window.__tbDefaults.reports");', until: "    // The crashes are asserted:" },
      `    assert.ok(k.c.caps.has("network.requested"), "the IDE does not tell its requests");
    const sent = k.c.ide.c.log.slice(watched).filter((m) => m.event === "network.requested" && !local.test(m.params.url));
    t.diagnostic(\`requests since the first crash: \${sent.length}\`);
    assert.deepEqual(sent.map((m) => new URL(m.params.url).host), []);
`,
    ],
  ],

  // ---------------------------------------------------------------- an add-in's designers

  "test/addin/designers.test.mjs": [
    after('import { scenario } from "./scenario.mjs";'),
    [{ from: "// The designers the page holds, in registration order.", until: 'scenario("The custom-designer API' }, ""],
    ["c.evaluate(TAB_JS(name))", "port.tabNamed(c, name)"],
    ["c.evaluate(SELECTED_JS)", "port.selectedTab(c)"],
    ["c.evaluate(TOOLBOX_JS)", "port.toolbox(c)"],
    ["c.evaluate(TOOL_AT_JS(caption))", "port.toolAt(c, caption)"],
    ["c.evaluate(REGISTERED_JS)", 'c.evaluate("the designers registered, with their icons")'],
    ["c.evaluate(TREE_ICON_JS(SRC(f)), { awaitPromise: true })", 'c.evaluate("the icon of a row")'],
    // a tab's icon is the page's drawing
    [/^ *assert\.equal\(\(await tab\("[^"]+"\)\)\.icon, .*\n/gm, ""],
    // whether the page holds a file changed, beside the tab's mark: closing the tab asks about it, or does not
    [/^ *isDirty: false,\n/gm, ""],
    [/^ *assert\.equal\(\(await selected\(\)\)\.isDirty, (?:true|false)\);\n/gm, ""],
    ["assert.equal(s.isDirty, true);", 'assert.equal(await dirtyDot("Sample.prb"), true);'],
  ],

  // ---------------------------------------------------------------- the starting test

  "test/ide/starting.test.mjs": [
    after('import { menu, press } from "./building-kit.mjs";'),
    // two variables of the page's that a test looks at on its way; what a person sees of them is checked beside them
    [/^ *assert\.deepEqual\(await k\.flags\(\), \{[^}]*\}\);\n/gm, ""],
    [/^ *assert\.equal\(await k\.importMode\(\), [^;]*\);\n/gm, ""],
    // project.import is given the file, so no picker opens
    [
      { from: "    await k.c.evaluate(`fs.tree.selectedItems =", until: "    await k.events();" },
      `    await k.c.ask("explorer.select", { paths: ["/Throwaway/Sources"] });
`,
    ],
    ['await k.c.evaluate("importFile(), true")', 'await k.c.ask("project.import", { path: note })'],
    ['assert.deepEqual(await k.events(), ["dialog OpenFiles"]);', "assert.deepEqual(await k.events(), []);"],
    [
      { from: "    const CONFIG = `", until: '    await k.clickInModal("Apply Changes", "*");' },
      `    const references = { textStartsWith: "Library References" };
    assert.ok((await k.c.ask("element.wait", { selector: references, state: "visible" })).node, "no Project Settings");
    await sleep(2500);
    await k.c.ask("element.click", { selector: references });
    await sleep(1200);
    await port.tickRow(k.c, "OLE Automation");
`,
    ],
    [
      { from: '    const p = await k.c.evaluate(\n      `(() => { const r = document.querySelector("#fp2root .fp2-search")', until: "    await sleep(150);" },
      `    await port.clickSearch(k.c);
`,
    ],
    [
      'await k.c.send("Input.insertText", { text: "My Project.x" });',
      `await k.c.ask("clipboard.set", { text: "My Project.x" });
    await k.key("v", { ctrl: true });`,
    ],
    ['await k.c.evaluate(`(() => { buildConfigSelector.value = "win64"; buildConfigSelector.onchange(); })()`)', 'await k.c.ask("compiler.setTarget", { target: "win64" })'],
    [
      { from: '    await k.c.evaluate(\n      `(() => { const i = document.querySelector("#fp2root .fp2-search"); i.focus()', until: '    await k.key("Backspace");' },
      `    await port.clickSearch(k.c);
    await k.key("a", { ctrl: true });
`,
    ],
    [
      { from: "    const page = await k.c.evaluate(", until: "    assert.equal(page.loaded, false);" },
      `    const page = { lock: (await k.c.ask("ide.get")).locked ? 1 : 0, loaded: (await k.c.ask("project.get")).loaded, boxes: await k.modals() };
`,
    ],
  ],
};

export const KIT_LEFT = {
  // the DevTools of the page, which only a page in a browser has
  "test/ide/troubleshooting-kit.mjs": ['      await k.c.evaluate("DevTools opened, by a key bound in the page alone");'],
  // the page's variable at the statement DevTools stops at; and an IDE started with --debug, whose compiler
  // cannot be reached, with the page's function that starts one counted
  "test/ide/troubleshooting.test.mjs": [
    '      assert.equal(await k.c.evaluate("isRestarting"), false, "it has gone past the statement");',
    "    await k.c.evaluate(",
    '    const created = await k.c.evaluate("window.__created");',
    '    assert.equal(await k.c.evaluate("autoRestartHistory.length"), 0);',
    '    assert.notEqual(await k.c.evaluate("buildConfigSelector.value"), "nocompile");',
  ],
  // what the page keeps of each registration, and the icon it draws in a row
  "test/addin/designers.test.mjs": [
    '    assert.deepEqual(await c.evaluate("the designers registered, with their icons"), [',
    '      icons[f] = await c.evaluate("the icon of a row");',
  ],
  // each mark in a row's text is the page's drawing
  "test/ide/starting-kit.mjs": ['    searchRows: () => c.evaluate("the search\'s rows, with the marked words"),'],
  // Package Publishing: the publisher's name and password, set in the page's variables and read back from them,
  // and a server call the page makes to a function of the test's
  "test/ide/building.test.mjs": [
    "    await c.evaluate(",
    "    await c.evaluate(",
    '    await c.evaluate(`packagePublisherName = "TestPublisher"; 0`);',
    "    await c.evaluate(",
    "    return c.evaluate(",
    "    const form = await c.evaluate(`(() => {",
    "    await c.evaluate(`(() => {",
  ],
  // a second box, opened by a function of the page's while the Compiling... box covers the IDE
  "test/ide/building-llvm-box.test.mjs": [
    '    await c.evaluate("window.__secondBox = true");',
    '    for (let i = 0; i < 3 && (await c.evaluate("modalDialogs.length")) > 0; i++) await c.evaluate("hideModalDialog()");',
    '    assert.deepEqual(await c.evaluate("[modalDialogs.length, lockUICount]"), [0, 0]);',
  ],
  // the dialog's description line, the variable of --no-save-ide-settings, the Object Browser's buttons and
  // the publisher's details
  "test/ide/starting.test.mjs": [
    "    const blank = await k.c.evaluate(",
    '    assert.equal(await k.c.evaluate("g_DontSaveIdeSettings"), true);',
    '    await waitFor(k.c, () => k.c.evaluate("!!window.__twinBasicObjectBrowser"), { timeout: 10 * 1000 });',
    "    const p = await k.c.evaluate(",
    "    await k.c.evaluate(",
    '    assert.equal(await k.c.evaluate("g_DontSaveIdeSettings"), false);',
    '    assert.equal(await k.c.evaluate("g_DontSaveIdeSettings"), false);',
    '    assert.equal(await k.c.evaluate("g_DontSaveIdeSettings"), true);',
  ],
};
