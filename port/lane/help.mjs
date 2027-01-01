// What help-edits.mjs puts in the place of help.test.mjs's JavaScript for the page: the help add-in's pane, the page in
// its frame, and the box that the add-in puts in Manage Panel Layouts. The detached window is the add-in's own, outside
// the IDE, and its page is read as before.
//
// A colour that the protocol does not name is read from the pixels of a capture, in the form "rgb(r, g, b)".

import { ask, clickAt, ownId, pressKey, typeText } from "../protocol-operate.mjs";
import { readPng } from "../../test/conformance/lib/png.mjs";
import { elementsOf, floatToolWindow, onFrame, panelOf, topRoot, unless } from "./kit.mjs";

const PANE = "tbDocsHelpPane";
const centre = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
const inside = (r, p) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
// the add-in's id of an element of its pane, whatever the IDE puts before the pane's
const idInPane = (n) => new RegExp(`^(?:.*/)?${PANE}/(.+)$`).exec(n?.id ?? "")?.[1] ?? null;

/** The pane's element with one of the add-in's ids, shown or not; null when there is none. */
export const part = async (c, id) =>
  unless(["noSuchElement"], null, async () => (await ask(c, "element.find", { selector: { id: await ownId(c, PANE, id) } })).nodes[0] ?? null);
const paneWindow = async (c) => (await ask(c, "toolWindow.list")).windows.find((w) => w.id === PANE) ?? null;

// ------------------------------------------------------------------ colours

const rgb = (v) => `rgb(${v.join(", ")})`;
const numbers = (css) => css.match(/\d+/g).slice(0, 3).map(Number);
/** A CSS colour, #rgb, #rrggbb or rgb(), as "rgb(r, g, b)"; another text as it is. */
export function plainColour(css) {
  const text = String(css ?? "").trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)?.[1];
  if (hex) return rgb((hex.length === 3 ? [...hex].map((d) => d + d) : hex.match(/../g)).map((d) => parseInt(d, 16)));
  return /^rgb\(/.test(text) ? rgb(numbers(text)) : text;
}
/** Colours of the IDE's theme by their names, which are the page's properties without --theme; "" for one it has not. */
export async function themeColours(c, names) {
  const { colours } = await ask(c, "theme.get");
  return names.map((n) => plainColour(colours[n]));
}
// The pixels of a place, by rows.
export async function pixels(c, { x, y, w, h }) {
  const { png } = await ask(c, "capture.raster", { target: { rect: { x: Math.round(x), y: Math.round(y), w, h } } });
  const p = readPng(Buffer.from(png, "base64"));
  return Array.from({ length: p.width * p.height }, (_, i) => rgb([...p.pixels.subarray(4 * i, 4 * i + 3)]));
}
export const pixel = async (c, x, y) => (await pixels(c, { x, y, w: 1, h: 1 }))[0];
// The colour of the first text that an element draws.
export async function textColour(c, node) {
  const { runs } = await ask(c, "capture.text", { target: { handle: node.handle } });
  return plainColour(runs.find((r) => r.text.trim())?.colour);
}
const near = (a, b) => numbers(a).every((v, i) => Math.abs(v - numbers(b)[i]) <= 3);
// The pane's background, where its bar has nothing: in the corner of the padding.
const background = async (c, wrap) => pixel(c, wrap.bounds.x + 2, wrap.bounds.y + 2);

/** The pane's background, and the colour that the theme has for it. */
export async function paneColours(c) {
  return { theme: (await themeColours(c, ["GeneralPanelBackColor"]))[0], pane: await background(c, await part(c, "helpWrap")) };
}

/**
 * The line of 2 pixels between the results list and what is under it: whether the list shows, the colour the line has
 * to have, the theme's text colour at 40% over the pane's, and the first two pixels under the list or the bar.
 */
export async function separator(c) {
  const [wrap, list, page, summary, button] = [await part(c, "helpWrap"), await part(c, "helpResults"), await part(c, "helpPage"), await part(c, "helpSummary"), await part(c, "helpDetach")];
  const back = await background(c, wrap);
  const text = numbers(await textColour(c, button));
  const want = rgb(numbers(back).map((v, i) => Math.round(0.4 * text[i] + 0.6 * v)));
  const top = list.visible ? list.bounds.y + list.bounds.h : (page.visible ? page : summary).bounds.y;
  return { listShown: list.visible, want, back, line: await pixels(c, { x: centre(wrap.bounds).x, y: top, w: 1, h: 2 }) };
}
/** "" when the line is there under a shown list and not there without one, else what is wrong. */
export function separatorFault({ listShown, want, back, line }) {
  if (near(want, back)) return "the theme's text has the colour of the pane";
  if (listShown) return line.every((p) => near(p, want)) ? "" : `under the list is ${line.join(" and ")}, not ${want}`;
  return line.some((p) => near(p, want)) ? "the line shows without the list" : "";
}

