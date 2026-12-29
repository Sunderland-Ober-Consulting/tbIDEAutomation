// The Build button and a [RunAfterBuild] procedure's capture, over the automation protocol
// (spec/SPEC.md): the counterparts of pressBuild (scripts/lib/tb-ide.mjs) and captureRun
// (scripts/lib/tb-run.mjs) in the documentation repository.
//
// captureRun answers as the CDP one answers, in the same limits, from events in place of polls:
//
//   * the console is kept from console.line, console.appended and console.cleared. What a clear
//     erased comes with its event, so nothing has to be wrapped to keep it;
//   * the build phase ends at the "[BUILD] Executing" line, as over CDP, and a build.ended with
//     `ok` false before that line ends the capture at once ("failed"). A refusal by LLVM after the
//     line does not: no run.* event follows it (SPEC.md 5.10), and what the procedure could still
//     print or erase belongs to the capture, so the quiet period ends it, as over CDP. BETA 1064
//     runs nothing after the refusal; port/capture.test.mjs holds the case where a clear erases it;
//   * run.ended ends the capture ("ended"), which has no counterpart over CDP: there, a run that
//     ends without its marker line is noticed by the quiet period alone. The console is read a little
//     longer first, since a compiler that crashed in the run prints its exception after the end;
//   * a stop at the error panel is debugger.stopped with the reason `error`, and debugger.get gives
//     the panel's text. An IDE that does not list them leaves that run to the quiet period, and
//     `stopped` is null.

import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const docs = process.env.TB_DOCS;
if (!docs) throw new Error("TB_DOCS must name the twinBASIC documentation repository's checkout");
const lib = (name) => import(pathToFileURL(path.join(docs, "scripts", "lib", name)).href);
const { strip } = await lib("tb-run.mjs");
const { timeoutMs } = await lib("harness-settings.mjs");

/** The names a build needs the IDE to list. */
export const BUILD_NEEDS = ["build.start", "build.ended", "wait.idle"];
/** The names a run's capture needs besides. */
export const RUN_NEEDS = [...BUILD_NEEDS, "console.lines", "console.line", "console.appended", "console.cleared", "run.ended"];
/** The names a stop at the error panel is told by, used when the IDE lists them all. */
export const STOP_USES = ["debugger.stopped", "debugger.get"];

// How long the licence and the UI are waited for before a build, as pressBuild waits.
export const PRESS_MS = 60000;
// How long after the caller's `done` the run's end is waited for, so that a line the IDE prints
// after the run is in the capture: one poll of the CDP code.
const DONE_GRACE_MS = 400;
// How long the error panel's text is waited for after the stop.
const PANEL_MS = 5000;
// How long the console is read after a run's end that no `done` line announced.
const END_GRACE_MS = 1500;

const EXECUTING = /^\[BUILD\] Executing '/;

/**
 * Start a build once the licence and the UI allow one. Throws with a sentence saying why when it
 * did not start.
 * @param {object} c  the client
 * @param {number} timeout  ms for the start
 */
export async function pressBuild(c, timeout) {
  const idle = await c.request("wait.idle", { for: ["licence", "unlocked"], timeout: PRESS_MS }, { timeout: PRESS_MS + 5000 });
  if (!idle.result?.idle) throw new Error(`cannot build: not ready within ${PRESS_MS / 1000} s: ${JSON.stringify(idle.result ?? idle.error)}`);
  const start = await c.request("build.start", {}, { timeout }).catch(() => null);
  if (!start) throw new Error(`timeout: the build did not start within ${timeout / 1000} s`);
  if (!start.result) throw new Error(`build.start: ${JSON.stringify(start.error)}`);
}

/** The DEBUG CONSOLE as its events tell it: the lines held, and what each clear erased. */
export class ConsoleModel {
  constructor(lines) {
    this.lines = lines.map((l) => ({ ...l }));
    /** One string per clear, oldest first, one line per entry, as keptClears gives them. */
    this.clears = [];
  }

  /** Takes an event; answers whether it changed the console. */
  take({ event, params }) {
    if (event === "console.line") this.lines.push({ ...params.line });
    else if (event === "console.appended") {
      const line = this.lines.findLast((l) => l.id === params.id);
      if (!line) throw new Error(`console.appended for line ${params.id}, which the console does not hold`);
      line.text += params.text;
    } else if (event === "console.cleared") {
      this.clears.push(params.lines.map((l) => l.text).join("\n"));
      this.lines = [];
    } else return false;
    return true;
  }

  /** The console as readConsole gives it, with each line's time in front when `timestamps` is set. */
  text({ timestamps = false } = {}) {
    return this.lines.map((l) => (timestamps ? `${l.time} ${l.text}` : l.text)).join("\n");
  }
}

