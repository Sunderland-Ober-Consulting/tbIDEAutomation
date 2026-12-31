// The edits (port/lane/edits.mjs says what one is) of the kits that lane tests share, building-kit.mjs,
// projects-kit.mjs and starting-kit.mjs of test/ide, and of the tests over them. A kit's functions keep their
// names and answers; what they read and do is port/lane/kit.mjs.
//
// building-hklm's boxes come while its project loads, so its IDE starts with none and opens it by request
// (port/lane/next.mjs). A fresh page of starting-kit.mjs is a new IDE here.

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
      `    await port.drag(c(), a, b);
`,
    ],
    // the mark on the folder dragged over: the protocol has no view of it
    ["    return { zone };", "    return {};"],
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

  // ---------------------------------------------------------------- the building tests

  "test/ide/building.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [
      { from: "    await waitFor(\n      c,\n      () =>\n        c.evaluate(\n          `(() => { try { return typeof hostAppObject", until: "    await sleep(1500);\n" },
      `    await waitFor(c, async () => (await boxes(c)).some((b) => b.startsWith("[New / Open")), { timeout: 90 * 1000, interval: 250 });
`,
    ],
    ['c.evaluate(`typeof licenceIsSet !== "undefined" && licenceIsSet === true`)', 'port.idle(c, ["licence"])'],
    // the protocol gives no file name that the picker offers
    ['[["SaveProjectAs", ["NewProject"], target]]', '[["SaveProjectAs", [], target]]'],
  ],

  "test/ide/building-hklm.test.mjs": [
    after('import { scenario } from "../addin/scenario.mjs";'),
    [
      "    const answered = [];\n",
      `    const answered = [];
    const seen = new Set();
    port.nextIde({ byRequest: true });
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
    ['    const { zone } = await k.drag(P("Sources/Legacy.bas"), P("Sources/Helpers"));\n    assert.equal(zone, true, "the folder was not marked as a drop target");\n', '    await k.drag(P("Sources/Legacy.bas"), P("Sources/Helpers"));\n'],
    // with the damaged project on the command line `ready` never comes: it is opened by request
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
