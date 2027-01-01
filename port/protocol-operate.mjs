// The helpers a lane test operates the IDE with, over the automation protocol: what the documentation's
// tb-operate.mjs, tb-click.mjs, tb-input.mjs and tb-editor.mjs do over CDP, by the same names and with the
// same answers. port/lane/tb-operate.mjs gives them to the tests.
//
//   * click on one of the IDE's own buttons is command.execute of its command, and on a menu of the bar
//     menu.open; on a button of the debugger's error panel debugger.errorPanel.press; on anything else it is element.click, which aims, waits, scrolls and checks where the press lands as tb-click.mjs
//     does (SPEC.md section 5.2). port/lane/targets.mjs says what a target of the page becomes.
//   * The keys are input.key and input.text, which press the modifiers in the same order.
//   * openFile, setCursor and select are the editor's requests, which answer once the cursor is final, so
//     nothing here waits out the 700 ms in which the page may put it back.
//   * setCursor and select promise the focus to what types next, as SPEC.md section 5.8 does from protocol
//     1.5 on; they throw when the answer says otherwise.
//
// Two answers have less in them than over CDP: listViewItems gives an item's text and no HTML, and an
// error names no picture of the page. An IDE that does not list a request answers it `unsupported`, and
// the helper throws that.

import { COMMANDS, ERROR_PANEL_BUTTON, MENUS, named, selectorOf } from "./lane/targets.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// SPEC.md's default limit of a request, and how much longer the client waits for the answer.
const LIMIT_MS = 30000;
const ANSWER_MS = 5000;

// The request's result; throws an Error with the answer's `code` and `data`.
export async function ask(c, method, params = {}, limit = LIMIT_MS) {
  const r = await c.request(method, { ...params, timeout: limit }, { timeout: limit + ANSWER_MS });
  if (r.result) return r.result;
  const e = r.error ?? {};
  throw Object.assign(new Error(`${method}: ${e.code}: ${e.message}`), { code: e.code, data: e.data });
}

// ------------------------------------------------------------------ finding and clicking

// The first element that matches now, or null.
async function first(c, selector) {
  try {
    return (await ask(c, "element.find", { selector })).nodes[0] ?? null;
  } catch (e) {
    // `stale`: the tool window went since its root was read
    if (e.code === "noSuchElement" || e.code === "stale") return null;
    throw e;
  }
}

/**
 * The id of an element that an add-in gave `id`, in its tool window: prefixed by the window's id, or by the id of the
 * window's own element where the IDE gives that another, as tblaunch does (toolWindow/<id>).
 */
export async function ownId(c, toolWindow, id) {
  const plain = `${toolWindow}/${id}`;
  if (await first(c, { id: plain })) return plain;
  const w = (await ask(c, "toolWindow.list")).windows?.find((x) => x.id === toolWindow);
  const { node } = w ? await ask(c, "element.describe", { handle: w.root }).catch(() => ({})) : {};
  const own = node?.id && `${node.id}/${id}`;
  return own && own !== plain && (await first(c, { id: own })) ? own : plain;
}

// The selector of a target, with the tool window's root in it, or the add-in whose button it is; null when
// there is no such window or button now.
async function resolve(c, target) {
  const { selector, toolWindow, addinButton, own } = selectorOf(target);
  if (own) return { ...selector, id: await ownId(c, target.toolWindow, own) };
  if (addinButton) {
    for (const { name } of (await ask(c, "compiler.get")).addins) {
      const own = { id: `addin/${name}/${addinButton}`, role: "button" };
      if (await first(c, own)) return own;
    }
    // an IDE that cannot tell whose a button is leaves the add-in's name out (protocol 1.10)
    const unnamed = { id: `addin//${addinButton}`, role: "button" };
    if (!(await first(c, unnamed))) return null;
    const { nodes } = await ask(c, "element.find", { selector: unnamed, all: true });
    if (nodes.length > 1) throw new Error(`${nodes.length} add-ins have a toolbar button ${addinButton}, and the IDE does not say whose each is`);
    return unnamed;
  }
  if (!toolWindow) return selector;
  const w = (await ask(c, "toolWindow.list")).windows.find((x) => x.id === toolWindow);
  return w ? { ...selector, within: w.root } : null;
}

// The element a target names now, or null.
async function find(c, target) {
  const selector = await resolve(c, target);
  return selector && first(c, selector);
}

// Runs a command once it is enabled.
export async function command(c, id, until = Date.now() + 5000) {
  for (;;) {
    try {
      return await ask(c, "command.execute", { id });
    } catch (e) {
      if (e.code !== "disabled" || Date.now() >= until) throw e;
    }
    await sleep(100);
  }
}

// Presses a button of the debugger's error panel, once the panel is shown with it. The IDE waits for the panel
// to stand still.
async function pressErrorPanel(c, button, until) {
  for (;;) {
    try {
      return await ask(c, "debugger.errorPanel.press", { button });
    } catch (e) {
      if (!["refused", "noSuchElement"].includes(e.code) || Date.now() >= until) throw e;
    }
    await sleep(100);
  }
}

