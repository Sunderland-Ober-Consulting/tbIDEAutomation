// Compile a project in an IDE over the automation protocol (spec/SPEC.md), and answer as the
// documentation repository's scripts/lib/tb-build.mjs compileProject answers over CDP.
//
// This is the first piece of stage 5: the documentation's scripts/sweep_attributes.mjs reaches
// the IDE through compileProject alone, so a compileProject over the protocol ports it. It is
// prototyped here and goes to the documentation repository once port/compare.mjs finds the two
// alike; there, the client is scripts/lib/tb-automation.mjs.
//
// What it does, against SPEC.md:
//
//   * starts the IDE as section 1 says, on the caller's slot's desktop or on one leased for the
//     call, through the documentation's launchOnDesktop (TB_DOCS names its checkout);
//   * configure {}, then subscribe to the compile and crash events before `ready`, so that a
//     crash in the first compile is not missed;
//   * `ready {project}` is the project open (the CDP code's projectOpen phase);
//   * the first compile.ended, the compile the project opened with, within the compile's limit;
//   * compiler.setTarget {target: arch}, which answers once the compile under that target has
//     ended, the current target included (section 5.9), within a limit of its own: over CDP the
//     switch's compile has its own limit too (setBuildTarget), after up to RESTART_MS for the
//     compiler's restart (awaitNewCompiler). One limit for both gave a batch of 400 probes
//     switched to win64 too little time where CDP compiled it. Then wait.idle for the compiler,
//     when the IDE lists it;
//   * the rows and counts of the last compile.ended of that compiler, as `{SEVERITY} file
//     [line,column]: message` strings and [errors, warnings, hints, infos], the forms the CDP
//     code reads from the problems panel and the status bar;
//   * compiler.crashed and compiler.safeMode, when the IDE lists them, are code 4, with the
//     crashes' files as crashFiles;
//   * with `llvm`, compiler.get's licence, which refuses a Community or Personal one in
//     llvmLicence's words;
//   * with `build`, after a compile with no errors: wait.idle for the licence and the UI, which is
//     what pressBuild polls for, then build.start and the build.ended that follows. Its `ok`,
//     `output`, `refusal` and `log` are what buildProject works out from the console's lines, a
//     [RunAfterBuild] procedure's refusal by LLVM included (section 5.10);
//   * quit, and the IDE ended by its pid if it has not gone within END_MS.
//
// Codes are tbbuild's: 0 clean, 1 errors, 2 the IDE could not be started or does not serve what
// this needs, 3 the project never opened or the compile did not end within the limit, 4 the
// project crashes the compiler, 5 the build failed after a clean compile: a refusal, a failure, the
// build's limit, or a compiler that crashed while building.
//
// Two differences from buildProject. `buildLog` holds the build's own lines, so none that a
// [RunAfterBuild] procedure prints, and ends at the first refusal. And a procedure that prints nothing and never ends meets the
// build's limit here (code 5), where buildProject takes the build as done after a quiet period.
//
// The project's build path has to be outside its own folder: tblaunch opens a folder, and a packed
// project, from a copy in its profile, which goes when this returns, and ${SourcePath} is there.
// tbbuild and probe_build_twice stage the project with a path of their own.
//
// With `run`, the project is built and its [RunAfterBuild] procedure's output captured, by
// port/protocol-run.mjs's captureRun, and judged as the CDP compileProject judges it.
//
// The steps are functions of their own (openIde, firstCompile, compileFor, licenceOf, endIde), since
// tbrun takes them one at a time (port/tb-run-shim.mjs).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const here = path.dirname(fileURLToPath(import.meta.url));
const { connect } = await import(pathToFileURL(path.join(here, "..", "test", "conformance", "lib", "client.mjs")).href);

const docs = process.env.TB_DOCS;
if (!docs) throw new Error("TB_DOCS must name the twinBASIC documentation repository's checkout");
const lib = (name) => import(pathToFileURL(path.join(docs, "scripts", "lib", name)).href);
const { BUILD_FAILED, launchOnDesktop, killTree, waitForExit } = await lib("tb-ide.mjs");
const { buildTimeoutMessage, checkCapture } = await lib("tb-run.mjs");
const { BUILD_NEEDS, RUN_NEEDS, captureRun, pressBuild } = await import("./protocol-run.mjs");

