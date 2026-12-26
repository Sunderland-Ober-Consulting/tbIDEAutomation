// A capture of the IDE's compiler traffic (tblaunch ide --wire, tbprobe's format) as a replay file that
// test/replay/Replayer feeds to IaCompilerLink, as a transport would have fed it.
//
//   node tools/wire-replay.mjs <capture> <events.json> <replay.txt>
//
// The capture is read with tbLauncher's own reader (ext/tbLauncher/probe/census.mjs: HTTP, then WebSocket frames,
// fragments joined), and each connection's channel is the last part of its upgrade path (applayer.mjs chanOf).
// events.json is test/replay/capture.js's: its `compiler` events say which compilers were the page's additional
// ones. Control frames, and the frames the reader could not repair, are left out.
//
// The replay file, CRLF line ends: a first line "tbIDEAutomation replay 1", then one record per line, in time order, <ms> from the
// capture's first line with three decimals:
//   P <ms> <pid> <main: 1 or 0>          a compiler started (its first connection)
//   O <ms> <conn> <pid> <channel>        a connection opened
//   M <ms> <conn> <I|C> <hex>            a whole message, from the IDE (I) or the compiler (C)
//   C <ms> <conn>                        a connection closed
//   E <ms> <pid>                         a compiler ended (its last connection closed)
//   K <ms> <pid> <started|published>     a mark for the replay's model of the compiler, given after the message:
//                                        a debugger compilationStarted, a language publishDiagnostics
// The marks say when a compile is under way: from a compilationStarted until the compiler next publishes, which a
// capture can show and its timing alone cannot (a compile can send nothing for longer than any gap).
// Exit 0, 1 when the capture holds no compiler connection, 2 for a wrong command line.
import { readFileSync, writeFileSync } from "node:fs";
import { loadCapture } from "../ext/tbLauncher/probe/census.mjs";
import { chanOf, parseServerJson } from "../ext/tbLauncher/probe/applayer.mjs";

const [captureFile, eventsFile, outFile] = process.argv.slice(2);
if (!captureFile || !eventsFile || !outFile) {
  console.error("usage: node tools/wire-replay.mjs <capture> <events.json> <replay.txt>");
  process.exit(2);
}

const additional = new Set();
for (const m of JSON.parse(readFileSync(eventsFile, "utf8"))) if (m.event === "compiler" && m.additional) additional.add(m.pid);

// The marks of a message from the compiler: "started" for each compilationStarted, "published" for each
// publishDiagnostics; none for a message that does not parse.
function marks(payload) {
  let objs;
  try {
    objs = parseServerJson(payload).objs;
  } catch {
    return [];
  }
  const out = [];
  for (const { o } of objs) {
    if (o?.type === "event" && o.event === "compilationStarted") out.push("started");
    else if (o?.method === "textDocument/publishDiagnostics") out.push("published");
  }
  return out;
}

const { conns, t0 } = loadCapture(captureFile);
const ms = (t) => ((Number(t) - t0) / 1000).toFixed(3);
// rank: what comes first at one time
const recs = [];
const add = (t, rank, text) => recs.push({ t: Number(t), rank, n: recs.length, text });
const firstOpen = new Map();
const lastClose = new Map();
const openCount = new Map();
let used = 0;
let skipped = 0;
for (const c of conns) {
  if (!c.upgradePath) {
    skipped++;
    continue;
  }
  used++;
  const { chan } = chanOf(c);
  if (!firstOpen.has(c.pid) || Number(c.openedAt) < Number(firstOpen.get(c.pid))) firstOpen.set(c.pid, c.openedAt);
  add(c.openedAt, 1, `O ${ms(c.openedAt)} ${c.id} ${c.pid} ${chan}`);
  for (const msg of c.messages) {
    if (msg.ctl || msg.clobbered || msg.orphan) continue;
    add(msg.t, 2, `M ${ms(msg.t)} ${c.id} ${msg.dir === "R" ? "I" : "C"} ${msg.payload.toString("hex")}`);
    if (msg.dir === "S" && (chan === "debugger" || chan === "language")) {
      for (const k of marks(msg.payload)) add(msg.t, 2, `K ${ms(msg.t)} ${c.pid} ${k}`);
    }
  }
  if (c.closedAt !== null) {
    add(c.closedAt, 3, `C ${ms(c.closedAt)} ${c.id}`);
    if (!lastClose.has(c.pid) || Number(c.closedAt) > Number(lastClose.get(c.pid))) lastClose.set(c.pid, c.closedAt);
  } else {
    openCount.set(c.pid, (openCount.get(c.pid) ?? 0) + 1);
  }
}
if (used === 0) {
  console.error(`wire-replay: ${captureFile} holds no compiler connection`);
  process.exit(1);
}
for (const [pid, t] of firstOpen) add(t, 0, `P ${ms(t)} ${pid} ${additional.has(pid) ? 0 : 1}`);
for (const [pid, t] of lastClose) if (!openCount.get(pid)) add(t, 4, `E ${ms(t)} ${pid}`);

recs.sort((a, b) => a.t - b.t || a.rank - b.rank || a.n - b.n);
writeFileSync(outFile, ["tbIDEAutomation replay 1", ...recs.map((r) => r.text), ""].join("\r\n"));
const count = (k) => recs.filter((r) => r.text[0] === k).length;
console.log(`wire-replay: ${firstOpen.size} compiler(s), ${used} connection(s) (${skipped} not WebSocket), ${count("M")} message(s) -> ${outFile}`);