export async function click(c, target, { timeout = 5000, clickCount = 1 } = {}) {
  const until = Date.now() + timeout;
  if (target.css === ERROR_PANEL_BUTTON) return void (await pressErrorPanel(c, target.text, until));
  if (typeof target === "string" && Object.hasOwn(COMMANDS, target)) return void (await command(c, COMMANDS[target], until));
  if (typeof target === "string" && Object.hasOwn(MENUS, target)) return void (await ask(c, "menu.open", { path: [MENUS[target]], waitMs: timeout }, timeout + LIMIT_MS));
  let why = "there is no such element";
  for (;;) {
    const selector = await resolve(c, target);
    const waitMs = Math.max(0, until - Date.now());
    if (selector) {
      try {
        await ask(c, "element.click", { selector, clickCount, waitMs }, waitMs + LIMIT_MS);
        return;
      } catch (e) {
        why = `${e.message}${e.data ? ` ${JSON.stringify(e.data)}` : ""}`;
        // only a tool window that was drawn again is worth another look; element.click waited for the rest
        if (e.code !== "stale") throw new Error(`cannot click ${named(target)}: ${why}`, { cause: e });
      }
    }
    if (Date.now() >= until) throw new Error(`cannot click ${named(target)}: ${why}`);
    await sleep(100);
  }
}

export async function elementRect(c, target) {
  const n = await find(c, target);
  const { x, y, w, h } = n?.bounds ?? {};
  return n?.visible && w && h ? { x, y, width: w, height: h } : null;
}

export async function clickAt(c, x, y, { clickCount = 1 } = {}) {
  await ask(c, "input.pointer", { action: "click", x, y, button: "left", clickCount });
}

// ------------------------------------------------------------------ keys

const NAMED = new Set([
  "Enter", "Tab", "Backspace", "Escape", "Delete", "Home", "End", "PageUp", "PageDown",
  "ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "Insert",
]);
const DIGIT_SHIFTED = ")!@#$%^&*(";
// unshifted and shifted, and the code
const PUNCTUATION = {
  "  ": "Space", "`~": "Backquote", "-_": "Minus", "=+": "Equal", "[{": "BracketLeft", "]}": "BracketRight",
  "\\|": "Backslash", ";:": "Semicolon", "'\"": "Quote", ",<": "Comma", ".>": "Period", "/?": "Slash",
};

/** The `code` of a key's name as a US keyboard has it, and whether the name takes Shift. */
export function keyFor(name) {
  if (NAMED.has(name) || /^F([1-9]|1[0-2])$/.test(name)) return { code: name, shift: false };
  if (name.length !== 1) throw new Error(`no such key: ${JSON.stringify(name)}`);
  if (/[a-zA-Z]/.test(name)) return { code: `Key${name.toUpperCase()}`, shift: /[A-Z]/.test(name) };
  if (/[0-9]/.test(name)) return { code: `Digit${name}`, shift: false };
  const digit = DIGIT_SHIFTED.indexOf(name);
  if (digit >= 0) return { code: `Digit${digit}`, shift: true };
  const pair = Object.keys(PUNCTUATION).find((p) => p.includes(name));
  if (!pair) throw new Error(`no key on a US keyboard types ${JSON.stringify(name)}`);
  return { code: PUNCTUATION[pair], shift: pair[0] !== name };
}

export async function pressKey(c, name, { ctrl = false, shift = false, alt = false } = {}) {
  const k = keyFor(name);
  await ask(c, "input.key", { action: "press", key: name, code: k.code, modifiers: { ctrl, shift: shift || k.shift, alt } });
}

export async function typeText(c, text, { delay = 0 } = {}) {
  if (!text) return;
  await ask(c, "input.text", { text, delayMs: delay }, LIMIT_MS + text.length * (delay + 50));
}

// ------------------------------------------------------------------ the code editor

// An EditorState (SPEC.md section 5.8) as tb-editor.mjs gives it. An empty selection may be null, where
// the page has one at the cursor.
function stateOf(s) {
  if (!s.kind) return null;
  const from = s.selection?.start ?? s;
  const to = s.selection?.end ?? s;
  return {
    file: s.kind === "code" ? s.file : null,
    line: s.line,
    column: s.column,
    selection: { startLine: from.line, startColumn: from.column, endLine: to.line, endColumn: to.column },
    selectedText: s.selectedText,
    lineText: s.lineText,
    lines: s.lineCount,
    focused: s.focused,
  };
}

export const editorState = async (c) => stateOf(await ask(c, "editor.get"));

export async function editorText(c) {
  const s = await ask(c, "editor.get");
  return s.kind === "code" ? (await ask(c, "editor.text", { file: s.file })).text : null;
}