// ------------------------------------------------------------------ the pane

export const themeGroup = async (c) => (await ask(c, "theme.get")).group;
/** The add-in's id of the pane's element that has the focus; null when none has. */
export async function focusedId(c) {
  const w = await paneWindow(c);
  return w ? idInPane((await elementsOf(c, w.root)).find((n) => n.focused)) : null;
}
export const searchValue = async (c) => (await part(c, "helpSearch"))?.properties.value ?? null;
export const isTicked = async (c, id) => (await part(c, id))?.properties.checked ?? null;
/** The text beside a box: what the element that holds the box shows. */
export async function labelOf(c, id) {
  const box = await part(c, id);
  const { nodes, children } = await ask(c, "element.tree", { root: (await paneWindow(c)).root });
  const label = nodes.find((n) => children[n.handle]?.includes(box?.handle));
  return label ? (await elementsOf(c, label.handle)).map((n) => n.text).join("").trim() : null;
}
/**
 * The results list: its height, a row's, the pane's, and whether the list has more rows than it shows, which is when it
 * has a scroll bar; null while it is hidden.
 */
export async function resultsBox(c) {
  const list = await part(c, "helpResults");
  if (!list?.visible) return null;
  const { items, total } = await ask(c, "element.items", { handle: list.handle });
  const row = items.find((i) => i.bounds?.h > 0)?.bounds.h ?? null;
  return { height: list.bounds.h, row, pane: (await part(c, "helpWrap")).bounds.h, scrollbar: row !== null && total * row > list.bounds.h + 1 };
}
/** What shows in place of the page for a name with none; null while the page shows. */
export async function summary(c) {
  const s = await part(c, "helpSummary");
  if (!s?.visible) return null;
  const [declaration = null, description = null, where = null] = (await elementsOf(c, s.handle)).map((n) => n.text.trim()).filter(Boolean);
  return { declaration, description, where, frameHidden: !(await part(c, "helpPage")).visible, browserDisabled: !(await part(c, "helpBrowser")).enabled };
}
/** Whether the summary and the frame show, and whether Open in browser is greyed. */
export const pageState = async (c) => ({
  summary: (await part(c, "helpSummary"))?.visible ?? null,
  frame: (await part(c, "helpPage"))?.visible ?? null,
  browserDisabled: !(await part(c, "helpBrowser"))?.enabled,
});
/** The floating panel that holds the pane, with the size of the IDE's window; null while it does not float. */
export async function floatingBox(c) {
  if (!(await paneWindow(c))) return null;
  const { shown, docked, bounds: b } = await panelOf(c, PANE);
  const { clientSize } = await ask(c, "window.get");
  return shown && !docked ? { left: b.x, top: b.y, width: b.w, height: b.h, page: [clientSize.w, clientSize.h] } : null;
}
/** Moves the floating pane to the right edge of the IDE's window. */
export async function paneAside(c) {
  const b = await floatingBox(c);
  if (b) await floatToolWindow(c, PANE, { ...b, left: b.page[0] - b.width - 4 });
}
/** Whether the pane's own content shows. */
export const paneBody = async (c) => ((await paneWindow(c)) ? { shown: !!(await part(c, "helpWrap"))?.visible } : null);
/** The header that the IDE draws for the pane: its height, and its look as a computed style has it; null when it draws none. */
export async function paneHeader(c) {
  const { bounds } = await panelOf(c, PANE);
  const height = (await ask(c, "element.describe", { handle: (await paneWindow(c)).root })).node.bounds.y - bounds.y;
  const { runs } = await ask(c, "capture.text", { target: { rect: { ...bounds, h: height } } });
  const title = runs.find((r) => r.text.trim() === "TWINBASIC HELP");
  if (!title) return null;
  const backgroundColor = await pixel(c, title.bounds.x + title.bounds.w + 4, centre(title.bounds).y);
  return { height, look: { backgroundColor, color: plainColour(title.colour), fontSize: `${title.font.size}px`, fontWeight: String(title.font.weight) } };
}

// ------------------------------------------------------------------ the settings panel

