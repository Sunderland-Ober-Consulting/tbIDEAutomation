// What a test asks of the next IDE its lane starts, beyond what the documentation's Lane passes on: members of
// configure, over the port's own (recents, firstRun, projectOpens). port/protocol-lane.mjs's launchIde takes
// it, once.

let next = {};
export const nextIde = (o) => void (next = { ...next, ...o });
export function takeNext() {
  const taken = next;
  next = {};
  return taken;
}
