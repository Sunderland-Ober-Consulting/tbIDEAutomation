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

// Ends the IDE when it is still running, by its pid, and removes its profile.
export async function stopIde(ide) {
  if (!ide) return;
  if ((await exitCode(ide, 0)) === null) killTree(ide.pid);
  await Promise.race([ide.finished.catch(() => null), sleep(10000)]);
  rmSync(ide.profile, { recursive: true, force: true });
}

// The IDE's visible top-level windows on its desktop.
export async function visibleWindows(ide) {
  return (await desktopWindows(ide.desktop)).filter((w) => w.pid === ide.pid && w.visible);
}
