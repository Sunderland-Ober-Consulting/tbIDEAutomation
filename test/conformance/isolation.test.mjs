// Isolation (SPEC.md sections 3.2 and 3.3, and section 11's isolation item): with a registry tree
// given at configure, a setting the IDE saves (an option options.set changes, which the IDE keeps
// with SaveSetting under twinBASIC_IDE) is raised as registry.changed and shows in registry.read,
// and the real registry's twinBASIC_IDE key is the same after it as before. Under network "record"
// a package-server request the IDE makes (test.requestPackageList) is network.requested, also while
// networkAllow names another origin. That an allowed request goes through is not tested here, since the
// one request the suite can ask for would reach the real package server. And
// under shell "intercept" a link it opens (test.openLink) is shell.requested. An IDE that does not
// list what a case needs skips it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readyIde, stopIde, lacks, setUpFailed, skipsBefore, skipsFor } from "./lib/ide.mjs";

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
    run = await readyIde((hello) => ({
      network: "record",
      shell: "intercept",
      ...(lacks(hello, "registry").length ? {} : { registry: { tree: {} } }),
    }));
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

function skipUnlessHooks(t, ...names) {
  return skipsFor(t, run?.hello, failed, ...names);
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

test("under network \"record\" the IDE's package-server request is network.requested", { timeout: 60000 }, async (t) => {
  if (skipUnlessHooks(t, "test.requestPackageList", "network.requested")) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["network.requested"] })).result, {});
  const r = await c.request("test.requestPackageList", {}, { timeout: 30000 });
  assert.equal(typeof r.result?.url, "string", `test.requestPackageList: ${JSON.stringify(r)}`);
  assert.match(r.result.url, /^https?:\/\//i, JSON.stringify(r));
  const e = c.log.find((m) => m.event === "network.requested" && m.params.url === r.result.url);
  assert.ok(e, `no network.requested for ${r.result.url} before the answer: ${JSON.stringify(c.log.filter((m) => m.event === "network.requested"))}`);
  assert.equal(typeof e.params.method, "string", JSON.stringify(e));
  assert.ok(c.log.indexOf(e) < c.log.indexOf(r), "network.requested came after the answer");
});

test("networkAllow of another origin leaves the package-server request recorded, and takes origins alone", { timeout: 60000 }, async (t) => {
  if (skipUnlessHooks(t, "ide.setNetwork", "test.requestPackageList", "network.requested")) return;
  if (skipsBefore(t, run.hello, 15, "networkAllow")) return;
  const { c } = run;
  for (const bad of [["http://127.0.0.1:1/path"], ["127.0.0.1"], ["*"], "http://127.0.0.1:1"]) {
    const r = await c.request("ide.setNetwork", { networkAllow: bad });
    assert.equal(r.error?.code, "invalidParams", `${JSON.stringify(bad)}: ${JSON.stringify(r)}`);
    assert.equal(r.error.data?.member, "networkAllow", JSON.stringify(r));
  }
  assert.deepEqual((await c.request("subscribe", { events: ["network.requested"] })).result, {});
  assert.deepEqual((await c.request("ide.setNetwork", { networkAllow: ["http://127.0.0.1:1"] })).result, {});
  try {
    const from = c.log.length;
    const r = await c.request("test.requestPackageList", {}, { timeout: 30000 });
    assert.ok(r.result?.url, `test.requestPackageList: ${JSON.stringify(r)}`);
    assert.ok(c.log.slice(from).some((m) => m.event === "network.requested" && m.params.url === r.result.url), "the request was not recorded");
  } finally {
    assert.deepEqual((await c.request("ide.setNetwork", { networkAllow: [] })).result, {});
  }
});

test("under shell \"intercept\" a link the IDE opens is shell.requested, and only an http or https link is taken", { timeout: 60000 }, async (t) => {
  if (skipUnlessHooks(t, "test.openLink", "shell.requested")) return;
  const { c } = run;
  assert.deepEqual((await c.request("subscribe", { events: ["shell.requested"] })).result, {});
  for (const url of ["file:///C:/Windows/notepad.exe", "notepad.exe", ""]) {
    const bad = await c.request("test.openLink", { url });
    assert.equal(bad.error?.code, "invalidParams", `${JSON.stringify(url)}: ${JSON.stringify(bad)}`);
    assert.equal(bad.error.data?.member, "url", JSON.stringify(bad));
  }
  const url = "https://example.invalid/tbia-conformance";
  const r = await c.request("test.openLink", { url }, { timeout: 30000 });
  assert.deepEqual(r.result, {}, `test.openLink: ${JSON.stringify(r)}`);
  const e = c.log.find((m) => m.event === "shell.requested");
  assert.ok(e, "no shell.requested before the answer");
  assert.equal(e.params.url, url, JSON.stringify(e));
  assert.ok(c.log.indexOf(e) < c.log.indexOf(r), "shell.requested came after the answer");
});
