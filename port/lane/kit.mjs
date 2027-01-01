// What the shared kits of the documentation's lane tests (test/ide/building-kit.mjs, projects-kit.mjs and
// starting-kit.mjs) read from the page and put in it, over the protocol. port/lane/kit-edits.mjs puts these
// in the kits, which import this module as "port:kit.mjs" (port/over-protocol.mjs).
//
// THE GUARD. A kit wraps the page's own functions, so that no picker opens, nothing is run or fetched, and
// each is recorded. Over the protocol the IDE does that itself (configure's `network: "record"`, `shell:
// "intercept"`, the private clipboard and the registry tree, all defaults), and the records are its events.
// guard() subscribes to them and answers each picker as it opens, from what setAnswer gave: every time, as
// the page's guard does, and with Cancel when nothing was given. A message box is left to the test.
//
// The New / Open Project dialog's section and focus, a picker's fileName and the state dropTarget are protocol
// 1.7's. Read from SPEC.md, and seen on no IDE: the window's title begins with the project's file name, as
// the title drawn in the page does.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { answerMessageBox, ask, clickAt, command, elementRect, listViewItems, notifications, ownId, pressKey, typeText } from "../protocol-operate.mjs";
import { nextIde } from "./next.mjs";

export { nextIde };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const centre = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
const holds = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

// The answer of `work`, or `otherwise` when the IDE answers one of these codes.
export async function unless(codes, otherwise, work) {
  try {
    return await work();
  } catch (e) {
    if (codes.includes(e.code)) return otherwise;
    throw e;
  }
}

/** Runs `work` until its answer is truthy, or `ms` have passed; its last answer. */
async function until(work, ms) {
  for (const end = Date.now() + ms; ; await sleep(100)) {
    const v = await work();
    if (v || Date.now() >= end) return v;
  }
}

// ------------------------------------------------------------------ the guard and what it recorded

const EVENTS = [
  "dialog.opened", "network.requested", "shell.requested", "ide.internalError", "ide.exitRequested", "notification.shown",
  "registry.changed", "project.opening", "project.closed", "compiler.services",
];

/** The page's name of a picker, as hostAppObject has it: OpenProject for openProject. */
const pickerName = (p) => p[0].toUpperCase() + p.slice(1);
const isPicker = (d) => d.kind === "native" && d.picker !== "messageBox";

/** Records what the IDE does from now on, and answers its pickers. With `hold`, each project open is cancelled. */
export async function guard(c, { hold = false } = {}) {
  if (c.guard) return true;
  await ask(c, "subscribe", { events: EVENTS.filter((e) => c.caps.has(e)) });
  const client = c.ide.c;
  const g = { log: client.log, from: client.log.length, seen: client.log.length, at: {}, answers: {}, given: new Map(), failed: [] };
  c.guard = g;
  const act = (method, params) => ask(c, method, params).catch((e) => g.failed.push(e.message));
  const look = () => {
    for (; g.seen < g.log.length; g.seen++) {
      const { event, params } = g.log[g.seen];
      if (event === "dialog.opened" && isPicker(params.dialog)) {
        const { handle, picker } = params.dialog;
        const set = g.answers[pickerName(picker)];
        const path = (Array.isArray(set) ? set.shift() : set) ?? "";
        g.given.set(handle, path);
        act("dialog.answer", path ? { handle, path } : { handle });
      } else if (event === "project.opening" && hold) act("project.cancel", {});
    }
  };
  client.waiters.add(look); // called after each read of the pipe
  return true;
}

// What `pick` makes of each event since `what` was last read; `keep` leaves them to be read again.
function recorded(c, what, pick, { keep = false } = {}) {
  const g = c.guard;
  if (!g) throw new Error("the test read what the guard records before guard()");
  if (g.failed.length) throw new Error(`the guard could not answer the IDE: ${g.failed.join("; ")}`);
  const from = g.at[what] ?? g.from;
  if (!keep) g.at[what] = g.log.length;
  return g.log.slice(from).flatMap((m) => (m.event ? pick(m.event, m.params) : []));
}

export const setAnswer = async (c, name, value) => {
  c.guard.answers[name] = value;
  return true;
};

const shellText = (p) => p.command ?? p.url ?? "";
/** Each picker, with the file name it offers, and each command or link the IDE would run, as [name, args, answer]. */
export const hostCalls = async (c) =>
  recorded(c, "hostCalls", (event, p) => {
    if (event === "dialog.opened" && isPicker(p.dialog)) {
      const { fileName } = p.dialog.pickerArgs ?? {};
      return [[pickerName(p.dialog.picker), fileName === undefined ? [] : [fileName], c.guard.given.get(p.dialog.handle) ?? ""]];
    }
    return event === "shell.requested" ? [["Shell", [shellText(p)], ""]] : [];
  });
/** Each picker, as [name, [title, filter], answer]. */
export const pickers = async (c) =>
  recorded(c, "pickers", (event, p) => {
    if (event !== "dialog.opened" || !isPicker(p.dialog)) return [];
    const { title = "", filter = "" } = p.dialog.pickerArgs ?? {};
    return [[pickerName(p.dialog.picker), [title, filter], c.guard.given.get(p.dialog.handle) ?? ""]];
  });
export const shells = async (c) => recorded(c, "shells", (event, p) => (event === "shell.requested" ? [shellText(p)] : []), { keep: true });
export const requests = async (c, re) =>
  recorded(c, "requests", (event, p) => (event === "network.requested" && re.test(p.url) ? [p.url.replace(/\?.*/, "?...")] : []), { keep: true });
export const internalErrors = async (c) => recorded(c, "errors", (event, p) => (event === "ide.internalError" ? [p.message] : []));
export const messages = async (c) => recorded(c, "messages", (event, p) => (event === "notification.shown" ? [flat(p.text)] : []));

const KEPT = /^(NEWFRONTPAGE|OBJECT_BROWSER|LICENCEAGREEMENTV3|ALLOWERRORREPORTINGV3)$/;
/** The IDE's own settings written into the registry tree, each [name, value]. */
export const settingSaves = async (c) =>
  recorded(c, "saves", (event, p) =>
    event === "registry.changed" && /\\twinBASIC_IDE(?:\\|$)/i.test(p.key) && p.value !== null
      ? [[p.name, KEPT.test(p.name) ? String(p.value.data ?? p.value).slice(0, 200) : "(value not kept)"]]
      : [],
  );

/** How many times the IDE has saved its options, the value GENERAL, since guard(). */
export const optionSaves = async (c) =>
  recorded(
    c,
    "optionSaves",
    (event, p) => (event === "registry.changed" && /\\twinBASIC_IDE$/i.test(p.key) && p.name === "GENERAL" && p.value !== null ? [1] : []),
    { keep: true },
  ).length;

/** What the IDE did, in order, by starting-kit.mjs's words. */
export const happened = async (c) =>
  recorded(c, "events", (event, p) => {
    if (event === "dialog.opened" && isPicker(p.dialog)) return [`dialog ${pickerName(p.dialog.picker)}`];
    if (event === "project.opening") return [`open ${p.path}`];
    if (event === "project.closed") return ["call closeProjectNow"];
    if (event === "notification.shown") return [`msgBox ${flat(p.text).slice(0, 200)}`];
    return event === "ide.exitRequested" ? ["host Exit"] : [];
  });

// ------------------------------------------------------------------ dialogs

const dialogs = async (c) => (await ask(c, "dialog.list")).dialogs;

/** The IDE's own boxes; `text` is all a box shows, its title and its buttons too, on one line. */
export const boxes = async (c) =>
  (await dialogs(c))
    .filter((d) => d.kind !== "native")
    .map((d) => {
      const buttons = d.buttons.map((b) => b.caption.trim()).filter(Boolean);
      return { title: flat(d.title), text: flat([d.title, d.text, ...buttons].join(" ")), buttons };
    });

export async function answer(c, caption) {
  await answerMessageBox(c, caption);
  await sleep(500);
}

/** The system's message boxes, the compiler's among them, oldest first. */
export const nativeBoxes = async (c) =>
  (await dialogs(c))
    .filter((d) => d.kind === "native" && d.picker === "messageBox")
    .map((d) => ({ handle: d.handle, title: d.title, texts: [d.text], buttons: d.buttons.map((b) => ({ text: b.caption.trim() })) }));

export async function pressNative(c) {
  const [b] = await nativeBoxes(c);
  if (!b) return false;
  await ask(c, "dialog.answer", { handle: b.handle, button: b.buttons[0].text });
  await sleep(500);
  return true;
}

const topDialog = async (c) => {
  const d = (await dialogs(c)).findLast((x) => x.kind !== "native");
  if (!d) throw new Error("no dialog is up");
  return d;
};

// The handle of a dialog's element, for what is asked of its elements. SPEC.md types the dialog's own handle as
// an element's, but tblaunch 81.0 numbers its dialogs apart, so the element is the one of role `dialog` that is
// where the dialog is; the dialog's own handle when there is none.
async function rootOfDialog(c, d) {
  if (!d.bounds) return d.handle;
  const found = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "dialog" }, all: true })).nodes);
  const near = (n) => ["x", "y", "w", "h"].every((k) => Math.abs(n.bounds[k] - d.bounds[k]) <= 1);
  return found.findLast((n) => n.visible && near(n))?.handle ?? d.handle;
}
export const topRoot = async (c) => rootOfDialog(c, await topDialog(c));

/** Click the element of the dialog on top that shows `text`. */
export async function clickInDialog(c, text) {
  await ask(c, "element.click", { selector: { within: await topRoot(c), text } });
  await sleep(250);
}

// The tick box of the row that `label` is in: the row is the elements beside it, in tree order, that are level
// with it. A row can have check boxes of its own further right, as a reference has for ActiveX controls, so the
// box is the leftmost one: an embedded package that is ticked has a second tick after its name, in the column
// Location. tblaunch 81.0 gives the box of a reference as a panel with no state: the
// row's first element, when no check box is there.
function tickBox(nodes, label) {
  const { y } = centre(label.bounds);
  const level = ({ bounds: b }) => y >= b.y && y <= b.y + b.h && b.h < 3 * label.bounds.h;
  const before = [];
  for (let i = nodes.indexOf(label) - 1; i >= 0 && level(nodes[i]); i--) before.push(nodes[i]);
  const left = before.filter((n) => n.bounds.x < label.bounds.x);
  return left.findLast((n) => n.role === "checkBox") ?? left.at(-1) ?? null;
}

/** Click the tick box in the row of the dialog on top that shows `text`, or a text that a RegExp matches. */
export async function tickRow(c, text) {
  const nodes = (await elementsOf(c, await topRoot(c))).filter((n) => n.visible);
  const label = nodes.find((n) => (text instanceof RegExp ? text.test(n.text) : n.text.trim() === text));
  if (!label) throw new Error(`the dialog on top has no row ${text}`);
  const box = tickBox(nodes, label);
  if (!box) throw new Error(`the row ${text} has no check box`);
  await ask(c, "element.click", { handle: box.handle });
  await sleep(500);
}

/** The rows of the dialog on top with a text that `re` matches: all that each shows, from left to right. */
export async function rowTexts(c, re) {
  const shown = (await elementsOf(c, await topRoot(c))).filter((n) => n.visible && n.text.trim());
  const level = ({ y, h }, n) => centre(n.bounds).y >= y && centre(n.bounds).y <= y + h;
  return shown
    .filter((n) => re.test(n.text))
    .map((n) => flat(shown.filter((x) => level(n.bounds, x)).sort((a, b) => a.bounds.x - b.bounds.x).map((x) => x.text).join(" ")));
}