// Waits until the client has read a line at index `from` or later, or has closed, or `ms` has passed.
async function more(c, from, ms) {
  if (c.log.length > from || c.closed || ms <= 0) return;
  await new Promise((resolve) => {
    const end = () => {
      c.waiters.delete(end);
      clearTimeout(t);
      resolve();
    };
    const t = setTimeout(end, ms);
    c.waiters.add(end);
  });
}

// The error panel's text and place, as captureRun's STOPPED_JS gives them, or null when none showed.
async function panel(c) {
  const until = Date.now() + PANEL_MS;
  for (;;) {
    const d = (await c.request("debugger.get", {})).result;
    if (d?.errorPanel) return { header: d.errorPanel.header, error: d.errorPanel.text, file: d.place?.file ?? null, line: d.place?.line ?? null };
    if (!d?.paused || Date.now() >= until) return null;
    await sleep(100);
  }
}

/**
 * Build the open project and read the console until its [RunAfterBuild] procedure's run is over.
 * The options, the limits and the answer are the CDP captureRun's, but for `ended`, which can be
 * "ended" too (run.ended came), and `console`, the ConsoleModel.
 *
 * @param {object} c  the client, the project compiled with no errors
 * @param {Set<string>} caps  the names hello listed
 * @param {object} [o]
 */
export async function captureRun(
  c,
  caps,
  { done = () => false, buildMs = timeoutMs("build"), runMs = timeoutMs("compilerRun"), quietMs = timeoutMs("compilerRunQuiet") } = {},
) {
  const missing = RUN_NEEDS.filter((n) => !caps.has(n));
  if (missing.length) throw new Error(`the IDE does not serve ${missing.join(", ")}`);
  const stops = STOP_USES.every((n) => caps.has(n));
  const events = ["console.line", "console.appended", "console.cleared", "build.ended", "run.ended", ...(stops ? ["debugger.stopped"] : [])];
  const sub = await c.request("subscribe", { events });
  if (!sub.result) throw new Error(`subscribe: ${JSON.stringify(sub.error)}`);
  const held = await c.request("console.lines", {});
  if (!held.result) throw new Error(`console.lines: ${JSON.stringify(held.error)}`);
  const con = new ConsoleModel(held.result.lines);
  let next = c.log.indexOf(held) + 1;

  await pressBuild(c, buildMs);
  const started = Date.now();
  let exec = null; // when the Executing line came
  let lastChange = started;
  let ended = null;
  let limitMs = null;
  let stopped = null;
  let runOver = false;

  // Takes every line read so far.
  const drain = async () => {
    for (; next < c.log.length; next++) {
      const m = c.log[next];
      if (!m.event) continue;
      if (con.take(m)) {
        lastChange = c.at[next];
        if (m.event === "console.line" && EXECUTING.test(m.params.line.text)) exec ??= c.at[next];
      } else if (m.event === "build.ended" && !m.params.ok && exec === null) ended ??= "failed";
      else if (m.event === "run.ended" && m.params.what === "runAfterBuild") runOver = true;
      else if (m.event === "debugger.stopped" && m.params.reason === "error" && !stopped) stopped = await panel(c);
    }
  };

  while (!ended) {
    await drain();
    if (ended) break;
    const now = Date.now();
    if (exec !== null && done(strip(con.text()))) {
      const until = now + DONE_GRACE_MS;
      while (!runOver && !c.closed && Date.now() < until) {
        await more(c, next, until - Date.now());
        await drain();
      }
      ended = "done";
    } else if (stopped) ended = "stopped";
    else if (runOver) {
      const until = now + END_GRACE_MS;
      while (!c.closed && Date.now() < until) {
        await more(c, next, until - Date.now());
        await drain();
      }
      ended = "ended";
    }
    else if (c.closed) throw new Error("the IDE closed the pipe during the run");
    else if (exec === null) {
      if (now - started >= buildMs) [ended, limitMs] = ["build-timeout", buildMs];
      else await more(c, next, started + buildMs - now);
    } else {
      const quietAt = Math.max(exec, lastChange) + quietMs;
      if (now > quietAt) ended = "quiet";
      else if (now - exec >= runMs) [ended, limitMs] = ["run-timeout", runMs];
      else await more(c, next, Math.min(quietAt + 1, exec + runMs) - now);
    }
  }
  const last = con.text();
  return {
    captured: strip(last),
    last,
    erased: con.clears.flatMap((text) => text.split("\n")),
    timedOut: limitMs !== null,
    ended,
    limitMs,
    stopped,
    console: con,
  };
}
