// The lifecycle (SPEC.md sections 1 to 3): hello first, configure first, ready after it, quit and
// exiting, the client leaving, a line that is not a JSON object (answered badLine), no client, a
// second client, and a pipe name in use; the real registry and the user's profile are the same after a
// run as before it (section 11). Each case starts an IDE of its own.

import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { connect, openPipe, pipePath } from "./lib/client.mjs";
import { startIde, stopIde, exitCode, visibleWindows, freeProfile, readyIde, ideSpec, READY_MS, END_MS } from "./lib/ide.mjs";

test("hello is the first line, and names the protocol, the IDE and what it serves", { timeout: 60000 }, async () => {
  const ide = await startIde();
  try {
    const c = await connect(ide.pipe);
    const h = await c.next();
    assert.equal(h.event, "hello");
    assert.equal(h.seq, 1);
    assert.equal(h.params.protocol.major, 1);
    assert.ok(Number.isInteger(h.params.protocol.minor));
    assert.ok(Number.isInteger(h.params.ide.build));
    assert.equal(typeof h.params.ide.version, "string");
    assert.equal(typeof h.params.ide.product, "string");
    assert.equal(h.params.pid, ide.pid);
    assert.ok(["win32", "win64"].includes(h.params.arch));
    for (const n of ["configure", "subscribe", "unsubscribe", "quit", "ide.get", "hello", "ready", "exiting"]) {
      assert.ok(h.params.capabilities.includes(n), `capabilities lack ${n}`);
    }
    c.close();
  } finally {
    await stopIde(ide);
  }
});

test("configure is the first request; no window exists until it is answered; ready follows", { timeout: 120000 }, async () => {
  const ide = await startIde();
  try {
    const c = await connect(ide.pipe);
    await c.event("hello");
    const early = await c.request("ide.get");
    assert.equal(early.error?.code, "refused", JSON.stringify(early));
    assert.deepEqual(await visibleWindows(ide), []);
    const r = await c.request("configure", { onDisconnect: "exit" });
    assert.ok(Array.isArray(r.result?.applied), JSON.stringify(r));
    const again = await c.request("configure", {});
    assert.equal(again.error?.code, "refused", JSON.stringify(again));
    const ready = await c.event("ready", { timeout: READY_MS });
    assert.equal(ready.params.project, null);
    for (const k of ["x", "y", "w", "h"]) assert.equal(typeof ready.params.window.bounds[k], "number");
    assert.ok(Number.isInteger(ready.params.window.clientSize.w));
    assert.ok(Number.isInteger(ready.params.window.clientSize.h));
    assert.equal(typeof ready.params.window.scale, "number");
    // a view read once ready has been read is no older than it
    const view = await c.request("ide.get");
    assert.equal(view.result?.ready, true, JSON.stringify(view));
    c.close();
  } finally {
    await stopIde(ide);
  }
});

test("quit answers, exiting is the last line, and the IDE ends with the code asked", { timeout: 120000 }, async () => {
  const { ide, c } = await readyIde();
  try {
    const r = await c.request("quit", { code: 7 });
    assert.deepEqual(r.result, {});
    const e = await c.event("exiting");
    assert.deepEqual(e.params, { code: 7, why: "quit" });
    assert.ok(await c.closes(END_MS), "the pipe did not close");
    assert.equal(c.log.at(-1), e);
    assert.equal(await exitCode(ide, END_MS), 7);
    assert.deepEqual((await ide.finished).dialogs, [], "the IDE showed a box");
    const freed = await freeProfile(ide);
    assert.ok(freed.ok, `the profile was still held ${freed.ms} ms after the exit code: ${freed.error}`);
  } finally {
    await stopIde(ide);
  }
});