/** Whether Project Settings is up: the box with an Apply Changes button. */
const isSettings = (d) => d.buttons.some((b) => b.caption.trim() === "Apply Changes");
export const settingsOpen = async (c) => (await dialogs(c)).some(isSettings);
// The row of Project Settings with this label; null when the box is not up, or has no such row.
async function settingRow(c, label) {
  const box = (await dialogs(c)).findLast(isSettings);
  const field = box?.fields.find((f) => f.label.split("\n")[0].trim().toLowerCase() === label.toLowerCase());
  return field ? { handle: box.handle, field } : null;
}
// Whether the References page of Project Settings is drawn, and all it holds, its hidden lists too.
async function referencesPage(c) {
  const box = (await dialogs(c)).findLast(isSettings);
  const nodes = box ? await unless(["stale"], [], async () => elementsOf(c, await rootOfDialog(c, box))) : [];
  return { drawn: nodes.some((n) => n.visible && n.text.trim() === "Available Packages"), all: JSON.stringify(nodes.map((n) => [n.text, n.visible])) };
}
// Waits until the page is drawn and has not changed for `quietMs`: its lists arrive one after another, and the
// box is up, with nothing drawn, for some seconds before the first.
async function referencesSettled(c, { quietMs, timeout }) {
  let was = null;
  let since = 0;
  const settled = await until(async () => {
    const { drawn, all } = await referencesPage(c);
    if (!drawn || all !== was) [was, since] = [drawn ? all : null, Date.now()];
    return was !== null && Date.now() - since >= quietMs;
  }, timeout);
  if (!settled) throw new Error("the References page never finished loading");
}
/** Opens Project Settings on the References page, and waits until its lists have loaded. */
export async function openReferences(c, { quietMs = 2000, timeout = 60000 } = {}) {
  await command(c, "tbProject_ShowReferences");
  await referencesSettled(c, { quietMs, timeout });
}
/** Clicks the tick box of the package whose row, in the list that the References page shows, has a text with `name` in it. */
export async function tickReference(c, name, { quietMs = 2000, timeout = 30000 } = {}) {
  await referencesSettled(c, { quietMs, timeout });
  await tickRow(c, new RegExp(name));
  await sleep(1000);
}
// The rows of the list that the References page shows, each with its texts and its tick box: a `checkBox` that says
// whether it is `checked`, which tblaunch gives from 82.0 on. In Enabled Libraries the cell of the tick holds the grip that
// the row is dragged by too, and tblaunch 85.0 gives it as a panel with no state. That list has the references that
// are enabled, so its rows are `ticked`, and `goes`: an untick takes the row out of it.
const GRIP = "\u283f";
async function packageRows(c) {
  const box = (await dialogs(c)).findLast(isSettings);
  if (!box) throw new Error("Project Settings is not up");
  // `stale`: the page was drawn again since its dialog was read
  const nodes = (await unless(["stale"], [], async () => elementsOf(c, await rootOfDialog(c, box)))).filter((n) => n.visible);
  const rows = new Map();
  for (const n of nodes) {
    const text = n.role === "checkBox" ? "" : flat(n.text);
    const tick = text && tickBox(nodes, n);
    const goes = tick?.role === "panel" && nodes[nodes.indexOf(tick) + 1]?.text === GRIP;
    if (tick?.role !== "checkBox" && !goes) continue;
    if (!rows.has(tick.handle)) rows.set(tick.handle, { handle: tick.handle, ticked: goes || !!tick.properties?.checked, goes, texts: [] });
    rows.get(tick.handle).texts.push(text);
  }
  return [...rows.values()];
}
/** The rows of the list that the References page shows, those with the text `name` alone when it is given: { ticked, texts }. */
export const packagesShown = async (c, name) =>
  (await packageRows(c)).filter((r) => name === undefined || r.texts.includes(name)).map(({ ticked, texts }) => ({ ticked, texts }));
/**
 * Clicks the tick box of the package that is `ticked` or not and whose row, in the list that the References page shows,
 * has a text with `name` in it. Throws unless that row's tick alone has changed, or that row alone has gone from Enabled Libraries.
 */
export async function toggleReference(c, name, { ticked, quietMs = 2000, timeout = 30000 }) {
  await referencesSettled(c, { quietMs, timeout });
  const before = await packageRows(c);
  const at = before.findIndex((r) => r.ticked === ticked && r.texts.some((t) => t.includes(name)));
  const told = (rows) => JSON.stringify(rows.filter((r) => r.ticked || r.texts.some((t) => t.includes(name))).map(({ ticked: on, texts }) => [on, ...texts]));
  if (at < 0) throw new Error(`the list shown has no ${ticked ? "ticked" : "unticked"} row for ${name}: ${told(before)}`);
  await ask(c, "element.click", { handle: before[at].handle });
  await sleep(1500);
  const after = await packageRows(c);
  const ticks = (rows) => JSON.stringify(rows.map((r) => [r.ticked, ...r.texts]));
  const wanted = before[at].goes ? before.filter((_, i) => i !== at) : before.map((r, i) => (i === at ? { ...r, ticked: !ticked } : r));
  if (ticks(after) !== ticks(wanted)) {
    throw new Error(`after the click on ${name} the rows are ${told(after)}, where they were ${told(before)}`);
  }
}
/**
 * Imports a .twinpack with the button of Available Packages, the list that has to be shown: the compiler's answer to the
 * import, { success, body }, or null when none has come within `timeout`.
 */
export async function importPackage(c, file, { timeout = 10000 } = {}) {
  const { log } = c.ide.c;
  await ask(c, "subscribe", { events: ["compiler.request", "compiler.response"] });
  // the answer's body is wanted for this alone: every file that the compiler reads would be in the events too
  await ask(c, "compiler.tapDetail", { on: true });
  try {
    const from = log.length;
    await ask(c, "dialog.queueAnswer", { picker: "openPackage", answer: file });
    await clickInDialog(c, "Import from file...");
    return await until(() => {
      const since = log.slice(from);
      const sent = since.find((m) => m.event === "compiler.request" && m.params.method === "importPackage")?.params;
      const got = sent && since.find((m) => m.event === "compiler.response" && m.params.channel === sent.channel && m.params.id === sent.id)?.params;
      return got ? { success: got.ok, body: got.body } : null;
    }, timeout);
  } finally {
    await ask(c, "compiler.tapDetail", { on: false });
  }
}
/** The ids of the references that the project's settings hold, as they were last applied, in order. */
export const references = async (c) => (await projectSettings(c))["project.references"].map((r) => r.id);
/** The boxes that ask or tell something: not Project Settings, nor one that shows progress. */
export const questions = async (c) => (await dialogs(c)).filter((d) => d.kind === "messageBox" || d.kind === "native").map((d) => flat(`${d.title} ${d.text}`));

/** What a row of Project Settings shows as its value; null when the box is not up, or has no such row. */
export const settingShown = async (c, label) => (await settingRow(c, label))?.field.value ?? null;
/** Chooses a value in a row of Project Settings, as a person does in its list. */
export async function chooseSetting(c, label, value) {
  const row = await settingRow(c, label);
  if (!row) throw new Error(`Project Settings has no row ${label}`);
  await ask(c, "dialog.setField", { handle: row.handle, field: row.field.id, value });
}
/** Whether the button `caption` of the dialog on top can be pressed. */
export async function buttonEnabled(c, caption) {
  const b = (await topDialog(c)).buttons.find((x) => x.caption.trim() === caption);
  if (!b) throw new Error(`the dialog on top has no button ${caption}`);
  return b.enabled;
}
/** Close the dialog on top as the X of its title bar does. */
export async function closeBox(c) {
  await ask(c, "dialog.close", { handle: (await topDialog(c)).handle });
  await sleep(1200);
}
/** Click near the right end of the text box, in the dialog on top, whose text begins with `start`. */
export async function clickBoxHolding(c, start) {
  const within = await topRoot(c);
  const { nodes } = await ask(c, "element.find", { selector: { within, role: "textBox" }, all: true });
  const box = nodes.find((n) => String(n.properties?.value ?? "").startsWith(start));
  if (!box) throw new Error(`no text box holds ${start}`);
  const { bounds } = await ask(c, "element.scrollIntoView", { handle: box.handle });
  await clickAt(c, bounds.x + bounds.w - 10, centre(bounds).y);
}

/** The boxes with one button, an alert of the page's among them: the text of each, once its button is pressed. */
export async function alerts(c) {
  const said = [];
  const one = async () => (await dialogs(c)).findLast((d) => !isPicker(d) && d.buttons.length === 1);
  for (let d = await until(one, 3000); d; d = await one()) {
    said.push(flat(d.text));
    await ask(c, "dialog.answer", { handle: d.handle, button: d.buttons[0].caption.trim() });
    await sleep(500);
  }
  return said;
}

/** The texts of the boxes with one button that are up now, which are left up. */
export const alertsShown = async (c) => (await dialogs(c)).filter((d) => !isPicker(d) && d.buttons.length === 1).map((d) => flat(d.text));

const LINK_TITLES = ["Store as Linked File", "Change Link"];
/** The dialog that links a file, as projects-linked.test.mjs reads it; null when it is not up. */
export async function linkDialog(c) {
  const d = (await dialogs(c)).findLast((x) => x.kind !== "native");
  if (!d) return null;
  const nodes = (await elementsOf(c, await rootOfDialog(c, d))).filter((n) => n.visible);
  const texts = nodes.map((n) => flat(n.text)).filter(Boolean);
  const labels = texts.filter((t) => /^(?:New linked file|File|Resolved file) location$/.test(t));
  if (labels.length !== 2) return null;
  return {
    title: [flat(d.title), ...texts].find((t) => LINK_TITLES.includes(t)) ?? null,
    labels,
    input: nodes.find((n) => n.role === "textBox")?.properties.value ?? null,
    preview: texts[texts.indexOf("Resolved file location") + 1] ?? null,
    buttons: d.buttons.map((b) => b.caption.trim()).filter(Boolean),
  };
}

// The first text field of the dialog on top: Project Name in New Project Options.
const nameField = async (c) => {
  const f = (await topDialog(c)).fields.find((x) => x.kind === "text");
  if (!f) throw new Error("the dialog on top has no text field");
  return f;
};
export const nameBox = async (c) => (await nameField(c)).value;
export async function selectName(c) {
  const p = centre((await nameField(c)).bounds);
  await clickAt(c, p.x, p.y);
  await pressKey(c, "a", { ctrl: true });
}
export const fieldLabels = async (c) => (await topDialog(c)).fields.map((f) => f.label.split("\n")[0].trim());

// ------------------------------------------------------------------ menus, elements, waits

/** An item of a menu of the bar, by the start of its text. */
export async function menu(c, root, item) {
  const { items } = await ask(c, "menu.open", { path: [root] });
  const found = items.find((i) => plain(i.text).startsWith(item));
  if (!found) throw new Error(`the ${root} menu has no item ${item}: ${items.map((i) => i.text).join(" | ")}`);
  await ask(c, "menu.invoke", { path: [root, found.text] });
  await sleep(600);
}
// A menu item's text without its mnemonic marker (SPEC.md section 5.4).
export const plain = (text) => flat(text.replace(/&(&?)/g, "$1"));

/** The text of the item of a bar's menu that `re` matches; null when none does. The menu is left closed. */
export async function menuText(c, root, re) {
  const { items } = await ask(c, "menu.open", { path: [root] });
  await ask(c, "menu.close");
  return items.map((i) => plain(i.text)).find((t) => re.test(t)) ?? null;
}

export async function clickText(c, text, { startsWith = false } = {}) {
  await ask(c, "element.click", { selector: startsWith ? { textStartsWith: text } : { text } });
  await sleep(600);
}

/** The items of the open context menu, or of its submenu, where they are, each with whether it is ticked. */
export const menuItems = async (c, sub = false) =>
  ((await ask(c, "menu.items")).open[sub ? 1 : 0] ?? [])
    .filter((i) => !i.separator && i.bounds)
    .map((i) => ({ cls: i.enabled ? "" : "contextMenuItemDisabled", text: flat(`${plain(i.text)} ${i.keys ?? ""}`), ticked: !!i.checked, ...centre(i.bounds), w: i.bounds.w, left: i.bounds.x }));
/** The items of the open submenu, each with whether it is ticked. */
export const submenuTicks = async (c) =>
  ((await ask(c, "menu.items")).open[1] ?? []).filter((i) => !i.separator && i.bounds).map((i) => [plain(i.text), !!i.checked]);
export const menuOpen = async (c) => (await ask(c, "menu.items")).open.length > 0;
/**
 * The middle of the ... icon in the header of the panel whose title `re` matches; null when the header shows none. The icon has no
 * name, text or command, so it is the nearest such button at the title's right, level with it and in what holds the title.
 */
export async function panelMenuIcon(c, re) {
  const { nodes, children } = await ask(c, "element.tree");
  const title = nodes.find((n) => n.visible && n.role !== "button" && re.test(n.text.trim()));
  const holder = title && Object.keys(children).find((h) => children[h].includes(title.handle));
  if (!holder) return null;
  const { y } = centre(title.bounds);
  const [icon] = (await elementsOf(c, Number(holder)))
    .filter((n) => n.visible && n.role === "button" && !n.name && !n.text && !n.properties.command && n.bounds.w > 0)
    .filter((n) => n.bounds.x > title.bounds.x && y >= n.bounds.y && y <= n.bounds.y + n.bounds.h)
    .sort((a, b) => a.bounds.x - b.bounds.x);
  return icon ? centre(icon.bounds) : null;
}

/** Whether a text box has the focus: the box that renames a row, after F2. */
export const textBoxFocused = async (c) =>
  unless(["noSuchElement"], false, async () =>
    (await ask(c, "element.find", { selector: { role: "textBox" }, all: true })).nodes.some((n) => n.focused && n.visible),
  );

