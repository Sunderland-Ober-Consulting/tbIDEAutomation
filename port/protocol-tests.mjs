// One [TestCase] Sub run over the automation protocol, answered as the documentation's runTest
// (scripts/lib/tb-tests.mjs) answers over CDP: debugger.evaluate in the `test` context (SPEC.md
// section 5.12).
//
//   * passed: {pass: true, detail: ""};
//   * failed: the error, on one line, with the line the case stopped on when the compiler gives it;
//   * did not run: the compiler's message. "main thread is busy" is one, now and then for a case that
//     nothing blocks. As over CDP, it is reported and not sent again;
//   * still running at the limit: `timedOut`, so that the caller sends no other case, which would be
//     refused as busy;
//   * the compiler went down: `timedOut` too, since CDP gives no answer then. Here it is known at once.
//
// Anything else is an error of the harness, and throws.

import { setTimeout as sleep } from "node:timers/promises";

/** The name the IDE has to list in hello. */
export const TEST_NEEDS = ["debugger.evaluate"];

// How long past the case's limit the IDE has for its own answer, `timeout`.
const ANSWER_MS = 5000;
// How long an answer may come after the compiler's crash was told.
const CRASH_SETTLE_MS = 1500;

const oneLine = (s) =>
  String(s)
    .replace(/\s*\r?\n\s*/g, " ")
    .trim();

/**
 * @param {{c: object, caps: Set<string>, crashed: Promise<object | null>}} ide  openIde's answer, its project compiled clean
 * @param {{fixture: string, name: string}} test
 * @param {number} timeoutMs
 * @returns {Promise<{pass: boolean, detail: string, timedOut?: true}>}
 */
export async function runTest({ c, caps, crashed }, { fixture, name }, timeoutMs) {
  const missing = TEST_NEEDS.filter((n) => !caps.has(n));
  if (missing.length) throw new Error(`the IDE does not serve ${missing.join(", ")}`);
  const down = { pass: false, detail: "no answer: the compiler went down", timedOut: true };
  const answer = c.request(
    "debugger.evaluate",
    { expression: `${fixture}.${name}`, context: "test", timeout: timeoutMs },
    { timeout: timeoutMs + ANSWER_MS },
  );
  // When the crash wins the race below, nobody waits for this any more.
  answer.catch(() => {});
  const r = await Promise.race([
    answer,
    crashed.then(async (m) => {
      if (!m) return new Promise(() => {});
      await sleep(CRASH_SETTLE_MS);
      return null;
    }),
  ]);
  if (!r || r.error?.code === "compilerDown") return down;
  if (r.error?.code === "timeout")
    return { pass: false, detail: `no answer from the compiler after ${timeoutMs / 1000} s`, timedOut: true };
  if (!r.result) throw new Error(`debugger.evaluate of ${fixture}.${name}: ${JSON.stringify(r.error)}`);
  const { ok, error, message } = r.result;
  if (ok) return { pass: true, detail: "" };
  if (!error) return { pass: false, detail: oneLine(message || "the compiler refused to run it") };
  const at = error.lineNumber > 0 ? ` (line ${error.lineNumber})` : "";
  return { pass: false, detail: `${oneLine(error.description)}${at}` };
}
