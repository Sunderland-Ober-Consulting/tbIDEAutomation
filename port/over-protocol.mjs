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
// The lane tests, test/ide and test/addin, drive the IDE through scripts/lib's tb-lane.mjs, tb-addin.mjs and
// the helpers of four modules: those two and the tests get port/lane/'s in place of the four. A test's
// own lines of JavaScript for the page are replaced as port/lane/edits.mjs says; what stands for them can
// import a module of port/lane/ as "port:<name>".
//
// PORT_EXE names the IDE and PORT_ARGS its arguments'
// template as JSON (SPEC.md section 1's by default); the tool's own --ide still names the
// twinBASIC.exe it checks for and leases the LLVM cache with, and is not started. TB_DOCS names the
// documentation checkout.

import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isLaneFile, ported } from "./lane/edits.mjs";

if (!process.env.PORT_EXE) throw new Error("PORT_EXE must name the IDE");
const build = new URL("./tb-build-shim.mjs", import.meta.url).href;
const run = new URL("./tb-run-shim.mjs", import.meta.url).href;
const session = new URL("./tb-session-shim.mjs", import.meta.url).href;
const RUN_MODULES = /\/scripts\/lib\/tb-(?:ide|ide-console|run|tests)\.mjs$/;

const LANE_MODULES = /\/scripts\/lib\/(tb-(?:ide|ide-console|ide-addins|operate)\.mjs)$/;
const LANE_USERS = /\/scripts\/lib\/tb-(?:lane|addin)\.mjs$|\/test\/(?:ide|addin)\/[^/]+\.mjs$/;
const docsUrl = (rel) => pathToFileURL(path.join(process.env.TB_DOCS, rel)).href;

registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    const root = docsUrl("test/").replace(/test\/$/, "");
    const name = url.startsWith(root) ? url.slice(root.length) : "";
    return isLaneFile(name) ? { ...loaded, source: ported(name, String(loaded.source)) } : loaded;
  },
  resolve(specifier, context, next) {
    if (specifier.startsWith("docs:")) return next(docsUrl(`scripts/lib/${specifier.slice(5)}`), context);
    if (specifier.startsWith("port:")) return next(new URL(`./lane/${specifier.slice(5)}`, import.meta.url).href, context);
    const found = next(specifier, context);
    if (found.url.endsWith("/scripts/lib/tb-build.mjs")) return { ...found, url: build };
    const lane = LANE_USERS.test(context.parentURL ?? "") && LANE_MODULES.exec(found.url);
    if (lane) return { ...found, url: new URL(`./lane/${lane[1]}`, import.meta.url).href };
    if (context.parentURL?.endsWith("/scripts/tbrun.mjs") && RUN_MODULES.test(found.url)) return { ...found, url: run };
    if (context.parentURL?.endsWith("/scripts/check_examples.mjs") && found.url.endsWith("/scripts/lib/tb-session.mjs")) return { ...found, url: session };
    return found;
  },
});
