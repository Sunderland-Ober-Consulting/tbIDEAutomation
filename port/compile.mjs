// Compile one project over the protocol and print port/protocol-build.mjs's result as JSON.
//
//     node port/compile.mjs <project> <exe> [<args as JSON>] [--arch win32|win64] [--timeout <s>]
//
// <args> is the IDE's arguments' template, holding {pipe}, {profile} and {project} (SPEC.md
// section 1's by default, the project first). TB_DOCS names the documentation checkout. The exit
// code is the result's code.

import { compileProject } from "./protocol-build.mjs";

const words = process.argv.slice(2);
const option = (name) => {
  const i = words.indexOf(name);
  if (i < 0) return null;
  const [, v] = words.splice(i, 2);
  return v;
};
const arch = option("--arch") ?? "win32";
const timeout = option("--timeout");
const [project, exe, args] = words;
if (!project || !exe) {
  console.error("usage: node port/compile.mjs <project> <exe> [<args as JSON>] [--arch win32|win64] [--timeout <s>]");
  process.exit(2);
}
const r = await compileProject({
  project,
  ide: { exe, ...(args ? { args: JSON.parse(args) } : {}) },
  arch,
  ...(timeout ? { timeout: Number(timeout) * 1000 } : {}),
});
console.log(JSON.stringify({ ...r, exit: r.exit }, null, 2));
process.exit(r.code);