/** The text box that has the focus, as {value, focused}; null when none has. */
export async function focusedBox(c) {
  const nodes = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "textBox" }, all: true })).nodes);
  const box = nodes.find((n) => n.focused && n.visible);
  return box ? { value: box.properties.value, focused: true } : null;
}

// What the tooltip shown says, or null when there is none.
async function tooltip(c) {
  const nodes = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "tooltip" }, all: true })).nodes);
  const shown = nodes.find((n) => n.visible);
  if (!shown) return null;
  if (shown.text.trim()) return shown.text.trim();
  return (await elementsOf(c, shown.handle)).map((n) => n.text).filter((t) => t.trim()).join("\n").trim() || null;
}
/** Whether the editor's signature help is expanded; throws when none shows. */
export async function signatureExpanded(c) {
  const { signatureHelp } = await ask(c, "editor.widgets");
  if (!signatureHelp) throw new Error("no signature help shows");
  if (signatureHelp.expanded === undefined) throw new Error("the IDE does not say whether signature help is expanded, which is protocol 1.12's");
  return signatureHelp.expanded;
}

/** The mouse off the tree, and no tooltip left that would cover the row clicked next. */
export async function mouseAway(c) {
  await ask(c, "input.pointer", { action: "move", x: 5, y: 500 });
  await until(async () => (await tooltip(c)) === null, 3000);
  await sleep(200);
}

/**
 * Leaves the keyboard focus on nothing, so that a key reaches the IDE alone: when an element has it, by a press where the
 * status bar is empty, in the widest gap between its fields. Whether nothing has it then.
 */
export async function focusNothing(c, { timeout = 3000 } = {}) {
  const read = async () => (await ask(c, "element.tree")).nodes;
  const none = (nodes) => !nodes.some((n) => n.focused && n.role !== "window");
  const nodes = await read();
  if (none(nodes)) return true;
  const bar = nodes.find((n) => n.role === "statusBar" && n.visible)?.bounds;
  if (!bar) throw new Error("the IDE shows no status bar to press");
  const fields = nodes.filter((n) => n.role === "statusField" && n.visible && n.bounds.w > 0).map((n) => n.bounds).sort((a, b) => a.x - b.x);
  let from = bar.x;
  let gap = { x: 0, w: 0 };
  for (const f of [...fields, { x: bar.x + bar.w, w: 0 }]) {
    if (f.x - from > gap.w) gap = { x: from, w: f.x - from };
    from = Math.max(from, f.x + f.w);
  }
  if (gap.w < 4) throw new Error("the status bar has no empty place to press");
  await clickAt(c, gap.x + gap.w / 2, bar.y + bar.h / 2);
  return until(async () => none(await read()), timeout);
}

/** Whether the conditions hold now, or do within `timeout`. */
export const idle = async (c, conditions, { quietMs = 0, timeout = 1000 } = {}) => (await ask(c, "wait.idle", { for: conditions, quietMs }, timeout)).idle;

// ------------------------------------------------------------------ the project and its explorer

export const projectSettings = async (c) => unless(["noProject"], null, async () => (await ask(c, "project.settings")).settings);
export async function projectState(c) {
  const p = await ask(c, "project.get");
  return { dirty: p.dirty, tx: p.unsavedTransactions, path: p.path };
}
/** Every file and folder of the project, as paths; [] with none open. */
export const projectPaths = async (c) => unless(["noProject"], [], async () => (await ask(c, "project.files")).items.map((i) => i.path));
export const exists = async (c, p) => (await projectPaths(c)).some((x) => x.toLowerCase() === p.toLowerCase());
/** A file as the IDE holds it, as text; null when the project has none of that path. */
export const fileText = async (c, path) =>
  unless(["noSuchElement"], null, async () => {
    const r = await ask(c, "project.readFile", { path });
    return r.text ?? Buffer.from(r.data, "base64").toString("utf8");
  });

/** The explorer's rows, those under a closed folder only with `all`. */
export async function rows(c, { all = false } = {}) {
  const e = await unless(["noProject"], { rows: [], selected: [] }, () => ask(c, "explorer.get"));
  const selected = new Set(e.selected);
  const walk = (items) =>
    items.flatMap((i) => {
      const folder = i.data.type === "folder" || !!i.children?.length;
      const row = { path: i.data.path, name: i.text, folder, collapsed: folder && !i.expanded, sel: selected.has(i.data.path), shown: i.visible };
      return [row, ...(i.children && (all || i.expanded) ? walk(i.children) : [])];
    });
  return walk(e.rows);
}

/** Where to press a row, scrolled into view; null when it is under a closed folder, or is not there. */
export async function nodeAt(c, p) {
  if (!(await rows(c)).some((r) => r.path.toLowerCase() === p.toLowerCase())) return null;
  const { bounds: b } = await ask(c, "explorer.reveal", { path: p });
  return b && b.w ? { x: b.x + Math.min(b.w / 2, 30), y: b.y + b.h / 2 } : null;
}
/** The tooltip of a row, shown by the mouse; null when there is no such row in sight. */
export async function rowTip(c, p) {
  await mouseAway(c);
  const at = await nodeAt(c, p);
  if (!at) return null;
  await ask(c, "input.pointer", { action: "move", ...at });
  const said = await until(() => tooltip(c), 5000);
  await mouseAway(c);
  if (said === null) throw new Error(`the row ${p} showed no tooltip`);
  return said;
}
/** Whether a file is linked, and whether its file on disk is missing (protocol 1.8); null with no such row. */
export async function linkState(c, p) {
  const all = (items) => items.flatMap((i) => [i, ...all(i.children ?? [])]);
  const row = all((await ask(c, "explorer.get")).rows).find((i) => i.data.path.toLowerCase() === p.toLowerCase());
  if (!row) return null;
  if (row.data.linked === undefined) throw new Error("the IDE does not say whether a file is linked, which is protocol 1.8's");
  return { isLinked: row.data.linked, isError: row.data.missing };
}
/** Opens the dialog that links the file `p`, by File storage > Linked File of its row's menu. `k` is the projects kit. */
export async function openLinkDialog(c, k, p) {
  const item = (await k.rightNode(p)).find((i) => i.text === "File storage");
  if (!item) throw new Error(`no File storage in the menu on ${p}`);
  await ask(c, "input.pointer", { action: "move", x: item.left + 8, y: item.y });
  await ask(c, "input.pointer", { action: "move", x: item.x, y: item.y });
  if (!(await until(async () => (await menuItems(c, true)).length > 0, 4000))) throw new Error("the File storage submenu did not open");
  await k.pick("Linked File", { sub: true });
}

/** Where a row of the object view is; null when it shows none of that name. */
export async function objectRow(c, name) {
  const { rows: top, mode } = await ask(c, "explorer.get");
  if (mode !== "object") throw new Error("the Project Explorer does not show the object view");
  const all = (items) => items.flatMap((i) => [i, ...all(i.children ?? [])]);
  const row = all(top).find((i) => i.visible && i.bounds && flat(i.text) === name);
  return row ? centre(row.bounds) : null;
}

export async function expand(c, p) {
  await ask(c, "explorer.expand", { path: p });
  await sleep(300);
}
export const tabs = async (c) => (await ask(c, "editor.tabs")).tabs.map(({ name, selected, dirty }) => ({ name, selected, dirty }));
/** The text in the tab of a file, null when it has none, and whether the bar "File unavailable" shows, as its CSS display. */
export async function tabText(c, p) {
  const open = (await ask(c, "editor.tabs")).tabs.some((t) => t.file?.toLowerCase() === p.toLowerCase());
  const bars = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { textStartsWith: "File unavailable" }, all: true })).nodes);
  return { text: open ? (await ask(c, "editor.text", { file: p })).text : null, bar: bars.some((n) => n.visible) ? "flex" : "none" };
}
/** Whether the text of a file open in a tab holds `mark`. */
export async function editorHas(c, mark) {
  for (const { file } of (await ask(c, "editor.tabs")).tabs) {
    if (file && (await ask(c, "editor.text", { file })).text.includes(mark)) return true;
  }
  return false;
}
export async function clip(c) {
  const { text } = await ask(c, "clipboard.get");
  return text === null ? [] : [`text/plain: ${text}`];
}
export const lastTitle = async (c) => (await ask(c, "window.get")).title;

// Whether the element at a point, or one that holds it, is marked as where a drag would drop.
async function marked(c, { x, y }) {
  const { node, path } = await ask(c, "element.hitTest", { x, y });
  if (node.states.includes("dropTarget")) return true;
  for (const handle of path) {
    if (handle !== node.handle && (await ask(c, "element.describe", { handle })).node.states.includes("dropTarget")) return true;
  }
  return false;
}
/** Drags one row onto another; whether the other was marked as where it would drop. */
export async function drag(c, from, to) {
  const at = (action, { x, y }, more = {}) => ask(c, "input.pointer", { action, x, y, ...more });
  const button = { button: "left" };
  await at("move", from);
  await at("down", from, button);
  for (let i = 1; i <= 6; i++) {
    await at("move", { x: from.x + ((to.x - from.x) * i) / 6, y: from.y + ((to.y - from.y) * i) / 6 });
    await sleep(40);
  }
  await sleep(200);
  try {
    return await marked(c, to);
  } finally {
    await at("up", to, button);
  }
}

// ------------------------------------------------------------------ the compiler's status

/**
 * The status bar's compiler badge, and the lines of its tooltip. While a native box waits the IDE answers no
 * compiler.get (SPEC.md section 5.5), so the badge is then the last event's, with no tooltip.
 */
export async function services(c) {
  if ((await nativeBoxes(c)).length) {
    const last = c.guard?.log.findLast((m) => m.event === "compiler.services");
    return { badge: `tB Services: ${last?.params.state.toUpperCase() ?? "not told"}`, tip: [] };
  }
  const { state, tooltip: tip } = (await ask(c, "compiler.get")).services;
  return { badge: `tB Services: ${state.toUpperCase()}`, tip: tip.split("\n").map((l) => l.trim()).filter(Boolean) };
}

// ------------------------------------------------------------------ an add-in's designers

/** A tab by its name: where its middle and its close box are; null when there is none. */
export async function tabNamed(c, name) {
  const t = (await ask(c, "editor.tabs")).tabs.find((x) => x.name === name);
  return t ? { ...centre(t.bounds), close: t.closeBounds && centre(t.closeBounds) } : null;
}

const EDITORS = { designer: "UIDesigner", code: "TextEditor" };
/** The selected tab: its editor's type as the page names it, and a designer's file and what it draws. */
export async function selectedTab(c) {
  const t = (await ask(c, "editor.tabs")).tabs.find((x) => x.selected);
  if (!t) return null;
  const { kind } = await ask(c, "editor.get");
  const designer = kind === "designer";
  return {
    name: t.file ?? t.name,
    type: EDITORS[kind] ?? kind,
    uri: designer ? ((await ask(c, "designer.get")).file ?? "") : null,
    body: designer ? await designerText(c) : null,
  };
}
async function designerText(c) {
  const nodes = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "designer" }, all: true })).nodes);
  const shown = nodes.find((n) => n.visible);
  return shown ? flat((await elementsOf(c, shown.handle)).map((n) => n.text).join(" ")) : null;
}

/** The TOOLBOX's items, each with whether it is the selected one. */
export async function toolbox(c) {
  const out = [];
  for (const { name, bounds } of (await ask(c, "designer.toolbox")).tiles) out.push({ caption: name, selected: !!bounds && (await selectedAt(c, bounds)) });
  return out;
}
// Whether the element at the middle of `area`, or one that holds it and is no larger than `area`, is selected.
async function selectedAt(c, area) {
  const { path } = await ask(c, "element.hitTest", centre(area));
  for (const handle of path) {
    const { node } = await ask(c, "element.describe", { handle });
    if (node.bounds.w > area.w + 1 || node.bounds.h > area.h + 1) return false;
    if (node.states.includes("selected")) return true;
  }
  return false;
}
/** Where to press an item of the TOOLBOX; null when it shows none of that name. */
export async function toolAt(c, name) {
  const t = (await ask(c, "designer.toolbox")).tiles.find((x) => x.name === name);
  return t?.bounds ? centre(t.bounds) : null;
}

// ------------------------------------------------------------------ the New / Open Project dialog

// The elements under `root`, in tree order.
export async function elementsOf(c, root) {
  const { nodes, children } = await ask(c, "element.tree", { root });
  const byHandle = new Map(nodes.map((n) => [n.handle, n]));
  const walk = (h) => [...(byHandle.has(h) ? [byHandle.get(h)] : []), ...(children[h] ?? []).flatMap(walk)];
  return walk(root);
}

