// What customising-edits.mjs puts in the place of customising.test.mjs's JavaScript for the page: the theme that is
// applied, the Manage Keyboard Shortcuts and Manage Panel Layouts dialogs, and how long the IDE stood still.

import { ask, clickAt } from "../protocol-operate.mjs";
import { plainColour } from "./help.mjs";
import { answer, boxes, clickInDialog, elementsOf, topRoot, until } from "./kit.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The theme applied now: its name, whether its base is the dark one, and its colour MenuBackColor as "rgb(r, g, b)". */
export async function themeState(c) {
  const { name, group, colours } = await ask(c, "theme.get");
  return { name, darkMode: group === "dark", menu: plainColour(colours.MenuBackColor) };
}

/** Presses what reads `caption` in the dialog on top: one of its buttons, or a part of it that it does not list as one. */
export async function press(c, caption) {
  if ((await boxes(c)).at(-1)?.buttons.includes(caption)) await answer(c, caption);
  else await clickInDialog(c, caption);
}
/** Whether a button of the dialog on top is greyed. Its element says so: tblaunch 85.0 lists each button of the box on top as enabled. */
export async function isGreyed(c, caption) {
  const { nodes } = await ask(c, "element.find", { selector: { within: await topRoot(c), text: caption } });
  return !nodes[0].enabled;
}

// The text boxes of the dialog on top, but for the one that holds the text of the groups or of a layout.
const textBoxes = async (c) => (await elementsOf(c, await topRoot(c))).filter((n) => n.role === "textBox" && n.visible && !/^\s*\{/.test(n.properties.value ?? ""));
/**
 * Presses Add New... in the dialog on top, and gives the box that then asks for a name the focus; whether there is one.
 * The box of a name that was refused can still be there, and is the one when no other comes.
 */
export async function addNew(c, { timeout = 3000 } = {}) {
  const before = new Set((await textBoxes(c)).map((n) => n.handle));
  await press(c, "Add New...");
  const box = await until(async () => {
    const now = await textBoxes(c);
    return now.find((n) => !before.has(n.handle)) ?? now.find((n) => n.focused);
  }, timeout);
  if (!box) return false;
  if (!box.focused) await clickAt(c, box.bounds.x + box.bounds.w / 2, box.bounds.y + box.bounds.h / 2);
  return !!(await until(async () => (await textBoxes(c)).find((n) => n.handle === box.handle)?.focused, timeout));
}

/** The keyboard shortcut groups that are the user's own, and those of them that are on. */
export async function keyGroups(c) {
  const own = (await ask(c, "keymap.get")).groups.filter((g) => g.custom);
  return { groups: own.map((g) => g.name), active: own.filter((g) => g.active).map((g) => g.name) };
}

/**
 * Times the IDE from now on, by a request that its UI has to answer, one after another. The function it gives ends that,
 * and answers the longest time in milliseconds that one took. It ends by itself after `limit`.
 */
export function heartbeat(c, { limit = 60000 } = {}) {
  const end = Date.now() + limit;
  let on = true;
  let longest = 0;
  let failed = null;
  const beats = (async () => {
    while (on && !failed && Date.now() < end) {
      const from = performance.now();
      await ask(c, "element.hitTest", { x: 5, y: 5 }, 10000).catch((e) => {
        if (e.code !== "timeout") failed = e; // one that timed out has taken its whole limit
      });
      longest = Math.max(longest, performance.now() - from);
      await sleep(50);
    }
  })();
  return async () => {
    on = false;
    await beats;
    if (failed) throw failed;
    return Math.round(longest);
  };
}
