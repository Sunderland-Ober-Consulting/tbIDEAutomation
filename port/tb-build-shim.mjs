// scripts/lib/tb-build.mjs's compileProject, over the protocol: what port/over-protocol.mjs gives the
// documentation's tools in its place. An option that has no counterpart yet is refused with code 2,
// never ignored: an IDE kept or shown. A session is port/protocol-session.mjs's. The DevTools port has no meaning
// here, and followRun needs none, since build.ended itself waits for the procedure's compile.

import { compileProject as overProtocol } from "./protocol-build.mjs";

const ide = { exe: process.env.PORT_EXE, ...(process.env.PORT_ARGS ? { args: JSON.parse(process.env.PORT_ARGS) } : {}) };

export async function compileProject({ project, slot, arch, timeout, build, llvm, buildTimeout, run, session, ...rest }) {
  const refused = ["keep", "show"].filter((n) => rest[n]);
  if (refused.length) {
    return {
      code: 2,
      message: `not ported to the protocol: ${refused.join(", ")}`,
      rows: [],
      counts: [0, 0, 0, 0],
      dialogs: [],
      openedIn: null,
      arch,
      idePid: null,
      kept: false,
      crashFiles: [],
      built: null,
      buildLog: [],
    };
  }
  return overProtocol({ project, ide, slot, arch, timeout, build, llvm, buildTimeout, run, session });
}
