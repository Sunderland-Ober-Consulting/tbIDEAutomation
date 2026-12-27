// Substitutions (SPEC.md section 9): a regular expression that is not one is invalidParams at
// configure; a draw rule replaces a word the IDE draws in capture.text's runs and is counted in
// capture.raster's substituted; a views rule replaces a string of a view's answer; a /regex/
// forbidden pattern that matches the drawn text fails the capture, and one that does not lets it
// through. A plain IDE is started first, to learn a word it draws and a string a view gives; an
// IDE that does not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connect } from "./lib/client.mjs";
import { readyIde, startIde, stopIde, setUpFailed, skipsFor, lacks, READY_MS } from "./lib/ide.mjs";

const CAPTURE_MS = 30000;
const WINDOW = { target: { window: true } };

let plain = null;
let failed = null;
// a word the plain IDE draws; a view, the path of a string in its answer, and a word of it
let word = null;
let view = null;
let viewText = null;

// The path of the first string in v holding a word of three letters or more, or null.
function stringPath(v, path = []) {
  if (typeof v === "string") return /[A-Za-z]{3,}/.test(v) ? path : null;
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      const p = stringPath(x, [...path, k]);
      if (p) return p;
    }
  }
  return null;
}
const at = (v, path) => path.reduce((x, k) => x?.[k], v);

before(async () => {
  try {
    plain = await readyIde();
    if (!lacks(plain.hello, "capture.text").length) {
      await still(plain.c);
      const r = await plain.c.request("capture.text", WINDOW, { timeout: CAPTURE_MS });
      for (const run of r.result?.runs ?? []) {
        const m = /[A-Za-z]{4,}/.exec(run.text);
        if (m) {
          word = m[0];
          break;
        }
      }
    }
    for (const method of ["ide.get", "window.get", "designer.get", "layout.get"]) {
      if (lacks(plain.hello, method).length) continue;
      const r = await plain.c.request(method, {});
      const path = stringPath(r.result);
      if (path) {
        view = { method, path };
        viewText = /[A-Za-z]{3,}/.exec(at(r.result, path))[0];
        break;
      }
    }
  } catch (e) {
    failed = await setUpFailed(e, plain);
  } finally {
    plain?.c.close();
    await stopIde(plain?.ide);
  }
});

function skipUnless(t, ...names) {
  return skipsFor(t, plain?.hello, failed, "substitutions", ...names);
}

async function still(c) {
  const r = await c.request("wait.idle", { for: ["ui"], timeout: CAPTURE_MS }, { timeout: CAPTURE_MS + 5000 });
  assert.equal(r.result?.idle, true, JSON.stringify(r));
}

// A word as a regular expression of itself.
const literally = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

test("configure refuses a regular expression that is not one, naming the member", async (t) => {
  if (skipUnless(t)) return;
  const ide = await startIde();
  try {
    const c = await connect(ide.pipe);
    await c.event("hello");
    let r = await c.request("configure", { substitutions: [{ find: "a(", regex: true, replace: "b" }] });
    assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
    assert.equal(r.error.data?.member, "substitutions[0].find", JSON.stringify(r));
    r = await c.request("configure", { forbidden: ["/[b-a]/"] });
    assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
    assert.equal(r.error.data?.member, "forbidden[0]", JSON.stringify(r));
    r = await c.request("configure", {});
    assert.ok(r.result, JSON.stringify(r));
    await c.event("ready", { timeout: READY_MS });
    c.close();
  } finally {
    await stopIde(ide);
  }
});

test("a draw rule replaces a drawn word, counted in substituted, and a views rule a string of a view", async (t) => {
  if (skipUnless(t, "capture.text", "capture.raster")) return;
  if (!word) return t.skip("the IDE drew no word to replace");
  const subs = [{ find: word, replace: "Tbiasub", where: ["draw"] }];
  if (viewText) subs.push({ find: `(${literally(viewText)})`, regex: true, replace: "tbia-$1", where: ["views"] });
  const run = await readyIde({ substitutions: subs, forbidden: ["/Tbia\\d{12}/"] });
  try {
    const { c } = run;
    await still(c);
    let r = await c.request("capture.text", WINDOW, { timeout: CAPTURE_MS });
    assert.ok(r.result, JSON.stringify(r).slice(0, 2000));
    const texts = r.result.runs.map((x) => x.text);
    assert.ok(texts.some((x) => x.includes("Tbiasub")), JSON.stringify(texts));
    assert.ok(!texts.some((x) => x.includes(word)), JSON.stringify(texts));
    r = await c.request("capture.raster", WINDOW, { timeout: CAPTURE_MS });
    assert.ok(r.result, JSON.stringify(r).slice(0, 2000));
    const fired = r.result.substituted.find((s) => s.pattern === word);
    assert.ok(fired && fired.count >= 1, JSON.stringify(r.result.substituted));
    if (viewText) {
      r = await c.request(view.method, {});
      assert.ok(String(at(r.result, view.path)).includes(`tbia-${viewText}`), `${view.method}: ${JSON.stringify(r)}`);
    }
  } finally {
    run.c.close();
    await stopIde(run.ide);
  }
});

test("a /regex/ forbidden pattern that matches the drawn text fails the capture", async (t) => {
  if (skipUnless(t, "capture.raster")) return;
  if (!word) return t.skip("the IDE drew no word to forbid");
  const pattern = `/${literally(word.slice(0, -1))}.\\b/`;
  const run = await readyIde({ forbidden: [pattern] });
  try {
    await still(run.c);
    const r = await run.c.request("capture.raster", WINDOW, { timeout: CAPTURE_MS });
    assert.equal(r.error?.code, "forbidden", JSON.stringify(r).slice(0, 2000));
    assert.equal(r.error.data?.pattern, pattern, JSON.stringify(r));
    assert.ok(r.error.data?.text.includes(word), JSON.stringify(r));
  } finally {
    run.c.close();
    await stopIde(run.ide);
  }
});
