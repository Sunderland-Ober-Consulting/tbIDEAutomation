// port/protocol-build.mjs against an IDE: the conformance fixture compiles clean (code 0), and the
// fixture with a call of an undefined procedure on line 3 of Main.twin gives code 1, with an error
// row at that line in the problems panel's form; the compiler ended by test.killCompiler gives
// code 4; and with `build`, BuildDemo gives the file it built, an error stops it before the build
// (code 1), and AfterBuildRefused gives code 5 with LLVM's refusal. With `run`, the lines that the
// [RunAfterBuild] procedure printed are captured, and the run's end ends the capture. PORT_EXE names the IDE, PORT_ARGS its arguments'
// template as JSON (SPEC.md section 1's by default), PORT_ARCH the target (default win32).

import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileProject, rowText } from "./protocol-build.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, "..", "test", "conformance", "fixture");
if (!process.env.PORT_EXE) throw new Error("PORT_EXE must name the IDE");
const ide = { exe: process.env.PORT_EXE, ...(process.env.PORT_ARGS ? { args: JSON.parse(process.env.PORT_ARGS) } : {}) };
const arch = process.env.PORT_ARCH ?? "win32";

function stage(edit, name = "ConformanceDemo") {
  const parent = mkdtempSync(path.join(tmpdir(), "tbia-port-project-"));
  const dir = path.join(parent, name);
  cpSync(path.join(fixtures, name), dir, { recursive: true });
  if (edit) {
    const main = path.join(dir, "Sources", "Main.twin");
    const lines = readFileSync(main, "utf8").split(/\r?\n/);
    lines[2] = edit;
    writeFileSync(main, lines.join("\r\n"));
  }
  // The build goes beside the project: an IDE can open a copy in its profile, which goes with it.
  const settings = path.join(dir, "Settings");
  const out = JSON.stringify(path.join(parent, "out", "${ProjectName}_${Architecture}.${FileExtension}"));
  writeFileSync(settings, readFileSync(settings, "utf8").replace(/("project\.buildPath": )"[^"]*"/, (_, k) => k + out));
  mkdirSync(path.join(parent, "out"));
  return { dir, remove: () => rmSync(parent, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }) };
}

test("rowText writes a Problem as the CDP code reads the problems panel's row", () => {
  const p = { severity: 1, code: "TB5182", message: "Syntax error.  No handler for this symbol", file: "/P/Sources/a.twin", line: 3, column: 9 };
  assert.equal(rowText(p), "{ERROR} /P/Sources/a.twin [3,9]: TB5182 Syntax error. No handler for this symbol");
  assert.equal(rowText({ ...p, code: "" }), "{ERROR} /P/Sources/a.twin [3,9]: Syntax error. No handler for this symbol");
  assert.equal(rowText({ ...p, severity: 4 }).slice(0, 7), "{HINT} ");
});

test("the fixture compiles clean: code 0, no error, rows equal to the counts", async () => {
  const s = stage(null);
  try {
    const r = await compileProject({ project: s.dir, ide, arch });
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.equal(r.counts[0], 0);
    assert.equal(r.rows.length, r.counts.reduce((a, b) => a + b, 0));
    assert.equal(r.opened, true);
    assert.equal(r.exit, 0, `the IDE's exit code after quit: ${r.exit}`);
  } finally {
    s.remove();
  }
});

test("a call of an undefined procedure: code 1, an error row at its line", async () => {
  const s = stage("        Call ZzNoSuchProcedure");
  try {
    const r = await compileProject({ project: s.dir, ide, arch });
    assert.equal(r.code, 1, JSON.stringify(r));
    assert.ok(r.counts[0] >= 1, JSON.stringify(r.counts));
    const row = r.rows.find((x) => /^\{ERROR\} \S*Main\.twin \[3,\d+\]: /.test(x));
    assert.ok(row, `no error row at Main.twin line 3: ${JSON.stringify(r.rows)}`);
    console.log(`# the error row: ${row}`);
    console.log(`# as the protocol gives it: ${JSON.stringify(r.problems.find((p) => p.severity === 1))}`);
  } finally {
    s.remove();
  }
});

