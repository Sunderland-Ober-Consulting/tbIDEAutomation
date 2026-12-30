// The documentation's module of this name, with what reaches the IDE taken over by the protocol
// (port/protocol-lane.mjs, port/protocol-operate.mjs). "docs:" is scripts/lib of the documentation
// (port/over-protocol.mjs); waitFor, which only calls its check, stays the documentation's.
export * from "docs:tb-operate.mjs";
export { openedUrls, restartCompiler } from "../protocol-lane.mjs";
export {
  afterReveal, answerMessageBox, click, clickAt, editorState, editorText, elementRect, listViewItems, messageBoxes, notifications,
  openFile, pressKey, select, setCursor, toolWindow, toolWindows, typeText, waitForEditAnswer,
} from "../protocol-operate.mjs";
