// A client of the protocol for the conformance suite: the pipe of SPEC.md section 1, one JSON object
// per line (section 2). Every line read is kept in `log`, in order; `take` hands each one out once,
// to the first wait it fits, so that a test reads answers and events in any order it likes. `at`
// holds the time each line was read, and `sent` each line sent with its time, for the messages of
// the cases that are about time.

import net from "node:net";
import { isDeepStrictEqual } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";

// The promise's value, or `late` once `ms` have passed. The timer ends with the wait: one left running
// keeps the test file's process, and so the run, from ending until it fires.
export async function within(promise, ms, late = null) {
  const timer = new AbortController();
  try {
    return await Promise.race([promise, sleep(ms, late, { signal: timer.signal }).catch(() => late)]);
  } finally {
    timer.abort();
  }
}

export const pipePath = (name) => `\\\\.\\pipe\\${name}`;

// Connects to the pipe, trying again while it does not exist yet, until `timeout`.
export async function connect(name, { timeout = 20000 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      return new Client(await openPipe(pipePath(name)));
    } catch (e) {
      if (e.code !== "ENOENT" || Date.now() >= deadline) throw e;
      await sleep(50);
    }
  }
}

export function openPipe(path) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(path);
    sock.once("connect", () => {
      sock.removeListener("error", reject);
      resolve(sock);
    });
    sock.once("error", reject);
  });
}

export class Client {
  constructor(sock) {
    this.sock = sock;
    this.log = [];
    this.raw = [];
    this.at = [];
    this.sent = [];
    this.taken = new Set();
    this.closed = false;
    this.waiters = new Set();
    this.serial = 0;
    let buf = "";
    sock.setEncoding("utf8");
    sock.on("data", (d) => {
      buf += d;
      for (let at = buf.indexOf("\n"); at >= 0; at = buf.indexOf("\n")) {
        const line = buf.slice(0, at);
        buf = buf.slice(at + 1);
        this.raw.push(line);
        this.at.push(Date.now());
        this.log.push(JSON.parse(line));
      }
      this.wake();
    });
    sock.on("error", () => {});
    this.ended = new Promise((resolve) =>
      sock.on("close", () => {
        this.closed = true;
        this.wake();
        resolve();
      }),
    );
  }

  wake() {
    for (const w of [...this.waiters]) w();
  }

  // The first message not taken yet that `fits`, taken; waits up to `timeout` for one to come.
  async take(fits, { timeout = 10000, what = "a line" } = {}) {
    const deadline = Date.now() + timeout;
    for (;;) {
      const i = this.log.findIndex((m, n) => !this.taken.has(n) && fits(m));
      if (i >= 0) {
        this.taken.add(i);
        return this.log[i];
      }
      if (this.closed) throw new Error(`the pipe closed before ${what} came; read: ${this.raw.join(" | ")}`);
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`${what} did not come within ${timeout} ms; read: ${this.raw.join(" | ")}`);
      await new Promise((resolve) => {
        const w = () => {
          this.waiters.delete(w);
          clearTimeout(t);
          resolve();
        };
        const t = setTimeout(w, left);
        this.waiters.add(w);
      });
    }
  }

  // The next line not taken yet.
  next(o) {
    return this.take(() => true, o);
  }

  event(name, o = {}) {
    return this.take((m) => m.event === name, { what: `the event ${name}`, ...o });
  }

  send(obj) {
    this.sendLine(JSON.stringify(obj));
  }

  sendLine(text) {
    this.sent.push({ at: Date.now(), text });
    this.sock.write(text + "\n");
  }

  // What was sent and read since `since` (a time), in order, each with its time from `since`.
  traffic(since) {
    const out = [
      ...this.sent.filter((s) => s.at >= since).map((s) => ({ at: s.at, text: `> ${s.text}` })),
      ...this.raw.map((text, i) => ({ at: this.at[i], text: `< ${text}` })).filter((r) => r.at >= since),
    ];
    return out
      .sort((a, b) => a.at - b.at)
      .map((r) => `+${r.at - since} ms ${r.text}`)
      .join("\n");
  }

  // Sends a request and answers its answer, {id, result} or {id, error}. `id` defaults to a
  // number of the client's own.
  async request(method, params, { id = ++this.serial, timeout = 10000 } = {}) {
    const req = { id, method };
    if (params !== undefined) req.params = params;
    this.send(req);
    return this.take((m) => "id" in m && isDeepStrictEqual(m.id, id) && !("method" in m), {
      timeout,
      what: `the answer to ${method}`,
    });
  }

  // Whether the pipe closes within `timeout`.
  async closes(timeout = 10000) {
    if (this.closed) return true;
    return within(this.ended.then(() => true), timeout, false);
  }

  close() {
    this.sock.destroy();
  }
}