// The dialog's content, or null when it is not up. Each item has `drawn`, the texts shown within its bounds.
async function startPage(c) {
  const box = (await dialogs(c)).find((d) => d.kind === "startPage");
  if (!box) return null;
  const page = await ask(c, "dialog.startPage");
  const nodes = (await elementsOf(c, await rootOfDialog(c, box))).filter((n) => n.visible);
  const items = page.sections
    .flatMap((s) => s.items)
    .filter((i) => i.bounds)
    .map((i) => ({ ...i, drawn: nodes.filter((n) => n.text.trim() && holds(i.bounds, centre(n.bounds))).map((n) => flat(n.text)) }));
  return { box, page, nodes, items };
}

/** The dialog as a person sees it, as starting-kit.mjs gives it; null when it is not up. */
export async function startDialog(c) {
  const s = await startPage(c);
  if (!s) return null;
  const { box, page, items } = s;
  const card = /^item:(.*)$/s.exec(page.focused ?? "");
  return {
    rail: page.sections.find((x) => x.id === page.section)?.title,
    search: page.search,
    selected: items.find((i) => i.selected)?.name ?? null,
    focus: card ? `card:${items.find((i) => i.path === card[1])?.name}` : (page.focused ?? "body"),
    hilite: box.buttons.filter((b) => b.default).map((b) => b.caption.trim()),
  };
}
const shownPage = async (c) => {
  const s = await startPage(c);
  if (!s) throw new Error("the New / Open Project dialog is not up");
  return s;
};
/** Each card or row: its drawn text, and the path it opens. */
export const startItems = async (c) => (await shownPage(c)).items.map((i) => [i.drawn.join(" | "), i.path]);
/** Where the card or row is whose drawn text matches; null when none does. */
export async function startItemAt(c, re) {
  const i = (await shownPage(c)).items.find((x) => re.test(x.drawn.join(" ")));
  return i ? centre(i.bounds) : null;
}
export async function clickCard(c, name) {
  const i = (await shownPage(c)).items.find((x) => x.name === name);
  if (!i) throw new Error(`the New / Open Project dialog shows no card named ${JSON.stringify(name)}`);
  const p = centre(i.bounds);
  await clickAt(c, p.x, p.y);
  await sleep(600);
}
/** Click the search box. */
export async function clickSearch(c) {
  const { box } = await shownPage(c);
  const [n] = (await ask(c, "element.find", { selector: { within: await rootOfDialog(c, box), role: "textBox" } })).nodes;
  await clickAt(c, n.bounds.x + Math.min(50, n.bounds.w / 2), centre(n.bounds).y);
}

// ------------------------------------------------------------------ a project that starts

const rootOf = async (c) => (await projectPaths(c))[0]?.split("/")[1] ?? null;

/** The open project, as starting-kit.mjs gives it. */
export async function openState(c) {
  const p = await ask(c, "project.get");
  const { services } = await ask(c, "compiler.get");
  const root = await rootOf(c);
  return {
    title: (await lastTitle(c)).split(" - ")[0].trim(),
    dirty: p.dirty,
    file: p.path === null ? null : p.path.split(/[\\/]/).pop(),
    loaded: p.loaded,
    root: root === null ? [] : [root.toLowerCase()],
    services: services.state.toUpperCase(),
  };
}
/** Whether a project is open and the IDE has been at rest for `quietMs`. */
export const openReady = async (c, { quietMs = 0, timeout = 1000 } = {}) =>
  (await ask(c, "project.get")).loaded && (await idle(c, ["io", "compiler", "licence", "unlocked"], { quietMs, timeout }));

export async function readUnderRoot(c, rel) {
  const root = await rootOf(c);
  return root === null ? null : fileText(c, `/${root}/${rel}`);
}
// The paths below a folder of the project's root, each split.
async function below(c, folder) {
  const parts = (await projectPaths(c)).map((p) => p.split("/").slice(2));
  return parts.filter((p) => p[0] === folder && p.length > 1).map((p) => p.slice(1));
}
export const sources = async (c) => (await below(c, "Sources")).filter((p) => p.length === 1).map(([name]) => name);
export const resources = async (c) => (await below(c, "Resources")).filter((p) => p.length === 2).map(([type, name]) => [type, name, name]);

/** Another project in the same IDE, the open one's changes discarded. */
export async function switchProject(c, path) {
  await ask(c, "project.close", { discard: true }, 60000);
  await ask(c, "project.open", { path }, 60000);
}

/** Opens a file with project.open; a message when it does not open within `ms`. */
export async function openWithin(c, path, ms) {
  const r = await c.request("project.open", { path, timeout: ms }, { timeout: ms + 5000 });
  return r.result ? "reported open" : `${r.error?.code}: ${r.error?.message}`;
}

// ------------------------------------------------------------------ the code editor's hover and lists

/** The text of the hover the code editor shows, or null when it shows none. */
export const hoverText = async (c) => (await ask(c, "editor.widgets")).hover?.text ?? null;

/** Where a position in the code editor is drawn, as hover.mjs's pointOf gives it; null when it is not in view. */
export async function pointOf(c, line, column) {
  const { rect: r, visible } = await ask(c, "editor.positionRect", { line, column });
  return visible ? { x: r.x + 2, y: r.y + r.h / 2, top: r.y, height: r.h } : null;
}

/** The same, with the line brought to the middle first when it is not in view. */
export async function pointInView(c, line, column) {
  const at = await pointOf(c, line, column);
  if (at) return at;
  await ask(c, "editor.revealLine", { line, at: "center" });
  return pointOf(c, line, column);
}

/** The rows of the completion list that is open, each with its kind and its type; [] when none is. */
export const completionRows = async (c) =>
  ((await ask(c, "editor.widgets")).completion?.rows ?? []).map(({ label, kind, detail }) => ({ name: label, kind, type: detail }));

/** The first link whose label holds `text` in the hover that shows, as hover.mjs's hoverLink gives it; null when there is none. */
export async function hoverLink(c, text) {
  if (!(await ask(c, "editor.widgets")).hover) return null;
  const nodes = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "link" }, all: true })).nodes);
  const link = nodes.find((n) => n.visible && n.text.includes(text));
  if (!link) return null;
  const p = centre((await ask(c, "element.scrollIntoView", { handle: link.handle })).bounds);
  const { node, path } = await ask(c, "element.hitTest", p);
  return { ...p, top: node.handle === link.handle || path.includes(link.handle), at: node.role, html: null };
}

/** The add-ins' widgets in the code editor, as hover.mjs's widgets gives them. */
export async function addinWidgets(c) {
  const { addin } = await ask(c, "editor.widgets");
  const nodes = [];
  for (const { bounds, root } of addin) {
    const inside = await elementsOf(c, root);
    const link = inside.find((n) => n.role === "link");
    nodes.push({ text: inside.map((n) => n.text).join(""), top: bounds.y, height: bounds.h, link: link ? centre(link.bounds) : null });
  }
  return { active: addin.length, nodes };
}

/** Runs an editor command by its own id: "ran", or "not found" when the editor has none of that id. */
export async function editorCommand(c, id, ...args) {
  try {
    await ask(c, "editor.command", { id, args });
    return "ran";
  } catch (e) {
    if (e.code === "unknownCommand") return "not found";
    throw e;
  }
}

/**
 * The CodeLens entries of the code editor (protocol 1.14): each one's title, its middle, and whether it shows. The links
 * of an open hover lie in the editor too, so those inside the hover's bounds are left out.
 */
export async function lenses(c) {
  const { hover } = await ask(c, "editor.widgets");
  const links = (await editorNodes(c)).filter((n) => n.role === "link" && !(hover && holds(hover.bounds, centre(n.bounds))));
  return links.map((n) => ({ text: flat(n.text), ...centre(n.bounds), shown: n.visible && n.bounds.w > 0 }));
}

/**
 * The texts that the hover draws, in the order drawn, each bold or not. They are found by their place, since a
 * run's node need not be inside an element of the hover's own; [] when no hover shows.
 */
export async function hoverRuns(c) {
  const { hover } = await ask(c, "editor.widgets");
  if (!hover) return [];
  const { runs } = await ask(c, "capture.text", { target: { rect: hover.bounds } });
  return runs.filter((r) => r.text.trim() && holds(hover.bounds, centre(r.bounds))).map((r) => ({ text: flat(r.text), bold: r.font.weight >= 600 }));
}

// ------------------------------------------------------------------ finding

const shownBox = (nodes, name) => nodes.find((n) => n.role === "textBox" && n.visible && name.test(n.name)) ?? null;
// What the shown code editor holds, Quick Find's widget among it.
async function editorNodes(c) {
  const editors = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "editor" }, all: true })).nodes);
  const editor = editors.find((n) => n.visible);
  return editor ? elementsOf(c, editor.handle) : [];
}
/** Quick Find, the widget in the code editor: its two boxes and its Replace All button, each null while it does not show. */
export async function quickFind(c) {
  const nodes = await editorNodes(c);
  const all = nodes.find((n) => n.role === "button" && n.visible && /^Replace All\b/.test(n.name));
  return { find: shownBox(nodes, /^Find\b/), replace: shownBox(nodes, /^Replace\b/), replaceAll: all ? centre(all.bounds) : null };
}

const isChecked = (n) => !!n?.properties.checked;
/** Quick Find's state as code-find.test.mjs reads it. `count` is what the widget says of its matches, null when it says nothing. */
export async function quickState(c) {
  const nodes = (await editorNodes(c)).filter((n) => n.visible);
  const [find, replace] = [shownBox(nodes, /^Find\b/), shownBox(nodes, /^Replace\b/)];
  const toggle = (name) => isChecked(nodes.find((n) => n.role === "checkBox" && name.test(n.name)));
  const said = nodes.map((n) => /^(?:(No results)|(?:\?|\d+) of (\d+)\+?)$/.exec(n.text.trim())).find(Boolean);
  const { start, end } = (await ask(c, "editor.get")).selections[0];
  return {
    open: !!find,
    replaceRow: !!replace,
    focus: find?.focused ? "find" : replace?.focused ? "replace" : "elsewhere",
    search: find?.properties.value ?? null,
    replace: replace?.properties.value ?? null,
    regex: toggle(/^Use Regular Expression\b/),
    mcase: toggle(/^Match Case\b/),
    count: said ? Number(said[2] ?? 0) : null,
    sel: `${start.line}:${start.column}-${end.line}:${end.column}`,
    text: (await selectedTexts(c))[0],
  };
}
/** Clicks the toggle or the button of Quick Find whose name begins with `name`. element.click waits until it stands still, and until nothing covers it. */
export async function clickQuickFind(c, name) {
  const part = (await editorNodes(c)).find((n) => n.visible && ["checkBox", "button"].includes(n.role) && n.name.startsWith(name));
  if (!part) throw new Error(`Quick Find shows no ${name}`);
  await ask(c, "element.click", { handle: part.handle });
}

// The elements of the window in tree order, without those in the code editor, where Quick Find has names like the
// panel's; null while the FIND / REPLACE panel does not show.
async function findPanel(c) {
  const shown = (await ask(c, "layout.get")).panels.some((p) => p.shown && p.title.trim() === "FIND / REPLACE");
  if (!shown) return null;
  return windowNodes(c);
}
async function windowNodes(c) {
  const { nodes, children } = await ask(c, "element.tree");
  const inside = new Set(Object.values(children).flat());
  const byHandle = new Map(nodes.map((n) => [n.handle, n]));
  const walk = (h) => [...(byHandle.has(h) ? [byHandle.get(h)] : []), ...(byHandle.get(h)?.role === "editor" ? [] : (children[h] ?? []).flatMap(walk))];
  return nodes.filter((n) => !inside.has(n.handle)).flatMap((n) => walk(n.handle)).filter((n) => n.visible);
}
// The panel's text box after a label.
function boxAfter(nodes, label) {
  const at = nodes.findIndex((n) => n.text.trim() === label);
  const box = at < 0 ? null : nodes.slice(at + 1).find((n) => n.role === "textBox");
  if (!box) throw new Error(`the FIND / REPLACE panel shows no box after ${JSON.stringify(label)}`);
  return box;
}
// The panel's check box or radio button with a caption: by its name, or the nearest one level with the text; null for none.
function optionOf(nodes, caption) {
  const all = nodes.filter((n) => n.role === "checkBox");
  const named = all.find((n) => n.name.trim() === caption);
  const label = nodes.find((n) => n.role === "label" && n.text.trim() === caption);
  if (named || !label) return named ?? null;
  const { x, y } = centre(label.bounds);
  const away = (n) => Math.abs(centre(n.bounds).x - x);
  return all.filter((n) => y >= n.bounds.y && y <= n.bounds.y + n.bounds.h).sort((a, b) => away(a) - away(b))[0] ?? null;
}
const FIND_BOXES = { "Find What": "Find What:", "Replace With": "Replace With:" };
/** The panel's options and scopes by code-find.test.mjs's names: the caption of each. */
export const FIND_OPTIONS = {
  whole: "Whole Word Only",
  mcase: "Match Case",
  pattern: "Pattern Matching",
  regex: "Match Regular Expressions",
  file: "Current File",
  selected: "Selected Text",
};
// What has a box to tick. A button can stand level with a box, as Replace All does with Whole Word Only.
const FIND_TICKS = [...Object.values(FIND_OPTIONS), "Current Project"];
/** Find What, and each option and scope as "x" (ticked) or "-", with "(off)" when it is greyed; null while the panel does not show. */
export async function findOptions(c) {
  const nodes = await findPanel(c);
  if (!nodes) return null;
  const options = Object.entries(FIND_OPTIONS).map(([key, caption]) => {
    const n = optionOf(nodes, caption);
    if (!n) throw new Error(`the FIND / REPLACE panel shows no box for ${caption}`);
    return [key, `${isChecked(n) ? "x" : "-"}${n.enabled ? "" : "(off)"}`];
  });
  return { find: boxAfter(nodes, FIND_BOXES["Find What"]).properties.value, ...Object.fromEntries(options) };
}
/**
 * Clicks a part of the panel by its caption: Find What, Replace With, an option, a scope or a button. A button can be a
 * button, or a text in something that is clicked, as the page's are. Quick Find's names are like these, and so are a
 * menu's, so only what comes after the panel's first label is looked at.
 */
