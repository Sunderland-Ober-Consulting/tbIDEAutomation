// The edits (port/lane/edits.mjs says what one is) of help.test.mjs, the help add-in's. What stands for the page's code
// is in port/lane/help.mjs.
//
// The detached window is a form of the add-in's own with a WebView2, which is no part of the IDE, so the protocol does
// not reach it. The add-in opens that control's own DevTools port for the test, so the test still connects to it, as `win`.

const TEST = "test/addin/help.test.mjs";
// What stands from one text up to the next of another, which stays, and what replaces it.
const define = (from, until, to) => [{ from, until }, to];

export const HELP_EDITS = {
  [TEST]: [
    [
      'import { frameEval, frameOf, serveLoopback } from "./pages.mjs";\nimport { scenario } from "./scenario.mjs";',
      `import { frameEval, serveLoopback } from "./pages.mjs";
import { scenario } from "./scenario.mjs";
import * as port from "port:kit.mjs";
import * as help from "port:help.mjs";
// the mouse and the keys of the window's own page, over its own DevTools
import * as ownPage from "docs:tb-operate.mjs";`,
    ],

    // ---------------------------------------------------------------- what the pane is read by
    define("// An expression on the pane's shadow root, `root`.", "// The line between the results list and what is under it", `const frameSrc = (c) => help.frameUrl(c);
const themeGroup = (c) => help.themeGroup(c);
const focusedId = (c) => help.focusedId(c);
const searchValue = (c) => help.searchValue(c);
const results = async (c) => (await listViewItems(c, { toolWindow: PANE, css: "#helpResults" })).map((i) => i.text);
const resultsBox = (c) => help.resultsBox(c);
// nothing sets the src of an add-in's frame, or clicks what is hidden, through the protocol
const setFrameSrc = (c) => c.evaluate("the src of the pane's frame, set to a page of another site");
const clickHidden = (c) => c.evaluate("a click on a box of the hidden pane");
`),
    ["const paneSeparator = (c) => inPane(c, `return ${SEPARATOR_LOOK};`);\n", "const paneSeparator = (c) => help.separator(c);\n"],
    define("// What shows in place of the page for a name with none: null while the page shows.", "// What a frame's page shows of the theme, read in that page", `const summary = (c) => help.summary(c);
const pageState = (c) => help.pageState(c);
`),
    define("const floatingBox = (c) =>", "// Whether a floatingBox is wholly inside its page", "const floatingBox = (c) => help.floatingBox(c);\n"),

    // ---------------------------------------------------------------- the page in the pane
    define("    // The frame can have this src already, hidden behind a summary", "  // What the frame's page shows of the site's chrome", `    const shown = { summary: false, frame: true, browserDisabled: false };
    const loaded = await waitFor(c, async (c) => {
      const f = await help.framePage(c);
      return f?.ready && help.samePage(f.url, want) && !(fresh && f.document === marked) && JSON.stringify(await pageState(c)) === JSON.stringify(shown);
    });
    assert.ok(loaded, \`the frame did not load \${want}: \${JSON.stringify(await help.framePage(c))}\`);
    assert.ok((await toolWindow(c, PANE))?.visible, "the pane is not showing");
    assert.deepEqual(await pageState(c), shown);
    // the status is asked from here: the frame's own is not given
    const served = await fetch(want, { signal: AbortSignal.timeout(10000) });
    await served.body?.cancel();
    assert.equal(served.status, 200, \`\${url} as served\`);
    assert.equal((await help.docsState(c))?.theme, group, "the page's theme");
    assert.deepEqual(await paneChrome(), PANE_CHROME, "the site's chrome in the pane");
  }

`),
    define("  const paneChrome = () =>", "  // Marks the page the frame shows now", "  const paneChrome = () => help.chrome(c);\n\n"),
    ['  const markFrame = () => frameEval(c, pages, "window.tbDocsTestMark = true").catch(() => {});', `  let marked = null;
  const markFrame = async () => void (marked = (await help.framePage(c))?.document ?? null);`],
    define("  const switchTheme = (group) =>", "  // The frame's origin once the add-in has loaded", `  const switchTheme = (group) => c.command(group === "dark" ? "tbTheme_SwitchToDarkMode" : "tbTheme_SwitchToLightMode");

`),
    ["  async function pagesOrigin(mark) {\n", `  async function pagesOrigin(mark) {
    // The pages are this test's own server's, or the add-in's, whose port is known only once it has started.
    await c.ask("ide.setNetwork", offline ? { network: "on" } : { networkAllow: [origin] });
`],
    define("          (tail.length\n", "      );\n    }\n    const serving", ""),
    ["the DEBUG CONSOLE's last lines: ${JSON.stringify(tail)}` +\n", "the DEBUG CONSOLE's last lines: ${JSON.stringify(tail)}`,\n"],

    // ---------------------------------------------------------------- the cases of the pane
    define("    paneHeader = await c.evaluate(`(() => {", '    assert.ok(paneHeader, "no header for the pane");', "    paneHeader = await help.paneHeader(c);\n"),
    // paneSeparator answers in colours, the window's page in styles
    ["    let got = await paneSeparator(c);\n    assert.ok(got.listShown, JSON.stringify(got));\n    assert.equal(separatorFault(got)", "    let got = await paneSeparator(c);\n    assert.ok(got.listShown, JSON.stringify(got));\n    assert.equal(help.separatorFault(got)"],
    ["    assert.ok(!got.listShown, JSON.stringify(got));\n    assert.equal(separatorFault(got)", "    assert.ok(!got.listShown, JSON.stringify(got));\n    assert.equal(help.separatorFault(got)"],
    define("    const colours = await inPane(", '    assert.ok(colours.theme && colours.theme !== "rgba(0, 0, 0, 0)"', "    const colours = await help.paneColours(c);\n"),
    define('    const switchTo = (group) =>\n      c.evaluate(\n        `executeIdeCommand(${JSON.stringify(group === "dark" ? "tbTheme_SwitchToDarkMode" : "tbTheme_SwitchToLightMode")})`,\n      );\n    try {', "      await switchTo(other);\n      assert.equal(await themeGroup(c), other, \"the IDE's theme did not change\");\n      await showsPage(page);", "    const switchTo = switchTheme;\n    try {\n"),
    define("    // The old frame is marked, so that", "    const mark = await consoleMark(c);\n    await lane.restartCompiler();", `    // The frame found after is the new pane's: an element of its own.
    const old = (await help.part(c, "helpPage")).handle;
`),
    define("    const src = await waitFor(c, (c) =>\n      inPane(", "    assert.equal(src, `${pages}/tB/Modules/Interaction/MsgBox?theme", `    const src = await waitFor(c, async (c) => {
      const made = await help.part(c, "helpPage");
      return made && made.handle !== old && (await frameSrc(c));
    });
`),
    // A link of the page's own is followed, the last of its breadcrumbs, where the page's script went to another page.
    define('    const next = "/tB/Modules/Strings/Len";\n    await frameEval(c, pages, `location.href', '    assert.deepEqual(await paneChrome(), PANE_CHROME, "the site\'s chrome in the pane");\n  });\n\n  // In both of the IDE\'s groups', `    await help.clickInFrame(c, LINK);
    const loaded = await waitFor(c, async (c) => {
      const f = await help.framePage(c);
      return f?.ready && f.url === \`\${pages}\${LINKED}\`;
    });
    assert.ok(loaded, \`the frame did not load \${LINKED}: \${await frameSrc(c)}\`);
    assert.equal((await help.docsState(c))?.theme, await themeGroup(c), "the page's theme");
`),
    ["  test(\"a page reached by a link keeps the IDE's theme and the pane's layout\"", `  const LINK = ".breadcrumb-nav-list-item:nth-last-child(2) a";
  const LINKED = offline ? "/tB/Modules/Interaction/index.html" : "/tB/Modules/Interaction/";
  test("a page reached by a link keeps the IDE's theme and the pane's layout"`],
    ['    const next = "/tB/Modules/Strings/Len";\n    const paneDocs', "    const paneDocs"],
    ["      await preferOther(c, group);\n      return frameEval(c, pages, DOCS_STATE).catch(() => null);", "      await help.preferScheme(c, otherScheme(group));\n      return help.docsState(c, otherScheme(group));"],
    ["        await frameEval(c, pages, `location.href = ${JSON.stringify(next)}`);\n        const linked", "        await help.clickInFrame(c, LINK);\n        const linked"],
    ["return s?.url === next && s.ready && s;\n        });\n        faults", "return s?.url === LINKED && s.ready && s;\n        });\n        faults"],
    ['      await c.send("Emulation.setEmulatedMedia", { features: [] });', "      await help.preferScheme(c, null);"],

    // ---------------------------------------------------------------- the settings panel
    ['  const hoverBox = () => inPane(c, `return root.querySelector("#helpHover")?.checked ?? null;`);', '  const hoverBox = () => help.isTicked(c, "helpHover");'],
    ["  const paneSettings = () => inPane(c, SETTINGS_STATE);", "  // the gear's aria-expanded has no counterpart\n  const PANE_OPEN = { panel: true, shade: true };\n  const PANE_CLOSED = { panel: false, shade: false };\n  const paneSettings = () => help.settings(c);"],
    [/\bpaneSettings, SETTINGS_OPEN/g, "paneSettings, PANE_OPEN"],
    [/\bpaneSettings, SETTINGS_CLOSED/g, "paneSettings, PANE_CLOSED"],
    [/\bpaneSettings\(\), SETTINGS_OPEN/g, "paneSettings(), PANE_OPEN"],
    [/\bpaneSettings\(\), SETTINGS_CLOSED/g, "paneSettings(), PANE_CLOSED"],
    ["  const paneLook = () => inPane(c, `return ${PANEL_LOOK};`);", "  const paneLook = () => help.settingsLook(c);"],
    ["  const panePlace = () => inPane(c, SETTINGS_PLACE);", "  const panePlace = () => help.settingsPlace(c);"],
    ['  const allBox = () => inPane(c, `return root.querySelector("#helpAllPackages")?.checked ?? null;`);', '  const allBox = () => help.isTicked(c, "helpAllPackages");'],
    ['  const paneFixBox = (id) => inPane(c, `return root.querySelector("#helpSettingsPanel #${id}")?.checked ?? null;`);', "  const paneFixBox = (id) => help.isTicked(c, id);"],
    define("  const paneAside = () =>", "  // The hover under the mouse at a place", "  const paneAside = () => help.paneAside(c);\n\n"),
    define("    const bar = await inPane(\n", "    assert.deepEqual(await paneSettings()", `    assert.deepEqual(await help.bar(c), {
      order: ["helpSearch", "helpBrowser", "helpDetach", "helpSettingsWrap"],
      name: "Settings",
      drawn: true,
      sameHeight: true,
      sameBorder: true,
    });
`),
    [
      '    const { want, got } = await paneLook();\n    assert.deepEqual(got, want, "the panel is not in the theme\'s colours");\n    assert.notEqual(got.borderStyle, "none");',
      '    const { want, got } = await paneLook();\n    assert.deepEqual(got, want, "the panel is not in the theme\'s colours");\n    assert.notEqual(got.border, got.background);',
    ],
    define("        await c.evaluate(`(() => {\n          window.__tbShadeMove = null;", '        await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 1, y });', ""),
    ['        return (await c.evaluate("window.__tbShadeMove")) === "helpSettingsShade";', '        await c.ask("wait.idle", { for: ["ui"], quietMs: 200, timeout: 2000 });\n        return help.onShade(c, x, y);'],
    define('    await inPane(c, `root.querySelector("#helpPage").src = ${JSON.stringify(other)}', "  });\n\n  test(\"Esc closes the panel from inside it", "    await setFrameSrc(c);\n    await clickOutsidePane(\"#helpPage\");\n"),
    ["    const was = await frameSrc(c);\n    const other = `http://127.0.0.1:${server.port}/index.html`;\n", ""],
    // the gear has the focus after the click, and the first box comes after it
    ['    await inPane(c, `root.querySelector("#helpHover").focus(); return null;`);\n    assert.equal(await focusedId(c), "helpHover");', '    await pressKey(c, "Tab");\n    assert.equal(await waitFor(c, async (c) => (await focusedId(c)) === "helpHover" && "helpHover"), "helpHover");'],
    ['      const text = await inPane(c, `return root.querySelector("#${box}")?.parentNode.textContent.trim() ?? null;`);', "      const text = await help.labelOf(c, box);"],
    ["      assert.equal(await fixInstalled(global), true, `${label}: window.${global} is not set`);\n      const text = await help.labelOf(c, box);\n      assert.equal(text, label);\n    }\n", `      assert.equal(await help.labelOf(c, box), label);
    }
    for (const { global, label } of FIXES) assert.equal(await fixInstalled(global), true, \`\${label}: window.\${global} is not set\`);
`],
    // The boxes of the fixes first, whole, and what the fixes leave in the page last, so that the case leaves each box ticked.
    define("      await clickSettingBox(`#${box}`);\n      assert.ok(await waitFor(c, async () => (await fixInstalled(global)) === false)", "  // The IDE's own command opens Manage Keyboard Shortcuts", `      await clickSettingBox(\`#\${box}\`);
      assert.equal(await paneFixBox(box), false, label);
      await clickSettingBox(\`#\${box}\`);
      assert.equal(await paneFixBox(box), true, label);
    }
    for (const { global, label } of FIXES) assert.ok(await fixInstalled(global), \`\${label}: not back in the page\`);
  });

`),
    // the add-in's own script in the IDE's page marks and scrolls to text in a text area, whose selection is not given
    define('    const WORD = "ctrl";', "  });\n\n  test(\"hover help is off until its box is ticked\"", `    await c.evaluate("the selection in the text area of Manage Keyboard Shortcuts");
`),
    define("      const box = await c.evaluate(`(() => {\n  const h = ", "      assert.ok(box.bottom > box.editor + 12", `      const { bounds: h } = (await c.ask("editor.widgets")).hover;
      const { bounds: e } = (await c.ask("element.find", { selector: { role: "editor" } })).nodes[0];
      const box = { left: h.x, bottom: h.y + h.h, editor: e.y + e.h };
`),

    // ---------------------------------------------------------------- the detached window: the IDE's side
    define("  const themeProperties = (conn) =>", "  // Click Detach in the pane", `  const themeProperties = async (conn) =>
    conn === c
      ? help.themeColours(c, THEME_PROPERTIES)
      : (
          await conn.evaluate(
            \`\${JSON.stringify(THEME_PROPERTIES)}.map((n) => getComputedStyle(document.documentElement).getPropertyValue("--theme" + n).trim())\`,
          )
        ).map(help.plainColour);

`),
    define("    const ide = await c.evaluate(\n", '    assert.ok(ide, "the IDE has no --ide-fontsize");', '    const ide = (await c.ask("options.get")).options.find((o) => o.name === "fontSize").value;\n'),
    ["    assert.deepEqual(look, paneHeader.look);", "    // the paddings are the page's own; the height is checked below\n    const { paddingTop, paddingBottom, ...drawn } = look;\n    assert.deepEqual(drawn, paneHeader.look);"],
    [/\bclickAt\(win,/g, "ownPage.clickAt(win,"],
    [/\btypeText\(win,/g, "ownPage.typeText(win,"],
    [/\bpressKey\(win,/g, "ownPage.pressKey(win,"],
    define('    await inPane(c, `root.querySelector("#helpAllPackages").click(); return null;`);\n    assert.ok(await waitFor(c, () => windowAllBox())', "  });\n\n  // Both ways, as for All packages", "    await clickHidden(c);\n"),
    ["      assert.ok(await waitFor(c, async () => (await fixInstalled(global)) === false), `${label}: still in the page`);\n      assert.equal(await windowFixBox(box), false);", "      assert.equal(await windowFixBox(box), false);"],
    ["      assert.ok(await waitFor(c, () => fixInstalled(global)), `${label}: not back in the page`);\n      await clickInWindow(\"#helpSettings\");", '      await clickInWindow("#helpSettings");'],
    define('\n      await inPane(c, `root.querySelector("#${box}").click(); return null;`);\n      assert.ok(\n        await waitFor(c, async () => (await windowFixBox(box)) === false)', "  });\n\n  test(\"the window's results follow", "    }\n    await clickHidden(c);\n"),
    ["    for (const { box, global, label } of FIXES) {\n      assert.equal(await windowFixBox(box), true", "    for (const { box, label } of FIXES) {\n      assert.equal(await windowFixBox(box), true"],
    define("    const switchTo = (group) =>\n      c.evaluate(", "    const panelBefore = await windowLook();", "    const switchTo = switchTheme;\n"),

    // ---------------------------------------------------------------- the panel layouts
    define("  const paneBody = (c) =>", "  async function openLayouts(name) {", "  const paneBody = (c) => help.paneBody(c);\n"),
    define('    await c.evaluate("showManagePanelLayouts()");', "  async function saveLayouts() {", `    await c.command("tbPanels_ShowManagePanelLayouts");
    assert.ok(
      await waitFor(c, async () => (await c.ask("dialog.list")).dialogs.some((d) => d.title.includes("Manage Panel Layouts"))),
      "Manage Panel Layouts did not open",
    );
    await port.clickInDialog(c, name);
    await sleep(300);
  }
  const OWN_WINDOW = "Help: its own window";
`),
    define("    await inDialog(\n      `[...m.querySelectorAll(\"button, .dialogButton", '    assert.ok(await waitFor(c, () => c.evaluate("modalDialogs.length === 0"))', '    await port.clickInDialog(c, "Save Changes");\n'),
    ['await waitFor(c, () => c.evaluate("modalDialogs.length === 0"))', 'await waitFor(c, async () => (await c.ask("dialog.list")).dialogs.length === 0)'],
    ['await c.evaluate(`saveCurrentPanelLayoutAs("Apart")`);', 'await port.saveLayout(c, "Apart");'],
    ['await c.evaluate(`saveCurrentPanelLayoutAs("Together")`);', 'await port.saveLayout(c, "Together");'],
    [/await c\.evaluate\(`setActivePanelLayoutName\("Apart"\)`\);/g, 'await port.applyLayout(c, "Apart");'],
    ['await c.evaluate(`setActivePanelLayoutName("Together")`);', 'await port.applyLayout(c, "Together");'],
    ['await c.evaluate(`setActivePanelLayoutName("<DEFAULT>")`);', 'await port.applyLayout(c, "<DEFAULT>");'],
    // The add-in's dots per inch are in a variable of the page. They are the display's, and so are the window's while every display has one scale.
    ["  let apart; // the window's place as the layout Apart records it\n", "  let apart; // the window's place as the layout Apart records it\n  let dpi; // the dots per inch of its pixels\n"],
    ['    const f = shown.dpi / (await c.evaluate("window.tbDocsHelpLayouts.dpi"));', "    dpi = shown.dpi;\n    const f = 1;"],
    // a layout with no record of the add-in's is one that was not saved through the IDE
    define('    await c.evaluate(`customPanelLayouts["Docked help"] = {', "  });\n\n  test(\"in Manage Panel Layouts the help's box", '    await c.evaluate("a layout put into the IDE beside the saved ones, with the pane docked");\n'),
    ["a place changed there is kept at Save Changes, and a deleted layout's record goes\", async () => {\n", "a place changed there is kept at Save Changes, and a deleted layout's record goes\", async () => {\n    // away from Apart first, which the case before leaves active\n    await port.applyLayout(c, \"<DEFAULT>\");\n"],
    [/await clickInDialog\("\.tbLeOwn"\);/g, "await port.clickInDialog(c, OWN_WINDOW);"],
    [/await helpBoxIn\(\)/g, "await help.layoutBox(c)"],
    [`await setInDialog('[data-act="helpnum"][data-k="left"]', apart[0] + 40);`, 'await help.setPlace(c, "Left", apart[0] + 40);'],
    [`await setInDialog('[data-act="helpnum"][data-k="top"]', apart[1] + 30);`, 'await help.setPlace(c, "Top", apart[1] + 30);'],
    define("    assert.ok(\n      await inDialog(\n        `const e = [...m.querySelectorAll(\".configEditorEntry\")].find((e) => e.innerText.trim() === \"Together\")", "    await sleep(200);\n    mark = await consoleMark(c);\n    await saveLayouts();", '    await help.deleteLayout(c, "Together");\n'),
    [`await clickInDialog('[data-act="helpwhere"][data-v="panel"]');`, 'await port.clickInDialog(c, "In this panel");'],
    define("    const want = await c.evaluate(`(() => {", "    assert.deepEqual(text.floating.at(-1), want);", `    const { bounds: ideAt, clientSize: ideSize } = await c.ask("window.get");
    const f = 96 / dpi;
    const [width, height] = [Math.round(Math.min(apart[2] * f, ideSize.w)), Math.round(Math.min(apart[3] * f, ideSize.h))];
    const clamp = (v, hi) => Math.round(Math.max(0, Math.min(Math.max(0, hi), v)));
    const want = {
      id: \`ADDIN_\${PANE}\`, left: clamp(apart[0] * f - ideAt.x, ideSize.w - width), top: clamp(apart[1] * f - ideAt.y, ideSize.h - height), width, height,
    };
    const text = await help.layoutText(c);
`),
    ["    c = await lane.open(HOST, { env: ideEnv(1), page: SMALL_PAGE });", "    port.nextIde({ configure: { window: { clientSize: { w: SMALL_PAGE.width, h: SMALL_PAGE.height } } } });\n    c = await lane.open(HOST, { env: ideEnv(1), page: SMALL_PAGE });"],
  ],
};

/** The lines for the IDE's page that stay, and the cases that end at one: port/lane/edits.mjs says what LEFT is. */
export const HELP_LEFT = {
  [TEST]: [
    `const setFrameSrc = (c) => c.evaluate("the src of the pane's frame, set to a page of another site");`,
    'const clickHidden = (c) => c.evaluate("a click on a box of the hidden pane");',
    // what the add-in's scripts leave in the IDE's page
    "  const fixInstalled = (name) => c.evaluate(`!!window.${name}`);",
    '    await c.evaluate("the selection in the text area of Manage Keyboard Shortcuts");',
    '    await c.evaluate("a layout put into the IDE beside the saved ones, with the pane docked");',
  ],
};
