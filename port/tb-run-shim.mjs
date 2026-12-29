// What scripts/tbrun.mjs takes from the documentation's tb-ide.mjs, tb-ide-console.mjs, tb-run.mjs
// and tb-tests.mjs, with the IDE reached over the protocol: port/over-protocol.mjs gives tbrun this
// module in place of each. A name that does not reach the IDE is the documentation's own. Every name
// is listed, so that one tbrun starts to import and this does not have is an error, not a mixture.
//
// The connection tbrun holds is openIde's answer (port/protocol-build.mjs). Not ported, and refused
// with a message: an IDE kept or shown (--keep, --show), a DevTools port (--port), and the test cases
// of --tests, whose compile cases are judged all the same.

import path from "node:path";
import { pathToFileURL } from "node:url";
import { NEEDS, compileFor, endIdeSync, firstCompile, licenceOf, openIde } from "./protocol-build.mjs";
import { RUN_NEEDS, captureRun as capture } from "./protocol-run.mjs";

const lib = (name) => import(pathToFileURL(path.join(process.env.TB_DOCS, "scripts", "lib", name)).href);

export const { TARGETS, keptIdeLines, killTree, launchOnDesktop, leaseSlot, summaryLine, wantShow } = await lib("tb-ide.mjs");
export const { buildTimeoutMessage, checkCapture, strip } = await lib("tb-run.mjs");
export const { caseLine, findCases, judgeCompiles } = await lib("tb-tests.mjs");

const exe = process.env.PORT_EXE;
const args = process.env.PORT_ARGS ? JSON.parse(process.env.PORT_ARGS) : undefined;

/** Starts the protocol's IDE; `exe`, the twinBASIC.exe tbrun found, is not started. */
export async function launchIde({ project, slot, port, keep, show }) {
  const refused = Object.entries({ "--port": port, "--keep": keep, "--show": show }).filter(([, v]) => v);
  if (refused.length) throw new Error(`not ported to the protocol: ${refused.map(([k]) => k).join(", ")}`);
  const ide = await openIde({ project, ide: { exe, ...(args ? { args } : {}) }, slot, needs: [...NEEDS, ...RUN_NEEDS, "compiler.get"] });
  // `port` is what tbrun hands to attachIde.
  return Object.assign(ide, { port: ide, close() {} });
}

export const attachIde = async (ide) => ide;

export const waitForCompile = (ide, o) => firstCompile(ide, o);

export async function setBuildTarget(ide, arch, { project, timeout }) {
  const from = (await ide.c.request("compiler.get", {})).result?.arch ?? TARGETS[0];
  return { from, waited: await compileFor(ide, { project, arch, timeout }) };
}

/** What firstCompile or compileFor answered, as compileOutcome answers it. */
export const compileOutcome = ({ code, message, crashFiles, rows = [], counts = [0, 0, 0, 0] }) =>
  code === undefined ? { ok: true, rows, counts } : { ok: false, code, message, crashFiles };

export const llvmLicence = licenceOf;

export async function captureRun(ide, o) {
  const run = await capture(ide.c, ide.caps, o);
  ide.console = run.console;
  return run;
}

/** The console as the capture left it. */
export const readConsole = async (ide, o) => ide.console.text(o);

export const shutdownIde = (ide) => ide && endIdeSync(ide);

export async function runTest() {
  throw new Error("not ported to the protocol: the [TestCase] Subs of --tests");
}