export async function clickFindPanel(c, caption) {
  const all = (await findPanel(c)) ?? [];
  const nodes = all.slice(Math.max(0, all.findIndex((n) => n.text.trim() === FIND_BOXES["Find What"])));
  const reads = (n) => [n.text.trim(), n.name.trim(), n.properties.value].includes(caption);
  const part = FIND_BOXES[caption]
    ? boxAfter(nodes, FIND_BOXES[caption])
    : ((FIND_TICKS.includes(caption) && optionOf(nodes, caption)) || (nodes.find((n) => n.role === "button" && reads(n)) ?? nodes.find((n) => n.role === "label" && reads(n))));
  if (!part) throw new Error(`the FIND / REPLACE panel shows no ${caption}`);
  await ask(c, "element.click", { handle: part.handle });
}
// ------------------------------------------------------------------ the Object Browser

// The open Object Browser: its dialog, its elements in tree order, and what is under one of them; null when none is open.
async function objectBrowser(c) {
  const box = (await dialogs(c)).findLast((d) => d.kind !== "native" && d.title.trim() === "Object Browser");
  if (!box) return null;
  const tree = await unless(["stale"], null, () => ask(c, "element.tree", { root: box.handle }));
  if (!tree) return null;
  const byHandle = new Map(tree.nodes.map((n) => [n.handle, n]));
  const under = (h) => (tree.children[h] ?? []).flatMap((k) => [...(byHandle.has(k) ? [byHandle.get(k)] : []), ...under(k)]);
  return { box, all: under(box.handle), under };
}
const textsOf = (nodes) => nodes.filter((n) => n.visible).map((n) => flat(n.text)).filter(Boolean);
// The list with this name, and its rows: each the row's element with its texts, the glyph first, then the name and what stands at
// its right; null while the list does not show. A list with nothing in it shows one text, which is no row.
function obList(ob, label) {
  const list = ob.all.find((n) => n.role === "list" && n.name.trim() === label && n.visible);
  if (!list) return null;
  const rows = ob.under(list.handle).filter((n) => n.role === "listItem" || n.role === "button").map((node) => ({ node, texts: textsOf([node, ...ob.under(node.handle)]) }));
  return { list, rows: rows.filter((r) => r.texts.length > 1) };
}
const obPart = (ob, part) => ob.all.findLast((n) => n.visible && ["button", "textBox", "splitter"].includes(n.role) && [flat(n.name), flat(n.text)].includes(part));
const obLibrary = (ob) => ob.all.find((n) => n.role === "comboBox" && n.visible);
const OB_SEARCH = "Search components and members";

export const obOpen = async (c) => (await dialogs(c)).some((d) => d.kind !== "native" && d.title.trim() === "Object Browser");
/**
 * The open Object Browser as a person sees it, null when none is open. A row is its glyph, its name, and the text at its right in
 * brackets, with * before the selected one. Whether a row is in italics the protocol does not say.
 */
export async function obState(c) {
  const ob = await objectBrowser(c);
  if (!ob) return null;
  const listed = (label) => obList(ob, label)?.rows.map(({ node, texts: [glyph, name, right] }) => `${node.states.includes("selected") ? "*" : ""}${glyph} ${name}${right ? ` (${right})` : ""}`) ?? null;
  const library = obLibrary(ob);
  const search = obPart(ob, OB_SEARCH);
  const view = ["Browse", "Results"].find((v) => obPart(ob, v)?.states.includes("pressed"));
  if (!view) throw new Error("the IDE does not say which of the Object Browser's buttons Browse and Results is pressed");
  const from = ob.all.findLastIndex((n) => n.text.trim() === "Description");
  const go = ob.all.findIndex((n) => n.text.trim() === "Go to Definition");
  const focused = ob.all.find((n) => n.focused);
  return {
    library: library.properties.value,
    libraries: (await ask(c, "element.items", { handle: library.handle })).items.map((i) => i.text),
    search: search.properties.value,
    matchCase: !!obPart(ob, "Match case")?.states.includes("pressed"),
    view,
    components: listed("Components"),
    members: listed("Members"),
    results: listed("Search results"),
    counts: textsOf(ob.all).filter((t) => /^\d+ items$/.test(t)),
    componentsWidth: Math.round(obList(ob, "Components")?.list.bounds.w ?? 0),
    description: textsOf(ob.all.slice(from + 1, go).filter((n) => n.role !== "button")).join(" "),
    goToDefinition: ob.all[go].visible ? "visible" : "hidden",
    focus: focused === search ? "search" : flat(focused?.name) || focused?.role || null,
  };
}
/** Clicks the row with this name in one of its lists; false when the list has none. */
export async function obClickRow(c, label, name, { clickCount = 1 } = {}) {
  const ob = await objectBrowser(c);
  const row = ob && obList(ob, label)?.rows.find((r) => r.texts[1] === name);
  if (row) await ask(c, "element.click", { handle: row.node.handle, clickCount });
  return !!row;
}
/** Clicks one of its parts, by its name or its text; false when it shows none. */
export async function obClick(c, part) {
  const ob = await objectBrowser(c);
  const node = ob && obPart(ob, part);
  if (node) await ask(c, "element.click", { handle: node.handle });
  return !!node;
}
/** The middle of one of its parts, or null. */
export async function obAt(c, part) {
  const ob = await objectBrowser(c);
  const node = ob && obPart(ob, part);
  return node ? centre(node.bounds) : null;
}
/** Chooses a library in the box Project / Library; false when the box does not have it. */
export async function obSetLibrary(c, text) {
  const ob = await objectBrowser(c);
  const { items } = await ask(c, "element.items", { handle: obLibrary(ob).handle });
  const field = ob.box.fields.find((f) => f.label.trim() === "Project / Library");
  if (!field || !items.some((i) => i.text === text)) return false;
  await ask(c, "dialog.setField", { handle: ob.box.handle, field: field.id, value: text });
  return true;
}
// What the open filter or sort list shows, from its caption on. It lies over the dialog and is not in it, the last thing in the window.
async function obMenu(c) {
  const nodes = await windowNodes(c);
  const at = nodes.findLastIndex((n) => /^(?:Show (?:component|member) types|Sort (?:components|members|results))$/.test(flat(n.text)));
  return at < 0 ? [] : nodes.slice(at);
}
export const obMenuText = async (c) => textsOf(await obMenu(c)).join(" ");
const OB_OPTIONS = { showInherited: "Show inherited members", showNonPublic: "Show private members", alphabetical: "Alphabetical", declared: "Declaration order" };
/** Clicks the box in the open list that stands for a setting, by the setting's name in the page; false when there is none. */
export async function obClickOption(c, setting) {
  const box = optionOf(await obMenu(c), OB_OPTIONS[setting]);
  if (box) await ask(c, "element.click", { handle: box.handle });
  return !!box;
}
/** Presses its copy button; what the clipboard has then, null when nothing came. */
export async function obCopy(c, { timeout = 3000 } = {}) {
  await ask(c, "clipboard.set", { text: "" });
  if (!(await obClick(c, "Copy selection or declaration"))) throw new Error("the Object Browser shows no copy button");
  return (await until(async () => (await ask(c, "clipboard.get")).text, timeout)) || null;
}
const IDE_KEY = "HKEY_CURRENT_USER\\Software\\VB and VBA Program Settings\\twinBASIC_IDE";
/** What it has saved in the IDE's setting OBJECT_BROWSER, in the registry tree; null when it has saved nothing. */
export async function obSaved(c) {
  // a key's values are under its member ""
  const value = (await ask(c, "registry.read", { key: IDE_KEY })).tree[""]?.OBJECT_BROWSER;
  const text = value?.data ?? value;
  return text ? JSON.parse(text) : null;
}
/** The caret in the code editor, whether the editor is read-only, and whether it has the focus. */
export async function editorPlace(c) {
  const { line, column, focused } = await ask(c, "editor.get");
  const editor = (await ask(c, "element.find", { selector: { role: "editor" } })).nodes[0];
  return { line, column, readOnly: editor.states.includes("readOnly"), focused };
}
/** Whether a box to type a name in shows in the code editor, as Monaco's for Rename Symbol: a text box that is not Quick Find's. */
export const renameBoxShown = async (c) => (await editorNodes(c)).some((n) => n.role === "textBox" && n.visible && !/^(?:Editor content|Find|Replace)\b/.test(n.name));

/** The page's own alerts since this was last read, each { message }: native message boxes, which guard() records. One still up is answered. */
export async function pageAlerts(c) {
  for (const b of await nativeBoxes(c)) await unless(["stale"], null, () => ask(c, "dialog.answer", { handle: b.handle, button: b.buttons[0].text }));
  return recorded(c, "alerts", (event, p) =>
    event === "dialog.opened" && p.dialog.kind === "native" && p.dialog.picker === "messageBox" ? [{ message: p.dialog.text.trim() }] : [],
  );
}
/**
 * A point in the code editor on `line`, which it brings to the middle, right of its text, that no floating panel covers; null when
 * there is none. The nearest to the text: a press at the editor's right edge, where the minimap is, moves no caret.
 */
export async function clearPointOnLine(c, line) {
  await ask(c, "editor.revealLine", { line, at: "center" });
  const { file } = await ask(c, "editor.get");
  const text = (await ask(c, "editor.text", { file })).text.split(/\r?\n/)[line - 1];
  const { rect, visible } = await ask(c, "editor.positionRect", { line, column: text.length + 1 });
  const editor = (await ask(c, "element.find", { selector: { role: "editor" } })).nodes[0];
  if (!visible || !editor?.visible) return null;
  const { y } = centre(rect);
  for (let x = rect.x + 20; x < editor.bounds.x + editor.bounds.w - 40; x += 20) {
    if ((await ask(c, "element.hitTest", { x, y })).node.handle === editor.handle) return { x, y };
  }
  return null;
}

// The text each cursor of the code editor selects, the main one's first.
async function selectedTexts(c) {
  const { file, selections } = await ask(c, "editor.get");
  if (!selections) throw new Error("the IDE gives no selections of the editor, which are protocol 1.11's");
  const lines = (await ask(c, "editor.text", { file })).text.split(/\r?\n/);
  return selections.map(({ start, end }) => {
    if (start.line === end.line) return lines[start.line - 1].slice(start.column - 1, end.column - 1);
    return [lines[start.line - 1].slice(start.column - 1), ...lines.slice(start.line, end.line - 1), lines[end.line - 1].slice(0, end.column - 1)].join("\n");
  });
}

/** The Find / Replace panel, Quick Find and the text of each selection of the editor, as quick-find-keys.test.mjs reads them. */
export async function findState(c) {
  const panel = await findPanel(c);
  const holds = (label) => (panel ? boxAfter(panel, label).properties.value : null);
  const { find, replace } = await quickFind(c);
  return {
    panelShown: !!panel,
    panelFind: holds("Find What:"),
    panelReplace: holds("Replace With:"),
    quickOpen: !!find,
    quickFocus: find?.focused ? "find" : replace?.focused ? "replace" : "elsewhere",
    search: find?.properties.value ?? null,
    replace: replace?.properties.value ?? null,
    selections: await selectedTexts(c),
  };
}

