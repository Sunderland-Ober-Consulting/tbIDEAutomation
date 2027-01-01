// What the documentation's Lane (scripts/lib/tb-lane.mjs) and the lane tests under test/ide and
// test/addin take from the IDE, over the automation protocol. The Lane class and the tests are the
// documentation's own: port/over-protocol.mjs gives them these functions in place of the ones of the
// same names in tb-ide.mjs, tb-ide-console.mjs, tb-ide-addins.mjs and tb-operate.mjs (port/lane/).
//
// The connection a test holds is `connection`'s: `request`, `ask` and `command` for the protocol, and no page to
// evaluate JavaScript in, so a test that still does so fails with a message that says what it sent. The mouse
// events a test sends itself, in CDP's form, go to input.pointer. port/protocol-operate.mjs has the helpers
// that click, type and read.
//
//   * The IDE runs the lane's copy of the install (TB_IDE), and loads the add-ins of that copy's
//     addins folder (--addins). It loads none from APPDATA, so there is none to check.
//   * Its window is PAGE's size from configure, where a lane sets the page's size over CDP.
//   * It has a temp folder of its own, by the name that the documentation's launchIde gives it, removed at its end.
//   * The console is kept from its events, from before the project opens. The page empties its console a
//     second time as the first project opens, which the CDP tools mend in the page
//     (console-cleared-at-open); here the lines so erased are kept, and only a clear that a program or
//     a command made takes any away.
//
//   * An IDE with no project is started without one, and is there once `ready` has come. What else a test
//     asks of the next IDE, port/lane/next.mjs holds.
//
// Not ported, and refused: an IDE shown or kept, the user's own settings, and a lane that shares its IDE
// between projects.

import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { takeNext } from "./lane/next.mjs";
import { ask, command, mouseEvent } from "./protocol-operate.mjs";
import { BUILD_NEEDS } from "./protocol-run.mjs";
import { NEEDS, build, compileFor, countsOf, endIde, endIdeSync, firstCompile, openIde, rowText } from "./protocol-build.mjs";

const lib = (name) => import(pathToFileURL(path.join(process.env.TB_DOCS, "scripts", "lib", name)).href);
const { ADDIN_TEST_ENV, normPath } = await lib("tb-ide.mjs");

const CONSOLE = ["console.line", "console.appended", "console.cleared"];
export const LANE_NEEDS = [...new Set([...NEEDS, ...BUILD_NEEDS, ...CONSOLE, "compiler.get", "compiler.restart", "project.get"])];
// Lane's PAGE, which it gives each IDE as it attaches.
const PAGE = { width: 1600, height: 1000 };
const COMPILE_MS = 120000;
const READY_MS = 60000;
// What the CDP code allows a compiler's restart before its compile's own limit starts.
const RESTART_MS = 60000;

const portArgs = () => (process.env.PORT_ARGS ? JSON.parse(process.env.PORT_ARGS) : ["--automation", "{pipe}", "--profile", "{profile}"]);

// ------------------------------------------------------------------ starting, reaching and ending

/**
 * The temp folder of the IDE in `slot`, made empty: the documentation's launchIde gives each IDE one, by this name,
 * and a test can look in it for what an add-in left there. Null without a slot, whose IDE has this process's.
 */
export function makeTemp(slot) {
  if (!slot) return null;
  const temp = path.join(process.env.TEMP ?? tmpdir(), `tbbuild-tmp-${slot.slot}`);
  removeTemp(temp);
  mkdirSync(temp, { recursive: true });
  return temp;
}
export function removeTemp(temp) {
  if (!temp) return;
  try {
    rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  } catch {
    // a file still held open: left in the temp folder
  }
}

