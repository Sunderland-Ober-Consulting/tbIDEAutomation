// The private clipboard (SPEC.md sections 3.2 and 5.1): the default under configure, empty until
// the first clipboard.set, text only, and the text as written. An IDE that does not list
// clipboard.private skips the cases. One IDE serves every case.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readyIde, stopIde, lacks } from "./lib/ide.mjs";

let run = null;
let missing = [];

before(async () => {
  run = await readyIde();
  missing = lacks(run.hello, "clipboard.private", "clipboard.get", "clipboard.set");
});

after(async () => {
  run?.c.close();
  await stopIde(run?.ide);
});

function skipUnlessServed(t) {
  if (missing.length) {
    t.skip(`the IDE does not serve ${missing.join(", ")}`);
    return true;
  }
  return false;
}

// The first case reads the store before anything is set, so the cases run in order.
test("the private clipboard is empty until the first clipboard.set", async (t) => {
  if (skipUnlessServed(t)) return;
  const r = await run.c.request("clipboard.get");
  assert.deepEqual(r.result, { text: null, formats: [] }, JSON.stringify(r));
});

test("clipboard.set stores the text as written, and clipboard.get gives it back", async (t) => {
  if (skipUnlessServed(t)) return;
  for (const text of ["plain", "two\r\nlines\n", "e\u0301 \u00e9 \u2713 \u{1F600} \u4e2d", "", "tab\there \"quoted\" \\"]) {
    const s = await run.c.request("clipboard.set", { text });
    assert.deepEqual(s.result, {}, JSON.stringify(s));
    const g = await run.c.request("clipboard.get");
    assert.deepEqual(g.result, { text, formats: ["text"] }, `${JSON.stringify(text)}: ${JSON.stringify(g)}`);
  }
});

test("clipboard.set without a string text is invalidParams", async (t) => {
  if (skipUnlessServed(t)) return;
  for (const params of [{}, { text: 5 }, { text: null }, { text: ["a"] }]) {
    const r = await run.c.request("clipboard.set", params);
    assert.equal(r.error?.code, "invalidParams", `${JSON.stringify(params)}: ${JSON.stringify(r)}`);
    assert.equal(r.error.data?.member, "text");
  }
});