/** The names this needs the IDE to list in hello. */
export const NEEDS = ["configure", "subscribe", "quit", "compiler.setTarget", "compile.ended"];
/** The names used when the IDE lists them: an IDE whose compiler cannot crash (the stand-in) need not raise the crash events. */
export const USES = ["compiler.crashed", "compiler.safeMode", "wait.idle", "compiler.get"];

const READY_MS = 60000;
const END_MS = 30000;
// The same for a tool that blocks while it waits: shutdownIde's limit.
const END_SYNC_MS = 5000;
const DEFAULT_COMPILE_MS = 120000;
// After a crash, how long to collect further crashes and Safe Mode before answering: the CDP code
// waits for the crash record to name its file; here each crashed event names its own.
const CRASH_SETTLE_MS = 1500;
// What the CDP code allows a compiler's restart, after a switch of target, before its compile's own
// limit starts (awaitNewCompiler in tb-ide.mjs).
const RESTART_MS = 60000;
// How long a wait.idle that ended at once on a stopped compiler waits for the crash event.
const CRASH_WAIT_MS = 10000;
// Longer than any run: the crash events are watched for until the pipe closes.
const WATCH_MS = 24 * 3600 * 1000;
const DEFAULT_BUILD_MS = 120000;
// How long the licence's edition is waited for, as llvmLicence waits.
const LICENCE_MS = 15000;

const LABEL = { 1: "{ERROR}", 2: "{WARNING}", 3: "{INFO}", 4: "{HINT}" };

/**
 * A Problem (SPEC.md 5.9) as the CDP code reads the problems panel's row: `{ERROR} file
 * [line,column]: TB5182 message`. The panel puts the code before the message, with a space; the
 * CDP code collapses each run of whitespace in the row to one space (compileOutcome), and the
 * compiler's messages hold some ("Syntax error.  No handler for this symbol").
 */
export function rowText(p) {
  const text = `${p.code ? `${p.code} ` : ""}${p.message}`.replace(/\s+/g, " ").trim();
  return `${LABEL[p.severity] ?? `{SEVERITY${p.severity}}`} ${p.file} [${p.line},${p.column}]: ${text}`;
}

/** Counts (SPEC.md 5.9) in the CDP code's order: errors, warnings, hints, infos. */
export const countsOf = (c) => [c.errors, c.warnings, c.hints, c.infos];

/**
 * The IDE's arguments: the template's {pipe}, {profile} and {project} filled, the project first when it holds
 * none. With no project, the argument that names it is left out.
 */
export function ideArgs(template, { pipe, profile, project }) {
  if (!project) return template.filter((a) => !a.includes("{project}")).map((a) => a.replaceAll("{pipe}", pipe).replaceAll("{profile}", profile));
  const placed = template.some((a) => a.includes("{project}"));
  const args = template.map((a) => a.replaceAll("{pipe}", pipe).replaceAll("{profile}", profile).replaceAll("{project}", project));
  if (!placed) args.unshift(project);
  return args;
}

// Whether `ready`'s project is the one given, compared by name, the extension dropped. tblaunch 68.0
// and later name the folder given; up to 67.0 they named a packed copy in a cache of their own.
const projectName = (p) => path.basename(p, path.extname(p)).toLowerCase();
const sameProject = (a, b) => projectName(a) === projectName(b);

/** The licence, and why it compiles no user code with LLVM (null when it does): llvmLicence's answer. */
export async function licenceOf({ c }) {
  const until = Date.now() + LICENCE_MS;
  for (;;) {
    const licence = (await c.request("compiler.get", {})).result?.licence?.edition;
    if (/^(?:COMMUNITY|PERSONAL) /i.test(licence ?? "")) {
      return {
        licence,
        refusal:
          `this IDE has a ${licence.toLowerCase()} licence, which does not compile user code with LLVM, ` +
          "so the run would measure the default compiler. An LLVM run needs a Professional or Ultimate licence.",
      };
    }
    if (licence) return { licence, refusal: null };
    if (Date.now() >= until)
      return { licence: null, refusal: "the IDE never showed its licence, so an LLVM run could not be checked for one." };
    await sleep(250);
  }
}

