// What a test asks of the next IDE its lane starts, beyond what the documentation's Lane passes on:
//
//   configure    members of configure, over the port's own (recents, firstRun, projectOpens)
//   byRequest    start with no project, and open the lane's with project.open. A box that the project's load
//                waits for can be answered then: with the project on the command line `ready` waits for the
//                load, and dialog.answer for `ready` (SPEC.md sections 3.4 and 5.5)
//
// port/protocol-lane.mjs's launchIde takes it, once.

let next = {};
export const nextIde = (o) => void (next = { ...next, ...o });
export function takeNext() {
  const taken = next;
  next = {};
  return taken;
}
