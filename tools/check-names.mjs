// The library's names against the projects that compile its sources in (WIP.md, "What this repository is").
// A module's public names are global to the project, and a parameter or a local named like a global is error
// TB5134, so every name the library makes global starts with Ia:
//   - every module, class and enum, and every enum member;
//   - every public member of a module (Function, Sub, Property, Declare), unless the line above it is
//     [MustBeQualified], which keeps it out of the global namespace: callers write <module>.<member>;
//   - every public Const of a module: [MustBeQualified] does not apply to a Const, so one without the prefix is a
//     Property Get with the attribute instead.
//
//   node tools/check-names.mjs [<folder>]      (default: src/tbIDEAutomation/Sources)
//
// Prints each name that breaks the rule, with its file and line. Exit 0 none, 1 some, 2 a wrong command line.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] ?? path.join(here, "..", "src", "tbIDEAutomation", "Sources");
if (process.argv.length > 3) {
  console.error("usage: node tools/check-names.mjs [<folder>]");
  process.exit(2);
}

const ia = (n) => /^ia/i.test(n);
const bad = [];
let names = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith(".twin")).sort()) {
  const lines = readFileSync(path.join(dir, f), "utf8").split(/\r?\n/);
  let block = null; // "module", "class" or "enum"
  let outer = null;
  let enumQualified = false;
  const flag = (i, what, n) => bad.push(`${f}:${i + 1}: ${what} ${n}`);
  lines.forEach((raw, i) => {
    const line = raw.replace(/'.*$/, "").trimEnd();
    const above = (lines[i - 1] ?? "").trim();
    let m;
    if ((m = /^(?:Private\s+|Public\s+)?(Module|Class)\s+(\w+)/.exec(line))) {
      block = m[1].toLowerCase();
      names++;
      if (!ia(m[2])) flag(i, m[1], m[2]);
      return;
    }
    if (/^End (Module|Class)\b/.test(line)) {
      block = null;
      return;
    }
    if ((m = /^\s*(Public\s+|Private\s+)?Enum\s+(\w+)/.exec(line))) {
      outer = block;
      block = "enum";
      enumQualified = above === "[MustBeQualified]";
      if (m[1]?.trim() !== "Private") {
        names++;
        if (!ia(m[2])) flag(i, "Enum", m[2]);
      }
      return;
    }
    if (block === "enum") {
      if (/^\s*End Enum\b/.test(line)) {
        block = outer;
        return;
      }
      if ((m = /^\s*(\w+)\s*(=|$)/.exec(line)) && !enumQualified) {
        names++;
        if (!ia(m[1])) flag(i, "enum member", m[1]);
      }
      return;
    }
    if (block !== "module") return;
    if ((m = /^\s*Public\s+Const\s+(\w+)/.exec(line))) {
      names++;
      if (!ia(m[1])) flag(i, "Const (make it a [MustBeQualified] Property Get)", m[1]);
      return;
    }
    if ((m = /^\s*Public\s+(?:Declare\s+(?:PtrSafe\s+)?)?(Function|Sub|Property\s+Get|Property\s+Let|Property\s+Set)\s+(\w+)/.exec(line))) {
      names++;
      if (!ia(m[2]) && above !== "[MustBeQualified]") flag(i, `${m[1].replace(/\s+/, " ")} without [MustBeQualified]`, m[2]);
    }
  });
}
for (const b of bad) console.log(b);
console.log(bad.length ? `check-names: ${bad.length} of ${names} name(s) break the rule` : `check-names: ${names} name(s), every one Ia or [MustBeQualified]`);
process.exit(bad.length ? 1 : 0);