export async function launchIde({ exe, project, slot = null, show, keep, userSettings, env = {} }) {
  const { configure = {} } = takeNext();
  const refused = Object.entries({ show, keep, userSettings }).filter(([, v]) => v);
  if (refused.length) throw new Error(`not ported to the protocol: ${refused.map(([k]) => k).join(", ")}`);
  const addins = path.join(path.dirname(path.resolve(exe)), "addins");
  const temp = makeTemp(slot);
  const ide = await openIde({
    project: project ?? null,
    ide: { exe: process.env.PORT_EXE, args: [...portArgs(), "--addins", addins] },
    slot,
    needs: LANE_NEEDS,
    env: { ...process.env, NODE_OPTIONS: undefined, TB_IDE: exe, [ADDIN_TEST_ENV]: "1", ...(temp ? { TEMP: temp, TMP: temp } : {}), ...env },
    configure: { window: { clientSize: { w: PAGE.width, h: PAGE.height } }, ...configure },
    events: CONSOLE,
  }).catch((e) => {
    removeTemp(temp);
    throw e;
  });
  if (!project) {
    // with a project on the command line firstCompile waits for `ready`
    await ide.c.event("ready", { timeout: READY_MS }).catch(async (e) => {
      await endIde(ide);
      removeTemp(temp);
      throw new Error(`the IDE with no project was not ready: ${e.message.split(";")[0]}`);
    });
  }
  // `port` is what the lane hands to attachIde.
  return Object.assign(ide, { size: configure.window?.clientSize ?? { w: PAGE.width, h: PAGE.height }, temp, addins, port: ide, slot: slot?.slot ?? null, desktop: slot?.desktop ?? null });
}

/** The connection of a lane test to the IDE `ide`. */
export function connection(ide) {
  const c = {
    ide,
    caps: ide.caps,
    // JavaScript dialogs the page opened, which the lane reports: the protocol tells of the IDE's boxes.
    dialogs: [],
    request: (...a) => ide.c.request(...a),
    ask: (method, params) => ask(c, method, params),
    command: (id) => command(c, id),
    async send(method, params) {
      if (method === "Emulation.setDeviceMetricsOverride") {
        // fixPageSize: the size of the page is the window's client area
        const { width: w, height: h } = params;
        if (w !== ide.size.w || h !== ide.size.h) await ask(c, "window.setClientSize", { w, h });
        ide.size = { w, h };
        return {};
      }
      if (method === "Input.dispatchMouseEvent") return mouseEvent(c, params);
      throw new Error(`not ported to the protocol: ${method} ${JSON.stringify(params)}`);
    },
    async evaluate(js) {
      throw new Error(`not ported to the protocol: evaluate ${String(js).slice(0, 200)}`);
    },
    // endIde quits over the pipe, after this
    close() {},
  };
  return c;
}

export const attachIde = async (ide) => connection(ide);
export async function shutdownIdeAsync(ide) {
  if (!ide) return;
  await endIde(ide);
  removeTemp(ide.temp);
}
export function shutdownIde(ide) {
  if (!ide) return;
  endIdeSync(ide);
  removeTemp(ide.temp);
}

// ------------------------------------------------------------------ the compiler

// The rows and counts of the compiler's latest compile, once it is idle.
async function latest({ c }, pid, timeout) {
  const w = await c.request("wait.idle", { for: ["compiler"], timeout }, { timeout: timeout + 5000 });
  if (!w.result?.idle) return { code: 3, message: `timeout: the compiler was not idle within ${timeout / 1000} s: ${JSON.stringify(w)}` };
  const ended = c.log.filter((m) => m.event === "compile.ended" && (pid == null || m.params.pid === pid)).at(-1);
  if (!ended) return { code: 3, message: `no compile.ended came for the compiler ${pid}` };
  return { rows: ended.params.rows.map(rowText), counts: countsOf(ended.params.counts) };
}

/** The compile the project opened with; asked again of the same IDE, the latest one, once the compiler is idle. */
export async function waitForCompile({ ide }, { project, timeout = COMPILE_MS }) {
  // `ready` and the opening compile's event come once, and are taken by the call that waits for them
  if (!ide.compiled) {
    const first = await firstCompile(ide, { project, timeout });
    if (first.code !== undefined) return first;
    ide.compiled = true;
  }
  return latest(ide, null, timeout);
}

/** What waitForCompile and its like answered, as compileOutcome answers it. */
export const compileOutcome = ({ code, message, crashFiles, rows = [], counts = [0, 0, 0, 0] }) =>
  code === undefined ? { ok: true, rows, counts } : { ok: false, code, message, crashFiles };

const got = async (c, method) => {
  const r = await c.request(method, {});
  if (!r.result) throw new Error(`${method}: ${JSON.stringify(r.error)}`);
  return r.result;
};

