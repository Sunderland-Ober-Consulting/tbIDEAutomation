// The project and the explorer (SPEC.md section 5.7), over the fixture project opened on the command
// line: project.get, files, readFile and settings; noSuchElement and noProject; the explorer's
// rows, reveal, select and filter; close and open with their events; and the hold of opens under
// projectOpens "hold". An IDE that does not list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks } from "./lib/ide.mjs";
import { stageProject, loadedProject, mainPath, rowOf, lf, PROJECT_NAME } from "./lib/project.mjs";

let stage = null;
let run = null;
let main = null;

before(async () => {
  stage = stageProject();
  run = await readyIde({}, { project: stage.folder });
  if (!lacks(run.hello, "project.get", "project.files").length) {
    await loadedProject(run.c);
    main = await mainPath(run.c);
  }
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
  stage?.remove();
});

function skipUnless(t, hello, ...names) {
  const missing = lacks(hello, ...names);
  if (missing.length) {
    t.skip(`the IDE does not serve ${missing.join(", ")}`);
    return true;
  }
  return false;
}

test("project.get names the project opened on the command line", async (t) => {
  if (skipUnless(t, run.hello, "project.get")) return;
  const p = await loadedProject(run.c);
  assert.equal(typeof p.path, "string");
  assert.equal(p.dirty, false, JSON.stringify(p));
  assert.ok(["win32", "win64", "nocompile"].includes(p.target), JSON.stringify(p));
  assert.ok(Number.isInteger(p.version) && Number.isInteger(p.unsavedTransactions), JSON.stringify(p));
  for (const k of ["loaded", "closing", "traceMode"]) assert.equal(typeof p[k], "boolean", k);
});

test("project.files lists the sources, and project.readFile gives a file as the IDE holds it", async (t) => {
  if (skipUnless(t, run.hello, "project.files", "project.readFile")) return;
  const { c } = run;
  const all = (await c.request("project.files", {})).result.items;
  const item = all.find((i) => i.path === main);
  assert.equal(item.type, "twin", JSON.stringify(item));
  const folder = all.find((i) => i.type === "folder" && main.startsWith(i.path + "/"));
  if (folder) {
    const inner = await c.request("project.files", { folder: folder.path });
    assert.ok(inner.result.items.some((i) => i.path === main), JSON.stringify(inner));
  }
  const r = await c.request("project.readFile", { path: main });
  assert.equal(lf(r.result?.text ?? ""), lf(stage.main), JSON.stringify(r));
});

test("project.settings gives the project's Settings as JSON", async (t) => {
  if (skipUnless(t, run.hello, "project.settings")) return;
  const r = await run.c.request("project.settings", {});
  assert.equal(r.result?.settings?.["project.name"], PROJECT_NAME, JSON.stringify(r));
});

test("an unknown file or folder is noSuchElement, and a missing path invalidParams", async (t) => {
  if (skipUnless(t, run.hello, "project.files", "project.readFile")) return;
  const { c } = run;
  const nope = `${main}.nope`;
  let r = await c.request("project.readFile", { path: nope });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
  assert.deepEqual(r.error.data, { path: nope });
  r = await c.request("project.files", { folder: "/no/such/folder" });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
  r = await c.request("project.readFile", {});
  assert.equal(r.error?.code, "invalidParams", JSON.stringify(r));
  assert.equal(r.error.data?.member, "path");
});

test("the explorer lists the file, reveals and selects it, and filters", async (t) => {
  if (skipUnless(t, run.hello, "explorer.get", "explorer.reveal", "explorer.select", "explorer.setFilter")) return;
  const { c } = run;
  const get = async () => (await c.request("explorer.get", {})).result;
  const before = await get();
  assert.ok(["object", "file"].includes(before.mode), JSON.stringify(before));
  assert.ok(rowOf(before.rows, main), `no row for ${main}: ${JSON.stringify(before.rows)}`);
  let r = await c.request("explorer.reveal", { path: main });
  assert.ok(r.result?.bounds && r.result.bounds.w > 0, JSON.stringify(r));
  const row = rowOf((await get()).rows, main);
  assert.equal(row.visible, true, JSON.stringify(row));
  assert.deepEqual(row.bounds, r.result.bounds);
  r = await c.request("explorer.select", { paths: [main] });
  assert.ok(r.result, JSON.stringify(r));
  const after = await get();
  assert.deepEqual(after.selected, [main]);
  assert.ok(after.version > before.version, `${before.version} -> ${after.version}`);
  r = await c.request("explorer.setFilter", { text: "Main" });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  assert.equal((await get()).filter, "Main");
  assert.deepEqual((await c.request("explorer.setFilter", { text: "" })).result, {});
  r = await c.request("explorer.reveal", { path: `${main}.nope` });
  assert.equal(r.error?.code, "noSuchElement", JSON.stringify(r));
});

test("project.close and project.open raise their events, and no project is noProject", async (t) => {
  if (skipUnless(t, run.hello, "project.close", "project.open", "project.opened", "project.closed", "project.settings")) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["project.*"] })).result, {});
  const path = (await c.request("project.get", {})).result.path;
  let r = await c.request("project.close", { discard: true }, { timeout: 30000 });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  assert.deepEqual((await c.event("project.closed")).params, { path });
  assert.equal((await c.request("project.get", {})).result.path, null);
  r = await c.request("project.settings", {});
  assert.equal(r.error?.code, "noProject", JSON.stringify(r));
  r = await c.request("project.open", { path: stage.folder }, { timeout: 60000 });
  assert.deepEqual(r.result, {}, JSON.stringify(r));
  const opening = await c.event("project.opening");
  assert.equal(opening.params.source, "api", JSON.stringify(opening));
  assert.equal(typeof (await c.event("project.opened")).params.path, "string");
  assert.equal((await loadedProject(c)).loaded, true);
});

test("under projectOpens \"hold\" an open waits for project.proceed, and project.cancel drops it", { timeout: 180000 }, async (t) => {
  if (skipUnless(t, run.hello, "projectOpens.hold", "project.open", "project.proceed", "project.cancel", "project.opening")) return;
  const other = await readyIde({ projectOpens: "hold" });
  try {
    const { c } = other;
    assert.deepEqual((await c.request("subscribe", { events: ["project.*"] })).result, {});
    const opened = c.request("project.open", { path: stage.folder }, { timeout: 60000 });
    const opening = await c.event("project.opening");
    assert.equal(opening.params.source, "api", JSON.stringify(opening));
    assert.equal((await c.request("project.get", {})).result.path, null);
    assert.deepEqual((await c.request("project.proceed", {})).result, {});
    assert.deepEqual((await opened).result, {}, "project.open");
    await c.event("project.opened");
    assert.deepEqual((await c.request("project.close", { discard: true }, { timeout: 30000 })).result, {});
    const again = c.request("project.open", { path: stage.folder }, { timeout: 60000 });
    await c.event("project.opening");
    assert.deepEqual((await c.request("project.cancel", {})).result, {});
    const r = await again;
    assert.ok(r.error, `a cancelled open is answered an error: ${JSON.stringify(r)}`);
    assert.equal((await c.request("project.get", {})).result.path, null);
    const none = await c.request("project.proceed", {});
    assert.ok(none.error, `project.proceed with no open held is an error: ${JSON.stringify(none)}`);
  } finally {
    other.c.close();
    await stopIde(other.ide);
  }
});