// Builds the open project: {ok, file, message, log}, as buildProject answers. `crashed` settles at a
// crash of the compiler.
export async function build(c, { timeout, crashed }) {
  const failed = (message, log = []) => ({ ok: false, message, log });
  const sub = await c.request("subscribe", { events: ["build.ended"] });
  if (!sub.result) return failed(`subscribe: ${JSON.stringify(sub.error)}`);
  let deadline;
  try {
    await pressBuild(c, timeout);
    deadline = Date.now() + timeout;
  } catch (e) {
    return failed(e.message);
  }
  const ended = await Promise.race([
    c.event("build.ended", { timeout: Math.max(0, deadline - Date.now()) }).catch(() => null),
    crashed.then((m) => (m ? { crash: m } : new Promise(() => {}))),
  ]);
  if (!ended) return failed(`timeout: the build started and did not end within ${timeout / 1000} s`);
  if (ended.crash) {
    // The compiler's own words are in the console, not in the event.
    await sleep(CRASH_SETTLE_MS);
    const lines = ((await c.request("console.lines", {}).catch(() => null))?.result?.lines ?? []).map((l) => l.text.trim());
    const log = lines.slice(Math.max(0, lines.lastIndexOf("[BUILD] Starting...")));
    return failed(log.find((l) => /\bNATIVE EXCEPTION:/.test(l)) ?? "the compiler crashed while building", log);
  }
  const { ok, output } = ended.params;
  // Trimmed, as linesSince trims the console's lines: LLVM's refusal ends in a line break.
  const refusal = ended.params.refusal?.trim();
  const log = ended.params.log.map((l) => l.trim());
  if (ok) return { ok, file: output, log };
  return failed((refusal || log.find((l) => BUILD_FAILED.test(l))) ?? log.at(-1) ?? "the build failed and its log is empty", log);
}

// The first crash or Safe Mode event, in place of `work`'s answer when it comes first: code 4.
async function unlessCrashed(ide, work) {
  const { c } = ide;
  const outcome = await Promise.race([ide.crashed.then((m) => (m ? { crash: m } : new Promise(() => {}))), work()]);
  if (!outcome.crash) return outcome;
  await sleep(CRASH_SETTLE_MS);
  const crashes = c.log.filter((m) => m.event === "compiler.crashed");
  const files = crashes.map((m) => m.params.file).filter(Boolean);
  const safe = c.log.some((m) => m.event === "compiler.safeMode");
  return {
    code: 4,
    message:
      (safe
        ? "the compiler crashed in a loop and the IDE fell into Safe Mode -- this project takes it down"
        : `the compiler crashed ${crashes.length}x -- this project takes it down`) + (files.length ? `\nlast parsing: ${files.join(", ")}` : ""),
    crashFiles: [...new Set(files)],
  };
}

/**
 * Start the IDE on a project and connect to it: hello, configure and the compile and crash events'
 * subscription, before `ready` comes. Throws, the IDE ended, when it could not be started or does not
 * list a name of `needs`.
 * @param {object} o
 * @param {string | null} o.project  null for an IDE with none
 * @param {{exe: string, args?: string[]}} o.ide
 * @param {object} [o.slot]
 * @param {string[]} [o.needs]
 * @param {object} [o.env]  the IDE's whole environment; by default this process's
 * @param {object} [o.configure]  configure's params
 * @param {string[]} [o.events]  more events to subscribe to before `ready`
 * @returns {Promise<{c: object, caps: Set<string>, run: object, pid: number, profile: string, crashed: Promise<object | null>}>}
 */
export async function openIde({ project, ide, slot = null, needs = NEEDS, env, configure = {}, events = [] }) {
  const pipe = `tbia-port-${process.pid}-${randomBytes(4).toString("hex")}`;
  const opened = { c: null, caps: null, run: null, pid: null, profile: mkdtempSync(path.join(tmpdir(), "tbia-port-profile-")), crashed: null };
  try {
    try {
      opened.run = await launchOnDesktop({
        exe: ide.exe,
        args: ideArgs(ide.args ?? ["--automation", "{pipe}", "--profile", "{profile}"], { pipe, profile: opened.profile, project: project && path.resolve(project) }),
        desktop: slot?.desktop,
        tag: "tbia-port",
        dialogs: "close",
        ...(env ? { env } : {}),
      });
      opened.pid = opened.run.pid;
      opened.c = await connect(pipe);
    } catch (e) {
      throw new Error(`the IDE could not be started: ${e.message}`);
    }
    const { c } = opened;
    const hello = await c.event("hello", { timeout: READY_MS }).catch(() => null);
    if (!hello) throw new Error("the IDE sent no hello");
    opened.caps = new Set(hello.params.capabilities);
    const missing = needs.filter((n) => !opened.caps.has(n));
    if (missing.length) throw new Error(`the IDE does not serve ${missing.join(", ")}`);
    const configured = await c.request("configure", configure, { timeout: READY_MS });
    if (!configured.result) throw new Error(`configure: ${JSON.stringify(configured.error)}`);
    const sub = await c.request("subscribe", {
      events: ["compile.ended", ...events, ...["compiler.crashed", "compiler.safeMode"].filter((n) => opened.caps.has(n))],
    });
    if (!sub.result) throw new Error(`subscribe: ${JSON.stringify(sub.error)}`);
    watchCrashes(opened);
    return opened;
  } catch (e) {
    await endIde(opened);
    throw e;
  }
}