/** Whether the settings panel, and the shade under it, show. */
export const settings = async (c) => ({ panel: !!(await part(c, "helpSettingsPanel"))?.visible, shade: !!(await part(c, "helpSettingsShade"))?.visible });
/** The bar: its parts in order, and the gear beside the Detach button. */
export async function bar(c) {
  const [holder, gear, detach] = [await part(c, "helpBar"), await part(c, "helpSettings"), await part(c, "helpDetach")];
  const { nodes, children } = await ask(c, "element.tree", { root: holder.handle });
  const edge = ({ bounds: b }) => pixel(c, b.x, centre(b).y);
  return {
    order: children[holder.handle].map((h) => idInPane(nodes.find((n) => n.handle === h))),
    name: gear.name,
    drawn: new Set(await pixels(c, { ...gear.bounds, x: gear.bounds.x + 2, y: gear.bounds.y + 2, w: Math.floor(gear.bounds.w) - 4, h: Math.floor(gear.bounds.h) - 4 })).size > 1,
    sameHeight: gear.bounds.h === detach.bounds.h,
    sameBorder: (await edge(gear)) === (await edge(detach)),
  };
}
/** The settings panel's colours, and those it has to have: the pane's background, and the text and the border of a button of its bar. */
export async function settingsLook(c) {
  const [wrap, panel, detach] = [await part(c, "helpWrap"), await part(c, "helpSettingsPanel"), await part(c, "helpDetach")];
  const edge = ({ bounds: b }) => pixel(c, b.x, centre(b).y);
  return {
    want: { background: await background(c, wrap), color: await textColour(c, detach), border: await edge(detach) },
    got: { background: await pixel(c, panel.bounds.x + 4, panel.bounds.y + 4), color: await textColour(c, panel), border: await edge(panel) },
  };
}
const hit = async (c, p) => {
  const { node, path } = await ask(c, "element.hitTest", p);
  const panel = (await part(c, "helpSettingsPanel")).handle;
  return node.handle === panel || path.includes(panel) ? "panel" : idInPane(node);
};
/** Whether the shade is what a press at a place of the IDE's window lands on. */
export const onShade = async (c, x, y) => (await hit(c, { x, y })) === "helpSettingsShade";
/** Where the gear, the settings panel and the pane are, each [left, top, right, bottom], and what is at the middle of the panel and of the page. */
export async function settingsPlace(c) {
  const [gear, panel, wrap, row, page] = [await part(c, "helpSettings"), await part(c, "helpSettingsPanel"), await part(c, "helpWrap"), await part(c, "helpHoverLabel"), await part(c, "helpPage")];
  const box = ({ bounds: b }) => [b.x, b.y, b.x + b.w, b.y + b.h].map(Math.round);
  return {
    gear: box(gear), panel: box(panel), wrap: box(wrap), row: inside(panel.bounds, centre(row.bounds)),
    panelHit: await hit(c, centre(panel.bounds)), pageHit: await hit(c, centre(page.bounds)),
  };
}

// ------------------------------------------------------------------ the page in the pane's frame