// ------------------------------------------------------------------ the compiler's language service

// The tests give a place as LSP counts it, { line, character } from 0, and a file as a URI.
const placeOf = (uri, { line, character }) => ({ file: uri.replace(/^twinbasic:/, ""), line: line + 1, column: character + 1 });

/** What the compiler says of the name at a place, or null. */
export const languageHover = async (c, uri, position) => (await ask(c, "language.hover", placeOf(uri, position))).markdown;

/** The first place where the name at a place is declared, as LSP gives one; null when there is none. */
export async function languageDefinition(c, uri, position) {
  const [p] = (await ask(c, "language.definition", placeOf(uri, position))).places;
  return p ? { uri: `twinbasic:${p.file}`, range: { start: { line: p.line - 1, character: p.column - 1 } } } : null;
}

/** The signatures of the call at a place, each with its label and its documentation. */
export async function languageSignatures(c, uri, position) {
  const { signatures, documentation } = await ask(c, "language.signatureHelp", placeOf(uri, position));
  return signatures.map((label, i) => ({ label, doc: documentation[i] }));
}

/** Where the completion `name` offered at a place is declared: its file without the scheme, and its line from 0; null when none is offered. */
export async function completionDeclaration(c, uri, position, name) {
  const item = (await ask(c, "language.completion", { ...placeOf(uri, position), lazy: true })).items.find((i) => i.label === name);
  return item ? { uri: item.declaredAt?.file, line: item.declaredAt && item.declaredAt.line - 1 } : null;
}

/** The address of the compiler's language connection, for a client of the test's own. */
export async function languageUrl(c) {
  const channel = (await ask(c, "test.compilerEndpoints")).channels.find((x) => x.name === "language");
  if (channel?.key !== undefined) throw new Error("the language channel asks for a key, which the test's own client does not send");
  return channel?.url;
}

/** Keeps, from now on, what the IDE sends the compiler on the language connection, and each answer (compiler.tap). */
export async function recordLanguage(c) {
  await ask(c, "compiler.tapDetail", { on: true });
  await ask(c, "subscribe", { events: ["compiler.request", "compiler.response"] });
  c.languageFrom = c.ide.c.log.length;
}
/**
 * The requests of one method that have been answered since recordLanguage, in the order they were sent, or null while
 * there are fewer than `n`: the version each names, whether it carries text (undefined for a request that cannot),
 * and its breakpoints.
 */
export function languageRequests(c, method, n) {
  const seen = c.ide.c.log.slice(c.languageFrom).filter((m) => m.params?.channel === "language");
  const answered = new Set(seen.filter((m) => m.event === "compiler.response").map((m) => m.params.id));
  const rows = seen
    .filter((m) => m.event === "compiler.request" && m.params.method === method && answered.has(m.params.id))
    .map(({ params: { params: p } }) => ({
      method,
      version: p?.textDocument?.version ?? p?.docVersion,
      text: p && "contentChanges" in p ? (p.contentChanges === null ? "none" : "whole") : undefined,
      breakpoints: p?.simpleBreakpoints,
      answered: true,
    }));
  return rows.length >= n ? rows : null;
}

// ------------------------------------------------------------------ the language of the IDE

/** The language packs in some folders, by file name: the text of each. A pack of a later folder stands for an earlier one's. */
export const languagePacks = (...folders) =>
  Object.fromEntries(folders.flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith(".lang")).map((f) => [f, readFileSync(path.join(dir, f), "utf8")])));
/** Each pack's codes: the names of its strings that are a diagnostic's code. */
export const packCodes = (packs) =>
  Object.fromEntries(Object.entries(packs).map(([f, text]) => [f, [...text.matchAll(/(?:^|\n)[ \t]*(TB\d{4})[ \t]*:/g)].map((m) => m[1])]));

// The bar's items in the IDE's order, for a bar whose captions a language pack has changed.
const BAR = ["file", "edit", "view", "project", "format", "debug", "run", "tools", "addins", "window", "help"];
/**
 * The language chosen, the captions of the File, Help and View menus, the compiler's messages as "TB0024: ...", and
 * `marked`, whether the open file's lines that the editor marks are those of its messages, each marked with one of its
 * own. A line has one mark in editor.decorations, whatever the number of its messages.
 */
export async function languageState(c) {
  const { items } = await ask(c, "menu.bar");
  const caption = (name) => plain(items[BAR.indexOf(name)].text);
  const { value: language } = (await ask(c, "options.get")).options.find((o) => o.name === "language");
  const problems = (await ask(c, "problems.get")).rows;
  const { file } = await ask(c, "editor.get");
  const here = problems.filter((p) => p.file === file);
  const marks = (await ask(c, "editor.decorations")).lines.filter((l) => l.marker);
  const own = ({ line, marker }) => here.some((p) => p.line === line && p.message === marker.message.replace(/^TB\d{4}: /, ""));
  return {
    language,
    file: caption("file"),
    help: caption("help"),
    view: caption("view"),
    rows: problems.map((p) => `${p.code}: ${p.message}`).sort(),
    marked: marks.every(own) && here.every((p) => marks.some((l) => l.line === p.line)),
  };
}
/** Window > Language, then the pack with this name. */
export async function chooseLanguage(c, name) {
  const pick = (items, fits, what) => {
    const item = items.find((i) => !i.separator && fits(plain(i.text)));
    if (!item) throw new Error(`${what}: ${items.map((i) => i.text).join(" | ")}`);
    return item.text;
  };
  const bar = (await ask(c, "menu.bar")).items[BAR.indexOf("window")].text;
  const menuItem = pick((await ask(c, "menu.open", { path: [bar] })).items, (t) => t === "Language", "the Window menu has no Language item");
  const pack = pick((await ask(c, "menu.open", { path: [bar, menuItem] })).items, (t) => t === name, `the Language submenu has no item ${name}`);
  await ask(c, "menu.invoke", { path: [bar, menuItem, pack] });
  await sleep(500);
}

// ------------------------------------------------------------------ export

/**
 * File > Export Project into `dir`, with the project's Export Verbose setting as given. An export that fails
 * is `refused`, which the test reads from the console, as it reads the rest.
 */
export async function exportProject(c, dir, verbose) {
  const { settings } = await ask(c, "project.settings");
  if (!!settings["project.exportVerbose"] !== verbose) {
    await ask(c, "project.setSettings", { settings: { ...settings, "project.exportVerbose": verbose } }, 60000);
    if (!(await idle(c, ["io", "compiler"], { timeout: 60000 }))) throw new Error("the IDE was not at rest after Export Verbose was set");
  }
  await unless(["refused"], null, () => ask(c, "project.export", { dir }, 60000));
}

/** The texts drawn in the IDE's window that hold `part`. */
export const drawnTexts = async (c, part) => (await ask(c, "element.tree")).nodes.filter((n) => n.visible && n.text.includes(part)).map((n) => n.text);

// ------------------------------------------------------------------ the console's input

const consolePane = async (c) => {
  const pane = (await ask(c, "layout.get")).panels.find((p) => /^debug console/i.test(p.title.trim()));
  if (!pane) throw new Error("the IDE has no DEBUG CONSOLE pane");
  return pane;
};
// The element of the console's input: the lowest text box in its pane.
async function consoleBox(c) {
  const { bounds } = await consolePane(c);
  const all = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "textBox" }, all: true })).nodes);
  const [box] = all.filter((n) => n.visible && holds(bounds, centre(n.bounds))).sort((a, b) => b.bounds.y - a.bounds.y);
  if (!box) throw new Error("the DEBUG CONSOLE shows no input");
  return box;
}
/** The console's input: what it holds, the names its list offers, null when no list is open, and whether it has the focus. */
export async function consoleInput(c) {
  const { text, completion } = await ask(c, "console.input");
  return { text, names: completion?.rows ?? null, focused: (await consoleBox(c)).focused };
}
/** Moves the focus to the console's input; false when it has not taken it, or the code editor has kept it. */
export async function focusConsole(c, { timeout = 5000 } = {}) {
  await ask(c, "element.click", { handle: (await consoleBox(c)).handle });
  return until(async () => (await consoleBox(c)).focused && !(await ask(c, "editor.get")).focused, timeout);
}
/**
 * Waits until every request to the compiler made since `count` were waiting has its answer; false when one has none.
 * A key's request can come just after the key, hence the pause; one from before may never be answered.
 */
async function languageAnswered(c, count, timeout) {
  await sleep(50);
  const answered = await until(async () => (await ask(c, "language.pending")).count <= count, timeout);
  await sleep(50);
  return answered;
}
const languageCount = async (c) => (await ask(c, "language.pending")).count;
/** Empties the console's input by its keys, and closes the list. */
export async function emptyConsole(c, { timeout = 5000 } = {}) {
  await pressKey(c, "Escape");
  if ((await ask(c, "console.input")).text === "") return;
  const count = await languageCount(c);
  await pressKey(c, "End");
  await pressKey(c, "Home", { shift: true });
  await pressKey(c, "Delete");
  await languageAnswered(c, count, timeout);
  await pressKey(c, "Escape");
  const { text } = await ask(c, "console.input");
  if (text !== "") throw new Error(`the console's input was not emptied: ${JSON.stringify(text)}`);
}
/** Types one character into the console, and waits for the compiler's answer when the key asked for the list; false when none came. */
export async function typeInConsole(c, ch, { timeout = 5000 } = {}) {
  const count = await languageCount(c);
  await typeText(c, ch);
  return languageAnswered(c, count, timeout);
}

/**
 * Asks for the console's list with Ctrl+Space after `text`, with no list open before it. `names` is what the list
 * offers, null when none opens, `answered` whether the compiler answered, and `focused` as consoleInput has it. The
 * text is typed, with Escape before each space and at the end, since a space accepts the first entry of an open list.
 */
export async function completeInConsole(c, text, { timeout = 5000, late = 500 } = {}) {
  await emptyConsole(c, { timeout });
  let answered = true;
  for (const ch of text) {
    if (ch === " ") await pressKey(c, "Escape");
    answered &&= await typeInConsole(c, ch, { timeout });
  }
  await pressKey(c, "Escape");
  const typed = (await ask(c, "console.input")).text;
  if (typed !== text) throw new Error(`the console's input holds ${JSON.stringify(typed)}, where ${JSON.stringify(text)} was typed`);
  const count = await languageCount(c);
  await pressKey(c, " ", { ctrl: true });
  answered &&= await languageAnswered(c, count, timeout);
  // nothing says that the key asked, so no list means none within `late` ms more
  await until(async () => (await ask(c, "console.input")).completion, late);
  return { answered, ...(await consoleInput(c)) };
}

// ------------------------------------------------------------------ the VARIABLES panel

const variablesPane = async (c) => {
  const pane = (await ask(c, "layout.get")).panels.find((p) => /^variables\b/i.test(p.title.trim()));
  if (!pane?.shown) throw new Error("the IDE shows no VARIABLES pane");
  return pane;
};
const shownIn = async (c, role, bounds) =>
  (await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role }, all: true })).nodes)).filter((n) => n.visible && holds(bounds, centre(n.bounds)));

/**
 * A row under Locals in the VARIABLES panel: its value as shown, and where to press on it, right of its middle, once it is
 * scrolled into view; null when Locals has none of that name. debugger.variables gives no places, so the row's element is
 * looked for: the first after that of Locals whose text is the name, or begins with it and a character that no name has.
 */
export async function localRow(c, name) {
  const { rows: top } = await unless(["noSuchElement"], { rows: [] }, () => ask(c, "debugger.variables", { expand: [["Locals"]] }));
  const row = top.find((r) => r.name === "Locals")?.children?.find((r) => r.name === name);
  if (!row) return null;
  const [tree] = await shownIn(c, "tree", (await variablesPane(c)).bounds);
  if (!tree) throw new Error("the VARIABLES pane shows no tree");
  const items = (await elementsOf(c, tree.handle)).filter((n) => n.role === "treeItem");
  const named = (n, what) => {
    const text = flat(n.text);
    return text.startsWith(what) && !/^\w/.test(text.slice(what.length));
  };
  const item = items.slice(items.findIndex((n) => named(n, "Locals")) + 1).find((n) => named(n, name));
  if (!item) throw new Error(`the VARIABLES pane draws no row ${name}: ${JSON.stringify(items.map((n) => n.text))}`);
  const { bounds: b } = await ask(c, "element.scrollIntoView", { handle: item.handle });
  return { value: row.value, x: b.x + b.w * 0.6, y: b.y + Math.min(b.h, 20) / 2 };
}
/** The box that edits a value in the VARIABLES panel: what it holds, and whether it has the focus; null when none is open. */
export async function variableBox(c) {
  const [box] = await shownIn(c, "textBox", (await variablesPane(c)).bounds);
  return box ? { value: box.properties.value, focused: box.focused } : null;
}
/** Whether no tooltip shows. */
export const tooltipGone = async (c) => (await tooltip(c)) === null;

