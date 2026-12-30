// Run one of the documentation's tools with its IDE reached over the protocol, the tool unchanged:
//
//     node --import ./port/over-protocol.mjs <docs>/scripts/tbbuild.mjs <project.twinproj> --build
//
// The tools that reach the IDE through scripts/lib/tb-build.mjs's compileProject alone (tbbuild,
// probe_build_twice) are ported by a compileProject that answers alike. This puts
// port/protocol-build.mjs's in its place: a module hook gives each import of tb-build.mjs the
// module port/tb-build-shim.mjs instead.
//
// tbrun takes the steps of a run one at a time, from tb-ide.mjs, tb-ide-console.mjs, tb-run.mjs and
// tb-tests.mjs: its own imports of those four, and no other module's, get port/tb-run-shim.mjs.
//
// check_examples takes its IDEs from tb-session.mjs's IdeSession: its import of it gets
// port/tb-session-shim.mjs.
//
// PORT_EXE names the IDE and PORT_ARGS its arguments'
// template as JSON (SPEC.md section 1's by default); the tool's own --ide still names the
// twinBASIC.exe it checks for and leases the LLVM cache with, and is not started. TB_DOCS names the
// documentation checkout.

import { registerHooks } from "node:module";

if (!process.env.PORT_EXE) throw new Error("PORT_EXE must name the IDE");
const build = new URL("./tb-build-shim.mjs", import.meta.url).href;
const run = new URL("./tb-run-shim.mjs", import.meta.url).href;
const session = new URL("./tb-session-shim.mjs", import.meta.url).href;
const RUN_MODULES = /\/scripts\/lib\/tb-(?:ide|ide-console|run|tests)\.mjs$/;

registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    if (found.url.endsWith("/scripts/lib/tb-build.mjs")) return { ...found, url: build };
    if (context.parentURL?.endsWith("/scripts/tbrun.mjs") && RUN_MODULES.test(found.url)) return { ...found, url: run };
    if (context.parentURL?.endsWith("/scripts/check_examples.mjs") && found.url.endsWith("/scripts/lib/tb-session.mjs")) return { ...found, url: session };
    return found;
  },
});
