// The IDE under test: how the suite starts one, on a private desktop leased from tbbroker, and ends
// it. TBIA_IDE names the IDE, as JSON: {exe, args?}, where args holds {pipe} and {profile} and
// defaults to SPEC.md section 1's options, ["--automation", "{pipe}", "--profile", "{profile}"].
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
export async function startIde({ pipe = newPipeName(), project } = {}) {
  const spec = ideSpec();
  const profile = mkdtempSync(path.join(tmpdir(), "tbia-profile-"));
  const args = spec.args.map((a) => a.replaceAll("{pipe}", pipe).replaceAll("{profile}", profile));
  if (project) args.unshift(project);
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
// that answers them. A configure that fails is thrown, after the IDE is ended.
export async function readyIde(configure = {}, options = {}) {
  const { connect } = await import("./client.mjs");
  const ide = await startIde(options);
  try {
    const c = await connect(ide.pipe);
    const hello = await c.event("hello");
    const params = typeof configure === "function" ? configure(hello) : configure;
    const configured = await c.request("configure", params);
    if (!configured.result) throw new Error(`configure failed: ${JSON.stringify(configured)}`);
    await c.event("ready", { timeout: READY_MS });
    return { ide, c, hello, configured };
  } catch (e) {
    await stopIde(ide);
    throw e;
  }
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