// ------------------------------------------------------------------ the form designer

const TWIPS = 15; // in a pixel at 1x: designer.get has the values as PROPERTIES shows them, in twips, and a form's file in pixels
// A control of a control array has its index after its name (SPEC.md section 5.13). An IDE of protocol 1.12 may leave it out.
const nameOf = (name, index) => (/\(\d+\)$/.test(name) || index === undefined || index === null || index === "" || Number(index) < 0 ? name : `${name}(${index})`);
const controlId = ({ name, properties: p }) => nameOf(name, p.Index);

/** The controls of the open designer as it shows them, by name and index: { L, T, W, H } in pixels; null with no designer open. */
export async function designerSurface(c) {
  const { kind, controls } = await ask(c, "designer.get");
  if (!kind) return null;
  const px = (v) => Number(v) / TWIPS;
  return Object.fromEntries(controls.map((x) => [controlId(x), { L: px(x.properties.Left), T: px(x.properties.Top), W: px(x.properties.Width), H: px(x.properties.Height) }]));
}

/** The open designer's form as its file holds it in the IDE, saved or not, which is what a save writes: each control, the form's own size, and the locked controls. */
export async function designerState(c) {
  const { file } = await ask(c, "designer.get");
  const [form] = JSON.parse(await fileText(c, file));
  const controls = {};
  const walk = (o) => {
    for (const x of o._children ?? []) {
      controls[nameOf(x.Name, x.Index)] = { L: x.Left, T: x.Top, W: x.Width, H: x.Height };
      walk(x);
    }
  };
  walk(form);
  return { controls, locked: form.__IDEOptions?.lockedControls ?? [], top: (form._children ?? []).map((x) => nameOf(x.Name, x.Index)), width: form.Width, height: form.Height };
}

/** The controls that the designer has locked, saved or not. */
export async function designerLocked(c) {
  const { controls } = await ask(c, "designer.get");
  if (controls.some((x) => x.locked === undefined)) throw new Error("the IDE does not say which controls are locked, which is protocol 1.13's");
  return controls.filter((x) => x.locked).map(controlId);
}
/** The controls selected, sorted by name; the form, `(form)`, when none is. */
export async function designerSelected(c) {
  const ids = (await ask(c, "designer.get")).controls.filter((x) => x.selected).map(controlId);
  return ids.length ? ids.sort() : ["(form)"];
}
/** The middle of a control of the open designer; null when it draws none of that name. */
export async function controlAt(c, id) {
  const x = (await ask(c, "designer.get")).controls.find((k) => controlId(k) === id);
  return x?.bounds ? centre(x.bounds) : null;
}
/**
 * Where the open designer draws the form: { x, y, w, h }. designer.get gives the place of a control and not the form's, so
 * it is reckoned from a control that lies on the form itself.
 */
export async function formBounds(c) {
  const { controls, zoom } = await ask(c, "designer.get");
  const { top, width, height } = await designerState(c);
  const one = controls.find((x) => x.bounds && top.includes(controlId(x)));
  if (!one) throw new Error("the designer draws no control on the form itself");
  const from = (v) => (Number(v) / TWIPS) * zoom;
  return { x: one.bounds.x - from(one.properties.Left), y: one.bounds.y - from(one.properties.Top), w: width * zoom, h: height * zoom };
}
/** Whether the selected tab's designer shows its form, or does within `timeout`. */
export async function designerReady(c, { timeout = 30000 } = {}) {
  const open = await until(async () => {
    const tab = (await ask(c, "editor.tabs")).tabs.find((t) => t.selected);
    const { kind, file } = await ask(c, "designer.get");
    return !!kind && !!tab && tab.file === file;
  }, timeout);
  return open && idle(c, ["ui", "editor"], { quietMs: 300, timeout });
}
/** Opens a file by a double-click on its row in the Project Explorer, and waits for nothing; false when the project has none of that path. */
export async function openRow(c, file) {
  if (!(await exists(c, file))) return false;
  if ((await ask(c, "explorer.get")).mode !== "file") await ask(c, "explorer.setMode", { mode: "file" });
  const parts = file.split("/").slice(1, -1);
  for (const i of parts.keys()) await ask(c, "explorer.expand", { path: `/${parts.slice(0, i + 1).join("/")}` });
  const at = await nodeAt(c, file);
  if (!at) return false;
  await clickAt(c, at.x, at.y);
  await clickAt(c, at.x, at.y, { clickCount: 2 });
  return true;
}

/** An item of a menu of the bar, or of its submenu, each by the start of its text; throws when one is missing or greyed. */
export async function choose(c, menu, item, sub = null) {
  const path = [menu];
  for (const start of sub ? [item, sub] : [item]) {
    const { items } = await ask(c, "menu.open", { path: [...path] });
    const found = items.find((i) => plain(i.text).startsWith(start));
    if (!found?.enabled) {
      await ask(c, "menu.close");
      throw new Error(`${[...path.map(plain), start].join(" > ")} is ${found ? "greyed" : "missing"}: ${items.map((i) => plain(i.text)).join(" | ")}`);
    }
    path.push(found.text);
  }
  await ask(c, "menu.invoke", { path });
  await sleep(600);
}

export const designerZoom = async (c) => (await ask(c, "designer.get")).zoom;
// The box in the designer that shows its zoom.
async function zoomBox(c) {
  const boxes = (await ask(c, "element.find", { selector: { role: "comboBox" }, all: true })).nodes;
  const box = boxes.find((n) => n.visible && /^\d+ ?%$/.test(flat(n.properties.value ?? n.text)));
  if (!box) throw new Error("the designer shows no zoom box");
  return box;
}
/** The zooms that the box offers, as factors. */
export const zoomChoices = async (c) => (await ask(c, "element.items", { handle: (await zoomBox(c)).handle })).items.map((i) => parseFloat(i.text) / 100);
/** Gives the zoom box the focus: one click opens its list, and another closes it. */
export async function focusZoomBox(c) {
  const { handle } = await zoomBox(c);
  await ask(c, "element.click", { handle });
  await sleep(300);
  await ask(c, "element.click", { handle });
  if (!(await until(async () => (await zoomBox(c)).focused, 3000))) throw new Error("the zoom box has not taken the focus");
}

// A panel that shows, by the start of its title; null when none does.
const shownPanel = async (c, title) => (await ask(c, "layout.get")).panels.find((p) => p.shown && p.title.trim().toUpperCase().startsWith(title)) ?? null;

/** The rows of PROPERTIES, each with its value, those under another row too. */
export async function designerProperties(c) {
  const walk = (rows) => rows.flatMap((r) => [{ name: r.name, value: r.value }, ...walk(r.children ?? [])]);
  return walk((await ask(c, "designer.properties")).rows);
}
/**
 * The middle of the box that holds a property's value in PROPERTIES, scrolled into view; null with no such row. The
 * box is the nearest one to the right of the property's name and level with it.
 */
export async function propertyBox(c, name) {
  const pane = await shownPanel(c, "PROPERTIES");
  if (!pane) throw new Error("the IDE shows no PROPERTIES panel");
  const across = (n) => centre(n.bounds).x >= pane.bounds.x && centre(n.bounds).x <= pane.bounds.x + pane.bounds.w;
  const nodes = (await ask(c, "element.tree")).nodes.filter((n) => n.visible && n.bounds.w && n.bounds.h && across(n));
  const labels = nodes.filter((n) => n.text.trim() === name);
  for (const label of labels) {
    const { y } = centre(label.bounds);
    const [box] = nodes
      .filter((n) => ["textBox", "comboBox", "checkBox"].includes(n.role) && n.bounds.x > label.bounds.x && y >= n.bounds.y && y <= n.bounds.y + n.bounds.h)
      .sort((a, b) => a.bounds.x - b.bounds.x);
    if (box) return centre((await ask(c, "element.scrollIntoView", { handle: box.handle })).bounds);
  }
  if (labels.length) throw new Error(`PROPERTIES has no box beside ${name}`);
  return null;
}
/** What the tooltip says once the mouse rests at a place; null when none comes. */
export async function tooltipAt(c, { x, y }, { timeout = 5000 } = {}) {
  await ask(c, "input.pointer", { action: "move", x: x - 2, y });
  await ask(c, "input.pointer", { action: "move", x, y });
  return until(() => tooltip(c), timeout);
}
/** The tooltip of a property's value in PROPERTIES; the mouse is then taken away. */
export async function propertyTooltip(c, name) {
  const at = await propertyBox(c, name);
  const said = at && (await tooltipAt(c, at));
  await mouseAway(c);
  return said;
}
/** The line that holds `text`, no tooltip: whether any of nine points along it can be seen; a null `text` when there is none. */
export async function textLine(c, text) {
  const found = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { text }, all: true })).nodes);
  const line = found.find((n) => n.role !== "tooltip");
  if (!line) return { text: null, shown: false };
  const { x, y, w, h } = line.bounds;
  let shown = false;
  for (const f of [0.02, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 0.98]) {
    // a point outside the window is invalidParams
    const path = await unless(["invalidParams"], [], async () => (await ask(c, "element.hitTest", { x: x + w * f, y: y + h / 2 })).path);
    shown ||= path.includes(line.handle);
  }
  return { text: line.text.trim(), shown, box: [x, y, w, h].map(Math.round) };
}

/** The rows of the HISTORY panel, where to rest the mouse on each; null when it does not show. */
export async function historyRows(c) {
  const pane = await shownPanel(c, "HISTORY");
  if (!pane) return null;
  const items = [...(await shownIn(c, "treeItem", pane.bounds)), ...(await shownIn(c, "listItem", pane.bounds))];
  return items.map(({ text, bounds: b }) => ({ text: flat(text), x: b.x + Math.min(60, b.w / 2), y: b.y + b.h / 2 }));
}

/** The tiles that the TOOLBOX shows, and where to press each; none when it is not docked, or not floating, as asked. */
export async function toolboxTiles(c, { floating = false } = {}) {
  const pane = await shownPanel(c, "TOOLBOX");
  if (!pane || pane.docked === floating) return [];
  return (await ask(c, "designer.toolbox")).tiles.filter((t) => t.bounds?.w).map((t) => ({ name: t.name.trim(), ...centre(t.bounds) }));
}

// ------------------------------------------------------------------ the console's colours

/**
 * Each line of the DEBUG CONSOLE that holds `prefix`, by the word after it: its kind, the colour it is drawn in,
 * and whether its text was read as HTML. The pane draws the lines in view alone, so it is floated, large, first.
 */
export async function consoleColours(c, prefix) {
  const pane = await consolePane(c);
  if (pane.docked || !pane.shown) await ask(c, "layout.float", { panel: pane.id, rect: { x: 100, y: 100, w: 1000, h: 700 } });
  const { runs } = await ask(c, "capture.text", { target: { window: true } });
  const rows = {};
  for (const { kind, text } of (await ask(c, "console.lines")).lines) {
    const at = text.indexOf(prefix);
    if (at < 0) continue;
    const name = text.slice(at + prefix.length).trim().split(" ")[0];
    const run = runs.find((r) => r.text.trimEnd().endsWith(prefix + name) || r.text.includes(`${prefix}${name} `));
    if (!run) throw new Error(`the console draws no line ${JSON.stringify(text)}`);
    if (!run.colour) throw new Error(`the IDE gives no colour for the line ${JSON.stringify(text)}, which is protocol 1.10's`);
    rows[name] = { kind, colour: run.colour, html: text.includes("<b>") && !run.text.includes("<b>") };
  }
  return rows;
}

// ------------------------------------------------------------------ what an add-in has put in the IDE

const UNAVAILABLE = "(currently unavailable)";

/**
 * The add-ins' toolbar buttons and tool windows, as reload.test.mjs reads them from the page. A window's `body`
 * and `empty` say whether the add-in's own elements show, and whether the IDE's text in their place does, by
 * the page's CSS display.
 */
export async function addinState(c) {
  const found = await unless(["noSuchElement"], [], async () => (await ask(c, "element.find", { selector: { role: "button" }, all: true })).nodes);
  const buttons = found.flatMap((n) => {
    const id = /^addin\/[^/]*\/(.+)$/.exec(n.id)?.[1];
    return id ? [{ id: `addinButton-${id}`, title: n.name || n.text }] : [];
  });
  const windows = [];
  for (const { id, title, root } of (await ask(c, "toolWindow.list")).windows) {
    const said = (await elementsOf(c, root)).filter((n) => n.handle !== root && n.text.trim() && n.text.trim() !== title);
    const empty = said.find((n) => n.text.trim() === UNAVAILABLE);
    const own = said.filter((n) => n !== empty);
    windows.push({
      id,
      title,
      body: own.some((n) => n.visible) ? "block" : "none",
      text: own.map((n) => n.text.trim()).join(""),
      empty: empty?.visible ? "flex" : "none",
      emptyText: empty?.text.trim() ?? "",
    });
  }
  return { buttons, windows: windows.sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)) };
}

