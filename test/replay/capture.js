// jobs/replay.job.json's IDE side: tblaunch ide test\replay\Project --wire <capture> --script <this file>
// --out <dir>. It waits for the project's first compile round to settle, then types a statement before the line
// that holds EDIT MARKER in Broken.twin (one more error), and waits until the rounds the edit started have settled
// and nothing has happened for QUIET_MS. Then it writes <out>/events.json: the relay's own compiler and round events
// (compiler, compilerEnded, done, settled, safeMode, modelStopped), which tools/check-replay.mjs holds the library's
// rounds against. Exit 0, or 1 when a step fails (the error names it).
const KEPT = ['compiler', 'compilerEnded', 'done', 'settled', 'safeMode', 'modelStopped'];
const QUIET_MS = 2000;
const MARKER = 'EDIT MARKER';

await tb.waitFor('compiler', { since: 0, timeout: 60000 });
await tb.ide.settled({ since: 0, timeout: 120000 });
const name = await tb.ide.projectName();
await tb.log(`replay: the first round settled on ${name}`);

await tb.ide.openFile(`/${name}/Sources/Broken.twin`, { line: 1, column: 1 });
const line = await tb.evaluate(`(() => {
  const ed = monaco.editor.getEditors().find((e) => (e.getModel()?.getValue() ?? '').includes(${JSON.stringify(MARKER)}));
  if (!ed) return 0;
  const m = ed.getModel();
  for (let n = 1; n <= m.getLineCount(); n++) {
    if (m.getLineContent(n).includes(${JSON.stringify(MARKER)})) {
      ed.focus();
      ed.setPosition({ lineNumber: n, column: 1 });
      return n;
    }
  }
  return 0;
})()`);
if (!line) throw new Error(`no code editor holds ${MARKER}`);
const since = tb.seq();
await tb.page.type('AlsoNotDeclared = 2');
await tb.page.key('Enter');
await tb.log(`replay: typed a statement before line ${line}`);

// The rounds the typing started: done once the latest of them has settled with two problems or more and no relay
// event has come for QUIET_MS after it. Typing can start a round per keystroke, so this waits again, a few times.
const rounds = (s) => tb.events(s).filter((m) => m.event === 'done' || m.event === 'settled' || m.event === 'compilerEnded');
const settledLast = () => {
  const r = rounds(since);
  const last = r[r.length - 1];
  return last && last.event === 'settled' && last.problems >= 2 ? last : null;
};
for (let tries = 0; ; tries++) {
  if (tries === 5) throw new Error('the rounds after the edit did not come to rest');
  if (!(await tb.poll(settledLast, { timeout: 120000, interval: 100 }))) {
    throw new Error('the rounds after the edit did not settle with two problems within 120 s');
  }
  const count = tb.seq();
  await tb.sleep(QUIET_MS);
  if (tb.seq() === count) break;
}

const events = tb.events(0).filter((m) => KEPT.includes(m.event));
await tb.writeFile('events.json', JSON.stringify(events, null, 1), 'utf8');
await tb.log(`replay: ${events.length} event(s) written; ${events.filter((m) => m.event === 'settled').length} round(s) settled`);
tb.exit(0);
