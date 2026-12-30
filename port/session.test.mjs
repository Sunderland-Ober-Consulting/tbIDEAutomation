// port/protocol-session.mjs: one IDE that opens project after project, over the conformance suite's
// fixtures. Each project's result is its own: rows, a build, a run's lines. A project that cannot be
// opened is tried once more in a new IDE. And, where the IDE lists test.killCompiler, a crashed
// compiler is recovered from in place. PORT_EXE, PORT_ARGS and PORT_ARCH are as in selftest.test.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileProject } from "./protocol-build.mjs";
import { IdeSession } from "./protocol-session.mjs";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "test", "conformance", "fixture");
if (!process.env.PORT_EXE) throw new Error("PORT_EXE must name the IDE");
const ide = { exe: process.env.PORT_EXE, ...(process.env.PORT_ARGS ? { args: JSON.parse(process.env.PORT_ARGS) } : {}) };
const arch = process.env.PORT_ARCH ?? "win32";

// A temp folder with a copy of each project asked for, which builds beside itself (selftest.test.mjs says why).
function stage() {
  const parent = mkdtempSync(path.join(tmpdir(), "tbia-port-session-"));
  mkdirSync(path.join(parent, "out"));
  return {
    parent,
    copy(name, as = name, edit = null) {
      const dir = path.join(parent, as);
      cpSync(path.join(fixtures, name), dir, { recursive: true });
      const settings = path.join(dir, "Settings");
      const out = JSON.stringify(path.join(parent, "out", as + "_${Architecture}.${FileExtension}"));
      writeFileSync(settings, readFileSync(settings, "utf8").replace(/("project\.buildPath": )"[^"]*"/, (_, k) => k + out));
      if (edit) {
        const main = path.join(dir, "Sources", "Main.twin");
        writeFileSync(main, edit(readFileSync(main, "utf8")));
      }
      return dir;
    },
    remove: () => rmSync(parent, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }),
  };
}
const broken = (t) => t.replace('Debug.Print "Hello"', "Call ZzNoSuchProcedure");

test("project after project in one IDE, each with its own result", async () => {
  const s = stage();
  const notes = [];
  const session = new IdeSession({ ide, note: (l) => notes.push(l) });
  try {
    const one = await compileProject({ project: s.copy("BuildDemo", "Broken", broken), session, arch });
    assert.equal(one.code, 1, JSON.stringify(one));
    assert.equal(one.how, "cold");

    const two = await compileProject({ project: s.copy("BuildDemo"), session, arch, build: true });
    assert.equal(two.code, 0, JSON.stringify(two));
    assert.equal(two.how, "switch");
    assert.equal(two.counts[0], 0);
    assert.ok(existsSync(two.built), `built: ${two.built}`);
    assert.equal(two.idePid, one.idePid);

    const three = await compileProject({ project: s.copy("AfterBuildPrints"), session, arch, run: {} });
    assert.equal(three.code, 0, JSON.stringify(three));
    assert.deepEqual(three.run.captured.filter((l) => l.startsWith("after: ")), ["after: first", "after: last"]);

    // the rows are the new compile's, not the last clean one's
    const four = await compileProject({ project: s.copy("BuildDemo", "BrokenToo", broken), session, arch });
    assert.equal(four.code, 1, JSON.stringify(four));
    assert.ok(four.rows.some((r) => /^\{ERROR\} \S*Main\.twin \[3,\d+\]: /.test(r)), JSON.stringify(four.rows));

    assert.deepEqual([session.starts, session.switches], [1, 3], notes.join("\n"));
    assert.deepEqual(notes, []);
  } finally {
    await session.end();
    s.remove();
  }
});

test("a project that a kept IDE cannot open is tried once more in a new one", async () => {
  const s = stage();
  const notes = [];
  const session = new IdeSession({ ide, note: (l) => notes.push(l) });
  try {
    const good = await compileProject({ project: s.copy("BuildDemo"), session, arch });
    assert.equal(good.code, 0, JSON.stringify(good));
    const first = good.idePid;
    // no project at all
    const bad = path.join(s.parent, "Nothing");
    mkdirSync(bad);
    const r = await compileProject({ project: bad, session, arch, timeout: 15000 });
    assert.notEqual(r.code, 0, JSON.stringify(r));
    assert.ok(r.retried, JSON.stringify(r));
    // in an IDE of its own, which may not even start on such a folder (tblaunch's does not)
    assert.equal(r.how, "cold", notes.join("\n"));
    // and the session goes on
    const again = await compileProject({ project: s.copy("BuildDemo", "Again"), session, arch });
    assert.equal(again.code, 0, JSON.stringify(again));
    assert.notEqual(again.idePid, first);
    assert.equal(again.how, "cold");
  } finally {
    await session.end();
    s.remove();
  }
});

test("after a crash of the compiler the next project opens in the same IDE", async (t) => {
  const s = stage();
  const notes = [];
  const session = new IdeSession({ ide, note: (l) => notes.push(l) });
  let skip = null;
  const onReady = async (c, caps) => {
    const lacking = ["test.killCompiler", "compiler.crashed"].filter((n) => !caps.has(n));
    if (lacking.length) return void (skip = `the IDE does not list ${lacking.join(", ")}`);
    const k = await c.request("test.killCompiler", {}, { timeout: 30000 });
    if (!k.result) skip = `test.killCompiler: ${JSON.stringify(k.error)}`;
  };
  try {
    const crashed = await compileProject({ project: s.copy("BuildDemo"), session, arch, onReady });
    if (skip) return void t.skip(skip);
    assert.equal(crashed.code, 4, JSON.stringify(crashed));
    const next = await compileProject({ project: s.copy("BuildDemo", "Next"), session, arch });
    assert.equal(next.code, 0, JSON.stringify(next));
    assert.equal(next.how, "switch", notes.join("\n"));
    assert.equal(next.idePid, crashed.idePid);
  } finally {
    await session.end();
    s.remove();
  }
});
