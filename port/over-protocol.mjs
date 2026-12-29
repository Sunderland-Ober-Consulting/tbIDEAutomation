// Run one of the documentation's tools with its IDE reached over the protocol, the tool unchanged:
//
//     node --import ./port/over-protocol.mjs <docs>/scripts/tbbuild.mjs <project.twinproj> --build
//
// The tools that reach the IDE through scripts/lib/tb-build.mjs's compileProject alone (tbbuild,
// probe_build_twice) are ported by a compileProject that answers alike. This puts
// port/protocol-build.mjs's in its place: a module hook gives each import of tb-build.mjs the
// module port/tb-build-shim.mjs instead. PORT_EXE names the IDE and PORT_ARGS its arguments'
// template as JSON (SPEC.md section 1's by default); the tool's own --ide still names the
// twinBASIC.exe it checks for and leases the LLVM cache with, and is not started. TB_DOCS names the
// documentation checkout.

import { registerHooks } from "node:module";

if (!process.env.PORT_EXE) throw new Error("PORT_EXE must name the IDE");
const shim = new URL("./tb-build-shim.mjs", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    return found.url.endsWith("/scripts/lib/tb-build.mjs") ? { ...found, url: shim } : found;
  },
});
