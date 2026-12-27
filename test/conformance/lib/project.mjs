// The project the cases of sections 5.7 and 5.8 open: fixture/ConformanceDemo, a project folder as
// tblaunch unpacks one (Settings and Sources\Main.twin), copied into the temp folder for each IDE,
// so that a save never writes into the repository. When TBIA_PROJECT_FILE names that project packed
// into a file (run.mjs --project-file), the copy is of the file, and the IDE is given it instead.

import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixture", "ConformanceDemo");

// The project's name, as its Settings give it.
export const PROJECT_NAME = "ConformanceDemo";

// A copy of the project: {open, main, remove}, where `open` is what the IDE is given, the folder or
// the packed file, and `main` Main.twin's text in the fixture.
export function stageProject() {
  const parent = mkdtempSync(path.join(tmpdir(), "tbia-project-"));
  let open = path.join(parent, PROJECT_NAME);
  const packed = process.env.TBIA_PROJECT_FILE;
  if (packed) {
    open += path.extname(packed);
    copyFileSync(packed, open);
  } else {
    cpSync(fixture, open, { recursive: true });
  }
  return {
    open,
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
export async function mainPath(c) {
  const r = await c.request("project.files", {});
  assert.ok(r.result?.items, JSON.stringify(r));
  const item = r.result.items.find((i) => i.name === "Main.twin");
  assert.ok(item, `project.files lists no Main.twin: ${JSON.stringify(r.result.items)}`);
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
