// The documentation's module of this name, with what reaches the IDE taken over by the protocol
// (port/protocol-lane.mjs). "docs:" is scripts/lib of the documentation (port/over-protocol.mjs).
export * from "docs:tb-ide.mjs";
export {
  attachIde, awaitCrashName, buildProject, compileOutcome, compilerPid, launchIde, readCrash, setBuildTarget, shutdownIde, shutdownIdeAsync, waitForCompile,
} from "../protocol-lane.mjs";