// The editor condition covers both waits: no reveal pending, and every edit acknowledged (section 6).
const editorIdle = async (c, limit) => (await ask(c, "wait.idle", { for: ["editor"], quietMs: 0 }, limit)).idle;
export const waitForEditAnswer = (c, { timeout = 5000 } = {}) => editorIdle(c, timeout);
export const afterReveal = (c, { timeout = 10000 } = {}) => editorIdle(c, timeout);

export async function openFile(c, file, { line = 1, column = 1 } = {}) {
  const path = file.replace(/^twinbasic:/, "");
  try {
    await ask(c, "editor.open", { file: path, line: Number(line), column: Number(column) });
  } catch (e) {
    if (e.code === "noSuchElement") throw new Error(`the project has no file ${file}`, { cause: e });
    throw e;
  }
}

function focused(s, what) {
  if (!s.focused) throw new Error(`${what}: the code editor has not taken the focus: ${JSON.stringify(s)}`);
}

export async function setCursor(c, line, column) {
  focused(await ask(c, "editor.setCursor", { line: Number(line), column: Number(column) }), "editor.setCursor");
}

export async function select(c, { startLine, startColumn, endLine, endColumn }) {
  const { file } = await ask(c, "editor.get");
  const place = (line, column) => ({ file, line: Number(line), column: Number(column) });
  const range = { start: place(startLine, startColumn), end: place(endLine, endColumn) };
  focused(await ask(c, "editor.setSelection", { range }), "editor.setSelection");
}

// ------------------------------------------------------------------ tool windows and lists

// The text of everything in a tool window, a line for each innermost element that has some, drawn or
// scrolled out: an element's `text` is its own alone (SPEC.md section 4).
async function textUnder(c, root) {
  const { nodes, children } = await ask(c, "element.tree", { root });
  const byHandle = new Map(nodes.map((n) => [n.handle, n]));
  const lines = (h) => {
    const under = (children[h] ?? []).flatMap(lines);
    const own = byHandle.get(h)?.text ?? "";
    return under.length ? under : own.trim() ? [own] : [];
  };
  return lines(root).join("\n");
}

export async function toolWindows(c) {
  const out = [];
  for (const w of (await ask(c, "toolWindow.list")).windows) {
    out.push({ id: w.id, title: w.title, visible: w.visible, text: await textUnder(c, w.root) });
  }
  return out;
}

export async function toolWindow(c, id) {
  const w = (await ask(c, "toolWindow.list")).windows.find((x) => x.id === id);
  return w ? { id: w.id, title: w.title, visible: w.visible, text: await textUnder(c, w.root) } : null;
}

export async function listViewItems(c, target) {
  const n = await find(c, target);
  return n ? (await ask(c, "element.items", { handle: n.handle })).items.map(({ text }) => ({ text })) : null;
}

// ------------------------------------------------------------------ boxes and notifications

// The IDE's own dialogs, the one on top last. A native call is not drawn in the page either.
const boxes = async (c) => (await ask(c, "dialog.list")).dialogs.filter((d) => d.kind !== "native");

export const messageBoxes = async (c) =>
  (await boxes(c)).map((d) => ({ title: d.title, text: d.text, buttons: d.buttons.map((b) => b.caption.trim()) }));

export async function answerMessageBox(c, caption) {
  const until = Date.now() + 5000;
  let why = "no box has it";
  for (;;) {
    const box = (await boxes(c)).findLast((d) => d.buttons.some((b) => b.caption.trim() === caption));
    if (box) {
      try {
        await ask(c, "dialog.answer", { handle: box.handle, button: caption });
        return;
      } catch (e) {
        if (!["stale", "disabled", "notVisible"].includes(e.code)) throw e;
        why = e.message;
      }
    }
    if (Date.now() >= until) throw new Error(`cannot click the message box's button ${JSON.stringify(caption)}: ${why}`);
    await sleep(100);
  }
}

export const notifications = async (c) => (await ask(c, "notification.list")).notifications.map((n) => n.text);

// ------------------------------------------------------------------ a test's own mouse events

const ACTION = { mouseMoved: "move", mousePressed: "down", mouseReleased: "up", mouseWheel: "wheel" };

/**
 * A CDP Input.dispatchMouseEvent that a test sends itself, as the input.pointer request of that one event.
 * `buttons`, the buttons held, has no counterpart: the IDE knows them from the presses before.
 */
export async function mouseEvent(c, { type, x, y, button, clickCount, modifiers = 0, deltaX, deltaY }) {
  const action = ACTION[type];
  if (!action) throw new Error(`not ported to the protocol: Input.dispatchMouseEvent ${type}`);
  const press = action === "down" || action === "up";
  await ask(c, "input.pointer", {
    action,
    x,
    y,
    ...(press ? { button: button ?? "left", clickCount: clickCount || 1 } : {}),
    ...(action === "wheel" ? { deltaX: deltaX ?? 0, deltaY: deltaY ?? 0 } : {}),
    modifiers: { ctrl: !!(modifiers & 2), shift: !!(modifiers & 8), alt: !!(modifiers & 1), win: !!(modifiers & 4) },
  });
  return {};
}
