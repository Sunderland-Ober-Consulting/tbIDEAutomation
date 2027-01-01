// The projects the cases open: fixture/ConformanceDemo, and fixture/DesignerDemo, which has a form,
// for the designer's cases (section 5.13), fixture/BuildDemo for what builds or runs, fixture/TestDemo for its test cases (section 5.12), and the four fixture/AfterBuild* projects, each with a
// [RunAfterBuild] procedure, for afterbuild.test.mjs (section 5.10). Each is a project folder as
// tblaunch unpacks one (Settings and Sources), copied into the temp folder for each IDE,
// so that a save never writes into the repository. When TBIA_PROJECT_FILE names ConformanceDemo
// packed into a file (run.mjs --project-file), the copy is of the file, and the IDE is given it
// instead; another project's is then the file of its name beside it.

import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixture");

// The project's name, as its Settings give it.
export const PROJECT_NAME = "ConformanceDemo";

// The project with a form: Form1, with Command1, Text1, which is locked, and the control array Command2.
export const DESIGNER_PROJECT = "DesignerDemo";

// The project that builds and runs. ConformanceDemo compiles, but the compiler cannot build it: it has
// no Sub Main, and no reference, so that Err and Timer are unknown to it. A module named Main hides
// the Sub, so this one's is Startup; and Main calls Hello, since an error in a Sub that nothing calls
// does not fail a build.
export const BUILD_PROJECT = "BuildDemo";

// The project with test cases, in the module Cases, for debugger.evaluate's `test` context: one that
// passes, two that fail, and one that lasts 3 s.
export const TEST_PROJECT = "TestDemo";

// A copy of the project named: {open, picked, main, remove}, where `open` is what the IDE is given, the folder or
// the packed file, `picked` what a file picker is answered with for ConformanceDemo (a copy of
// TBIA_PICKER_FILE, run.mjs --picker-file, or else `open`), and `main` Main.twin's text in the fixture.
export function stageProject(name = PROJECT_NAME) {
  const fixture = path.join(fixtures, name);
  const parent = mkdtempSync(path.join(tmpdir(), "tbia-project-"));
  let open = path.join(parent, name);
  const packed = process.env.TBIA_PROJECT_FILE;
  if (packed) {
    open += path.extname(packed);
    copyFileSync(path.join(path.dirname(packed), name === PROJECT_NAME ? path.basename(packed) : name + path.extname(packed)), open);
  } else {
    cpSync(fixture, open, { recursive: true });
  }
  let picked = open;
  if (process.env.TBIA_PICKER_FILE && name === PROJECT_NAME) {
    const dir = path.join(parent, "picked");
    mkdirSync(dir);
    picked = path.join(dir, path.basename(process.env.TBIA_PICKER_FILE));
    copyFileSync(process.env.TBIA_PICKER_FILE, picked);
  }
  return {
    open,
    picked,
    parent,
    main: readFileSync(path.join(fixture, "Sources", "Main.twin"), "utf8"),
    remove: () => rmSync(parent, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }),
  };
}

// A text with its line breaks as LF, so that a text the IDE holds compares with the file's.
export const lf = (s) => s.replaceAll("\r\n", "\n");

// project.get once the project is loaded; fails after `timeout`.
export async function loadedProject(c, timeout = 60000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const r = await c.request("project.get", {});
    assert.ok(r.result, JSON.stringify(r));
    if (r.result.loaded && r.result.path) return r.result;
    if (Date.now() >= deadline) assert.fail(`the project did not load within ${timeout} ms: ${JSON.stringify(r.result)}`);
    await sleep(100);
  }
}

// The IDE's own path of Main.twin, from project.files.
export const mainPath = (c) => filePath(c, "Main.twin");

// The IDE's own path of the project's file `name`, from project.files.
export async function filePath(c, name) {
  const r = await c.request("project.files", {});
  assert.ok(r.result?.items, JSON.stringify(r));
  const item = r.result.items.find((i) => i.name === name);
  assert.ok(item, `project.files lists no ${name}: ${JSON.stringify(r.result.items)}`);
  return item.path;
}

// The explorer row whose data.path is `p`, searched through the children; undefined for none.
export function rowOf(rows, p) {
  for (const r of rows ?? []) {
    if (r.data?.path === p) return r;
    const inner = rowOf(r.children, p);
    if (inner) return inner;
  }
  return undefined;
}
