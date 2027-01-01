// What menus-edits.mjs puts in the place of menus.test.mjs's JavaScript for the page: the open menus, the menu bar, the
// theme's colours as an add-in's tool window draws them, and the names in a folder of the project.
//
// An item that an IDE lists and does not draw has no bounds, and one that an add-in has hidden may not be listed at all.
// So these give what is drawn, and a test asks whether an item is there.

import { ask } from "../protocol-operate.mjs";
import { pixel, pixels, plainColour, textColour, themeColours } from "./help.mjs";
import { ownElement, plain, projectPaths } from "./kit.mjs";

const centre = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });

/**
 * What the open menu draws, or its submenu, in order: a separator is an "hr", with no place. `checked` is null when the
 * IDE does not say.
 */
export async function items(c, sub = false) {
  const open = (await ask(c, "menu.items")).open[sub ? 1 : 0] ?? [];
  return open.flatMap((i) => {
    if (i.separator) return [{ tag: "hr", text: "" }];
    if (!i.bounds) return [];
    return [{ tag: "div", text: plain(i.text), disabled: !i.enabled, checked: i.checked ?? null, bounds: i.bounds, left: i.bounds.x, top: i.bounds.y, ...centre(i.bounds) }];
  });
}
/** Whether a menu with anything in it is open. */
export const isOpen = async (c) => ((await ask(c, "menu.items")).open[0] ?? []).length > 0;
/** The top left corner of the open menu. */
export async function corner(c) {
  const { nodes } = await ask(c, "element.find", { selector: { role: "menu" }, all: true });
  const shown = nodes.find((n) => n.visible);
  if (!shown) throw new Error("no menu is drawn");
  return { left: shown.bounds.x, top: shown.bounds.y };
}
/** Whether an item draws the colour `css`, as the picture of an add-in's item that is filled with it does. */
export async function draws(c, { bounds: b }, css) {
  return (await pixels(c, { x: b.x, y: b.y, w: Math.floor(b.w), h: Math.floor(b.h) })).includes(plainColour(css));
}
/** What the menu bar shows, in order, each with its middle. */
export const bar = async (c) => (await ask(c, "menu.bar")).items.filter((i) => i.bounds).map((i) => ({ text: plain(i.text), ...centre(i.bounds) }));

/**
 * The theme's name in lower case, its colours for add-ins by the page's names of them, and what the box of the probe's
 * tool window `id` is drawn in: its background, which is --themeAddinBackColor, and its text, --themeAddinForeColor.
 */
export async function theme(c, id, names) {
  const box = await ownElement(c, { toolWindow: id, css: `#${id}Theme` });
  return {
    theme: (await ask(c, "theme.get")).name.toLowerCase(),
    root: await themeColours(c, names.map((n) => n.replace(/^--theme/, ""))),
    box: [await pixel(c, box.bounds.x + 3, box.bounds.y + 3), await textColour(c, box)],
  };
}
/** Colours as `theme` gives them. */
export const colours = (list) => list.map(plainColour);

/** Whether the Project Explorer has a row selected. */
export const anySelected = async (c) => (await ask(c, "explorer.get")).selected.length > 0;
/** The names in a folder of the project, in lower case and in order; null when the project has no such folder. */
export async function folder(c, p) {
  const all = (await projectPaths(c)).map((x) => x.toLowerCase());
  const under = `${p.toLowerCase()}/`;
  const names = all.filter((x) => x.startsWith(under)).map((x) => x.slice(under.length)).filter((x) => x && !x.includes("/"));
  return names.length || all.includes(p.toLowerCase()) ? names.sort() : null;
}