/** The check boxes of a tool window by the add-in's own ids, each checked or not. */
export async function checkBoxes(c, toolWindow) {
  const w = (await ask(c, "toolWindow.list")).windows.find((x) => x.id === toolWindow);
  if (!w) throw new Error(`there is no tool window ${toolWindow}`);
  const { nodes } = await ask(c, "element.find", { selector: { within: w.root, role: "checkBox" }, all: true });
  return Object.fromEntries(nodes.map((n) => [n.id.slice(toolWindow.length + 1), !!n.properties.checked]));
}

/**
 * Sample 15's results, one entry for each file, sorted by path; null when its list is not there. An item's text
 * is the file's path, its count of matches, and each match's line with its [line,column] label.
 */
export async function searchResults(c, toolWindow) {
  const items = await listViewItems(c, { toolWindow, css: "#resultsList" });
  return items && items.map(({ text }) => searchResult(text)).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
function searchResult(text) {
  const m = /^\s*(.*?\.twin)\s*(\d+\+? match(?:es)?)(.*)$/s.exec(text);
  if (!m) throw new Error(`not a file's results: ${JSON.stringify(text)}`);
  return { path: m[1], count: m[2], matches: [...m[3].matchAll(/\s*(.*?)\s*(\[\d+,\d+\])/gs)].map(([, line, label]) => [line, label]) };
}

// ------------------------------------------------------------------ the zoom of the IDE

/**
 * The IDE Font Size as zoom.test.mjs reads it: as the options hold it, as the menu bar's first item is drawn, the
 * scale the IDE derives from it, the height of the toolbar's Build button, and how often the options were saved.
 */
export async function zoomState(c) {
  const { value: option } = (await ask(c, "options.get")).options.find((o) => o.name === "fontSize");
  const label = plain((await ask(c, "menu.bar")).items[0].text);
  const run = (await ask(c, "capture.text", { target: { window: true } })).runs.find((r) => r.text.trim() === label);
  if (!run) throw new Error(`the IDE draws no text ${JSON.stringify(label)}, the menu bar's first item`);
  const [build] = (await ask(c, "element.find", { selector: { command: "tbBuild_Start" } })).nodes;
  return { option, drawn: `${run.font.size}px`, scaling: (await ask(c, "ide.get")).zoom, icon: build.bounds.h, saves: await optionSaves(c) };
}

// ------------------------------------------------------------------ the AI models

/**
 * Sets the AI models of the IDE's options, as the IDE Options dialog does. The option holds the list, or the list's JSON
 * in base64 where its default is a string. Whether the IDE then restarts its compiler by itself within `timeout`, as the
 * page does for this option; the new one has compiled when it does.
 */
export async function setAiModels(c, models, { timeout = 15000 } = {}) {
  const option = (await ask(c, "options.get")).options.find((o) => o.name === "aiModels");
  if (!option) throw new Error("the IDE has no option aiModels");
  const pid = async () => (await ask(c, "compiler.get")).pid ?? null;
  const before = await pid();
  const value = typeof option.default === "string" ? Buffer.from(JSON.stringify(models), "utf8").toString("base64") : models;
  await ask(c, "options.set", { values: { aiModels: value } });
  const restarted = await until(async () => {
    const now = await pid();
    return now !== null && now !== before;
  }, timeout);
  if (restarted && !(await idle(c, ["compiler"], { timeout: 60000 }))) throw new Error("the compiler was not idle after the AI models were set");
  return restarted;
}

// ------------------------------------------------------------------ an add-in's tool window and the panel layouts

const layoutOf = (c) => ask(c, "layout.get");
const windowOf = async (c, id) => (await ask(c, "toolWindow.list")).windows.find((w) => w.id === id) ?? null;
// The panel a tool window is in, which layout.get names by an id of its own: the one with the window's title.
export async function panelOf(c, id) {
  const w = await windowOf(c, id);
  if (!w) throw new Error(`there is no tool window ${id}`);
  const found = (await layoutOf(c)).panels.filter((p) => p.title.trim() === w.title.trim());
  if (found.length !== 1) throw new Error(`${found.length} panels have the title ${JSON.stringify(w.title)} of the tool window ${id}`);
  return found[0];
}

/**
 * A tool window as toolwindow-layouts.test.mjs reads it, null when the IDE has none of that id: `id`, another one
 * once the window was made again; whether its elements are in the IDE's window; whether it floats and shows; and,
 * while it does both, its floating panel's place and size.
 */
export async function toolWindowState(c, id) {
  const w = await windowOf(c, id);
  if (!w) return null;
  const inPage = (await ask(c, "element.tree")).nodes.some((n) => n.handle === w.root);
  const [floating, shown] = [!w.docked, inPage && w.visible];
  let box = null;
  if (floating && shown) {
    const r = (await panelOf(c, id)).bounds;
    box = { left: Math.round(r.x), top: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) };
  }
  return { id: w.root, inPage, floating, shown, box };
}

export const floatToolWindow = async (c, id, { left, top, width, height }) =>
  ask(c, "layout.float", { panel: (await panelOf(c, id)).id, rect: { x: left, y: top, w: width, h: height } });
/**
 * Where two tool windows stand one over the other: `first` and `second`, the `z` of each one's panel, null for one that
 * does not float, and whether the focus is inside the first.
 */
export async function paneStack(c, firstId, secondId) {
  const z = async (id) => {
    const p = (await windowOf(c, id)) && (await panelOf(c, id));
    return p?.shown && !p.docked ? p.z : null;
  };
  const first = await windowOf(c, firstId);
  return { first: await z(firstId), second: await z(secondId), focusInFirst: !!first && (await elementsOf(c, first.root)).some((n) => n.focused) };
}
/** Docks a tool window at the right of the DEBUG CONSOLE. */
export async function dockToolWindow(c, id) {
  const target = (await layoutOf(c)).panels.find((p) => /^debug console/i.test(p.title.trim()));
  if (!target) throw new Error("the IDE has no DEBUG CONSOLE pane");
  await ask(c, "layout.dock", { panel: (await panelOf(c, id)).id, target: target.id, side: "right" });
}

/** Window > Panel Layouts > Save Current Panel Layout As, whose box asks for the name and takes it with Enter. */
export async function saveLayout(c, name, { timeout = 5000 } = {}) {
  await command(c, "tbPanels_SaveCurrentPanelLayoutAs");
  const asksName = (d) => d.kind !== "native" && d.fields.some((f) => f.kind === "text");
  const box = await until(async () => (await dialogs(c)).findLast(asksName), timeout);
  if (!box) throw new Error("no box asks for the layout's name");
  await ask(c, "dialog.setField", { handle: box.handle, field: box.fields.find((f) => f.kind === "text").id, value: name });
  await pressKey(c, "Enter");
  const saved = await until(async () => {
    const l = await layoutOf(c);
    return l.saved.includes(name) && l.active === name;
  }, timeout);
  if (!saved) throw new Error(`the layout ${name} was not saved`);
}
/** Applies a layout as Window > Panel Layouts does. */
export const applyLayout = (c, name) => (name === "<DEFAULT>" ? ask(c, "layout.reset") : ask(c, "layout.set", { name }));

/** The middle of the right or the bottom edge of a floating tool window's panel, where the mouse resizes it; null when it does not float. */
export async function resizeEdge(c, id, edge) {
  const { floating, shown, box } = await toolWindowState(c, id);
  if (!floating || !shown) return null;
  const { left, top, width, height } = box;
  return edge === "right" ? { x: left + width - 1, y: top + height / 2 } : { x: left + width / 2, y: top + height - 1 };
}

// ------------------------------------------------------------------ a web page in a tool window

/** Lets the IDE's requests to the test's own server through, by any URL of it (protocol 1.15); the others are still recorded, and fail. */
export const allowServer = (c, url) => ask(c, "ide.setNetwork", { networkAllow: [new URL(url).origin] });
/** The errors that the IDE's own code did not catch, since guard(), each as its first line, without the browser's word Uncaught. */
export const pageErrors = async (c) =>
  recorded(c, "pageErrors", (event, p) => (event === "ide.internalError" ? [p.message.split("\n")[0].replace(/^Uncaught (?:\(in promise\) )?/, "")] : []), { keep: true });

/** The embedded frame whose URL begins with `origin`, or null. */
export const frameOf = async (c, origin) => (await ask(c, "web.frames")).frames.find((f) => f.url.startsWith(origin)) ?? null;
// A method of the browser of that frame.
async function devtools(c, origin, method, params = {}) {
  const frame = await frameOf(c, origin);
  if (!frame) throw new Error(`no frame on ${origin}`);
  return onFrame(c, frame, method, params);
}
/** A method of the browser of a frame that web.frames gave. */
export const onFrame = async (c, frame, method, params = {}) => (await ask(c, "web.devtools", { frame: frame.id, method, params })).result;
// The browser's node for the first element in the frame that `css` matches.
async function frameNode(c, origin, css) {
  await devtools(c, origin, "DOM.enable");
  const { root } = await devtools(c, origin, "DOM.getDocument");
  const { nodeId } = await devtools(c, origin, "DOM.querySelector", { nodeId: root.nodeId, selector: css });
  if (!nodeId) throw new Error(`the page in the frame has no ${css}`);
  return nodeId;
}
/** The middle of an element of the frame's page, in the frame's own coordinates. */
export async function frameElement(c, origin, css) {
  const { model } = await devtools(c, origin, "DOM.getBoxModel", { nodeId: await frameNode(c, origin, css) });
  const [x, y] = [0, 1].map((k) => model.border.filter((_, i) => i % 2 === k));
  const middle = (v) => (Math.min(...v) + Math.max(...v)) / 2;
  return { x: middle(x), y: middle(y) };
}
/** The title of the frame's page; "" while it has none, or while another page is loading. */
export const frameTitle = async (c, origin) =>
  unless(["refused", "noSuchElement"], "", async () => {
    await devtools(c, origin, "DOM.enable");
    const { root } = await devtools(c, origin, "DOM.getDocument");
    const { nodeId } = await devtools(c, origin, "DOM.querySelector", { nodeId: root.nodeId, selector: "title" });
    return nodeId ? (await devtools(c, origin, "DOM.getOuterHTML", { nodeId })).outerHTML.replace(/<[^>]*>/g, "") : "";
  });
/** How far down the frame's page is scrolled. */
export const frameScroll = async (c, origin) => (await devtools(c, origin, "Page.getLayoutMetrics")).cssLayoutViewport.pageY;
/** A property of the computed style of an element of the frame's page. */
export async function frameStyle(c, origin, css, name) {
  const nodeId = await frameNode(c, origin, css);
  await devtools(c, origin, "CSS.enable");
  const { computedStyle } = await devtools(c, origin, "CSS.getComputedStyleForNode", { nodeId });
  return computedStyle.find((p) => p.name === name)?.value ?? null;
}

// The element with an add-in's own id in a tool window.
export const ownElement = async (c, { toolWindow: w, css }) => (await ask(c, "element.find", { selector: { id: await ownId(c, w, css.replace(/^#/, "")) } })).nodes[0];
export const hasFocus = async (c, target) => (await ownElement(c, target)).focused;
/** Whether all the text that an element of a tool window draws is bold. */
export async function isBold(c, target) {
  const { runs } = await ask(c, "capture.text", { target: { handle: (await ownElement(c, target)).handle } });
  const drawn = runs.filter((r) => r.text.trim());
  return drawn.length > 0 && drawn.every((r) => r.font.weight >= 600);
}
/** Where the content of a tool window is, as elementRect gives a place. */
export async function toolWindowBody(c, id) {
  const { x, y, w, h } = (await ask(c, "element.describe", { handle: (await windowOf(c, id)).root })).node.bounds;
  return { x, y, width: w, height: h };
}
/** The tool windows but `id`, each with its id, its title, and those of its elements whose own ids `re` matches, in order. */
export async function otherToolWindows(c, id, re) {
  const out = [];
  for (const w of (await ask(c, "toolWindow.list")).windows.filter((x) => x.id !== id)) {
    const own = (await elementsOf(c, w.root)).filter((n) => n.id.startsWith(`${w.id}/`)).map((n) => n.id.slice(w.id.length + 1));
    out.push({ id: w.id, title: w.title, divs: own.filter((x) => re.test(x)) });
  }
  return out;
}

export { elementRect, notifications, until };
