// The library's compile rounds on a real capture against the relay's own (jobs/replay.job.json).
//
//   node tools/check-replay.mjs <events.json> <rounds.jsonl>
//
// events.json is test/replay/capture.js's: tblaunch's relay events of the run, whose `settled` events carry each
// round's `round` (from 0), `problems` (the diagnostics of the files the IDE has a node for) and `files` (those with
// any). rounds.jsonl is test/replay/Replayer's: the compile.started and compile.ended events IaCompilerLink raised on
// the run's capture. For each compiler, in order, the n-th compile.ended (seq n) must be the relay's round n - 1:
// problems the sum of its counts, files the number of files its rows name; and each compile.ended's rows must be
// as many as its counts say. A compile.started with no compile.ended is noted, not failed: a round the end of the
// capture cut short, which the relay never settled either. Exit 0 all agree, 1 not, 2 a wrong command line.
import { readFileSync } from "node:fs";

const [eventsFile, roundsFile] = process.argv.slice(2);
if (!eventsFile || !roundsFile) {
  console.error("usage: node tools/check-replay.mjs <events.json> <rounds.jsonl>");
  process.exit(2);
}
let bad = 0;
const check = (ok, text) => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${text}`);
};

const relay = new Map(); // pid -> [{round, problems, files}]
for (const m of JSON.parse(readFileSync(eventsFile, "utf8"))) {
  if (m.event === "modelStopped") check(false, `the relay's event model stopped: ${m.where}: ${m.error}`);
  if (m.event !== "settled") continue;
  if (!relay.has(m.pid)) relay.set(m.pid, []);
  relay.get(m.pid).push({ round: m.round, problems: m.problems, files: m.files });
}

const lib = new Map(); // pid -> [{seq, problems, files}]
const started = new Map(); // pid -> seqs
for (const line of readFileSync(roundsFile, "utf8").split(/\r?\n/)) {
  if (!line.trim()) continue;
  const e = JSON.parse(line);
  const p = e.params;
  if (e.event === "compile.started") {
    if (!started.has(p.pid)) started.set(p.pid, []);
    started.get(p.pid).push(p.seq);
    continue;
  }
  if (e.event !== "compile.ended") continue;
  const c = p.counts;
  const problems = c.errors + c.warnings + c.infos + c.hints;
  check(problems === p.rows.length, `pid ${p.pid} seq ${p.seq}: ${p.rows.length} row(s), counts sum to ${problems}`);
  if (!lib.has(p.pid)) lib.set(p.pid, []);
  lib.get(p.pid).push({ seq: p.seq, problems, files: new Set(p.rows.map((r) => r.file)).size });
}

check(relay.size > 0, `the relay settled ${[...relay.values()].reduce((n, r) => n + r.length, 0)} round(s) on ${relay.size} compiler(s)`);
for (const pid of new Set([...relay.keys(), ...lib.keys()])) {
  const want = relay.get(pid) ?? [];
  const got = lib.get(pid) ?? [];
  check(want.length === got.length, `pid ${pid}: the relay settled ${want.length} round(s), the library ended ${got.length}`);
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    const w = want[i];
    const g = got[i];
    if (!w || !g) continue;
    check(
      g.seq === w.round + 1 && g.problems === w.problems && g.files === w.files,
      `pid ${pid} round ${w.round}: relay ${w.problems} problem(s) in ${w.files} file(s); library seq ${g.seq}, ${g.problems} in ${g.files}`,
    );
  }
}
for (const [pid, seqs] of started) {
  const ended = (lib.get(pid) ?? []).map((r) => r.seq);
  const open = seqs.filter((s) => !ended.includes(s));
  // a round cut short by the end of the capture: the relay never settled it either (the counts above say so)
  console.log(`note pid ${pid}: ${seqs.length} compile.started, ${open.length} without compile.ended${open.length ? ` (seq ${open.join(", ")})` : ""}`);
}
console.log(bad ? `${bad} check(s) failed` : "every check agreed");
process.exit(bad ? 1 : 0);
