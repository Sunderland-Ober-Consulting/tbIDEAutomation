// Capture (SPEC.md sections 5.16 and 8), over the fixture project opened on the command line:
// capture.raster's PNG is 8-bit RGBA at the bounds times the scale, opaque on the theme's
// background, with its bounds snapped outward to whole pixels; two captures of a still state are
// identical (section 11, determinism); capture.text's runs; capture.vector's SVG is the bounds'
// size, has no script, foreignObject or external reference, and holds capture.text's runs as text
// (section 11, capture); a forbidden word drawn fails the capture with forbidden and no picture;
// and the params' errors. An IDE that does not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks } from "./lib/ide.mjs";
import { stageProject, loadedProject } from "./lib/project.mjs";
import { readPng } from "./lib/png.mjs";

const CAPTURE_MS = 30000;
const WINDOW = { target: { window: true } };

let stage = null;
let run = null;

before(async () => {
  stage = stageProject();
  run = await readyIde({}, { project: stage.open });
  if (!lacks(run.hello, "project.get").length) await loadedProject(run.c);
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
  stage?.remove();
});

function skipUnless(t, ...names) {
  const missing = lacks(run.hello, ...names);
  if (missing.length) {
    t.skip(`the IDE does not serve ${missing.join(", ")}`);
    return true;
  }
  return false;
}

async function still(c) {
  const r = await c.request("wait.idle", { for: ["ui"], timeout: CAPTURE_MS }, { timeout: CAPTURE_MS + 5000 });
  assert.equal(r.result?.idle, true, JSON.stringify(r));
}

async function capture(c, method, params) {
  const r = await c.request(method, params, { timeout: CAPTURE_MS });
  assert.ok(r.result, `${method}: ${JSON.stringify(r).slice(0, 2000)}`);
  return r.result;
}

// The PNG of a raster result, checked against section 8.1 and the bounds times the scale.
function pictureOf(result) {
  const png = readPng(Buffer.from(result.png, "base64"));
  assert.equal(png.depth, 8, "8-bit");
  assert.equal(png.colour, 6, "RGBA");
  assert.equal(png.interlace, 0, "not interlaced");
  assert.equal(png.width, Math.round(result.bounds.w * result.scale));
  assert.equal(png.height, Math.round(result.bounds.h * result.scale));
  return png;
}

const escapeXml = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

test("capture.raster of the window is an opaque 8-bit RGBA PNG of its bounds", async (t) => {
  if (skipUnless(t, "capture.raster")) return;
  await still(run.c);
  const r = await capture(run.c, "capture.raster", WINDOW);
  assert.equal(r.scale, 1);
  assert.ok(r.bounds.w > 0 && r.bounds.h > 0, JSON.stringify(r.bounds));
  assert.ok(Array.isArray(r.substituted), "substituted");
  const png = pictureOf(r);
  for (let i = 3; i < png.pixels.length; i += 4) {
    if (png.pixels[i] !== 255) assert.fail(`pixel ${(i - 3) / 4} has alpha ${png.pixels[i]} on an opaque background`);
  }
});

test("two captures of a still state are identical", async (t) => {
  if (skipUnless(t, "capture.raster")) return;
  await still(run.c);
  const a = await capture(run.c, "capture.raster", WINDOW);
  const b = await capture(run.c, "capture.raster", WINDOW);
  assert.equal(a.png, b.png);
});

test("at scale 2 the picture has twice the pixels of the same bounds", async (t) => {
  if (skipUnless(t, "capture.raster")) return;
  await still(run.c);
  const one = await capture(run.c, "capture.raster", { target: { rect: { x: 0, y: 0, w: 120, h: 40 } } });
  const two = await capture(run.c, "capture.raster", { target: { rect: { x: 0, y: 0, w: 120, h: 40 } }, scale: 2 });
  assert.deepEqual(two.bounds, one.bounds);
  assert.equal(two.scale, 2);
  const p1 = pictureOf(one);
  const p2 = pictureOf(two);
  assert.equal(p2.width, p1.width * 2);
  assert.equal(p2.height, p1.height * 2);
});

test("a rect's bounds are snapped outward to whole pixels", async (t) => {
  if (skipUnless(t, "capture.raster")) return;
  const r = await capture(run.c, "capture.raster", { target: { rect: { x: 10.3, y: 20.6, w: 30.2, h: 9.5 } } });
  assert.deepEqual(r.bounds, { x: 10, y: 20, w: 31, h: 11 });
  const h = await capture(run.c, "capture.raster", { target: { rect: { x: 10.3, y: 20.6, w: 30.2, h: 9.5 } }, scale: 2 });
  assert.deepEqual(h.bounds, { x: 10, y: 20.5, w: 30.5, h: 10 });
  pictureOf(h);
});

