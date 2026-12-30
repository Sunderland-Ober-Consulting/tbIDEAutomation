// The IDE under test: how the suite starts one, on a private desktop leased from tbbroker, and ends
// it. TBIA_IDE names the IDE, as JSON: {exe, args?}, where args holds {pipe} and {profile} and
// defaults to SPEC.md section 1's options, ["--automation", "{pipe}", "--profile", "{profile}"].
// The project a case opens on the command line goes where args holds {project}, or before every
// argument when args holds none; an argument holding {project} is left out when no project is given.
// An IDE started with `addins` is given --addins <dir> after every argument (SPEC.md section 1).
// The documentation repository's scripts/lib/tb-ide.mjs leases the desktop and starts the program
// (TB_DOCS names its checkout), so the IDE never runs on the user's desktop.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const docs = process.env.TB_DOCS;
if (!docs) throw new Error("TB_DOCS must name the twinBASIC documentation repository's checkout");
const { launchOnDesktop, desktopWindows, killTree } = await import(
  pathToFileURL(path.join(docs, "scripts", "lib", "tb-ide.mjs")).href
);

export function ideSpec() {
  const spec = JSON.parse(process.env.TBIA_IDE ?? "null");
  if (!spec?.exe) throw new Error('TBIA_IDE must name the IDE under test: {"exe": ..., "args"?: [...]}');
  return { exe: spec.exe, args: spec.args ?? ["--automation", "{pipe}", "--profile", "{profile}"] };
}

// A pipe name no other run uses: this process's id and a random part (SPEC.md section 1).
export const newPipeName = () => `tbia-${process.pid}-${randomBytes(4).toString("hex")}`;

// Starts the IDE under test; answers {pid, desktop, pipe, profile, exited, finished}. `exited`
// gives its exit code; `finished` that and the boxes the desktop's launcher closed.
export async function startIde({ pipe = newPipeName(), project, addins } = {}) {
  const spec = ideSpec();
  const profile = mkdtempSync(path.join(tmpdir(), "tbia-profile-"));
  const placed = spec.args.some((a) => a.includes("{project}"));
  const args = spec.args
    .filter((a) => project || !a.includes("{project}"))
    .map((a) => a.replaceAll("{pipe}", pipe).replaceAll("{profile}", profile).replaceAll("{project}", project));
  if (project && !placed) args.unshift(project);
  if (addins) args.push("--addins", addins);
  const run = await launchOnDesktop({ exe: spec.exe, args, tag: "tbia-conformance", dialogs: "close" });
  return { pid: run.pid, desktop: run.desktop, pipe, profile, exited: run.exited, finished: run.finished };
}

// The exit code once the IDE has ended; null when it has not within `timeout`.
export async function exitCode(ide, timeout = 30000) {
  return Promise.race([ide.exited, sleep(timeout).then(() => null)]);
}

// How long the suite gives the system to let go of the profile's files once the IDE's exit code is
// out. SPEC.md section 1 says at once; this is room for the system itself, not for the IDE's
// processes.
export const PROFILE_GRACE_MS = 1000;

// Removes the profile of an IDE that has ended, as a client would once it has the exit code (SPEC.md
// section 1: nothing the IDE started holds a file in it then). Answers {ok, ms, error}: ok false
// when a file of it could still not be removed after PROFILE_GRACE_MS.
export async function freeProfile(ide) {
  const started = Date.now();
  for (;;) {
    try {
      rmSync(ide.profile, { recursive: true, force: true });
      return { ok: true, ms: Date.now() - started, error: null };
    } catch (e) {
      if (Date.now() - started >= PROFILE_GRACE_MS) return { ok: false, ms: Date.now() - started, error: e.message };
      await sleep(50);
    }
  }
}

