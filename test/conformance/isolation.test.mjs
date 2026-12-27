// Isolation (SPEC.md sections 3.2 and 3.3, and section 11's isolation item): with a registry tree
// given at configure, a setting the IDE saves (an option options.set changes, which the IDE keeps
// with SaveSetting under twinBASIC_IDE) is raised as registry.changed and shows in registry.read,
// and the real registry's twinBASIC_IDE key is the same after it as before. An IDE that does not
// list what the case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readyIde, stopIde, lacks, setUpFailed, skipsFor } from "./lib/ide.mjs";

// Where the IDE's settings are in the real registry, as reg names it.
const REAL_KEY = "HKCU\\Software\\VB and VBA Program Settings\\twinBASIC_IDE";

let run = null;
let failed = null;
let realBefore = null;

// The real key and everything under it, as reg query prints it; "" when there is no such key.
function realKey() {
  const q = spawnSync("reg", ["query", REAL_KEY, "/s"], { encoding: "utf8" });
  return q.status === 0 ? q.stdout : "";
}

before(async () => {
  realBefore = realKey();
  try {
    run = await readyIde((hello) => (lacks(hello, "registry").length ? {} : { registry: { tree: {} } }));
  } catch (e) {
    failed = await setUpFailed(e, run);
  }
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
});

function skipUnless(t, ...names) {
  return skipsFor(t, run?.hello, failed, "registry", "registry.read", "registry.changed", ...names);
}

// A value of the option that is not its current one: the other boolean, the next enum member, the
// number plus one; undefined for an option of another kind.
function another(o) {
  if (typeof o.value === "boolean") return !o.value;
  if (Array.isArray(o.schema?.enum) && o.schema.enum.length > 1) return o.schema.enum.find((v) => v !== o.value);
  if (typeof o.value === "number" && Number.isInteger(o.value)) return o.value + 1;
  return undefined;
}

test("a setting the IDE saves is registry.changed and shows in registry.read, and the real registry is untouched", { timeout: 120000 }, async (t) => {
  if (skipUnless(t, "options.get", "options.set", "options.reset")) return;
  const { c } = run;
  const before = (await c.request("registry.read", {})).result.tree;
  const options = (await c.request("options.get", {})).result.options;
  const option = options.find((o) => another(o) !== undefined);
  if (!option) {
    t.skip(`no option has a value the case can change it to: ${JSON.stringify(options.map((o) => o.name))}`);
    return;
  }
  const value = another(option);
  assert.deepEqual((await c.request("subscribe", { events: ["registry.changed"] })).result, {});
  const set = c.request("options.set", { values: { [option.name]: value } }, { timeout: 30000 });
  const p = (await c.event("registry.changed", { timeout: 30000 })).params;
  assert.equal(typeof p.key, "string", JSON.stringify(p));
  assert.equal(typeof p.name, "string", JSON.stringify(p));
  assert.ok(p.key.toLowerCase().startsWith("hkey_current_user\\"), `a setting is kept under HKEY_CURRENT_USER: ${JSON.stringify(p)}`);
  assert.deepEqual((await set).result, {}, "options.set");
  const after = (await c.request("registry.read", {})).result.tree;
  assert.notDeepEqual(after, before, "registry.read is the same after the IDE saved a setting");
  const keyRead = await c.request("registry.read", { key: p.key });
  assert.ok(keyRead.result?.tree, `registry.read of the key registry.changed named: ${JSON.stringify(keyRead)}`);
  const names = Object.keys(keyRead.result.tree[""] ?? {}).map((n) => n.toLowerCase());
  assert.ok(names.includes(p.name.toLowerCase()), `the value is not in its key: ${JSON.stringify(keyRead.result.tree)}`);
  assert.deepEqual((await c.request("options.reset", {}, { timeout: 30000 })).result, {}, "options.reset");
  assert.equal(realKey(), realBefore, `the real registry's ${REAL_KEY} changed`);
});
