// scripts/lib/tb-session.mjs's IdeSession over the protocol: what port/over-protocol.mjs gives
// check_examples in its place. `ide`, the twinBASIC.exe the tool found, is not started.

import { IdeSession as OverProtocol } from "./protocol-session.mjs";

const ide = { exe: process.env.PORT_EXE, ...(process.env.PORT_ARGS ? { args: JSON.parse(process.env.PORT_ARGS) } : {}) };

export class IdeSession extends OverProtocol {
  constructor(o) {
    super({ ...o, ide });
  }
}
