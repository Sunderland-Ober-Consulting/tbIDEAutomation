// The controls of a dialog, a tool window or anything else of the IDE's window, for a client to go through: what is there
// now, whoever put it there, with no knowledge of the IDE's page or of an add-in (SPEC.md sections 4 and 5.5; protocol
// 1.16 has the rule on which controls there are).
//
//     const box = await openDialog(c, "Manage Keyboard Shortcuts");
//     for (const k of await box.controls()) console.log(k.role, k.label, k.tooltip, k.states);
//     await (await box.control({ role: "button", label: "Table" })).click();
//
// A control is the protocol's Node, with `label`, its text, or its name when it shows none; `tooltip`, "" for none; `value`;
// `parent` and `children`, the controls that hold it and that it holds; `all()`, every control in it; and the actions `click`,
// `hover` and `type`. A list is a picture of one moment: an action can have the dialog draw its controls again, and the old
// ones are then `stale`. So an action waits until the IDE is still, and the client then asks for the controls again.

import { ask, pressKey, typeText } from "./protocol-operate.mjs";

const still = (c, timeout) => ask(c, "wait.idle", { for: ["ui"] }, timeout);

/** Every control under the element `root`, in tree order, once the IDE is still. */
export async function controlsOf(c, root, { timeout = 5000 } = {}) {
  await still(c, timeout);
  const { nodes, children } = await ask(c, "element.tree", { root });
  const made = new Map(nodes.map((n) => [n.handle, control(c, n, timeout)]));
  const walk = (h, parent) =>
    (children[h] ?? []).flatMap((k) => {
      const one = made.get(k);
      one.parent = parent;
      parent?.children.push(one);
      return [one, ...walk(k, one)];
    });
  return walk(root, null);
}

function control(c, node, timeout) {
  const act = async (method, params) => {
    await ask(c, method, { handle: node.handle, ...params });
    await still(c, timeout);
  };
  const self = {
    ...node,
    label: node.text.trim() || node.name,
    tooltip: node.properties?.tooltip ?? "",
    value: node.properties?.value ?? null,
    parent: null,
    children: [],
    all: () => self.children.flatMap((k) => [k, ...k.all()]),
    click: (params = {}) => act("element.click", params),
    hover: () => act("element.hover", {}),
    /** Gives a text box this text in place of what it holds, as a user types it. */
    async type(text) {
      await act("element.click", {});
      await pressKey(c, "a", { ctrl: true });
      await (text ? typeText(c, text) : pressKey(c, "Delete"));
      await still(c, timeout);
    },
  };
  return self;
}

const fits = (k, wanted) => Object.entries(wanted).every(([name, v]) => (v instanceof RegExp ? v.test(k[name]) : k[name] === v));

/** What is under the element `root`, to ask for again after each change. `control` throws unless exactly one fits. */
export function within(c, root, options) {
  const controls = () => controlsOf(c, root, options);
  return {
    root,
    controls,
    async control(wanted) {
      const found = (await controls()).filter((k) => k.visible && fits(k, wanted));
      const said = JSON.stringify(wanted, (_, v) => (v instanceof RegExp ? String(v) : v));
      if (found.length !== 1) throw new Error(`${found.length} controls fit ${said}`);
      return found[0];
    },
  };
}

/** The topmost dialog of the IDE's own that is up, or the one with this title; throws when there is none. */
export async function openDialog(c, title, options) {
  const { dialogs } = await ask(c, "dialog.list");
  const d = dialogs.findLast((x) => x.kind !== "native" && (title === undefined || x.title.trim() === title));
  if (!d) throw new Error(title === undefined ? "no dialog is up" : `no dialog ${title} is up`);
  return within(c, d.handle, options);
}
/** What an add-in's tool window holds. */
export async function openToolWindow(c, id, options) {
  const w = (await ask(c, "toolWindow.list")).windows.find((x) => x.id === id);
  if (!w) throw new Error(`there is no tool window ${id}`);
  return within(c, w.root, options);
}