// Watches for the next crash: `crashed` settles at it, or with null when the pipe closes.
function watchCrashes(open) {
  open.crashSeen = false;
  open.crashed = open.c
    .take((m) => m.event === "compiler.crashed" || m.event === "compiler.safeMode", { timeout: WATCH_MS, what: "a crash" })
    .catch(() => null)
    .then((m) => {
      open.crashSeen = !!m;
      return m;
    });
}

/** Closes the open project, its changes discarded; nothing when none is open. */
export async function closeProject({ c }) {
  const r = await c.request("project.close", { discard: true, timeout: READY_MS }, { timeout: READY_MS + 5000 });
  if (!r.result && r.error?.code !== "noProject") throw new Error(`project.close: ${JSON.stringify(r.error)}`);
}

/**
 * Asks an IDE with no project open to open `project`, and returns at once: firstCompile takes the
 * answer from `opening`, in place of `ready`. What the client has read is forgotten first, so that
 * nothing of the project before is taken for this one's: a compile.ended, a crash, a console line.
 */
export function openProject(open, project) {
  const { c } = open;
  for (const kept of [c.log, c.raw, c.at, c.sent]) kept.length = 0;
  c.taken.clear();
  // a watch that has not seen a crash still waits, and serves this project too
  if (open.crashSeen) watchCrashes(open);
  open.opening = c
    .request("project.open", { path: path.resolve(project), timeout: READY_MS }, { timeout: READY_MS + 5000 })
    .catch((e) => ({ error: { message: e.message.split(";")[0] } }));
}

// The promise's value, or null after `ms`. The timer goes with the answer: one left running keeps a
// tool from ending until it fires.
async function within(promise, ms) {
  const timer = new AbortController();
  try {
    return await Promise.race([promise, sleep(ms, null, { signal: timer.signal }).catch(() => null)]);
  } finally {
    timer.abort();
  }
}

/** End the IDE: quit, then by its pid if it has not gone within END_MS. Its exit code, or null. */
export async function endIde({ c, run, profile }) {
  let exit = null;
  if (c && !c.closed) {
    await c.request("quit", { code: 0 }, { timeout: 5000 }).catch(() => null);
    c.close();
  }
  if (run) {
    exit = await within(run.exited, END_MS);
    if (exit === null) killTree(run.pid);
    await within(run.finished.catch(() => null), 10000);
  }
  removeProfile(profile);
  return exit;
}

/** endIde without the event loop, for a tool that ends in process.exit (shutdownIde's counterpart). */
export function endIdeSync({ c, run, profile }) {
  if (c && !c.closed) c.send({ id: "quit", method: "quit", params: { code: 0 } });
  if (run) {
    if (!waitForExit(run.pid, END_SYNC_MS)) killTree(run.pid);
    run.launcher.kill();
    waitForExit(run.pid, END_SYNC_MS);
  }
  removeProfile(profile);
}

function removeProfile(profile) {
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  } catch {
    // left in the temp folder
  }
}

/**
 * Wait for the project to open, as the IDE starts or by openProject, and for the compile it opened
 * with to end.
 * @returns {Promise<{code?: number, message?: string, crashFiles?: string[], opened: boolean, openedIn: string | null}>}
 *   `code` is there when it did not
 */
export async function firstCompile(ide, { project, timeout = DEFAULT_COMPILE_MS }) {
  const { c, caps } = ide;
  const at = { opened: false, openedIn: null };
  const failed = await unlessCrashed(ide, async () => {
    if (ide.opening) {
      const r = await ide.opening;
      if (!r.result) return { code: 3, message: `the IDE did not open ${project}: ${JSON.stringify(r.error)}` };
    }
    const ready = ide.opening
      ? { params: { project: (await c.request("project.get", {})).result?.path } }
      : await c.event("ready", { timeout: READY_MS }).catch(() => null);
    if (!ready) return { code: 3, message: `the IDE never reported ${project} as open within ${READY_MS / 1000} s` };
    at.opened = !!ready.params.project && sameProject(ready.params.project, project);
    if (!at.opened) return { code: 3, message: `the IDE opened ${ready.params.project ?? "no project"}, not ${project}` };
    // The opening compile's event stays in the log for compileFor's rows.
    const first = await c.event("compile.ended", { timeout }).catch(() => null);
    if (!first) return { code: 3, message: `timeout: the compile of ${project} did not end within ${timeout / 1000} s of the project opening` };
    if (caps.has("compiler.get")) at.openedIn = (await c.request("compiler.get", {})).result?.arch ?? null;
    return {};
  });
  return { ...at, ...failed };
}

