// The documentation's IdeSession (scripts/lib/tb-session.mjs) with its IDE reached over the
// automation protocol: one IDE that opens project after project. The class, and so when an IDE is
// kept, recovered or given up, is the documentation's own; only its driver is replaced.
//
// What the session calls the connection is openIde's answer here (port/protocol-build.mjs). A switch
// is project.close with the changes discarded, then project.open. The class expects the switch to
// return before the project is open, and compileProject to wait for it: openProject sends the request
// and firstCompile takes its answer.
//
// After a compiler crash the class closes the project and takes the IDE out of Safe Mode by
// compiler.setTarget with no project open (SPEC.md section 5.9). TRACE-MODE is set off with
// project.setTraceMode where the IDE lists it, and is left alone elsewhere.

import path from "node:path";
import { pathToFileURL } from "node:url";
import { NEEDS, closeProject, endIde, openIde, openProject } from "./protocol-build.mjs";
import { RUN_NEEDS } from "./protocol-run.mjs";

const { IdeSession: DocsSession, IDE_DRIVER } = await import(
  pathToFileURL(path.join(process.env.TB_DOCS, "scripts", "lib", "tb-session.mjs")).href
);

/** The names a session needs the IDE to list. */
export const SESSION_NEEDS = [...new Set([...NEEDS, ...RUN_NEEDS, "compiler.get", "project.get", "project.open", "project.close"])];

const TARGET_MS = 60000;

/** The session's driver for the IDE `ide`: {exe, args}, as compileProject takes it. */
export const protocolDriver = (ide) => ({
  async launch({ project, slot, show }) {
    if (show) throw new Error("not ported to the protocol: show");
    const open = await openIde({ project, ide, slot, needs: SESSION_NEEDS });
    // `port` is what the session hands to attach, and `close` what it calls before shutdown, whose
    // quit still needs the pipe.
    return Object.assign(open, { port: open, close() {} });
  },
  attach: async (open) => open,
  shutdown: (open) => endIde(open),
  alive: IDE_DRIVER.alive,
  async state({ c }) {
    const r = await c.request("project.get", {});
    if (!r.result) throw new Error(`project.get: ${JSON.stringify(r.error)}`);
    const { path: file, loaded, closing, dirty, target, traceMode } = r.result;
    return { p: file ?? (loaded ? "(no file)" : null), closing: !!closing, dirty: !!dirty, target, trace: !!traceMode };
  },
  async switchTo(open, project) {
    await closeProject(open);
    openProject(open, project);
    // the changes went with the close
    return { asked: 1, dirty: false };
  },
  closeProject,
  async resetTarget({ c }) {
    const r = await c.request("compiler.setTarget", { target: "win32", timeout: TARGET_MS }, { timeout: TARGET_MS + 5000 });
    if (!r.result) throw new Error(`compiler.setTarget: ${JSON.stringify(r.error)}`);
  },
  async traceOff({ c, caps }) {
    if (caps.has("project.setTraceMode")) await c.request("project.setTraceMode", { on: false });
  },
  // closeProject has discarded them
  discard: async () => {},
  sleep: IDE_DRIVER.sleep,
});

/** IdeSession over the protocol; `ide` is {exe, args}, and the other options are the class's. */
export class IdeSession extends DocsSession {
  constructor({ ide, ...o }) {
    super({ ...o, ide: ide.exe, driver: protocolDriver(ide) });
  }
}