test("the client leaving ends the IDE with exit code 1 under onDisconnect exit", { timeout: 120000 }, async () => {
  const { ide, c } = await readyIde({ onDisconnect: "exit" });
  try {
    c.close();
    assert.equal(await exitCode(ide, END_MS), 1);
    const freed = await freeProfile(ide);
    assert.ok(freed.ok, `the profile was still held ${freed.ms} ms after the exit code: ${freed.error}`);
  } finally {
    await stopIde(ide);
  }
});

for (const [what, line] of [
  ["text that is not JSON", "ide.get please"],
  ["JSON that is not an object", '[{"id":1,"method":"ide.get"}]'],
  ["braces that balance around text that is not JSON", '{"id":}'],
]) {
  test(`a line of ${what} is answered badLine, ends the connection, and the IDE under onDisconnect exit`, { timeout: 120000 }, async () => {
    const { ide, c } = await readyIde({ onDisconnect: "exit" });
    try {
      const before = c.log.length;
      // one write: a write after the IDE has closed the pipe can lose what it wrote before
      c.sendLine(`${line}\n${JSON.stringify({ id: "after", method: "ide.get" })}`);
      assert.ok(await c.closes(END_MS), "the pipe did not close");
      assert.ok(
        !c.log.slice(before).some((m) => m.id === "after"),
        `a request after the line was answered: ${c.raw.slice(before).join(" | ")}`,
      );
      const bad = c.log.slice(before).filter((m) => m.error?.code === "badLine");
      assert.equal(bad.length, 1, `not one badLine answer: ${c.raw.slice(before).join(" | ")}`);
      assert.equal(bad[0].id, null);
      assert.equal(c.log.at(-1), bad[0], `a line came after badLine: ${c.raw.slice(before).join(" | ")}`);
      assert.equal(await exitCode(ide, END_MS), 1);
    } finally {
      await stopIde(ide);
    }
  });
}

test("an IDE no client connects to ends with exit code 1 after 20 s", { timeout: 90000 }, async () => {
  const ide = await startIde();
  try {
    const started = Date.now();
    assert.equal(await exitCode(ide, 50000), 1);
    assert.ok(Date.now() - started >= 15000, `it ended after ${Date.now() - started} ms`);
  } finally {
    await stopIde(ide);
  }
});

test("a second client is refused while one is connected", { timeout: 120000 }, async () => {
  const { ide, c } = await readyIde();
  let second = null;
  try {
    const attempt = openPipe(pipePath(ide.pipe)).then(
      (sock) => (second = sock),
      () => null,
    );
    const got = await Promise.race([attempt, sleep(2000).then(() => "waiting")]);
    if (got && got !== "waiting") {
      // connected after all: it must get nothing, hello included, and be closed
      let data = "";
      got.setEncoding("utf8");
      got.on("data", (d) => (data += d));
      await sleep(1000);
      assert.equal(data, "", "a second client was given lines");
    }
    // the first client is served still
    const r = await c.request("ide.get");
    assert.ok(r.result, JSON.stringify(r));
  } finally {
    second?.destroy();
    c.close();
    await stopIde(ide);
  }
});

test("a pipe name in use ends a second IDE with exit code 2", { timeout: 120000 }, async () => {
  const first = await startIde();
  let other = null;
  try {
    const c = await connect(first.pipe);
    await c.event("hello");
    other = await startIde({ pipe: first.pipe });
    assert.equal(await exitCode(other, END_MS), 2);
    c.close();
  } finally {
    await stopIde(other);
    await stopIde(first);
  }
});

// The real registry's twinBASIC_IDE key, as reg query prints it ("" when there is none), and every
// file of the user's twinBASIC folders with its size and time: what a run must leave as it was.
function userState() {
  const q = spawnSync("reg", ["query", "HKCU\\Software\\VB and VBA Program Settings\\twinBASIC_IDE", "/s"], { encoding: "utf8" });
  const files = {};
  const walk = (dir) => {
    let names;
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of names) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p);
      else {
        try {
          const st = statSync(p);
          files[p] = `${st.size} ${st.mtimeMs}`;
        } catch {
          files[p] = "unreadable";
        }
      }
    }
  };
  for (const base of [process.env.APPDATA, process.env.LOCALAPPDATA]) if (base) walk(path.join(base, "twinBASIC"));
  return { registry: q.status === 0 ? q.stdout : "", files };
}