export const compilerPid = async (c) => (await got(c, "compiler.get")).pid ?? null;

export async function setBuildTarget(c, arch, { project, timeout = COMPILE_MS }) {
  const from = (await got(c, "compiler.get")).arch;
  return { from, waited: from === arch ? null : await compileFor(c.ide, { project, arch, timeout }) };
}

export async function restartCompiler(c, { timeout = COMPILE_MS }) {
  const limit = timeout + RESTART_MS;
  const r = await c.request("compiler.restart", { timeout: limit }, { timeout: limit + 5000 });
  if (!r.result) throw new Error(`compiler.restart: ${JSON.stringify(r.error)}`);
  return { pid: r.result.pid, waited: await latest(c.ide, r.result.pid, timeout) };
}

// Over CDP a crash is a line of the console, so a test that has asserted one clears the console, and the lane
// then ends without a complaint. So a clear by a command forgets the crashes before it. The command is answered
// before the console is cleared, hence the second look.
export async function readCrash({ ide }) {
  const { log } = ide.c;
  const look = () => {
    const cleared = log.findLastIndex((m) => m.event === "console.cleared" && m.params.by === "command");
    return log.slice(cleared + 1).filter((m) => m.event === "compiler.crashed");
  };
  if (look().length) await new Promise((r) => setTimeout(r, 500));
  const crashes = look();
  return crashes.length ? { n: crashes.length, files: [...new Set(crashes.map((m) => m.params.file).filter(Boolean))] } : null;
}
/** Each crashed event names its own file. */
export const awaitCrashName = async (c, crash) => crash;

export const buildProject = ({ ide }, { timeout = COMPILE_MS } = {}) => build(ide.c, { timeout, crashed: ide.crashed });

// ------------------------------------------------------------------ the add-ins

/** The add-ins the compiler loaded; one it could not load is there too, as the Add-Ins menu names it. */
export const loadedAddins = async (c) => (await got(c, "compiler.get")).addins;

export async function checkAddinsRoot(c) {
  const roots = (await got(c, "compiler.get")).addinsRoots;
  const want = c.ide.addins;
  if (roots.length !== 1 || normPath(path.resolve(roots[0])) !== normPath(want))
    throw new Error(`the IDE loads the add-ins of ${JSON.stringify(roots)}, not of ${want}`);
  return want;
}

// ------------------------------------------------------------------ the console

// Every line printed since the IDE started, {id, text, open}, but those a program or a command cleared.
function consoleOf({ c }) {
  let lines = [];
  for (const { event, params } of c.log) {
    if (event === "console.line") lines.push({ ...params.line });
    else if (event === "console.appended") {
      const l = lines.findLast((x) => x.id === params.id);
      if (l) l.text += params.text;
    } else if (event === "console.cleared" && (params.by === "program" || params.by === "command")) {
      const gone = new Set(params.lines.map((l) => l.id));
      lines = lines.filter((l) => !gone.has(l.id));
    }
  }
  return lines;
}

/** Where the console stands: its latest line, and that line's length, since more can be added to it. */
export async function consoleMark({ ide }) {
  const last = consoleOf(ide).at(-1);
  return { id: last?.id ?? 0, length: last?.text.length ?? 0 };
}

export async function readConsole({ ide }, { timestamps = false, since = null } = {}) {
  const out = [];
  for (const l of consoleOf(ide)) {
    const text = since && l.id === since.id ? l.text.slice(since.length) : l.text;
    if (since && (l.id < since.id || (l.id === since.id && !text))) continue;
    out.push(timestamps ? `${l.time} ${text}` : text);
  }
  return out.join("\n");
}

export async function linesSince(c, mark = null, { prefix } = {}) {
  const lines = (await readConsole(c, { since: mark })).split("\n").map((l) => l.trim());
  return prefix === undefined ? lines : lines.filter((l) => l.startsWith(prefix)).map((l) => l.slice(prefix.length));
}

/** The URLs the add-ins asked to open: under the harness each prints `open <url>` instead. */
export async function openedUrls(c, { since = null } = {}) {
  return (await linesSince(c, since))
    .map((l) => /^open (\S+)$/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]);
}
