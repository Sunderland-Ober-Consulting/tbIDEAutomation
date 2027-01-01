// The edits (port/lane/edits.mjs says what one is) of customising.test.mjs, on custom themes and the names of keyboard
// shortcut groups and panel layouts. What stands for the page's code is in port/lane/customising.mjs.

// What stands from one text up to the next of another, which stays, and what replaces it.
const define = (from, until, to) => [{ from, until }, to];

export const CUSTOMISING_EDITS = {
  "test/ide/customising.test.mjs": [
    [
      'import { scenario } from "../addin/scenario.mjs";',
      `import { scenario } from "../addin/scenario.mjs";
import * as port from "port:kit.mjs";
import * as menus from "port:menus.mjs";
import * as custom from "port:customising.mjs";`,
    ],
    // the IDE's settings are its profile's and its registry tree's, so there is no user's registry to guard
    define("// What the page knows of its themes", 'scenario("customising the IDE"', ""),

    // ---------------------------------------------------------------- the start, and the dialogs
    define("      () =>\n        c.evaluate(\n          `(() => { try { return typeof liveIDEOptions", "      { timeout: 90 * 1000", '      async () => (await port.boxes(c)).some((b) => b.title.includes("New / Open")),\n'),
    ["    await c.evaluate(GUARD_JS);\n", "    await port.guard(c);\n"],
    define("  const modalTitles = () =>\n", "  // Clicks the button of the top modal dialog", "  const modalTitles = async () => (await port.boxes(c)).map((b) => b.title);\n\n"),
    define("    const at = await c.evaluate(`(() => {\n      const ms = ", "    await sleep(600);", "    await custom.press(c, caption);\n"),

    // ---------------------------------------------------------------- the theme list, and the theme
    define("    const items = await c.evaluate(\n", "    await c.evaluate(`hideContextMenu()`);", '    const items = (await menus.items(c)).filter((i) => i.text).map((i) => (i.checked ? "[x] " : "") + i.text);\n'),
    ["    await c.evaluate(`hideContextMenu()`);", '    await c.ask("menu.close");'],
    define("    const at = await c.evaluate(`(() => {\n      const l = ", "    assert.ok(at, `the theme list has no", "    const at = (await menus.items(c)).find((i) => i.text === label || i.text.startsWith(`${label} (`));\n"),
    ["    await c.evaluate(`try { hideContextMenu() } catch {}`);", '    await c.ask("menu.close");'],
    ["c.evaluate(THEME_STATE_JS)", "custom.themeState(c)"],

    // ---------------------------------------------------------------- a theme's file read again, seen from its colour alone
    define("  // Waits until the page has read AtStart.theme again", '  test("without a Dark.theme', ""),
    ['    assert.ok(await waitForAtStartText(GREEN), "Reload from disk did not read AtStart.theme again");\n    s = await themeState();\n', "    s = await themeState();\n"],
    ["i < 25 && s.menu !== GREEN", "i < 125 && s.menu !== GREEN"],
    define("    assert.equal(\n      s.loaded,", '    writeTheme("AtStart", theme("light", GREEN));', ""),
    ['    assert.ok(await waitForAtStartText(GREEN), "Reload from disk did not read AtStart.theme again");\n    await sleep(2000);\n', "    await sleep(5000);\n"],
    [
      "    assert.equal(s.menu, RED, `Reload from disk applied the edit: ${JSON.stringify(s)}`);\n",
      `    assert.equal(s.menu, RED, \`Reload from disk applied the edit: \${JSON.stringify(s)}\`);
    // it has read the file all the same: the theme chosen again has the edit
    await chooseTheme("Classic");
    await chooseTheme("AtStart");
    assert.ok(await waitFor(c, async () => (await themeState()).menu === GREEN, { timeout: 5000 }), "Reload from disk did not read AtStart.theme again");
`,
    ],

    // ---------------------------------------------------------------- the alert, and whether the IDE stood still
    define("    await c.evaluate(`window.__maxGap = 0;", '    await chooseTheme("Reload from disk");\n    const alerted', `    await port.internalErrors(c); // those from here on
    await port.pageAlerts(c);
    const longest = custom.heartbeat(c);
`),
    define("    const alerted = await waitFor(", "    const menu = await themeMenu();\n    t.diagnostic(JSON.stringify({", `    const dialogs = [];
    const alerted = await waitFor(c, async () => dialogs.push(...(await port.pageAlerts(c)).map((d) => d.message)) > 0, { timeout: 20 * 1000, interval: 250 });
    await sleep(1500);
    const gap = await longest();
    assert.ok(alerted, "Reload from disk showed no alert");
    dialogs.push(...(await port.pageAlerts(c)).map((d) => d.message));
    const errors = await port.internalErrors(c);
`),
    ['["alert: Invalid theme file detected', '["Invalid theme file detected'],

    // ---------------------------------------------------------------- the names
    define("    // The user's own groups, which the IDE read", "    // The dialog a command opens", `    // The registry tree starts with no group of the user's.
    assert.deepEqual(await custom.keyGroups(c), { groups: [], active: [] });

`),
    ["await c.evaluate(`executeIdeCommand(${JSON.stringify(command)})`);", "await c.command(command);"],
    ['      await c.evaluate("window.__msg.length = 0");\n      await clickModalButton("Add New...");\n', "      await port.messages(c); // those from here on\n"],
    define("      const box = await c.evaluate(`(() => {\n        const i = ", '      assert.ok(box, "Add New...', "      const box = await custom.addNew(c);\n"),
    ['return c.evaluate("window.__msg.splice(0)");', "return port.messages(c);"],
    ['c.evaluate(`document.getElementById("SAVEBTN").classList.contains("disabled")`)', 'custom.isGreyed(c, "Save Changes")'],
    define("    const keyState = () =>\n", '    await openDialog("tbKeyboardShortcuts', "    const keyState = () => custom.keyGroups(c);\n\n"),
    ['{ groups: ["B"], active: "|B|" }', '{ groups: ["B"], active: ["B"] }'],
    ['await c.evaluate(`"Mine" in customPanelLayouts`)', '(await c.ask("layout.get")).saved.includes("Mine")'],
  ],
};
