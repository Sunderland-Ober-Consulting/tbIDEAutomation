// What the cases on the controls of a dialog and of a tool window share (SPEC.md section 4, "What has an element",
// and section 5.5). The made-up controls are the same in the stand-in's dialog (test/standin Screen.twin) and in the
// tool window of the suite's add-in: a row with no text of its own, "Conformance row", closed, that holds the texts
// First and Second; a button Toggle, which a click turns on and draws again; and a button Greyed.

import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const WAIT_MS = 10000;

async function ask(c, method, params) {
  const r = await c.request(method, params, { timeout: 30000 });
  assert.ok(r.result, `${method}: ${JSON.stringify(r)}`);
  return r.result;
}
const listed = async (c, root) => (await ask(c, "element.find", { selector: { within: root, visibleFirst: false }, all: true })).nodes;

/** Every control under `root`, listed by element.find; throws unless element.tree has the same ones in the same order. */
export async function controlsUnder(c, root) {
  for (const end = Date.now() + WAIT_MS; ; await sleep(200)) {
    const nodes = await listed(c, root);
    const { children } = await ask(c, "element.tree", { root });
    const walk = (h) => (children[h] ?? []).flatMap((k) => [k, ...walk(k)]);
    const [found, held] = [nodes.map((n) => n.handle), walk(root)];
    if (found.length && JSON.stringify(found) === JSON.stringify(held)) return nodes;
    // what is still being drawn can change between the two requests
    assert.ok(Date.now() < end, `element.find gives ${found.length} controls, and element.tree ${held.length}, or in another order`);
  }
}

/** The made-up controls under `root`, checked, and the toggle clicked; false when they are not there. */
export async function checkMadeUp(c, root) {
  const nodes = await controlsUnder(c, root);
  const row = nodes.find((n) => n.name === "Conformance row");
  if (!row) return false;
  assert.equal(row.role, "listItem", JSON.stringify(row));
  assert.equal(row.text.trim(), "", "the row's text is its parts'");
  assert.ok(row.states.includes("collapsed") && !row.states.includes("expanded"), JSON.stringify(row));
  assert.equal(row.properties?.tooltip, "A row of the suite's", JSON.stringify(row));

  const parts = (await listed(c, row.handle)).filter((n) => n.text.trim());
  assert.deepEqual(parts.map((n) => n.text.trim()), ["First", "Second"]);
  assert.deepEqual(parts.map((n) => n.properties?.tooltip), [undefined, "From the suite"]);

  const button = (all, text) => {
    const n = all.find((x) => x.role === "button" && x.text.trim() === text);
    assert.ok(n, `no button ${text}: ${JSON.stringify(all.map((x) => [x.role, x.text]))}`);
    return n;
  };
  assert.equal(button(nodes, "Greyed").enabled, false);
  const toggle = button(nodes, "Toggle");
  assert.equal(toggle.enabled, true);
  assert.ok(!toggle.states.includes("pressed"), JSON.stringify(toggle));
  await ask(c, "element.click", { handle: toggle.handle });
  let now = null;
  for (const end = Date.now() + WAIT_MS; Date.now() < end; await sleep(100)) {
    now = button(await controlsUnder(c, root), "Toggle");
    if (now.states.includes("pressed")) break;
  }
  assert.ok(now?.states.includes("pressed"), `the toggle is not pressed after a click: ${JSON.stringify(now)}`);
  if (now.handle !== toggle.handle) {
    const r = await c.request("element.describe", { handle: toggle.handle });
    assert.equal(r.error?.code, "stale", `the toggle drawn before: ${JSON.stringify(r)}`);
  }
  return true;
}
