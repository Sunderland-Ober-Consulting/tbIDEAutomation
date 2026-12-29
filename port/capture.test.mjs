// port/protocol-run.mjs's captureRun over scripted events, with no IDE: the ends that no fixture
// reaches on a real one, or that the limits decide.

import { test } from "node:test";
import assert from "node:assert/strict";
import { captureRun, RUN_NEEDS } from "./protocol-run.mjs";
import { pathToFileURL } from "node:url";
import path from "node:path";

const { checkCapture } = await import(pathToFileURL(path.join(process.env.TB_DOCS, "scripts", "lib", "tb-run.mjs")).href);

const REFUSAL = "LLVM compilation error in 'Startup.PutText': not supported";
const EXECUTING = "[BUILD] Executing 'P.Startup.AfterBuild'...";

// A client whose build.start is followed by `events`, all read at once; "close" closes the pipe.
function client(events, { panel = null } = {}) {
  const c = { log: [], at: [], waiters: new Set(), closed: false };
  const read = (m) => (c.log.push(m), c.at.push(Date.now()), m);
  c.request = async (method) => {
    if (method === "build.start")
      setTimeout(() => {
        for (const e of events) e === "close" ? (c.closed = true) : read(e);
        for (const w of [...c.waiters]) w();
      }, 10);
    const result = { "wait.idle": { idle: true }, "console.lines": { lines: [line(1, "held").params.line] }, "debugger.get": { paused: true, ...panel } }[method] ?? {};
    return read({ id: method, result });
  };
  return c;
}
const line = (id, text) => ({ event: "console.line", params: { line: { id, kind: "print", time: "10:00:00.000", text } } });
const cleared = (...texts) => ({ event: "console.cleared", params: { by: "program", lines: texts.map((t, i) => line(i + 1, t).params.line) } });
const built = (ok) => ({ event: "build.ended", params: { kind: "build", ok, output: null, refusal: ok ? null : REFUSAL, log: [] } });
const over = { event: "run.ended", params: { what: "runAfterBuild" } };
const caps = new Set(RUN_NEEDS);
const limits = { buildMs: 300, runMs: 2000, quietMs: 200 };

test("a refusal that a clear erases after the run started is found among the erased lines", async () => {
  const r = await captureRun(client([line(2, EXECUTING), line(3, REFUSAL), built(false), cleared("held", EXECUTING, REFUSAL), line(4, "printed")]), caps, limits);
  assert.equal(r.ended, "quiet");
  assert.deepEqual(r.captured, ["printed"]);
  assert.deepEqual(r.erased, ["held", EXECUTING, REFUSAL]);
  assert.equal(checkCapture(r.captured, r.erased).lost, REFUSAL);
});

test("a build that fails before the run ends the capture at once", async () => {
  const r = await captureRun(client([line(2, "[LINKER] FAILED to write"), built(false)]), caps, limits);
  assert.equal(r.ended, "failed");
  assert.equal(r.timedOut, false);
});

test("a build with no run meets the build's limit", async () => {
  const r = await captureRun(client([line(2, "[BUILD] Starting..."), built(true)]), caps, limits);
  assert.deepEqual([r.ended, r.limitMs, r.timedOut], ["build-timeout", 300, true]);
});

test("a line continued, a second clear, and the times of the lines", async () => {
  const more = { event: "console.appended", params: { id: 4, text: " b" } };
  const r = await captureRun(client([line(2, EXECUTING), cleared("held", EXECUTING), line(3, "x"), cleared("x"), line(4, "a"), more, built(true), over]), caps, limits);
  assert.equal(r.ended, "ended");
  assert.deepEqual(r.captured, ["a b"]);
  assert.deepEqual(r.erased, ["held", EXECUTING, "x"]);
  assert.equal(r.console.text({ timestamps: true }), "10:00:00.000 a b");
});

test("a line that comes after the run's end, as a crashed compiler's does, is in the capture", async () => {
  const c = client([line(2, EXECUTING), built(true), over]);
  const run = captureRun(c, caps, limits);
  setTimeout(() => {
    c.log.push(line(3, "0001 10:00:00.000 NATIVE EXCEPTION: ACCESS_VIOLATION"));
    c.at.push(Date.now());
    for (const w of [...c.waiters]) w();
  }, 600);
  const r = await run;
  assert.equal(r.ended, "ended");
  assert.match(r.captured.at(-1), /NATIVE EXCEPTION/);
});

test("a stop at the error panel, where the IDE lists the debugger's names", async () => {
  const events = [line(2, EXECUTING), built(true), { event: "debugger.stopped", params: { reason: "error", place: null } }];
  const panel = { errorPanel: { header: "Run-time error 5", text: "Invalid" }, place: { file: "/P/Sources/Main.twin", line: 9 } };
  const r = await captureRun(client(events, { panel }), new Set([...caps, "debugger.stopped", "debugger.get"]), limits);
  assert.equal(r.ended, "stopped");
  assert.deepEqual(r.stopped, { header: "Run-time error 5", error: "Invalid", file: "/P/Sources/Main.twin", line: 9 });
});

test("a pipe that closes during the run is an error, and so is a name the IDE does not list", async () => {
  await assert.rejects(captureRun(client([line(2, EXECUTING), "close"]), caps, limits), /closed the pipe/);
  await assert.rejects(captureRun(client([]), new Set(), limits), /does not serve build\.start/);
});