test("capture.text gives runs with their bounds, font, clip and node", async (t) => {
  if (skipUnless(t, "capture.text")) return;
  const r = await capture(run.c, "capture.text", WINDOW);
  assert.ok(Array.isArray(r.runs), JSON.stringify(r));
  for (const run_ of r.runs) {
    assert.equal(typeof run_.text, "string");
    for (const k of ["x", "y", "w", "h"]) assert.equal(typeof run_.bounds[k], "number", JSON.stringify(run_));
    assert.equal(typeof run_.font.family, "string");
    assert.equal(typeof run_.font.size, "number");
    assert.equal(typeof run_.clipped, "boolean");
    assert.equal(typeof run_.node, "number");
  }
});

test("capture.vector is an SVG of the bounds, self-contained, with capture.text's runs as text", async (t) => {
  if (skipUnless(t, "capture.vector", "capture.text")) return;
  await still(run.c);
  const v = await capture(run.c, "capture.vector", WINDOW);
  const svg = v.svg;
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0];
  assert.ok(root, "an svg element");
  const attr = (n) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
  assert.equal(parseFloat(attr("width")), v.bounds.w);
  assert.equal(parseFloat(attr("height")), v.bounds.h);
  const box = attr("viewBox").trim().split(/[\s,]+/).map(Number);
  assert.deepEqual(box.slice(2), [v.bounds.w, v.bounds.h]);
  assert.doesNotMatch(svg, /<script|<foreignObject/i);
  for (const m of svg.matchAll(/href\s*=\s*["']([^"']*)["']/gi)) assert.match(m[1], /^(#|data:)/, m[0]);
  for (const m of svg.matchAll(/url\(\s*["']?([^"')]*)/gi)) assert.match(m[1], /^(#|data:)/, m[0]);
  assert.ok(Array.isArray(v.fonts) && Array.isArray(v.unsupported) && Number.isInteger(v.images), JSON.stringify({ ...v, svg: undefined }));
  const text = await capture(run.c, "capture.text", WINDOW);
  for (const r of text.runs) assert.ok(svg.includes(escapeXml(r.text)), `the SVG has no text ${JSON.stringify(r.text)}`);
});

test("a forbidden word drawn fails the capture, with no picture", async (t) => {
  if (skipUnless(t, "capture.raster", "capture.text")) return;
  const text = await capture(run.c, "capture.text", WINDOW);
  const drawn = text.runs.find((r) => r.text.trim().length >= 3 && !r.text.startsWith("/"));
  if (!drawn) {
    t.skip("the IDE draws no text to forbid");
    return;
  }
  const word = drawn.text.trim().slice(0, 3);
  const other = await readyIde({ forbidden: [word] }, { project: stage.open });
  try {
    if (!lacks(other.hello, "project.get").length) await loadedProject(other.c);
    const methods = ["capture.raster", ...(lacks(other.hello, "capture.vector").length ? [] : ["capture.vector"])];
    for (const method of methods) {
      const r = await other.c.request(method, WINDOW, { timeout: CAPTURE_MS });
      assert.equal(r.error?.code, "forbidden", `${method}: ${JSON.stringify(r).slice(0, 500)}`);
      assert.equal(r.error.data.pattern, word);
      assert.ok(r.error.data.text.includes(word), JSON.stringify(r.error.data));
      assert.equal(r.result, undefined);
    }
  } finally {
    other.c.close();
    await stopIde(other.ide);
  }
});

test("a target with none or two of handle, rect and window is invalidParams", async (t) => {
  if (skipUnless(t, "capture.raster")) return;
  for (const target of [{}, { window: true, rect: { x: 0, y: 0, w: 1, h: 1 } }]) {
    const r = await run.c.request("capture.raster", { target });
    assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  }
  const r = await run.c.request("capture.raster", { target: { rect: { x: 0, y: 0, w: 0, h: 5 } } });
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  const s = await run.c.request("capture.raster", { ...WINDOW, scale: -1 });
  assert.equal(s.error?.code, "invalidParams", JSON.stringify(s));
});

test("a transparent background without capture.alpha is unsupported", async (t) => {
  if (skipUnless(t, "capture.raster")) return;
  if (!lacks(run.hello, "capture.alpha").length) {
    t.skip("the IDE serves capture.alpha");
    return;
  }
  const r = await run.c.request("capture.raster", { ...WINDOW, background: "transparent" });
  assert.equal(r.error?.code, "unsupported", JSON.stringify(r));
});