/**
 * Compile the open project for `arch`.
 * @returns {Promise<{code?: number, message?: string, crashFiles?: string[], rows?: string[], counts?: number[], problems?: object[]}>}
 *   the compile's rows and counts, or `code` when it gave none
 */
export async function compileFor(ide, { project, arch, timeout = DEFAULT_COMPILE_MS }) {
  const { c, caps } = ide;
  return unlessCrashed(ide, async () => {
    const limit = timeout + RESTART_MS;
    const switchTimedOut = `timeout: the compile of ${project} for ${arch} did not end within ${timeout / 1000} s of the compiler's restart`;
    const t = await c.request("compiler.setTarget", { target: arch, timeout: limit }, { timeout: limit + 5000 }).catch(() => null);
    if (!t) return { code: 3, message: switchTimedOut };
    if (!t.result) {
      if (t.error?.code === "timeout") return { code: 3, message: switchTimedOut };
      return { code: 2, message: `compiler.setTarget: ${JSON.stringify(t.error)}` };
    }
    if (caps.has("wait.idle")) {
      const asked = Date.now();
      const w = await c.request("wait.idle", { for: ["compiler"], timeout }, { timeout: timeout + 5000 }).catch(() => null);
      if (!w?.result?.idle) {
        // A compiler down or in Safe Mode ends the wait at once (SPEC.md section 6): a crash
        // after setTarget answered. Its event may still be on its way, and the race above takes
        // it if it comes within CRASH_WAIT_MS.
        if (w?.result && Date.now() - asked < timeout) {
          await sleep(CRASH_WAIT_MS);
          const g = caps.has("compiler.get") ? (await c.request("compiler.get", {}).catch(() => null))?.result : null;
          return { code: 3, message: `the compiler stopped (${g?.state ?? "its state unknown"}) and no crash was reported: ${JSON.stringify(w)}` };
        }
        return { code: 3, message: `timeout: the compiler was not idle within ${timeout / 1000} s: ${JSON.stringify(w)}` };
      }
    }
    // The last compile of the compiler setTarget answered with: its rows are the compile's whole
    // answer, whatever the problems view's filters hide.
    const { pid } = t.result;
    const ended = c.log.filter((m) => m.event === "compile.ended" && (pid == null || m.params.pid === pid)).at(-1);
    if (!ended) return { code: 3, message: `no compile.ended came for the compiler ${pid}` };
    const problems = ended.params.rows;
    const counts = countsOf(ended.params.counts);
    const rows = problems.map(rowText);
    if (counts.reduce((a, b) => a + b, 0) !== rows.length)
      return { code: 3, message: `unsettled: ${rows.length} rows against ${counts.join("/")} in the counts` };
    return { rows, counts, problems };
  });
}

/**
 * @param {object} o
 * @param {string} o.project   the project: a folder as tblaunch unpacks one, or a packed .twinproj, as the IDE opens it
 * @param {{exe: string, args?: string[]}} o.ide  the IDE and its arguments' template (SPEC.md section 1's by default)
 * @param {object} [o.slot]    the caller's slot (leaseSlot in tb-ide.mjs), whose desktop the IDE goes on
 * @param {string} [o.arch]    win32 or win64 (default win32)
 * @param {number} [o.timeout] ms for each compile: the opening one, from ready, and the one under
 *   the target, from the compiler's restart, which has RESTART_MS more
 * @param {boolean} [o.build]  after a compile with no errors, build the project
 * @param {boolean} [o.llvm]   refuse a licence that does not compile user code with LLVM; the
 *   project's own settings are what ask for LLVM
 * @param {number} [o.buildTimeout] ms for the build, from build.start to build.ended
 * @param {{done?: (lines: string[]) => boolean, runMs?: number, quietMs?: number} | null} [o.run]
 *   in place of `build`: build, and capture the [RunAfterBuild] procedure's output (captureRun)
 * @param {object} [o.session]  an IdeSession of port/protocol-session.mjs to open the project in, which
 *   owns the IDE: `ide` and `slot` are its business, and `how` is then "cold" or "switch". A project that a
 *   switch opened and that ends in code 2, or that the IDE never opened, is taken once more in a new IDE
 * @param {(c: object, caps: Set<string>) => Promise<void>} [o.onReady]  for tests: called once the
 *   project is open and its first compile has ended, before compiler.setTarget, with the client
 *   and the names hello listed; the self-test ends the compiler there with test.killCompiler to
 *   reach code 4
 * @returns {Promise<{code: number, message: string, rows: string[], counts: number[], crashFiles: string[],
 *   arch: string, idePid: number | null, opened: boolean, how: string, problems: object[], exit: number | null,
 *   openedIn: string | null, built: string | null, buildLog: string[], dialogs: string[], kept: false, run?: object}>}
 *   as compileProject's result; `problems` are the rows as the protocol gives them, and `exit` the IDE's exit code
 */