// Ends the IDE when it is still running, by its pid, and removes its profile when it can: a cleanup,
// which never fails a case (freeProfile is the check).
export async function stopIde(ide) {
  if (!ide) return;
  if ((await exitCode(ide, 0)) === null) killTree(ide.pid);
  await Promise.race([ide.finished.catch(() => null), sleep(10000)]);
  try {
    rmSync(ide.profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  } catch {
    // left in the temp folder
  }
}

// The time an IDE has to send ready after configure, and to end after quit.
export const READY_MS = 60000;
export const END_MS = 30000;

// An IDE, connected and configured, with ready read: {ide, c, hello, configured}, where
// `configured` is configure's answer. `configure` is configure's params, or a function of hello
// that answers them. A configure that fails is thrown, after the IDE is ended; the error's `hello`
// is the IDE's hello when it sent one. `options.beforeReady`, a function of the client, runs once
// configure is answered, and ready is waited for after it.
export async function readyIde(configure = {}, options = {}) {
  const { connect } = await import("./client.mjs");
  const ide = await startIde(options);
  let hello = null;
  try {
    const c = await connect(ide.pipe);
    hello = await c.event("hello");
    const params = typeof configure === "function" ? configure(hello) : configure;
    const configured = await c.request("configure", params);
    if (!configured.result) throw new Error(`configure failed: ${JSON.stringify(configured)}`);
    if (options.beforeReady) await options.beforeReady(c);
    const ready = (await c.event("ready", { timeout: READY_MS })).params;
    return { ide, c, hello, configured, ready };
  } catch (e) {
    await stopIde(ide);
    if (hello && e && typeof e === "object") e.hello = hello;
    throw e;
  }
}

// The hello of an IDE started with no project, which is ended once it has said it; null when it
// says none within READY_MS.
async function probeHello() {
  const { connect } = await import("./client.mjs");
  let ide = null;
  let c = null;
  try {
    ide = await startIde();
    c = await connect(ide.pipe);
    return await c.event("hello", { timeout: READY_MS });
  } catch {
    return null;
  } finally {
    c?.close();
    await stopIde(ide);
  }
}

// What a file's before() keeps when it cannot set up its IDE, in place of throwing, which would fail
// every case of the file: {error, hello}. `hello` is the IDE's own when it sent one (`run`, or the
// error readyIde threw), and otherwise that of an IDE started with no project only to read it, so
// that a case whose names the IDE does not list still skips (skipsFor).
export async function setUpFailed(error, run = null) {
  return { error, hello: run?.hello ?? error?.hello ?? (await probeHello()) };
}

// Whether case `t` skips: true, after t.skip, when `hello` lacks any of `names`. When it lists them
// all and the file's set-up failed (`failed`, from setUpFailed), the case fails with that error.
export function skipsFor(t, hello, failed, ...names) {
  hello ??= failed?.hello;
  if (hello) {
    const missing = lacks(hello, ...names);
    if (missing.length) {
      t.skip(`the IDE does not serve ${missing.join(", ")}`);
      return true;
    }
  }
  if (failed) throw new Error(`the file's IDE could not be set up: ${failed.error?.message ?? failed.error}`, { cause: failed.error });
  return false;
}

// The Build button's selector, by the command it runs (protocol 1.5): an IDE's ids are its own choice.
export const BUILD_BUTTON = { role: "button", command: "tbBuild_Start" };

// Skips the case, and is true, when the IDE speaks a protocol before 1.`minor`; `what` is that one's.
export function skipsBefore(t, hello, minor, what) {
  const has = hello.params.protocol.minor;
  if (has >= minor) return false;
  t.skip(`the IDE speaks protocol 1.${has}; ${what} is 1.${minor}'s`);
  return true;
}

// The names of `want` that hello's capabilities lack: a case skips when any is missing, since an IDE
// need not serve them (SPEC.md section 10).
export function lacks(hello, ...want) {
  const caps = new Set(hello.params.capabilities);
  return want.filter((n) => !caps.has(n));
}

// The IDE's visible top-level windows on its desktop.
export async function visibleWindows(ide) {
  return (await desktopWindows(ide.desktop)).filter((w) => w.pid === ide.pid && w.visible);
}
