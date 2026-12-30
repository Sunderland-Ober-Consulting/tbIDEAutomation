// The lines of a lane test that hold JavaScript for the page, and what stands for each over the protocol:
// port/over-protocol.mjs makes these edits as it loads the test, and fails when one does not fit
// exactly once. They are what the test's own file needs once it is ported; a test not named here
// runs as it is.

export const EDITS = {
  "test/ide/restart-file-order.test.mjs": [
    [`await c.evaluate("buildConfigSelector.value")`, `(await c.request("project.get", {})).result.target`],
    ["await c.evaluate(`executeIdeCommand(\"tbProject_SaveAllChanges\")`)", `assert.deepEqual((await c.request("project.saveAll", {}, { timeout: 30000 })).result, {})`],
  ],
};
