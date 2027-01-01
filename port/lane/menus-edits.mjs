// The edits (port/lane/edits.mjs says what one is) of menus.test.mjs, on tbIDE's Menus, ProjectExplorer and theme
// colours. What stands for the page's code is in port/lane/menus.mjs.

// What stands from one text up to the next of another, which stays, and what replaces it.
const define = (from, until, to) => [{ from, until }, to];

export const MENUS_EDITS = {
  "test/addin/menus.test.mjs": [
    [
      'import { scenario } from "./scenario.mjs";',
      `import { scenario } from "./scenario.mjs";
import * as port from "port:kit.mjs";
import * as menus from "port:menus.mjs";`,
    ],
    define("// ------------------------------------------------------------------ reading the page", "// ------------------------------------------------------------------ the tests", ""),

    // ---------------------------------------------------------------- the menus
    ["  const menu = (sub = false) => c.evaluate(MENU_JS(sub));\n  const shownMenu = async (sub = false) => (await menu(sub)).filter((i) => i.shown);\n", "  const shownMenu = (sub = false) => menus.items(c, sub);\n"],
    ["c.evaluate(MENU_OPEN_JS)", "menus.isOpen(c)"],
    ["c.evaluate(BAR_JS)", "menus.bar(c)"],
    ['await c.evaluate("try { hideContextMenu() } catch {}");', 'await c.ask("menu.close");'],
    define("    const r = await c.evaluate(NODE_AT_JS(p));", "    assert.ok(r, `no visible row", "    const r = await port.nodeAt(c, p);\n"),
    define("    const r = await c.evaluate(`(() => {\n      const n = fs.tree.resolvePath", "  // Right-click a row", `    await port.expand(c, p);
  }
`),
    define("    const r = await c.evaluate(`(() => {\n      const e = [...rootMenuFile", "    assert.ok(r, `no menu-bar item", "    const r = (await bar()).find((i) => i.text === text);\n"),
    define("    const at = await c.evaluate(`(() => {\n      const l = ", "    assert.ok(at, `the theme list has no", "    const at = (await shownMenu()).find((i) => i.text === label || i.text.startsWith(`${label} (`));\n"),
    ["    await c.evaluate(GUARD_JS);\n", "    await port.guard(c);\n"],

    // ---------------------------------------------------------------- an entry's looks
    ['assert.equal(await c.evaluate("fs.tree.selectedItem ? 1 : null"), null);', "assert.equal(await menus.anySelected(c), false);"],
    ["    const items = await menu();\n", "    const items = await shownMenu();\n"],
    [
      '    assert.equal(item("P hidden").superHidden, true);\n    assert.equal(item("P toggled").shown, false);\n',
      '    assert.equal(item("P hidden"), undefined);\n    assert.equal(item("P toggled"), undefined);\n',
    ],
    // the probe gives both entries one picture, a square of this colour
    define("    // Checked replaces the icon with the IDE's own PNG", '    assert.deepEqual(await lines(mark), ["beforeshow 1"]);', `    // Checked replaces the icon with the IDE's own check mark; an SVG string is drawn as SVG.
    assert.equal(item("P checked").checked, true);
    assert.equal(await menus.draws(c, item("P checked"), "#238BE6"), false);
    assert.equal(await menus.draws(c, item("P icon"), "#238BE6"), true);
`),

    // ---------------------------------------------------------------- the bar: what it shows, so a hidden menu is not in it
    [
      '    assert.deepEqual(b.slice(help, help + 4), ["Help", "ProbeFirst", "ProbeAfter", "ProbePopup"]);\n    const shown = Object.fromEntries((await bar()).map((i) => [i.text, i.shown]));\n    assert.equal(shown.ProbePopup, false); // AddCustom(..., False)\n',
      '    // ProbePopup, AddCustom(..., False), is not shown\n    assert.deepEqual(b.slice(help), ["Help", "ProbeFirst", "ProbeAfter"]);\n',
    ],
    [
      "    names = Object.fromEntries((await bar()).map((i) => [i.text, i.shown]));\n    assert.equal(names.ProbeFirst, true);\n    assert.equal(names.ProbeAfter2, false);\n",
      '    names = (await bar()).map((i) => i.text);\n    assert.ok(names.includes("ProbeFirst") && !names.includes("ProbeAfter2"), J(names));\n',
    ],
    ["await c.evaluate(MENU_BOX_JS)", "await menus.corner(c)"],
    ['(await bar()).some((i) => i.text === "ProbeAfter" && i.shown)', '(await bar()).some((i) => i.text === "ProbeAfter")'],
    ["(await bar()).filter((i) => i.shown).map((i) => i.text)", "(await bar()).map((i) => i.text)"],
    define("    const items =\n      await c.evaluate(`[...rootMenuFile", "    assert.equal(items.length, 2);", '    const items = (await bar()).filter((i) => i.text === "ProbeFirst");\n'),

    // ---------------------------------------------------------------- AddFileUI
    define("    const box = await waitFor(\n", '    assert.ok(box, "AddFileUI showed', `    const box = await waitFor(c, () => port.focusedBox(c), { timeout: 5000 });
`),
    ["c.evaluate(READ_JS(p), { awaitPromise: true })", "port.fileText(c, p)"],
    define("  const folder = (p) =>\n", '  test("AddFileUI: the name box;', "  const folder = (p) => menus.folder(c, p);\n\n"),
    ['assert.deepEqual(box, { value: "MyFile.prb", start: 0, end: 6 });', 'assert.equal(box.value, "MyFile.prb");'],
    // what is selected in the box is not given: a name typed there replaces it, and leaves the extension
    [
      '    await typeText(c, "bad\\\\name");\n',
      '    await typeText(c, "bad\\\\name");\n    assert.equal((await port.focusedBox(c))?.value, "bad\\\\name.prb");\n',
    ],
    ['(await c.evaluate("window.__msg"))', "(await port.messages(c))"],

    // ---------------------------------------------------------------- the theme, as the theme gives it and the box draws it
    define('  const DARK = ["#2b2b2b"', "  // What the two tool windows hold", `  const DARK = menus.colours(["#2b2b2b", "#494343", "#575050", "#666060", "#eeeeee", "#BCB5B5", "#AC947A", "#1F1B18"]);
  const LIGHT = menus.colours(["#FFFFFF", "#F0F0F0", "#E1E4E6", "#C3CDDA", "#20232B", "#606A79", "#3E6FC1", "#FFFFFF"]);
  // the background and the text of a window's box under a theme
  const boxIn = (theme) => [theme[0], theme[4]];

`),
    ["c.evaluate(THEME_JS(id))", "menus.theme(c, id, ADDIN_VARS)"],
    ['assert.deepEqual([s.theme, s.root, s.inline, s.computed, s.box], ["dark", DARK, DARK, DARK, "rgb(43, 43, 43)"]);', 'assert.deepEqual([s.theme, s.root, s.box], ["dark", DARK, boxIn(DARK)]);'],
    ['assert.deepEqual([s.inline, s.computed, s.box], [LIGHT, LIGHT, "rgb(255, 255, 255)"]);', "assert.deepEqual(s.box, boxIn(LIGHT));"],
    ["assert.deepEqual([s.inline, s.computed], [LIGHT, LIGHT]);", "assert.deepEqual(s.box, boxIn(LIGHT));"],
    ["assert.deepEqual(seen.hcNew.inline, DARK);", "assert.deepEqual(seen.hcNew.box, boxIn(DARK));"],

    // ---------------------------------------------------------------- the page's own table of the entries has no counterpart
    ["    const store = () => c.evaluate(STORE_JS);\n", ""],
    ["    const before = await store();\n", ""],
    ["    assert.deepEqual(await store(), before);\n", ""],
  ],
};