export async function compileProject(o) {
  const r = await compileOnce(o);
  // A reused IDE's fault is never reported as the project's: session.after has ended that IDE, so
  // this opens a new one.
  if (!o.session || r.how !== "switch" || !(r.code === 2 || (r.code === 3 && !r.opened))) return r;
  return { ...(await compileOnce(o)), retried: r.message };
}

async function compileOnce({
  project,
  ide,
  slot = null,
  arch = "win32",
  timeout = DEFAULT_COMPILE_MS,
  build: wantBuild = false,
  llvm = false,
  buildTimeout,
  run = null,
  onReady = null,
  session = null,
}) {
  let open = null;
  let how = session ? "cold" : "protocol";
  let ended = 2;
  let at = { opened: false, openedIn: null };
  let exit = null;
  const result = (code, fields = {}) => ((ended = code), outcomeOf(code, fields));
  const outcomeOf = (code, fields) => ({
    code,
    message: "",
    rows: [],
    counts: [0, 0, 0, 0],
    crashFiles: [],
    arch,
    idePid: open?.pid ?? null,
    opened: at.opened,
    how,
    problems: [],
    openedIn: at.openedIn,
    built: null,
    buildLog: [],
    // Over CDP these are the page's own alert boxes; the protocol's dialog.* is not used here.
    dialogs: [],
    kept: false,
    ...fields,
    get exit() {
      return exit;
    },
  });
  try {
    try {
      const needs = [...NEEDS, ...(run ? RUN_NEEDS : wantBuild ? BUILD_NEEDS : []), ...(llvm ? ["compiler.get"] : [])];
      if (session) ({ c: open, how } = await session.open(project));
      else open = await openIde({ project, ide, slot, needs });
    } catch (e) {
      return result(2, { message: e.message });
    }
    const { c, caps, crashed } = open;
    at = await firstCompile(open, { project, timeout });
    if (at.code !== undefined) return result(at.code, { message: at.message, crashFiles: at.crashFiles ?? [] });
    if (onReady) await onReady(c, caps);
    const found = await compileFor(open, { project, arch, timeout });
    if (found.code !== undefined) return result(found.code, { message: found.message, crashFiles: found.crashFiles ?? [] });
    if (llvm) {
      const { refusal } = await licenceOf(open);
      if (refusal) return result(2, { ...found, message: refusal });
    }
    if (found.counts[0] > 0) return result(1, found);
    if (run) {
      let capture;
      try {
        capture = await captureRun(c, caps, { buildMs: buildTimeout, ...run });
      } catch (e) {
        return result(2, { ...found, message: e.message });
      }
      const { buildFailed, lost } = checkCapture(capture.captured, capture.erased);
      const failure = buildFailed ?? lost ?? buildTimeoutMessage(capture);
      if (failure !== undefined) return result(5, { ...found, message: failure, buildLog: capture.captured, run: capture });
      return result(0, { ...found, run: capture });
    }
    if (!wantBuild) return result(0, found);
    const b = await build(c, { timeout: buildTimeout ?? DEFAULT_BUILD_MS, crashed });
    if (!b.ok) return result(5, { ...found, message: b.message, buildLog: b.log });
    return result(0, { ...found, built: b.file, buildLog: b.log });
  } finally {
    // The session's IDE is kept for the next project, recovered, or ended (IdeSession.after).
    if (session) await session.after(ended);
    else if (open) exit = await endIde(open);
  }
}
