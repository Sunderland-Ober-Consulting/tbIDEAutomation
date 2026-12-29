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
// The run of a procedure and its capture (`run`, captureRun) are not ported yet.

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
const { BUILD_FAILED, launchOnDesktop, killTree } = await import(pathToFileURL(path.join(docs, "scripts", "lib", "tb-ide.mjs")).href);

/** The names this needs the IDE to list in hello. */
export const NEEDS = ["configure", "subscribe", "quit", "compiler.setTarget", "compile.ended"];
/** The names `build` needs besides. */
export const BUILD_NEEDS = ["build.start", "build.ended", "wait.idle"];
/** The names used when the IDE lists them: an IDE whose compiler cannot crash (the stand-in) need not raise the crash events. */
export const USES = ["compiler.crashed", "compiler.safeMode", "wait.idle", "compiler.get"];

const READY_MS = 60000;
const END_MS = 30000;
const DEFAULT_COMPILE_MS = 120000;
// After a crash, how long to collect further crashes and Safe Mode before answering: the CDP code
// waits for the crash record to name its file; here each crashed event names its own.
const CRASH_SETTLE_MS = 1500;
// What the CDP code allows a compiler's restart, after a switch of target, before its compile's own
// limit starts (awaitNewCompiler in tb-ide.mjs).
const RESTART_MS = 60000;
// How long a wait.idle that ended at once on a stopped compiler waits for the crash event.
const CRASH_WAIT_MS = 10000;
const DEFAULT_BUILD_MS = 120000;
// How long the licence and the UI are waited for before a build, as pressBuild waits, and how long
// the licence's edition is, as llvmLicence waits.
const PRESS_MS = 60000;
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

/** The IDE's arguments: the template's {pipe}, {profile} and {project} filled, the project first when it holds none. */
export function ideArgs(template, { pipe, profile, project }) {
  const placed = template.some((a) => a.includes("{project}"));
  const args = template.map((a) => a.replaceAll("{pipe}", pipe).replaceAll("{profile}", profile).replaceAll("{project}", project));
  if (!placed) args.unshift(project);
  return args;
}

// Whether `ready`'s project is the one given, compared by name, the extension dropped. tblaunch 68.0
// and later name the folder given; up to 67.0 they named a packed copy in a cache of their own.
const projectName = (p) => path.basename(p, path.extname(p)).toLowerCase();
const sameProject = (a, b) => projectName(a) === projectName(b);

// Why the licence compiles no user code with LLVM, or null when it does: llvmLicence's answers.
async function llvmRefusal(c) {
  const until = Date.now() + LICENCE_MS;
  for (;;) {
    const edition = (await c.request("compiler.get", {})).result?.licence?.edition;
    if (/^(?:COMMUNITY|PERSONAL) /i.test(edition ?? "")) {
      return (
        `this IDE has a ${edition.toLowerCase()} licence, which does not compile user code with LLVM, ` +
        "so the run would measure the default compiler. An LLVM run needs a Professional or Ultimate licence."
      );
    }
    if (edition) return null;
    if (Date.now() >= until) return "the IDE never showed its licence, so an LLVM run could not be checked for one.";
    await sleep(250);
  }
}

