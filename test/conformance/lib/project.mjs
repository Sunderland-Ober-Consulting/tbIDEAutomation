// The project the cases of sections 5.7 and 5.8 open: fixture/ConformanceDemo, a project folder as
// tblaunch unpacks one (Settings and Sources\Main.twin), copied into the temp folder for each IDE,
// so that a save never writes into the repository.

import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixture", "ConformanceDemo");

// The project's name, as its Settings give it.
export const PROJECT_NAME = "ConformanceDemo";

// A copy of the fixture: {folder, main, remove}, where `main` is Main.twin's text on disk.
export function stageProject() {
  const parent = mkdtempSync(path.join(tmpdir(), "tbia-project-"));
  const folder = path.join(parent, PROJECT_NAME);
  cpSync(fixture, folder, { recursive: true });
  return {
    folder,
    parent,
    main: readFileSync(path.join(folder, "Sources", "Main.twin"), "utf8"),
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
