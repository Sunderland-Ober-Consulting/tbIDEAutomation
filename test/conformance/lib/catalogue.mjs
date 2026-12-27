// The protocol's names, for the cases that check what an IDE lists: its methods and events, read
// from the library's catalogue (src/tbIDEAutomation/Sources/IaCatalogue.twin, which is kept in step
// with SPEC.md's tables), and the feature tokens, read from SPEC.md section 10.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function words(source, variable) {
  const out = [];
  const re = new RegExp(`^\\s*${variable} = ${variable} & "([^"]*)"`, "gm");
  for (const m of source.matchAll(re)) out.push(...m[1].split(" ").filter(Boolean));
  return out;
}

const twin = readFileSync(path.join(root, "src", "tbIDEAutomation", "Sources", "IaCatalogue.twin"), "utf8");
export const methods = new Set(words(twin, "r"));
export const actions = new Set(words(twin, "a"));
export const events = new Set(words(twin, "e"));

const spec = readFileSync(path.join(root, "spec", "SPEC.md"), "utf8");
const s10 = spec.slice(spec.indexOf("## 10. Capabilities and versioning"), spec.indexOf("## 11. Conformance"));
const list = s10.slice(s10.indexOf("feature tokens:"), s10.indexOf("- A request"));
export const features = new Set([...list.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((n) => !n.includes("<")));

if (methods.size < 100 || events.size < 40 || features.size < 10) {
  throw new Error(`the catalogue was not read: ${methods.size} methods, ${events.size} events, ${features.size} features`);
}

// The domains of the events, for "<domain>.*" in subscribe.
export const domains = new Set([...events].filter((n) => n.includes(".")).map((n) => n.slice(0, n.indexOf("."))));