// The pane's frame, and a method of its browser; the codes of a page that is being replaced.
const frame = async (c) => {
  const host = await part(c, "helpPage");
  const f = host && (await ask(c, "web.frames")).frames.find((x) => x.host === host.handle);
  return f && f.url && f.url !== "about:blank" ? f : null;
};
const GOING = ["refused", "noSuchElement", "stale"];
// What `work` reads of the frame's page; `read(css)` is the browser's node for an element there, 0 for none.
async function inFrame(c, work) {
  const f = await frame(c);
  if (!f) return null;
  return unless(GOING, null, async () => {
    const tools = (method, params = {}) => onFrame(c, f, method, params);
    await tools("DOM.enable");
    const { root } = await tools("DOM.getDocument");
    const read = async (selector) => (await tools("DOM.querySelector", { nodeId: root.nodeId, selector })).nodeId;
    return work({ f, root, tools, read });
  });
}
const FOOTER = "footer[role=contentinfo]";
/** The page in the frame: its whole URL, a number that is the document's own, and whether it is there to its footer. Null with none, or while one is replaced. */
export const framePage = (c) => inFrame(c, async ({ root, read }) => ({ url: root.documentURL, document: root.backendNodeId, ready: !!(await read(FOOTER)) }));
/** The URL of the page in the frame, null with none: the page's own and not the src that the add-in gave, the same until a link is followed. */
export const frameUrl = async (c) => (await framePage(c))?.url ?? null;
/** Whether two URLs are one page: a server can add a slash at the end of a folder's path, or take it off. */
export const samePage = (a, b) => [a, b].map((u) => u.replace(/\/(?=[?#]|$)/, "")).every((u, _, [first]) => u === first);
// An element's computed style there, by name.
async function styleOf(tools, nodeId) {
  await tools("CSS.enable");
  return Object.fromEntries((await tools("CSS.getComputedStyleForNode", { nodeId })).computedStyle.map((p) => [p.name, p.value]));
}
/** How the page shows the site's chrome: the display of each part, "missing" for one it has not. */
export const chrome = (c) =>
  inFrame(c, async ({ tools, read }) => {
    const out = {};
    for (const [name, css] of Object.entries({ sidebar: ".side-bar", header: ".main-header", breadcrumbs: ".breadcrumb-nav", footer: FOOTER })) {
      const nodeId = await read(css);
      out[name] = nodeId ? (await styleOf(tools, nodeId)).display : "missing";
    }
    return out;
  });
/** What the page shows of the theme, as the test's DOCS_STATE has it; `prefers` is the scheme that preferScheme gave the frame. */
export const docsState = (c, prefers) =>
  inFrame(c, async ({ root, tools, read }) => {
    const { attributes } = await tools("DOM.getAttributes", { nodeId: await read("html") });
    const [r, g, b] = numbers((await styleOf(tools, await read("body")))["background-color"]);
    const { pathname, search } = new URL(root.documentURL);
    const at = (name) => attributes.findIndex((a, i) => i % 2 === 0 && a === name);
    return {
      url: pathname + search,
      ready: !!(await read(FOOTER)),
      theme: at("data-theme") < 0 ? null : attributes[at("data-theme") + 1],
      pane: at("data-pane") >= 0,
      background: 0.299 * r + 0.587 * g + 0.114 * b < 128 ? "dark" : "light",
      prefers,
    };
  });
/** Has the frame prefer a colour scheme; its own again with null. */
export async function preferScheme(c, scheme) {
  const f = await frame(c);
  if (f) await onFrame(c, f, "Emulation.setEmulatedMedia", { features: scheme ? [{ name: "prefers-color-scheme", value: scheme }] : [] });
}
/** Clicks an element of the page in the frame, a link for one. */
export async function clickInFrame(c, css) {
  const at = await inFrame(c, async ({ f, tools, read }) => {
    const nodeId = await read(css);
    if (!nodeId) return null;
    const { border } = (await tools("DOM.getBoxModel", { nodeId })).model;
    return { x: f.bounds.x + (border[0] + border[4]) / 2, y: f.bounds.y + (border[1] + border[5]) / 2 };
  });
  if (!at) throw new Error(`the page in the frame has no ${css}`);
  await clickAt(c, at.x, at.y);
}

// ------------------------------------------------------------------ Manage Panel Layouts, with the add-in's editor

const shownInDialog = async (c) => (await elementsOf(c, await topRoot(c))).filter((n) => n.visible);
// What the add-in's box shows, from its title on; [] when it is not there.
async function helpBoxNodes(c) {
  const nodes = await shownInDialog(c);
  const at = nodes.findIndex((n) => n.text.trim() === "With the Help Add-In");
  return at < 0 ? [] : nodes.slice(at);
}
const PLACE = ["Left", "Top", "Width", "Height"];
// The box after one of the four words, level with it.
function numberBox(nodes, word) {
  const label = nodes.find((n) => n.text.trim() === word);
  return label && nodes.slice(nodes.indexOf(label)).find((n) => n.role === "textBox" && n.bounds.x >= label.bounds.x);
}
/** The box: which of its two buttons is pressed, and the four numbers; null when the dialog does not show it. */
export async function layoutBox(c) {
  const nodes = await helpBoxNodes(c);
  if (nodes.length === 0) return null;
  return {
    pressed: nodes.filter((n) => n.role === "button" && n.states.includes("pressed")).map((n) => n.text.trim()),
    place: PLACE.map((w) => Number(numberBox(nodes, w)?.properties.value)),
  };
}
/** Gives one of the four numbers as a user does. */
export async function setPlace(c, word, value) {
  const box = numberBox(await helpBoxNodes(c), word);
  if (!box) throw new Error(`the help's box has no ${word}`);
  await ask(c, "element.click", { handle: box.handle });
  await pressKey(c, "a", { ctrl: true });
  await typeText(c, String(value));
  await pressKey(c, "Tab");
}
/** Clicks the X of a layout in the dialog's list: the nearest element with no text at the right of its name. */
export async function deleteLayout(c, name) {
  const nodes = await shownInDialog(c);
  const label = nodes.find((n) => n.text.trim() === name);
  const { y } = label ? centre(label.bounds) : {};
  const [icon] = nodes
    .filter((n) => label && n !== label && !n.text.trim() && n.role !== "textBox" && n.bounds.x > label.bounds.x && n.bounds.h <= 2 * label.bounds.h && y >= n.bounds.y && y <= n.bounds.y + n.bounds.h)
    .sort((a, b) => a.bounds.x - b.bounds.x);
  if (!icon) throw new Error(`the layout ${name} has no X`);
  await ask(c, "element.click", { handle: icon.handle });
}
/** The layout's own text, in the dialog's text box, shown or not. */
export async function layoutText(c) {
  const box = (await elementsOf(c, await topRoot(c))).find((n) => n.role === "textBox" && /^\s*\{/.test(n.properties.value ?? ""));
  if (!box) throw new Error("the dialog holds no layout's text");
  return JSON.parse(box.properties.value);
}
