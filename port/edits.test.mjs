// port/lane/edits.mjs against the documentation's lane tests as they are now, with no IDE: every edit fits,
// what comes out is JavaScript, and an edited test holds no line for the page any more. TB_DOCS names the
// documentation's checkout. Whether a test then passes is for port/compare-lanes.mjs to show.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { methods } from "../test/conformance/lib/catalogue.mjs";
import { EDITS, LEFT, OWN_WINDOW, isLaneFile, ported } from "./lane/edits.mjs";

const read = (rel) => readFileSync(path.join(process.env.TB_DOCS, rel), "utf8");
const files = ["test/ide", "test/addin"].flatMap((d) => readdirSync(path.join(process.env.TB_DOCS, d)).map((f) => `${d}/${f}`)).filter(isLaneFile);

function parses(rel, source) {
  const r = spawnSync(process.execPath, ["--input-type=module", "--check", "-"], { input: source, encoding: "utf8", windowsHide: true });
  assert.equal(r.status, 0, `${rel}: ${r.stderr}`);
}

for (const rel of Object.keys(EDITS)) {
  test(`${rel}: its edits fit, and leave for the page only what LEFT names`, () => {
    assert.ok(files.includes(rel), "the documentation has no such test");
    const source = ported(rel, read(rel));
    parses(rel, source);
    const ide = OWN_WINDOW[rel] ? source.replace(OWN_WINDOW[rel], "own(") : source;
    const left = ide.split("\n").filter((l) => !/^\s*\/\//.test(l) && /\.evaluate\(|\bev\(|\w+_JS\b/.test(l));
    assert.deepEqual(left, LEFT[rel] ?? []);
    const asked = [...source.matchAll(/\bcc?\.(?:ask|request)\("([^"]+)"/g)].map((m) => m[1]);
    // a test whose page code all stays asks through the helpers alone
    assert.ok(asked.length > 0 || source.includes('from "port:kit.mjs"') || LEFT[rel]);
    assert.deepEqual(asked.filter((m) => !methods.has(m)), [], "not a request of the protocol");
  });
}

test("the rules fit other tests, change nothing but the lines they name, and what comes out parses", () => {
  let changed = 0;
  for (const rel of files.filter((f) => !EDITS[f])) {
    const before = read(rel).replaceAll("\r\n", "\n");
    const after = ported(rel, before);
    if (after === before) continue;
    changed++;
    const [a, b] = [before.split("\n"), after.split("\n")];
    assert.equal(a.length, b.length, rel);
    for (const [i, l] of b.entries()) if (l !== a[i]) assert.match(l, /c\.(?:command\("tb\w+"\)|ask\("debugger\.addWatch", \{ expression: "[^"]*" \}\)|ask\("project\.get"\)\.then\(\(p\) => !?p\.dirty\))/, rel);
    parses(rel, after);
  }
  // each test that gets edits of its own leaves this group; console-cleared, which has nothing to port, stays in it
  assert.ok(changed > 0, "the rules fit no test");
});

test("a checkout with CR LF line ends gets the same edits", () => {
  const rel = "test/ide/assert.test.mjs";
  const lf = read(rel).replaceAll("\r\n", "\n");
  assert.equal(ported(rel, lf.replaceAll("\n", "\r\n")), ported(rel, lf));
});

test("an edit that no longer fits is named with its file", () => {
  assert.throws(() => ported("test/ide/assert.test.mjs", "nothing"), /test\/ide\/assert\.test\.mjs: port\/lane\/edits\.mjs no longer fits: /);
});

// ------------------------------------------------------------------ what the edits read

// The function `name` that an edit puts in the place of the page's expression.
function reader(rel, name) {
  const [, to] = EDITS[rel].find(([, t]) => t.startsWith(`const ${name} = `));
  return new Function(`${to}\nreturn ${name};`)();
}
const answers = (byMethod) => ({ ask: async (m, p) => (typeof byMethod[m] === "function" ? byMethod[m](p) : byMethod[m]) });
const PLACE = { file: "/P/Sources/Startup.twin", line: 9, column: 1 };
const RUNNING = { running: true, paused: false, place: null, reason: null, errorPanel: null, callStack: [], stackReady: true, version: 1 };
const PAUSED = { ...RUNNING, paused: true, place: PLACE, reason: "error", errorPanel: { header: "Run-time error 9", text: "x", frame: 0, buttons: ["Stop"] }, callStack: [{ frame: 0, text: "Main", place: PLACE }], version: 2 };

test("the debugger's state, running, paused and before the stack is there", async () => {
  const one = reader("test/ide/debugger.test.mjs", "readState");
  assert.deepEqual(await one(answers({ "debugger.get": PAUSED })), { paused: true, running: true, line: 9, panel: ["Stop"] });
  assert.deepEqual(await one(answers({ "debugger.get": RUNNING })), { paused: false, running: true, line: undefined, panel: [] });
  assert.deepEqual(await reader("test/ide/assert.test.mjs", "readState")(answers({ "debugger.get": PAUSED })), { running: true, panel: ["Stop"] });

  const breakInto = (get) =>
    reader("test/ide/break-into.test.mjs", "readState")(
      answers({
        "debugger.get": get,
        "command.get": ({ id }) => ({ id, enabled: id === "tbDebug_Stop" }),
        "editor.decorations": { lines: [{ line: 3, classes: [] }, { line: 9, classes: ["activeDebugLineClass"] }] },
      }),
    );
  assert.deepEqual(await breakInto(PAUSED), { paused: true, running: true, line: 9, stack: ["Main"], marked: [9], stop: true, pause: false });
  assert.equal((await breakInto({ ...PAUSED, callStack: [], stackReady: false })).stack, null);
});

test("the margin's breakpoints, in order", async () => {
  const lines = [{ line: 9, breakpoint: true }, { line: 4, breakpoint: false }, { line: 3, breakpoint: true }];
  assert.deepEqual(await reader("test/ide/breakpoints.test.mjs", "readGlyphs")(answers({ "editor.decorations": { lines } })), [3, 9]);
});

test("the memory pane: its box, its marking and its cells", async () => {
  const rows = [{ address: "&H00000010", bytes: "D2 ??", text: "", cells: ["read", "loading"] }, { address: "&H00000020", bytes: "00", text: "", cells: ["read"] }];
  assert.deepEqual(await reader("test/ide/memory.test.mjs", "readPane")(answers({ "debugger.memory.get": { expression: "n", valid: false, rows, address: "10" } }), 1), {
    box: "n", invalid: true, focusedAddr: "10", rows: [{ addr: "&H00000010", cells: ["D2", "??"], loading: 1, invalidMem: 0 }],
  });
});

test("the watches by name, null until one is evaluated", async () => {
  const rows = [{ name: "p.X", value: "7", type: "Long" }, { name: "i", value: "", type: "" }];
  assert.deepEqual(await reader("test/ide/watches.test.mjs", "readWatches")(answers({ "debugger.watches": { rows } })), { "p.X": ["7", "Long"], i: null });
});