// Builds the open project: {ok, file, message, log}, as buildProject answers. `crashed` settles at a
// crash of the compiler.
async function build(c, { timeout, crashed }) {
  const failed = (message, log = []) => ({ ok: false, message, log });
  const sub = await c.request("subscribe", { events: ["build.ended"] });
  if (!sub.result) return failed(`subscribe: ${JSON.stringify(sub.error)}`);
  const idle = await c.request("wait.idle", { for: ["licence", "unlocked"], timeout: PRESS_MS }, { timeout: PRESS_MS + 5000 });
  if (!idle.result?.idle) return failed(`cannot build: not ready within ${PRESS_MS / 1000} s: ${JSON.stringify(idle.result ?? idle.error)}`);
  const deadline = Date.now() + timeout;
  const start = await c.request("build.start", {}, { timeout }).catch(() => null);
  if (!start) return failed(`timeout: the build did not start within ${timeout / 1000} s`);
  if (!start.result) return failed(`build.start: ${JSON.stringify(start.error)}`);
  const ended = await Promise.race([
    c.event("build.ended", { timeout: Math.max(0, deadline - Date.now()) }).catch(() => null),
    crashed.then((m) => (m ? { crash: m } : new Promise(() => {}))),
  ]);
  if (!ended) return failed(`timeout: the build started and did not end within ${timeout / 1000} s`);
  if (ended.crash) return failed("the compiler crashed while building");
  const { ok, output } = ended.params;
  // Trimmed, as linesSince trims the console's lines: LLVM's refusal ends in a line break.
  const refusal = ended.params.refusal?.trim();
  const log = ended.params.log.map((l) => l.trim());
  if (ok) return { ok, file: output, log };
  return failed((refusal || log.find((l) => BUILD_FAILED.test(l))) ?? log.at(-1) ?? "the build failed and its log is empty", log);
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
 * @param {(c: object, caps: Set<string>) => Promise<void>} [o.onReady]  for tests: called once the
 *   project is open and its first compile has ended, before compiler.setTarget, with the client
 *   and the names hello listed; the self-test ends the compiler there with test.killCompiler to
 *   reach code 4
 * @returns {Promise<{code: number, message: string, rows: string[], counts: number[], crashFiles: string[],
 *   arch: string, idePid: number | null, opened: boolean, how: "protocol", problems: object[], exit: number | null,
 *   openedIn: string | null, built: string | null, buildLog: string[], dialogs: string[], kept: false}>}
 *   as compileProject's result; `problems` are the rows as the protocol gives them, and `exit` the IDE's exit code
 */
export async function compileProject({ project, ide, slot = null, arch = "win32", timeout = DEFAULT_COMPILE_MS, build: wantBuild = false, llvm = false, buildTimeout = DEFAULT_BUILD_MS, onReady = null }) {
  const pipe = `tbia-port-${process.pid}-${randomBytes(4).toString("hex")}`;
  const profile = mkdtempSync(path.join(tmpdir(), "tbia-port-profile-"));
  const template = ide.args ?? ["--automation", "{pipe}", "--profile", "{profile}"];
  let run = null;
  let c = null;
  let opened = false;
  let exit = null;
  let openedIn = null;
  const result = (code, fields = {}) => ({
    code,
    message: "",
    rows: [],
    counts: [0, 0, 0, 0],
    crashFiles: [],
    arch,
    idePid: run?.pid ?? null,
    opened,
    how: "protocol",
    problems: [],
    openedIn,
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
      run = await launchOnDesktop({
        exe: ide.exe,
        args: ideArgs(template, { pipe, profile, project: path.resolve(project) }),
        desktop: slot?.desktop,
        tag: "tbia-port",
        dialogs: "close",
      });
      c = await connect(pipe);
    } catch (e) {
      return result(2, { message: `the IDE could not be started: ${e.message}` });
    }
    const hello = await c.event("hello", { timeout: READY_MS }).catch(() => null);
    if (!hello) return result(2, { message: "the IDE sent no hello" });
    const caps = new Set(hello.params.capabilities);
    const missing = [...NEEDS, ...(wantBuild ? BUILD_NEEDS : []), ...(llvm ? ["compiler.get"] : [])].filter((n) => !caps.has(n));
    if (missing.length) return result(2, { message: `the IDE does not serve ${missing.join(", ")}` });

    const configured = await c.request("configure", {}, { timeout: READY_MS });
    if (!configured.result) return result(2, { message: `configure: ${JSON.stringify(configured.error)}` });
    const sub = await c.request("subscribe", {
      events: ["compile.ended", ...["compiler.crashed", "compiler.safeMode"].filter((n) => caps.has(n))],
    });
    if (!sub.result) return result(2, { message: `subscribe: ${JSON.stringify(sub.error)}` });

    // Everything below races the crash and Safe Mode events.
    const crashed = c.take((m) => m.event === "compiler.crashed" || m.event === "compiler.safeMode", {
      timeout: READY_MS + 2 * timeout + RESTART_MS + 60000 + (wantBuild ? PRESS_MS + buildTimeout : 0),
      what: "a crash",
    }).catch(() => null);
    const outcome = await Promise.race([
      crashed.then((m) => (m ? { crash: m } : new Promise(() => {}))),
      (async () => {
        const ready = await c.event("ready", { timeout: READY_MS }).catch(() => null);
        if (!ready) return { code: 3, message: `the IDE never reported ${project} as open within ${READY_MS / 1000} s` };
        opened = !!ready.params.project && sameProject(ready.params.project, project);
        if (!opened) return { code: 3, message: `the IDE opened ${ready.params.project ?? "no project"}, not ${project}` };
        // The opening compile's event stays in the log for the rows below.
        const first = await c.event("compile.ended", { timeout }).catch(() => null);
        if (!first) return { code: 3, message: `timeout: the compile of ${project} did not end within ${timeout / 1000} s of the project opening` };
        if (caps.has("compiler.get")) openedIn = (await c.request("compiler.get", {})).result?.arch ?? null;
        if (onReady) await onReady(c, caps);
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
        return { pid: t.result.pid };
      })(),
    ]);

    if (outcome.crash) {
      await sleep(CRASH_SETTLE_MS);
      const files = c.log.filter((m) => m.event === "compiler.crashed").map((m) => m.params.file).filter(Boolean);
      const safe = c.log.some((m) => m.event === "compiler.safeMode");
      const n = c.log.filter((m) => m.event === "compiler.crashed").length;
      return result(4, {
        message:
          (safe
            ? "the compiler crashed in a loop and the IDE fell into Safe Mode -- this project takes it down"
            : `the compiler crashed ${n}x -- this project takes it down`) + (files.length ? `\nlast parsing: ${files.join(", ")}` : ""),
        crashFiles: [...new Set(files)],
      });
    }
    if (outcome.code !== undefined) return result(outcome.code, { message: outcome.message });

    // The last compile of the compiler setTarget answered with: its rows are the compile's whole
    // answer, whatever the problems view's filters hide.
    const ended = c.log.filter((m) => m.event === "compile.ended" && (outcome.pid == null || m.params.pid === outcome.pid)).at(-1);
    if (!ended) return result(3, { message: `no compile.ended came for the compiler ${outcome.pid}` });
    const problems = ended.params.rows;
    const counts = countsOf(ended.params.counts);
    const rows = problems.map(rowText);
    if (counts.reduce((a, b) => a + b, 0) !== rows.length)
      return result(3, { message: `unsettled: ${rows.length} rows against ${counts.join("/")} in the counts` });
    const found = { rows, counts, problems };
    if (llvm) {
      const refusal = await llvmRefusal(c);
      if (refusal) return result(2, { ...found, message: refusal });
    }
    if (counts[0] > 0) return result(1, found);
    if (!wantBuild) return result(0, found);
    const b = await build(c, { timeout: buildTimeout, crashed });
    if (!b.ok) return result(5, { ...found, message: b.message, buildLog: b.log });
    return result(0, { ...found, built: b.file, buildLog: b.log });
  } finally {
    if (c && !c.closed) {
      await c.request("quit", { code: 0 }, { timeout: 5000 }).catch(() => null);
      c.close();
    }
    if (run) {
      exit = await Promise.race([run.exited, sleep(END_MS).then(() => null)]);
      if (exit === null) killTree(run.pid);
      await Promise.race([run.finished.catch(() => null), sleep(10000)]);
    }
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    } catch {
      // left in the temp folder
    }
  }
}