// The programs that could write the user's state, sampled every 500 ms from start() to stop(): every
// process named twinBASIC* or tblaunch*, or as the IDE under test is, with its parent. stop()
// answers the ones outside the tree of the pid given it, as "name pid".
function watchOthers() {
  const image = path.win32.basename(ideSpec().exe).replaceAll("'", "''");
  const filter = `Name like 'twinBASIC%' or Name like 'tblaunch%' or Name = '${image}'`;
  const script =
    `while ($true) { Get-CimInstance Win32_Process -Filter "${filter}" | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.Name)" }; '--'; ` +
    "[Console]::Out.Flush(); Start-Sleep -Milliseconds 500 }";
  const ps = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
  const seen = new Map();
  let text = "";
  let samples = 0;
  const waiters = [];
  ps.stdout.setEncoding("utf8");
  ps.stdout.on("data", (d) => {
    text += d;
    let i;
    while ((i = text.indexOf("\n")) >= 0) {
      const line = text.slice(0, i).trim();
      text = text.slice(i + 1);
      if (line === "--") {
        samples++;
        for (const w of waiters.splice(0)) w();
        continue;
      }
      const m = /^(\d+) (\d+) (.+)$/.exec(line);
      if (m) seen.set(Number(m[1]), { parent: Number(m[2]), name: m[3] });
    }
  });
  // Resolves once a sample has been taken after the call.
  const sample = () => {
    const want = samples + 1;
    return new Promise((resolve) => {
      const check = () => (samples >= want ? resolve() : waiters.push(check));
      check();
    });
  };
  return {
    sample,
    stop(pid) {
      ps.kill();
      const ours = (p) => {
        for (let n = 0; n < 64 && p; n++) {
          if (p === pid) return true;
          p = seen.get(p)?.parent;
        }
        return false;
      };
      return [...seen].filter(([p]) => !ours(p)).map(([p, v]) => `${v.name} ${p}`);
    },
  };
}

// One run, from start to quit: what changed in the user's state, and the programs outside the
// IDE's tree that ran meanwhile.
async function aRun() {
  const watch = watchOthers();
  let pid = 0;
  try {
    await watch.sample();
    const before = userState();
    const run = await readyIde({});
    pid = run.ide.pid;
    try {
      const q = await run.c.request("quit", { code: 0 });
      assert.deepEqual(q.result, {}, JSON.stringify(q));
      assert.equal(await exitCode(run.ide, END_MS), 0);
      await freeProfile(run.ide);
    } finally {
      run.c.close();
      await stopIde(run.ide);
    }
    const after = userState();
    await watch.sample();
    const changed = Object.keys({ ...before.files, ...after.files }).filter((p) => before.files[p] !== after.files[p]);
    if (after.registry !== before.registry) changed.unshift("the real registry's twinBASIC_IDE key");
    return { changed, others: watch.stop(pid) };
  } catch (e) {
    watch.stop(pid);
    throw e;
  }
}

// The machine may be shared: a change while another twinBASIC program ran is not the IDE's for
// certain, so the case runs again, up to three runs, and skips when no run had the machine alone.
test("the real registry and the user's profile are the same after a run as before it", { timeout: 360000 }, async (t) => {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { changed, others } = await aRun();
    if (!changed.length) return;
    if (!others.length) assert.deepEqual(changed, [], "the user's state changed, and no other twinBASIC program ran");
    t.diagnostic(`run ${attempt}: ${changed.length} change(s) while others ran: ${others.join(", ")}`);
  }
  t.skip("every run changed the user's state while another twinBASIC program ran");
});