// The compiler ended once the project is open and compiled, as a crash would: code 4. It needs
// test.killCompiler and compiler.crashed, and a compiler of the IDE's own; the stand-in has none,
// so it skips there.
test("the compiler ended by test.killCompiler: code 4, the crash reported", async (t) => {
  const s = stage(null);
  let skip = null;
  let killed = null;
  const onReady = async (c, caps) => {
    const lacking = ["test.killCompiler", "compiler.crashed"].filter((n) => !caps.has(n));
    if (lacking.length) {
      skip = `the IDE does not list ${lacking.join(", ")}`;
      return;
    }
    // The compiler may not have started when `ready` comes: wait for its pid where compiler.get says it.
    if (caps.has("compiler.get")) {
      const until = Date.now() + 30000;
      while (Date.now() < until && (await c.request("compiler.get", {})).result?.pid == null) await new Promise((r) => setTimeout(r, 250));
    }
    const k = await c.request("test.killCompiler", {}, { timeout: 30000 });
    if (!k.result) skip = `test.killCompiler: ${JSON.stringify(k.error)}`;
    else killed = k.result.pid;
  };
  try {
    const r = await compileProject({ project: s.dir, ide, arch, onReady });
    if (skip) return t.skip(skip);
    assert.equal(r.code, 4, JSON.stringify(r));
    assert.match(r.message, /the compiler crashed|Safe Mode/);
    console.log(`# killed the compiler ${killed}: ${r.message.replace(/\n/g, " | ")}`);
  } finally {
    s.remove();
  }
});

test("build: code 0, the file built and the build's log", async () => {
  const s = stage(null, "BuildDemo");
  try {
    const r = await compileProject({ project: s.dir, ide, arch, build: true });
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.ok(r.built && existsSync(r.built), `built: ${r.built}`);
    assert.ok(r.buildLog.length > 0, JSON.stringify(r));
  } finally {
    s.remove();
  }
});

test("build of a project with an error: code 1, and no build", async () => {
  const s = stage("        Call ZzNoSuchProcedure", "BuildDemo");
  try {
    const r = await compileProject({ project: s.dir, ide, arch, build: true });
    assert.equal(r.code, 1, JSON.stringify(r));
    assert.equal(r.built, null);
    assert.deepEqual(r.buildLog, []);
  } finally {
    s.remove();
  }
});

test("build refused by LLVM when its [RunAfterBuild] procedure starts: code 5, the refusal", async (t) => {
  const s = stage(null, "AfterBuildRefused");
  try {
    const r = await compileProject({ project: s.dir, ide, arch, build: true });
    // a later LLVM may take the statement, as afterbuild.test.mjs says
    if (r.code === 0) return void t.skip("this compiler does not refuse AfterBuildRefused");
    assert.equal(r.code, 5, JSON.stringify(r));
    assert.notEqual(r.message, "");
    assert.ok(r.buildLog.includes(r.message), JSON.stringify(r));
    assert.equal(r.built, null);
  } finally {
    s.remove();
  }
});

test("run: the procedure's lines captured, until its run ends", async () => {
  const s = stage(null, "AfterBuildPrints");
  try {
    const r = await compileProject({ project: s.dir, ide, arch, run: {} });
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.equal(r.run.ended, "ended", JSON.stringify(r.run));
    assert.deepEqual(r.run.captured.filter((l) => l.startsWith("after: ")), ["after: first", "after: last"]);
    assert.ok(r.run.captured.some((l) => /^\[BUILD\] Executing '/.test(l)), JSON.stringify(r.run.captured));
    assert.deepEqual(r.run.erased, []);
  } finally {
    s.remove();
  }
});

test("run with a marker line: the capture ends at it", async () => {
  const s = stage(null, "AfterBuildPrints");
  try {
    const r = await compileProject({ project: s.dir, ide, arch, run: { done: (lines) => lines.includes("after: first") } });
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.equal(r.run.ended, "done", JSON.stringify(r.run));
  } finally {
    s.remove();
  }
});

test("run that stops at an error: the error panel's text, where the IDE tells of it", async (t) => {
  const s = stage(null, "AfterBuildStops");
  let stops = false;
  const onReady = async (c, caps) => void (stops = caps.has("debugger.stopped") && caps.has("debugger.get"));
  try {
    const r = await compileProject({ project: s.dir, ide, arch, onReady, run: { quietMs: 3000 } });
    assert.equal(r.code, 0, JSON.stringify(r));
    if (!stops) {
      assert.equal(r.run.stopped, null);
      return void t.skip("the IDE does not list debugger.stopped and debugger.get");
    }
    assert.equal(r.run.ended, "stopped", JSON.stringify(r.run));
    assert.notEqual(r.run.stopped.error, "");
    assert.match(r.run.stopped.file, /Main\.twin$/);
  } finally {
    s.remove();
  }
});
