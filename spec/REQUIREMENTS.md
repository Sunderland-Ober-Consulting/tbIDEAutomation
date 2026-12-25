# IDE automation: what our tooling does to the IDE today

Every way the twinBASIC documentation repository's tooling operates or reads the IDE, so that the
API in `SPEC.md` can be checked against it for completeness ([WIP.md](../WIP.md)). The API is
complete when every **[G]** and **[A]** item has a call, or a stated reason why it needs none.

**Scope (owner, 2026-12-25): the API automates the whole IDE, arbitrary add-ins included, to the
extent that the IDE interacts with them.** So the Webpage pane and everything an add-in shows
through the IDE (tool windows, their iframes, buttons, shortcuts, widgets, hover providers,
designers) are real needs; a window an add-in opens on its own, such as the help add-in's
detached window, is not the IDE's and is outside the API.

Taken at the documentation repository's commit `3f3fde90` (BETA 1064). The line numbers are that
commit's; follow the function names when they have moved.

Tags on each item:
- **[G]** A genuine need. Any IDE automation must meet it.
- **[A]** A genuine need, but today's mechanism is WebView-specific. The new IDE needs an equivalent built another way.
- **[W]** Exists only because of WebView2, CDP or JS limits. It needs no counterpart.

Paths are relative to the documentation repository's root.

## 0. Prior art you should read first

**tblaunch already has an IDE control channel written in tB.** tblaunch is the launcher program of [tbLauncher](https://github.com/Sunderland-Ober-Consulting/tbLauncher). It hosts the install's IDE page in its own WebView2 window and exposes a named pipe (`--control <name>`), so a tool can operate the IDE without a DevTools port. It is specified in tbLauncher's [`src/launcher/CONTRACT.md`](https://github.com/Sunderland-Ober-Consulting/tbLauncher/blob/main/src/launcher/CONTRACT.md) §2.8 (contract v57).

What it already defines:
- **Wire format:** one JSON object per line. A request is `{id, op}`; the answer is `{id, result}` or `{id, error, code}`. Events are `{event}`. The pipe sends a `hello` event first, carrying `contractVersion`.
- **Ops:** `load`, `cdp`, `subscribe`, `unsubscribe`, `window`, `answerDialog` (queued native dialog answers), `log`, `quit`.
- **Events:**
  - `compiler`, `compilerEnded`, `done`, `settled` (compile round, problem count, files)
  - `console` (each line), `build` (verdict: built, failed, refused or notStarted)
  - `safeMode`, `dialog` (native dialog asked for, and the answer given), `link` (a URL the page asked to open, not opened), `exiting`
- **Rules:** a client that leaves ends the run; no box is ever shown that nobody can answer.
- **Script helpers:** its `tb.ide` helpers (`command`, `theme`, `menu`, `dialogs`, `waitDialog`, `closeDialog`, `resetUi`, `settled`, `problems`, `target`/`setTarget`, `openProject`, `closeProject`, `editorTabs`, `closeTabs`, `openFile`, `revealed`) are close to the semantic layer the new API needs.

The docs repo reaches it through `scripts/lib/tb-ide-control.mjs` (with `tblaunch-install.mjs`, `MIN_CONTRACT = 50`).

That channel's semantic events are the part to keep. Its `cdp` op is the part to replace.

## 1. Transport and connection semantics

- **[A] A timeout on every call.** Default 30 s, overridable per call. A closed connection fails every pending call at once.
  - Where: `scripts/lib/tb-cdp.mjs`, `connect` :48, `send` :92-128.
  - Why: a page blocked by a dialog or a synchronous host call never answers.
  - New IDE: the API must keep answering, or fail fast, while the UI thread is blocked by a modal or a long call.
- **[A] Event subscription by name, with explicit subscribe and unsubscribe.**
  - Where: `tb-cdp.mjs` `listen` :176.
  - The pipe launcher delivers only subscribed events. `test/listen.test.mjs` refuses listeners that bypass `listen`.
- **[W] Raw CDP rather than puppeteer.**
  - Where: `tb-cdp.mjs` header :1-10.
  - Why: puppeteer's `connect` talks to the renderer and hangs while an `alert()` is pending.
- **[W] Port discovery and attachment to a page target.**
  - Where: `tb-ide.mjs` `devToolsPort` :437 (reads `EBWebView\DevToolsActivePort`), `waitForPort` :460, `portTaken`; `tb-cdp.mjs` `attach` :29 (`/json/list`).
  - Why: a fixed port collided with other programs.
  - New IDE: a per-instance pipe or port must be unique, discoverable by the launcher and never shared between instances.

## 2. Lifecycle

**Launch** — `tb-ide.mjs` `launchIde` :266 / `startIde` :316:
- **[G] The project is given as the single positional argument**, spawned with an argv array.
  - Why: `parseCommandLine` splits on spaces, so a trailing space becomes a second argument and gives "Bad command line syntax".
  - With no project the IDE starts at the splash, then the New / Open Project dialog (`Lane.openNoProject`, `tb-lane.mjs` :429).
- **[G] `IDE_FLAGS`** = `--no-update-recent-files --no-save-ide-settings` (`tb-ide.mjs` :71).
  - Never `--reset-ide-settings`.
  - An unknown `--` flag is ignored. A second positional argument raises a modal box nobody can answer.
- **[G] Environment:**
  - Its own TEMP/TMP: `%TEMP%\tbbuild-tmp-<slot>`.
  - `TB_ADDIN_TEST=1` (`ADDIN_TEST_ENV` :47). It reaches the compiler and add-ins (P10).
  - Optional `APPDATA` override per lane (`tb-lane.mjs` `open` :346).
  - Caller-supplied variables; a variable set to undefined is removed.
- **[W] WebView2 environment variables:**
  - `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`: `--remote-debugging-port=0 --remote-allow-origins=*`, plus `browserArgs`.
  - `WEBVIEW2_USER_DATA_FOLDER`: `%TEMP%\tbbuild-wv2-<slot>`.
- **[A] Rendering flags for deterministic pictures** (`shoot_docs.mjs` :151-170):
  - `--force-device-scale-factor=1`: layout at 100 % regardless of display scaling.
  - `--disable-lcd-text`: grey-level antialiasing, never ClearType.
  - `--disable-gpu`: software rendering. Captures take 18 ms instead of 1-2 s compositor waits, and are independent of the graphics driver.
  - New IDE: Skia needs the same — a fixed DPI or scale, no subpixel text, and a CPU raster backend.
- **[G] Private Windows desktop.**
  - Where: `scripts/lib/tb_windows.py` (CreateDesktop, CreateProcess with lpDesktop); `launchOnDesktop` :529.
  - Why: the IDE calls `HostForceFocus()` from `window.onload`, and `start /min` does not help.
  - New IDE: must run fully on a non-visible desktop, must never require the foreground, and must not steal focus (a "no focus steal" mode).
- **[G] Kill-on-close job object.** Everything the IDE starts, including restarted compilers, is in the job (WIP.Harness.md, "The IDE runs inside a job"). `--keep` runs without a job.
- **[G] Slot, desktop and number come from tbbroker** (`leaseSlot` :152). `--show` runs on the user's desktop (`wantShow` :81, `TBBUILD_SHOW`).
- **[A] Process start serialisation** (`holdStarts` :592).
  - Why: a pipe-launched IDE gives its client 20 s to connect.
- **[G] Version gate:** `unsupportedIde(exe)` refuses an install older than the flags (`tb-install.mjs`).

**Shutdown:**
- **[G] `taskkill /T /F` by pid, then kill the launcher, which closes the job.**
  - Where: `shutdownIde` :854, `shutdownIdeAsync` :884.
  - Waits up to 5 s for the process to exit, then removes the temp and profile folders.
  - Why forced: an IDE showing a modal ignores a normal close.
- **[G] An IDE and its children must be killable without leaving orphaned compilers.**
- **[G] Pipe mode: closing the connection ends the IDE** (`tb-ide-control.mjs` header).

**Health and crash detection:**
- **[G] Compiler crash.**
  - Where: `CRASH_JS` :1068, `readCrash` :1176, `awaitCrashName` :1197.
  - The console's "NATIVE EXCEPTION" entries count crashes; "ParsingFileStart, <file>" names the file being parsed.
  - Why the console: the status bar misses a 1.3 s crash-restart cycle at 1 Hz sampling, and ends byte-identical to a clean build.
  - The first crash carries no file name. The name arrives only after TRACE-MODE auto-activates, so the code polls for 5 s.
- **[G] Safe Mode detection:** `buildConfigSelector.value === "nocompile"` (in `BUILD_STATE_JS` :1080). tblaunch has a `safeMode` event.
- **[G] Compiler process id** (`compilerPid` :1698, global `g_CurrentCompilerProcessId`). `awaitNewCompiler` :1716 detects restarts by pid change.
- **[G] "Page blocked at attach"** (`c.pageBlocked`, `attachIde` :964): a modal opened before automation connected cannot be answered.
- **[G] Native host boxes** ("IDE startup failure", missing DLL, damaged project): see §17.
- **[G] Process liveness:** `IDE_DRIVER.alive` in `tb-session.mjs` :81.
- **[G] Wait-failure diagnostics** (`tb-wait-record.mjs` `recordFailedWait`): after a timeout, follow the IDE for 10 s to tell a slow IDE from a stuck one.
- **[A] UI thread state for failures** (`windowThreadState` :820, through `GetGUIThreadInfo`, IsHungAppWindow and SendMessageTimeout). New IDE: an "is the UI thread responsive / in a menu loop" query.

**Timing:** `tb-timings.mjs` (`TB_TIMINGS`), phases launch, compile, target, build and run. Limits come from `test/harness.json` (projectOpen, compile, build, compilerRun, compilerRunQuiet).

## 3. Settings isolation and in-page patches

- **[A] Default settings, whatever the user saved.**
  - Where: `tb-defaults.mjs` `pageHook` :86, `installDefaultsHook` :247, `checkDefaults` :369.
  - What it does:
    - `GetIDESetting` answers `BLANKED_KEYS` (:36): `GENERAL`/`GENERAL2` = "{}"; `LAYOUT*`, custom panel layouts, keyboard groups, `WEBPANEL_SETTINGS`, `FORMS_*`, `targetArchitectureMemory`, `OBJECT_BROWSER`, `NEWFRONTPAGE` = ""; `ALLOWERRORREPORTINGV3` = "DISAGREED_TOOLS"; `BF_2026_1` = "1".
    - Drops `SaveIDESetting` for those keys.
    - Recent lists come from `window.__tbRecents` / `__tbVb6Recents`; writes through `ReadFileDataBase64("AddRecentsList:"/"RemoveRecentsList:")` are dropped.
    - `fetch` to `twinbasic.com/notify` (error reports) is swallowed and counted.
  - Mechanism: browser-target `Target.setAutoAttach` with `waitForDebuggerOnStart`, then `Page.addScriptToEvaluateOnNewDocument`, then `Runtime.runIfWaitingForDebugger`. A marker check, then one `Page.reload`.
  - Rules that must survive: `GENERAL`="" means first run, which opens Options; licence keys are never touched.
  - New IDE: a first-class settings provider — an in-memory store seeded with defaults, a named alternate store, or none, never touching the user's registry. tblaunch's `--settings`, `--no-save` and `--default-settings` already define this.
- **[A] `IDE_FIXES`** (`tb-defaults.mjs` :75): runtime fixes for IDE defects (console cleared a second time at first open; a `copyEvent` TypeError).
  - A fix acts only where the defect exists. `unfixed` lets one lane assert the defect.
  - New IDE: no page patching. The requirement is reproducible behaviour; defects get fixed in the IDE.
- **[A] Host-call interception in tests** (`test/ide/starting-kit.mjs` `pageGuard` :138, `projects-kit.mjs` `GUARD_JS` :33, `building-kit.mjs` `GUARD_JS` :51):
  - Native file and folder pickers (`ChooseFolder`, `OpenFiles`, `OpenIconCursor`, `OpenImage`, `OpenPackage`, `OpenProject`, `OpenProjectVBP`, `OpenTypeLibrary`, `SaveProjectAs`) answered from a script-set queue, and each call recorded.
  - `Shell` recorded and not run, except `taskkill /PID n /F`. `root.Shell` is re-stubbed every 20 ms because `root` is remade at each compiler connection.
  - `ChangeWindowSetting`, `AddRecentsList`, `RemoveRecentsList` blocked; `Exit`/`CloseWindow` recorded.
  - `SetWindowTitle` recorded (window title history).
  - Page errors (`error`, `unhandledrejection`) collected.
  - `msgBox` calls recorded, so notification text is captured.
  - `closeProjectNow`, `closeProjectSafely`, `showNewProjectOptions`, `frontPageOpenProject` wrapped to record calls (and optionally block the open).
  - New IDE needs:
    - **[G]** a native dialog answer queue plus a dialog event — tblaunch's `answerDialog` and `dialog`;
    - **[G]** a shell and URL-open interception mode with events — tblaunch's `link`;
    - **[G]** a host-call and page-error log;
    - **[G]** an event for each message box or notification shown, with its text;
    - **[G]** a window title query.
- **[A] Clipboard isolation** (`projects-kit.mjs` :65-82): `navigator.clipboard` replaced by an in-page store; `debugSocket` `copyClipboardIDE`/`readClipboardIDE` intercepted. New IDE: a private clipboard mode, or clipboard read/write through the API.
- **[A] Network blocks:**
  - Package server: `Network.setBlockedURLs(*everythingaccess*)` plus XHR/fetch patches (`building-kit.mjs` `guard` :104).
  - TWINSERV list: `getPackages` dropped (`projects-kit.mjs` :64).
  - New IDE: a "no network / record attempted requests" switch.
- **[A] First-run guard** (`shot-first-run.mjs` `pageGuard` :42): answers `GENERAL`, `LICENCEAGREEMENTV3` and `ALLOWERRORREPORTINGV3` as "" so first-run dialogs appear, and blocks and records every write. A second proxy records anything that got through.
  - Why: `--no-save-ide-settings` is read after the first-run questions.
  - New IDE: a "simulate first run" mode with no writes.
- **[A] `PAGE_DEFAULTS_JS`** (`shot-open.mjs` :26):
  - resets `liveIDEOptions` from `ideOptionsSchema` defaults;
  - clears `liveIDEOptions2`, `customPanelLayouts`, `activePanelLayoutName`, keyboard groups;
  - replaces `HostGetRecentsList`;
  - `cefWindowChangeNotification("WINDOW-MAXIMIZED")` so the title bar draws as maximised;
  - `changedIdeOptions()`;
  - reports what differed.
  - New IDE: **[G]** reset to defaults plus "report non-default settings"; **[G]** set the window-state appearance.
- **[W] Page-only cosmetic patches** (`shoot_docs.mjs`; owner exceptions to "reproduce, never edit"):
  - `TOOLTIP_ONE_TIMER_JS` :1332 — a `setTooltip` timer leak;
  - `STATUS_BAR_CSS` :1317 — Ln/Col height flapping;
  - `TOOLTIP_FADE_CSS` :1324;
  - Hex Editor toolbar relayout; scrollbar thumb reset (`fixConsoleThumb` :7440);
  - `currentDPI` set for designers;
  - `notifyChangedItem` for Global Search rows.
  - These become IDE fixes or determinism options, not API.

## 4. Project

- **[G] Open at launch** (command line). Report "project open" by comparing the normalised `projectFilePath` with the resolved path (`waitForCompile` :1304).
- **[G] Open in a running IDE.**
  - File > Open: `openProject()` with `hostAppObject.OpenProject` swapped for one call to answer with the path (`tb-session.mjs` `switchJs` :63, `switchProject` :148). The test kits use `executeIdeCommand("tbProject_Open")` plus a queued answer.
  - `root.loadProject` is NOT a switch: it skips `closeProjectSafely`.
  - Drag-drop of a `.twinproj` opens it (tblaunch v49).
- **[G] Close:** `executeIdeCommand("tbProject_Close")`, else `closeProjectSafely()`. Wait for `projectFilePath` to clear and `isClosingProject` to go false (`closeOpenProject` :110, within 10 s). Answer "Discard Changes" if dirty.
- **[G] State query** (`STATE_JS` in `tb-session.mjs` :51; `starting-kit.mjs` `STATE_JS` :298, `READY_JS` :309):
  - path; closing; dirty (`projectIsDirty`); build target; trace mode (`g_TraceMode`);
  - window title (`rootMenuText`); `context.projectLoaded.value`; root folder entries;
  - services badge (`compilerStatusOuter`); unsaved transaction count (`g_SessionFilesystemTransactions`).
  - **[G] "Project ready and IDE idle"** = files listed, project loaded, licence set, UI not locked (`lockUICount`), services OPERATIONAL, held for 1 s.
- **[G] Reset carried-over state between projects** (`resetProjectState` :130):
  - Safe Mode recovery: close, set target to win32 with no project open (`cancelAllModalDialogs(); buildConfigSelector.value="win32"; onchange()`).
  - `g_TraceMode = false`.
- **[G] Read the IDE's in-memory project files** (VFS):
  - `fs.tree.resolvePath("twinbasic:/P/...")` + `fs.readFile` (`starting-kit.mjs` `READ_JS` :357, `projects-kit.mjs` :134);
  - Settings as JSON (`building-kit.mjs` `ideSettings` :268);
  - Sources and Resources listings (`starting-kit` :366, :373);
  - existence checks (`projects-kit` `exists`).
- **[G] File tree with UI state** (`projects-kit.mjs` `ROWS_JS` :90): per node path, name, folder, collapsed, selected, shown; the selection (`fs.tree.selectedItems`); a node's on-screen point (`NODE_AT_JS` :107).
- **[G] Save:** Ctrl+S, then wait for the file's mtime to change (`starting-kit` `saveAndWait`). "saving to disk [DONE]" appears in the console. `tbProject_SaveAllChanges`.
- **[G] Other project actions:**
  - New Project (`tbProject_New`, then New Project Options, name, Continue);
  - VBP import (`OpenProjectVBP`);
  - Export (`exportProjectTo()`, `test/ide/export.test.mjs`);
  - Import of files and packages: `HostReadFileDataBase64` stubbed for one call (`packages.test.mjs`);
  - Project Settings and References dialogs (`tbProject_ShowSettings`, `tbProject_ShowReferences`);
  - linked files.
- **[G] Build path control.** Pinned in the staged project's Settings (`tb-project.mjs` `stageProject`).
  - Why: the default `${SourcePath}` template opens a native Save dialog, which is invisible on a private desktop, and the build silently never happens (`tbrun.mjs` :86-101).
  - New IDE: never open an unanswerable dialog under automation, or raise a dialog event.
- **[G] `project.id` per run** (`laneProjectId`). Pictures need a fixed id (`DOCS_PROJECT_ID`).

## 5. Compiler

- **[G] Compile settled.** This is the most important wait (`waitForCompile` :1304, `BUILD_STATE_JS` :1080).
  - One atomic read of:
    - status text (`#compilerStatus` "tB Services: OPERATIONAL");
    - counts (`#errorCount`, `#warningCount`, `#hintCount`, `#infoCount`);
    - `projectFilePath`; Safe Mode flag;
    - `.twin` source list (`fs.tree.rootFolder.enumerateContent`, skipping References = special id 1 and Packages = 7);
    - crash record; every problem row.
  - Settle rule: OPERATIONAL and unchanged for 5 s, or the wire (below) saw the compile end and the page agrees on counts and row count for 300 ms.
  - Rules:
    - a compile that ended before the wait does not count (`since` mark);
    - believe a compile only after it has been the latest for 300 ms, since every keystroke starts one;
    - nothing from before a compiler restart counts.
  - Why atomic: counters and rows read separately raced.
  - New IDE: **[G]** a `compileSettled(round, counts, diagnostics)` event with a round or sequence number, plus `mark()` and `waitSince(mark)` semantics — tblaunch's `done`/`settled`.
- **[A] The "wire".** Compile start and end are inferred from the page's WebSocket traffic.
  - Where: `tb-wire.mjs` `watchCompiles` :6, via `Network.webSocketCreated/Closed/FrameReceived` on root/fs/language/debugger sockets.
  - It decodes the 0xFFEAEAEA framing, `compilationStarted` with its compileId, and `textDocument/publishDiagnostics` per URI with counts. compileId 0 and 1 count as one compile.
  - New IDE: replaced by IDE-side compile events.
- **[G] Diagnostics as structured rows:** severity (LSP 1-4), file URI, line, column, text.
  - Where: today by walking `problemsPanel.tree.view.data` with hidden groups temporarily un-hidden (`PROBLEMSPANEL_CUSTOMPROPERTY_*`).
  - Why: the IDE's copy helper filters to errors, and the panel hides hints and info.
  - Invariant: row count equals the status-bar total. Files with the same base name are ordered by full name (`orderSameNamedFiles` :1502).
  - Also used: `monaco.editor.getModelMarkers` (`debugging.test`, `language.test`) and editor tab tinting.
- **[G] Restart compiler.**
  - Toolbar `#restartIcon` real click (`restartCompiler`, `tb-operate.mjs` :184); then wait for a new pid and the compile.
  - The restart is `taskkill /F`, so add-ins' `Class_Terminate` does not run, add-ins reload, tool windows show "(currently unavailable)".
  - Kill the compiler from outside, as a crash does (`killCompiler`, `shoot_docs.mjs` :17611).
- **[G] Build target:**
  - read (`TARGET_JS` :1636: value, options, pid);
  - set win32/win64 (`setBuildTarget` :1675: `buildConfigSelector.value=...; onchange()`, the same as `tbBuild_SwitchToWin32/64`), then wait for a new pid and the compile;
  - set nocompile, i.e. Safe Mode (`troubleshooting-kit` `safeMode`).
  - Always set it explicitly: `targetArchitectureMemory` may hold the user's entry.
- **[G] Licence:**
  - `licenceIsSet`; `compilerLicence.innerText` ("<NAME> EDITION"), polled until known (`llvmLicence` :1787).
  - LLVM is refused on Community/Personal.
  - Community state: `licenceKey = ""` in the page, then restart (`communityCompiler`, `shoot_docs.mjs` :2050).
  - New IDE: **[G]** licence query; **[G]** a "run as unlicensed" switch that never touches the real key.
- **[G] Services state badge** (`compilerStatusOuter` text, class, title tooltip; `troubleshooting-kit` `SERVICES_JS` :61).
  - The LIMITED state is held by deferring the page's `fs.connect` during a restart (`holdConnect`, `shoot_docs.mjs` :12751).
  - New IDE: hooks to pause the IDE at a startup stage, or an injectable state.
- **[G] Language queries to the compiler** — the add-in API has no such call:
  - `textDocument/hover` (`hover-description.test`, `symbols.test`), definition, `textDocument/completion` and `textDocument/lazyCompletion` (`symbols.test` :94/:284, `completion-row-zero.test`, `shoot_docs` `askForRowZero`);
  - signature help (`getLiveDebugIntellisenseMonaco`);
  - pending-request tracking (`lspSocket.requestsAwaitingResponse`, `lspSocket.sequenceId`).
- **[A] Request interception** (`breakpoints.test`, `code-editor.test`, `packages.test`, `shoot_docs` :11249): wrapping `lspSocket.request`/`debugSocket.request` to observe or alter requests. New IDE: request/response tap events on compiler channels.
- **[G] A second, independent compiler client.**
  - Where: `test/ide/compiler-client.mjs` `connect` :37, a raw WebSocket to `lspSocket.webSocket.url`.
  - Used by: `completion-before-edit`, `folding-before-breakpoint`, to control the ordering of request and edit frames.
  - New IDE: expose the compiler's channel endpoints (and key, if one is needed).
- **[G] Test mode:** `debugSocket.request("evaluate", {expression:"Fixture.Case", isTest:true})`. The answer gives success, message, `body.error`, `body.lineNumber` (`tb-tests.mjs` `runTest` :180). The compiler cannot cancel an evaluate.
- **[G] REPL evaluate:** `debugSocket.request("evaluate",{expression, context:"repl"})` (`troubleshooting-kit` `runSub` :154, `shoot_docs` :17838).
- **[G] Loaded add-ins:** `root.getAddinsList` via `RequestAddinsStateList` (`tb-ide-addins.mjs` `loadedAddins` :21). Add-in root folder: `commonFolderRootPath` (`addinsRoot` :35; checked by `checkAddinsRoot` :46).
- **[G] Compiler options (LLVM etc.) are set through the staged project's Settings** (`compiler.debugOptions`/`buildOptions` = "+llvm"; `tbbuild.mjs` :362), not through the IDE. The settings themselves are not an API need, but the IDE must honour them.

## 6. Build and run

- **[G] Press Build only once it will take the press** (`pressBuild` :1861):
  - wait for `licenceIsSet` (otherwise "[BUILD] failed due to licence error" after ~5 s);
  - wait for `lockUICount == 0`. `#appOverlay` covers the page during modals and progress;
  - then a real click on `#buildIcon`.
  - New IDE: **[G]** a `build` op that queues or refuses with a reason (licence pending, UI locked); **[G]** a "UI locked/busy" query.
- **[G] Build result from the log** (`buildProject` :1915):
  - start line `[BUILD] Starting...`;
  - success: `[LINKER] SUCCESS created output file '<path>'` (matched whole), or for a package `[BUILD] Creating TWINPACK file` followed by `[BUILD] successful.`;
  - the failure patterns of `BUILD_FAILED` :1764; an LLVM refusal anywhere fails the build;
  - "NATIVE EXCEPTION" during the build;
  - a failure line waits 2 s for a later success line.
  - New IDE: a **[G]** structured build event (verdict, output file, refusal, phases) — tblaunch's `build`.
- **[G] `[RunAfterBuild]` follow-through:** `[BUILD] Executing '...'`, then the run's compile; ends at the first other output, a quiet period or a limit (`linkedLog` :1833).
- **[G] Run capture** (`tb-run.mjs` `captureRun` :92):
  - press Build, read the console until a sentinel, the quiet period or a limit;
  - keep the lines each `Debug.Cls` erased (`keepClears`), since a clear can erase a failure;
  - detect the error panel (`STOPPED_JS` :27: `activeDebuggingFrameId`, `activeDebuggingError(Header)`, `activeDebuggingFileNode`, `activeDebuggingLine`).
- **[G] Clean:** `#trashIcon` (`building-kit.mjs` `press` :197). Build boxes appear (HKLM warning, Delete It And Continue).
- **[G] Run, stop, preview:**
  - `tbDebug_StartOrContinue`, `tbDebug_Stop`, `tbDebug_RunOrPreview` (F6), `tbDebug_BreakInto`;
  - toolbar `#menuBarPreview`, which opens a native form window (§17);
  - CodeLens "run" bar clicked for real (`codelens` setup).
- **[G] Built-exe and preview windows are native windows,** captured with PrintWindow (§17).
- **[G] `--buildAndExit32/64`** is tested as an IDE switch (`build-and-exit-silent.test`). It is not a harness path: it writes nothing and hangs on failure.

## 7. DEBUG CONSOLE

- **[G] Read the whole console** (`tb-ide-console.mjs` `readConsole` :96), from `debugConsoleContent.dataNodes`, never the pane.
  - Why: the list is virtual; scraping returned 11 of 120 lines.
  - Each entry is `<span class=COLOR><span class=ts>TIME</span>TEXT</span>`. Decoded with `textContent` on a detached node to keep runs of spaces exactly, escapes decoded.
  - Optional timestamps.
  - New IDE: **[G]** full console contents as data, with a per-line colour/kind and timestamp, exact whitespace.
- **[G] Marks** (`consoleMark` :117, `linesSince` :130): count plus first and last entry.
  - A clear is detected when the count falls or the first entry changes.
  - Text appended to the last open line (`Debug.Print ...;`) counts as new.
  - New IDE: monotonic line ids, an "appended to line N" notion, and clear events.
- **[G] What each clear erased** (`keepClears` :162, `keptClears` :169): wraps `clearDebugConsole`, triggered by `Debug.Cls`, the Clear command and project close. New IDE: a clear event carrying the erased content.
- **[G] Clear:** the console's Clear button, real click (`shot-debug.mjs` `clearConsole` :61), or `tbDebugConsole_Clear`.
- **[G] Type into the console input** (`debugConsoleEntry`): `consoleRun` :77 sets the value, then presses Enter, then waits for "(time taken:". Tests type key by key and read completion (`context.activeDebugConsoleIntellisense.value`).
- **[G] Toggle timestamps:** `tbDebugConsole_ToggleShowTimestamps`.
- **[G] Line kinds:** the yellow PrintText class; "[IDE] auto-activated TRACE-MODE"; `open <url>` lines under `TB_ADDIN_TEST` (`openedUrls`, `tb-operate.mjs` :157); `[x.dll] Failed to load addin`.

## 8. Debugger

- **[G] State:** `context.atBreakpoint.value`, `context.codeExecuting.value`, `activeDebuggingLine` (many tests; `shot-debug.mjs` :26-28).
- **[G] Commands:** `tbDebug_StartOrContinue`, `_Stop`, `_StepInto`, `_StepOut`, `_ToggleBreakpoint`, `_BreakpointsClear`, `_BreakInto`, `_RunOrPreview`; F5/F8/F9/Ctrl+Shift+F9 pressed for real.
- **[G] Breakpoints:** set with F9 at the cursor; verified through editor decorations (`breakpointActiveGlyph` glyph class, `shot-code.mjs` `breakpointOn` :50).
  - Must wait for the edit answer first (`waitForEditAnswer`), or the glyph is lost.
  - New IDE: **[G]** list, set and clear breakpoints, and read the margin state.
- **[G] Variables, Watches, Call Stack trees as data:**
  - `variablesPanel.tree.rootFolder`, values in `customRenderData.value` (`treeValue` :50);
  - `watchPanel.tree.rootFolder`;
  - `callStackPanel.tree.rootFolder`; `liveStackTraceInfo` (frames ready).
  - Expand/collapse rows (`toggleRow`); edit a variable value (`debugging.test`).
- **[G] Add a watch:** `tbWatches_Add`, then type into the "Expression to watch" box, then Enter (`addWatch` :121); or `addNewWatchExpression`. `tbWatches_Clear`.
- **[G] Error panel:** read header, text and frame; click Try Again/Ignore/Stop for real.
  - Press-landing check: the panel keeps moving after it is drawn (`assert.test` `panelStill`).
- **[G] Debug hover values:** rest the mouse on a code position (`hover.mjs` `restMouse`), read `.monaco-hover` text.
- **[G] Memory pane:** `showToolWindow(hexEditorPanel)` (no command); type an expression; read rows and cells (`memory.test`, `shoot_docs` `memoryRows`).

## 9. Code editor

- **[G] State** (`tb-editor.mjs` `editorState` :36): file (from `openEditors.selectedEditorNode.name`, type CodeEditor), line, column, selection, selected text, line text, line count, focused (`editor.hasTextFocus`).
  - `monaco.editor.getEditors()` is not used: it also returns add-ins' editors.
- **[G] Whole text** (`editorText` :39); all open models (`monaco.editor.getModels`).
- **[G] Open a file at line/column** (`openFile` :136):
  - `fs.tree.resolvePath` + `openEditors.openFile(node,false,false,false,line,col,undefined,callback)`, as Find in Files does;
  - waits for the callback, then for the reveal to settle (`OPEN_SETTLED_JS` :114 / `REVEAL_LEFT_JS` :71: `revealedLineTime`, 700 ms).
  - Why: decorations arriving within 700 ms re-reveal and move the cursor back, so typed characters go in reversed.
  - New IDE: an `openFile` that returns only when the cursor is final, or a "revealed/settled" event.
- **[G] Cursor and selection** (`setCursor` :167, `select` :181), plus focus; `afterReveal` :82.
- **[G] Edit acknowledged by the compiler** (`waitForEditAnswer` :57: `fileNode.pendingChangeConfirmation`; `shoot_docs` `CODE_EDIT_IN`, `lspSocket.sequenceId` / `requestsAwaitingResponse`). New IDE: **[G]** an edit-acknowledged event or query per document.
- **[G] Find text positions** (`shot-code.mjs` `codePlace` :13); scroll a line to the top (`editor.setScrollTop(getTopForLineNumber)`).
- **[G] Read decorations and markers:**
  - `getAllDecorations` (breakpoints); `getLineDecorations` (`ExcludedCode` greying);
  - `monaco.editor.getModelMarkers`; folding; inline hints; tab tint.
- **[W] Undo through `editor.trigger("undo")` back to a model version** (shoot_docs :6997). **[G]** The need behind it: return a file to a known version without saving.
- **[W/A]** `editor.executeEdits`, `setHiddenAreas` (cropping code pictures), `updateOptions`, `getContribution("editor.contrib.findController").closeFindWidget()`, `editor._commandService.executeCommand` (add-in Integration commands), `monaco.languages.registerHoverProvider` (P17 test).
  - New IDE: **[G]** run an editor or registered command by id; **[G]** hide or crop line ranges for pictures, or crop at capture instead.
- **[G] Geometry of a code position** (`hover.mjs` `pointOf`: `getScrolledVisiblePosition`) for hovering, anchors and clicks.
- **[G] Hover, signature help, completion UI:**
  - `.monaco-hover` text and links (`hoverText`, `hoverLink`);
  - `context.activeSignatureHelp.value`;
  - completion list rows;
  - add-in widgets (`activeAddinWidgets`, `[id^=addinWidgetId]` shadow roots).

## 10. UI operation

- **[G] IDE commands by id:** `executeIdeCommand(id)` (`shot-menus.mjs` `command` :102). Ids used:
  - Project: `tbProject_New`, `_Open`, `_OpenRecent`, `_Close`, `_SaveAllChanges`, `_SaveAs`, `_ShowSettings`, `_ShowReferences`, `tbFile_SaveProject`.
  - Debug: `tbDebug_*`, `tbWatches_Add`/`_Clear`, `tbDebugConsole_Clear`/`_ToggleShowTimestamps`/`_ExecuteCode`, `tbCompiler_Restart`.
  - Theme and panels: `tbTheme_SwitchToDarkMode`/`LightMode`, `tbThemes_ShowList`, `tbPanels_SetActiveLayoutDefault`/`_ShowManagePanelLayouts`, `tb<Panel>_Show/HidePanel`.
  - Problems: `tbProblems_ShowPanel`/`_ToggleShowInfos`/`Hints`/`_TurnShowInfosOn`.
  - Editor: `tbEditor_FormatSelection`/`_CloseTab`/`_SwitchToggleFormDesignCode`/`_ToggleWordWrap`/`_Clipboard*`/`_SelectAll`/`_ShowMonacoCommandPalette`/`_AddSelectionToNextFindMatch`/`_ClearBookmarksProject`.
  - IDE and help: `tbKeyboardShortcuts_ShowManageKeyboardShortcuts`, `tbIde_ShowIDEOptions`/`IncreaseFontSize`/`DecreaseFontSize`, `tbHelp_ShowAboutWindow`/`EnterLicenceKey`/`ToggleCompilerTraceMode`.
  - File system and designers: `tbFileSystem_AddWindowsForm`/`Report`, `tbToolbox_*`, `tbFormDesigner_TurnGridIndicatorsOff`, `tbProjectExplorer_*`, `tbOutline_`, `tbHistory_`, `tbWebpage_Show/HidePanel`.
  - Test of an unknown id: `tbMisc_NoSuchCommand`.
  - New IDE: **[G]** an `executeCommand(id)` op with an error for unknown ids, plus a command list with enabled state.
- **[G] Menus** (`shot-menus.mjs`):
  - Top-level: `#rootMenu<Title>` (File…Help, `TOP` :10), opened by a real press (opens on mousedown).
  - Read items with text and rect (`#contextMenu`, `#contextMenuSUB`).
  - Submenu: a real mouse move onto the item; it opens after ~500 ms (`hoverItem` :65).
  - Closed = holds no items (`closeMenus` :31). A closed menu leaves a 2x8 empty box.
  - Context menus: right-click (`rightClickAt`; `projects-kit` `rightNode` :307 retries once).
  - Click an item by text prefix (`pick`); the `Add >` submenu (`addVia` :336).
  - Native menus of previewed forms: `WM_SYSCOMMAND SC_KEYMENU`.
  - New IDE: **[G]** a menu model — items, enabled, checked, shortcut, submenu, rects — and open/close/invoke the way a user would.
- **[G] Dialogs and modals:**
  - list `.modalDialogContainer` with title, rect and text, top last (`modals` :94, `messageBoxes` `tb-operate.mjs` :129, `boxes`);
  - wait for a title (`waitModal`); dialog still (`dialogStill` :159);
  - click a button by caption, real click (`clickInModal` :113, `answerMessageBox` :132, `closeModal` :131); Escape;
  - `inDialog` :189 = command, wait, settle, capture, close;
  - "Please wait..." progress boxes filtered out (`projects-kit` `questions`);
  - `cancelAllModalDialogs()`; `showModalNotification` called from the page to provoke a box (`building-llvm-box.test`).
  - New IDE: **[G]** an enumerable dialog stack (title, kind, text, buttons, controls, rects), buttons pressed by caption, and dialog opened/closed events.
- **[G] Notifications:** `.msgBoxText` in `#msgBox1..3` (`notifications` :140); close (`msgBoxNClose`, `shoot_docs` `closeFloats`); notification buttons.
- **[G] New / Open Project dialog** (`#fp2root`, BETA 1033+):
  - rail sections, search box, cards and rows each carrying `fp2Item` (`name`, `projectPath`);
  - selection, focus, highlighted button (`starting-kit` `DIALOG_JS` :316, `SEARCH_JS`, `ITEM_AT_JS`; `building-kit` `clickCard` :171);
  - double-click a card; New Project Options rows (`.IDEoption`), name box, `g_IsLoadingVBP`.
- **[G] Toolbar:**
  - `#buildIcon`, `#trashIcon`, `#restartIcon`, `#toolbarPreviewBtn`, `#menuBarPreview`, `buildConfigSelector`;
  - add-in buttons `addinButton-<id>`;
  - toolbar rect (`shot-panels.mjs` `toolbarRect` :110).
- **[G] Status bar:**
  - `#compilerStatus(Outer)` badge plus title tooltip, `#compilerLicence`, the counts;
  - Ln/Col (`#statusLineCol`);
  - memory counters (`memUsageDiv`, set in the page for pictures).
- **[G] Panels** (`shot-panels.mjs`):
  - show/hide by command (`PANEL_COMMANDS` :15; Memory through `showToolWindow`/`closePanelBySectionHeader`);
  - docked? (`isPanelIdDocked`); undock (`undock` :55);
  - float at a position and size by setting `.floatingPanel` style (`floatPanel` :64);
  - end the flash (`endFlash` :46);
  - docked panel rect by header (`dockedRect` :99, `.sectionHeaderInner` → `.toolWindowContainer`);
  - default layout (`defaultLayout` :90); `setActivePanelLayoutName`, `panelLayout.floatingToolWindows`, `floatingToolWindowsData` (`toolwindow-layouts.test`);
  - dock by drag (grip pressed, then `Input.setInterceptDrags` + `dispatchDragEvent`; `dockAboveProperties` :18137).
  - New IDE: **[G]** a layout model — panel ids, docked/floating, rects, z-order, active layout — with show/hide/float(rect)/dock(target, side) as both semantic ops and real drags.
- **[G] Editor tabs:** name, selected, dirty, rects, close icon, spinner while loading (`shot-tabs.mjs` `editorTabs` :14, `projects-kit` `TABS_JS` :129). Close with a real click (Recently Closed counts only that way); the tab tooltip timer; `g_RecentlyClosedTabs`.
- **[G] Trees:** the Project Explorer (`shot-explorer.mjs` `peNode` :18, `.itemNode` rows, `.treeNodeIcon` expander):
  - expand/collapse with a real click (`peOpen` :38); restore folder states (`peFolderStatesBack` :72);
  - right-click (`peRightClick` :96); double-click opens; rename/delete; drag a row onto a row (`projects-kit` `drag` :358);
  - object view vs file view (`switchToProjectExplorerFileMode`, `context.fileMode`);
  - filter (`fs.tree.filterText`).
- **[G] List views:** items from `element.listview.dataNodes` up to `itemCount`, not from drawn rows (`tb-operate.mjs` `listViewItems` :93). Why: virtualised, with cached rows.
- **[G] Form and report designers:**
  - designer objects (`g.designer`, `g.allControls[*].properties` Name/Left/Top/Width/Height);
  - control centres; selection (`selectedControls`); click and Ctrl+click (`shoot_docs` `pressAt` :4396, `selectTwoControls`);
  - zoom box; Format menu; PROPERTIES panel (expand property, edit value; `package-tests/xCalendar/probe/designer.mjs`);
  - Toolbox tiles and context menu; grid indicators; tab-index rings;
  - FormDesignerId GUID replaced in the page for pictures (`fixDesignerId` :17088).
- **[G] Other UI exercised by tests:**
  - Object Browser (`object-browser.test`); Find/Replace panel (`findReplacePanel._this.findWhatInput`, scope buttons) and Quick Find (`code-find`, `quick-find-keys`);
  - keyboard shortcut groups (`customKeyboardShortcutGroups`, `activeKeyboardShortcutGroupNames`, `syncActiveKeyboardShortcuts()`; `troubleshooting-kit` :192 binds `tbIdeDevTools_Show`);
  - IDE Options (`liveIDEOptions.*` + `changedIdeOptions()`, `saveIDEOptions` wrapped to count calls; `zoom.test`, `drag-drop-option.test`, `console-space.test`);
  - zoom (CSS `--ide-fontsize`/`--generalScaling`);
  - themes (custom theme files in APPDATA; `pageIsDark` from `--themeGeneralPanelBackColor`);
  - language packs (`liveIDEOptions.language`); splash (`showSplashWindow` with the close timer held);
  - History panel; Outline; Webpage pane (`webpagePanel.webpagePanelHeaderUrl`); Package Publishing sign-in.
  - New IDE: **[G]** settings read/write in memory, with an "options changed" apply; **[G]** a theme query/switch with an applied/fonts-loaded signal.

## 11. Input semantics

- **[G] Real pointer and keyboard events, never synthetic element clicks.**
  - Where: `tb-input.mjs` `clickAt` :15, `rightClickAt` :175, `pressKey` :107, `typeText` :150; `tb-operate.mjs` header :6-15.
  - Why:
    - controls ignore `element.click()`: `#buildIcon` is a DIV with its own pointer handling;
    - add-in shortcuts match on the real keydown/keyup pair within 500 ms;
    - Sample 15 searches on keyup;
    - the IDE names add-in shortcut letters from `code` and other keys from `key`.
  - Key events carry a US layout's key, code and virtual key (`NAMED`, `PUNCTUATION`, `MODIFIERS` :28-65). Text goes with keyDown only without Ctrl/Alt. Modifiers go down in order and up in reverse.
  - New IDE: an injected input queue that goes through the same dispatch as OS input — mouse move/press/release with button, buttons mask, click count and modifiers; key down/up with VK, scan/code, key and text — delivered without the window being foreground or on the visible desktop.
- **[G] Mouse move as its own event:** hover looks, submenu delay, tooltips (1.5 s), hover help (~1 s), `mouseAway`/`parkMouse` (`shot-page.mjs` :75).
- **[G] Double-click as press/release ×2 with clickCount 2** (`starting-kit` `dblItem`, `projects-kit` `doubleClickAt`).
- **[G] Drag and drop:** move, press, intermediate moves, drop.
  - Today an HTML drag needs `Input.setInterceptDrags` plus `Input.dragIntercepted` → `dispatchDragEvent` **[W]**.
  - New IDE: real drag sequences must work through injected input.
- **[G] A safe click** (`tb-click.mjs` `click` :169):
  - resolve the target, wait up to 5 s for it to exist, have a size and be uncovered;
  - scroll into view only if it is partly hidden or covered;
  - hit-test the centre through shadow roots;
  - record where the press actually lands (a one-shot capture-phase `pointerdown` listener) and fail naming what was hit;
  - on failure, save a screenshot (`pagePicture` :110).
  - Why: tool windows taller than shown; the error panel moves after it is drawn; add-in content is drawn after the data is in.
  - New IDE: **[G]** a hit-test query ("which element is at x,y") and **[G]** "where did the last press land" feedback.
- **[G] Typing waits** (`keys.test`: 600 ms between keys so presses do not pair); a console typing speed that matches the IntelliSense answers.
- **[A] Private desktop limits:**
  - a native `title` tooltip cannot be produced, so a replica is drawn (`shot-tooltip.mjs`);
  - foreground is refused, and the window flashes;
  - native windows are operated by `PostMessage` (§17).

## 12. Page state read today

These are the WebView page globals and objects that hold the state read today. All of it is **[A]**: the new IDE must expose the same state as data.

| Area | Globals / objects read |
|---|---|
| Project | `projectFilePath`, `projectIsDirty`, `isClosingProject`, `context.projectLoaded`, `g_SessionFilesystemTransactions`, `g_UseLastMassagedSettings`, `g_LastMassagedSettings`, `liveLAAOption`, `liveDEPOption` |
| Virtual file system and tree | `fs.tree` (`rootFolder`, `resolvePath`, `selectedItems`, `selectedItem`, `filterText`, `sectionRoot`), `fs.readFile`, `fs.objectListOuter`, `fs.connect` |
| Compiler | `buildConfigSelector`, `g_CurrentCompilerProcessId`, `g_TraceMode`, `licenceIsSet`, `licenceKey`, `compilerLicence`, `lockUICount`, `commonFolderRootPath`, `root` (`getAddinsList`, `Shell`, `loadProject`), `debugSocket` and `lspSocket` (`request`, `sequenceId`, `requestsAwaitingResponse`, `webSocket.url`) |
| Problems | `problemsPanel.tree.view.data`, `PROBLEMSPANEL_CUSTOMPROPERTY_*` |
| Console | `debugConsoleContent` (`dataNodes`, `itemCount`, `useCachedItemHeights`, `repaint`), `clearDebugConsole`, `debugConsoleEntry`, `TEXTtoHTML` |
| Debugger | `context.atBreakpoint`, `context.codeExecuting`, `activeDebuggingFrameId`, `activeDebuggingError`, `activeDebuggingErrorHeader`, `activeDebuggingFileNode`, `activeDebuggingLine`, `variablesPanel`, `watchPanel`, `callStackPanel`, `liveStackTraceInfo`, `hexEditorPanel`, `addNewWatchExpression` |
| Editor | `window.editor`, `monaco`, `openEditors` (`selectedEditorNode`, `openFile`, `isDirtyEditor`), `revealedLineTime`, `context.activeSignatureHelp`, `context.activeDebugConsoleIntellisense`, `context.focusedTextEditorInput`, `activeAddinWidgets` |
| UI | `toolWindowsById[id]` (`bodyElement`, `shadowDom`, `titleElement`), `isPanelIdDocked`, `showToolWindow`, `closePanelBySectionHeader`, `setActivePanelLayoutName`, `customPanelLayouts`, `activePanelLayoutName`, `floatingToolWindowsData`, `panelLayout`, `liveIDEOptions` / `liveIDEOptions2` / `ideOptionsSchema`, `changedIdeOptions`, `saveIDEOptions`, `syncDockPanelOptions`, `customKeyboardShortcutGroups`, `activeKeyboardShortcutGroupNames`, `syncActiveKeyboardShortcuts`, `executeIdeCommand`, `msgBox`, `showModalNotification`, `cancelAllModalDialogs`, `showSplashWindow`, `setTooltip` / `tooltipTimer`, `webpagePanel`, `tbVersionInfo`, `currentDPI`, `rootMenuText`, `rootMenuMaximize`, `cefWindowChangeNotification`, `HostGetRecentsList`, `listviewFromArray`, `openProject`, `closeProjectSafely`, `closeProjectNow`, `frontPageOpenProject`, `showNewProjectOptions`, `exportProjectTo`, `switchToProjectExplorerFileMode`, `getPackages`, `copyEvent` |
| DOM landmarks | `#compilerStatus(Outer)`, `#errorCount` and the other counts, `#buildIcon`, `#restartIcon`, `#trashIcon`, `#rootMenu*`, `#contextMenu(SUB)`, `.modalDialogContainer` / `.modalTitleBar` / `.simpleMsgBox` / `.msgBoxButton`, `.msgBoxText`, `#fp2root`, `.floatingPanel[id]`, `.sectionHeaderInner`, `.toolWindowContainer`, `.tabItem`, `.itemNode`, `.debugConsoleOuter`, `.monaco-hover`, `#appOverlay`, `#hoverTooltip`, `body.scale100` |

## 13. Settling and waiting conditions

Each of these needs an event or query in the new IDE:
- **[G]** Compile settled (§5).
- **[G]** Project loaded and IDE idle (`READY_JS`).
- **[G]** Licence validated.
- **[G]** UI unlocked: `lockUICount`, overlay down.
- **[G]** New compiler pid.
- **[G]** Edit acknowledged; reveal settled (700 ms).
- **[G]** Language requests answered (`requestsAwaitingResponse`).
- **[G]** Menu opened/closed: items present or none.
- **[G]** Submenu populated.
- **[G]** Dialog open by title.
- **[G]** Dialog "still": a MutationObserver quiet for 250 ms, plus fonts ready, images decoded and two animation frames (`dialogStill` :159). Project Settings fills itself asynchronously.
- **[G]** Panel shown, with its flash removed.
- **[G]** Tab close icon back (MutationObserver, `tabCloseIcon`).
- **[G]** Theme applied: panel colour, fonts and images loaded, two frames (`ensureTheme` :29).
- **[G]** Page scale class present before setting the size (`fixPageSize` :48).
- **[G]** Two frames drawn after any change (`frames`, `shot-page.mjs` :42).
- **[G]** Program running/stopped/paused.
- **[G]** Call stack populated.
- **[G]** Console line matching a pattern since a mark.
- **[G]** Console quiet for N ms.
- **[G]** Tree row present.
- **[G]** Add-in tool window content built (e.g. `#helpTextFind`).
- **[G]** Tooltip fade finished (`getAnimations`).

Policy (owner): settle by condition, never by sleep. The new IDE should offer these as events — "frame presented", "layout idle", "animations done", "UI idle" — so polling is not needed.

## 14. Capture

- **[G] Clip capture.** `Page.captureScreenshot` with the clip snapped outward to whole device pixels (`shot-geometry.mjs` `snapOut` :37); `shoot_docs` `capture` :1401.
  - Page fixed at **1280x880 CSS px at scale 2** (`IDE_SIZE`/`SCALE` :9-11) via `Emulation.setDeviceMetricsOverride` (`shot-theme.mjs` `fixPageSize`); temporary sizes (`atSize` :60).
  - Lanes use 1600x1000 at the display density (`tb-lane.mjs` `PAGE` :74).
  - Why: window geometry comes from the user's registry, and DPI differs between machines.
  - New IDE: **[G]** set a logical client size and render scale independent of the real window and monitor; **[G]** render a region to a PNG on demand at that scale.
- **[G] Cut-out with transparency** (`shot-page.mjs` `cutoutOn` :47): CSS hides all but the kept selectors; background transparent (`Emulation.setDefaultBackgroundColorOverride` alpha 0) or a solid colour without panel shadow. Used for menus with their bar item.
  - New IDE: **[G]** render a set of UI elements, such as a menu bar item plus its drop-downs, onto a transparent or solid ground.
- **[G] Quiet rendering** (`svgshot/quiet.mjs` `QUIET_CSS`, applied to the document and every shadow root): no animation, transition, caret or Monaco cursor. New IDE: a determinism mode with no caret blink, no animations or transitions, and an immediate tooltip fade.
- **[G] Settle capture** (`shot-settle.mjs` `settleCapture`): capture back to back until one equals a wanted picture or two in a row agree; otherwise accept noise-equal captures within 5.5 s.
  - Why: compositor output is not byte-stable (shadow corners, dither).
  - With Skia on the CPU this should become deterministic, but keep the "render twice, compare" ability.
- **[G] Unsteady regions excluded from comparison** (`unsteadyRects` :50, by anchor).
- **[G] Two themes per picture:** dark and Light by the IDE command; text checked equal between themes (`TEXT_IN_CLIP`).
- **[G] Visible text inside a clip, with whole/cut classification**, across shadow roots and text-box values (`TEXT_IN_CLIP`). All visible text (`VISIBLE_TEXT`) for the Windows user-name and folder checks, which refuse a capture.
  - New IDE: **[G]** an accessibility/text tree of what is drawn, with rects and clipping.
- **[G] Text rewrites at render time** (`shot-shown.mjs` `shownTextJs` :54, `shownBoxesJs` :122; DOM text setters and `TEXTtoHTML` hooked, plus a MutationObserver):
  - tool folder → `C:\tbshots` (`shot-root.mjs`);
  - build number → 1234 (`shot-build.mjs`);
  - console times → `16:41:58.204`, import time (`shot-time.mjs`);
  - user name → "User" (`userAsUserJs`);
  - text-box values rewritten only during the capture.
  - Why at write time: the console measures row height in the writing task.
  - Not rewritten: the run folder, because `buildProject` reads paths back and runs them.
  - New IDE: **[G]** a display-only text substitution table (regex → shown), applied before layout and never fed back into the IDE's state.
- **[G] Fixed clock:** `window.Date` replaced (`FAKE_CLOCK`, `shoot_docs` ~:2916) plus `Emulation.setTimezoneOverride("Europe/London")`, for History entries. Also fixed: "time taken" (`fixTimeTaken`), memory counters, object addresses.
  - New IDE: **[G]** an injectable IDE clock and timezone.
- **[W→G] SVG of the picture** (`svgshot/capture.mjs` `collectBundle` :1055; `snapshot-svg.mjs` `renderSvg`):
  - `DOMSnapshot.captureSnapshot` (computed styles, paint order, rects);
  - `DOM.*` and `CSS.getPlatformFontsForNode` (fonts actually used); `Page.getResourceContent` (images and fonts);
  - isolated worlds per frame; fonts subset with fontTools.
  - New IDE: replaced by recording the Skia frame (SkPicture → SkSVGCanvas, or the draw list) with text kept as text and per-glyph fonts reported. A **[G]** requirement: vector export of a region with real text and the font files used.
- **[W] Freezing a page from another process into an iframe** (`shot-freeze.mjs`), for the Webpage pane and the detached help window. The genuine need is capturing composite UI that includes embedded browser content.
- **[A] Replicas** of things no capture holds: native tooltips (`shot-tooltip.mjs`) and native `<select>` lists (`annotate.mjs` `list`). New IDE: tooltips and drop-down lists should be IDE-drawn and capturable, and openable on demand.
- **[A] Torn menus and composites** (`shot-tear.mjs`, `shot-composite.mjs`): CSS masks and an overlay layer in the page. New IDE: do this in the tool on the captured bitmap or vector, or provide overlay-layer injection.
- **[A] Emulated media:** `prefers-color-scheme` for the Webpage pane and help pages; focus emulation (`setFocusEmulationEnabled`) for the help window.
- **[G] Stop-frame animations:** a sequence of steps with a capture after each (`drawAnimationShot`, `shot-animation.mjs`).
- **[G] Error screenshots for diagnosis** (`pagePicture`) when a click fails.

## 15. Annotation geometry

- **[G] Element boxes in CSS px** by:
  - selector + exact or prefix text, through shadow roots, first visible (`annotate.mjs` anchor `{css, text, own}`);
  - own-text box only (`own`);
  - a code-text match in the editor, placed at its scrolled position (`{code, nth}`);
  - unions of boxes (`{span}`); points of a box (`{of, at, dx, dy}`).
- **[G] Rects used throughout:** `rectOf`, `elementRect`, `dockedRect`, `toolbarRect`, `peNode` boxes, `editorTabs`, menu items, `controlCentres`.
- **[G]** The annotation layer is drawn in the page today (an SVG at `position:fixed`). New IDE: return rects by element id, role, text or path; drawing can move to the tool. Anchors must be resolvable without pixel heuristics.
- **[G] Scroll offsets** (`scrollX`/`scrollY`) for document vs window coordinates.

## 16. Add-ins

- **[G] Load add-ins:** the DLL is copied into the lane's install copy `addins\win32|win64`, or into the APPDATA add-ins folder. The compiler loads at start and reloads on restart (P9).
  - Verify with `loadedAddins` and `checkAddinsRoot`.
  - Why a private install copy and APPDATA: the user's add-ins must not load, and lanes must not share a folder.
- **[G] `TB_ADDIN_TEST=1`:** add-ins print `open <url>` instead of acting (`openedUrls`).
- **[G] Tool windows:**
  - list id, title, visible, text (`toolWindows`, `tb-operate.mjs` :57-81);
  - query inside the shadow root (`{toolWindow, css}` targets in `targetJs`);
  - list views inside (`listViewItems`); `GetChildElementById`/computed styles (`integration.test`).
- **[G] Add-in toolbar buttons and shortcuts:** `addinButton-<id>`; `[KeysProbe] fired` lines; removed on restart (`removeAddinAlterations`).
- **[G] Add-in message boxes and notifications:** `Host.ShowMessageBox` is drawn in the page (§10).
- **[G] Tool-window iframes:**
  - same-site: `Page.getFrameTree` plus `Page.createIsolatedWorld`, then evaluate (`test/addin/pages.mjs` `frameOf`/`frameEval`);
  - cross-site: its own DevTools target. The help add-in's detached window gets its own WebView2 with its own port (`TB_DOCS_HELP_WINDOW_ARGS`, `shoot_docs` :16540).
  - New IDE: if embedded browsers remain (Webpage pane, add-in HTML), they need their own inspectable or automatable endpoints, or a text/capture interface.
- **[G] Add-in widgets and hover providers, Integration (commands, CodeLens, AI), custom designers, datasheet.** Read and operated through the page (`hover.mjs` `widgets`, `designers.test`, `datasheet.test`).
- **[G] Add-in settings** (SaveSetting keys) snapshotted and restored by the runner. This is outside the IDE API.

## 17. JS dialogs and native windows

- **[A] JS dialogs** (`attachIde` :979-990): listen for `Page.javascriptDialogOpening`; accept alerts, cancel confirm/prompt; record `{type, message, at}` in `c.dialogs`.
  - The IDE calls `alert()` from many places, including "IDE startup failure" and "Invalid RegExp".
  - A lane fails at close if any dialog went unconsumed (`Lane.closeProject` :500).
  - A dialog open before attach cannot be answered.
  - New IDE: **[G]** every IDE-owned modal message is an event, answerable through the API, never blocking the API.
- **[G] Native windows on the private desktop** (`tb-ide.mjs` via `tb_windows.py`):
  - `desktopWindows` :729: hwnd, class, title, pid, exe, visible, styles, owner, dpi, rect, children.
  - `captureWindow` :762: PrintWindow `PW_RENDERFULLCONTENT` (WebView2 content needs it), frame/client rects, layered-window alpha, active caption, carets, child texts.
  - `postWindowMessage` :779: `BM_CLICK`, `WM_CLOSE`, `SC_KEYMENU`, `WM_KEYDOWN`, `WM_CHANGEUISTATE`, `WM_CANCELMODE`.
  - `redrawWindow` :792; `activateWindow` :806; `windowThreadState` :820.
  - `sessionColors` :570: restores the system colours saved in the profile.
  - Used for: native `#32770` boxes the IDE host raises (damaged project, missing DLL, Safe Mode; `starting-kit` `nativeBoxes` :682 / `pressNative` :698, `troubleshooting-kit` :210-222); DevTools windows; previewed forms and built exes; Office hosts.
  - New IDE: **[G]** any native box the IDE process shows must also appear in the API's dialog stack and be answerable; **[G]** capture of the IDE's own top-level windows, frame included, when a picture needs the frame.
- **[G] DevTools availability as an IDE feature under test** (`troubleshooting.test`, `openDevTools`). It has no counterpart in a Skia IDE unless a debug console exists.

## 18. Which items need no counterpart (WebView/JS only)

- CDP transport, port files, target attachment, the puppeteer avoidance.
- The `Network`-domain wire inference.
- `addScriptToEvaluateOnNewDocument` hooks, `hostAppObject` proxies, the marker/reload dance.
- `IDE_FIXES` runtime patching; page-only CSS and JS cosmetic patches.
- Shadow-root traversal; virtual-list `dataNodes` reading; reading only the backing array instead of the view.
- `element.click()` versus real input; `setInterceptDrags`.
- `DOMSnapshot` for SVG; frame freezing; `Emulation.*` device metrics, background override and media.
- The `--remote-debugging` and WebView2 environment variables and profile folders.
- Monaco internals (`_commandService`, `trigger("undo")`, `getContribution`).
- `Runtime.evaluate` time limits for a blocked renderer.
- The `debugger;` statements in `main.js` that forbid enabling the Debugger domain.

## 19. Needs any IDE automation API must meet

- **Isolation:**
  - no user settings read or written; in-memory settings with defaults; a first-run simulation mode;
  - recent lists supplied by the client;
  - no network or error reports unless allowed;
  - private clipboard;
  - runs on a non-visible desktop without focus or foreground.
- **Lifecycle:**
  - unique endpoint per instance; IDE pid and compiler pid;
  - clean kill of the whole tree;
  - startup and blocked-state reporting; UI-thread responsiveness;
  - client disconnect ends the IDE (or not, by option).
- **Project:** open (startup and in-session, without dialogs), close (discard/keep), switch, dirty state, save, read in-memory files and Settings, file tree with UI state, New/Import/Export flows, Safe Mode and TRACE reset.
- **Compiler:**
  - settled events with round, counts and full diagnostics atomically;
  - restart and kill; target get/set; licence state plus an unlicensed mode;
  - services state and startup stages;
  - add-in list and root folder;
  - LSP-equivalent queries (hover, definition, completion, lazy completion, signature help);
  - a request/response tap; compiler channel endpoints for a second client;
  - test-mode and REPL evaluate.
- **Build and run:**
  - build/clean with refusal reasons; structured build verdict and output path; `RunAfterBuild` phases;
  - run/stop/step/break; preview; error-panel state and actions.
- **Console:** full content with line ids, kinds, timestamps and exact whitespace; marks; appended-line handling; clear events with the erased text; input execution with a "done" signal.
- **Debugger:** paused/running state; current location; breakpoints (set/clear/list/margin); variables, watches and call-stack trees with values and expand/edit; memory pane; debug hover values.
- **Editor:**
  - active file, cursor, selection, text, focus;
  - open at line/column, settled; edit-acknowledged signal;
  - decorations, markers and folding; code-position geometry;
  - hover, signature and completion UI state; run editor commands by id.
- **UI:**
  - command execution with enabled state;
  - menu model plus user-like open/invoke;
  - dialog/message-box/notification stack with captions and controls;
  - panels and layout model with show/hide/float/dock;
  - tabs; trees; virtual lists as data; designers (controls, selection, properties, toolbox);
  - options; theme; zoom; keyboard shortcut groups.
- **Input:** injected real mouse, keyboard, double-click and drag events through normal dispatch; hit-testing; press-landing feedback; hover timing preserved.
- **Waiting:** events for frame presented, UI idle, animations done, dialog stable, menu open/closed, tab loaded, theme applied, and so on.
- **Capture:**
  - fixed logical size and scale; CPU deterministic rendering with no LCD text;
  - region PNG; transparent cut-out of element sets;
  - quiet mode (no caret or animations);
  - display-only text substitution; injectable clock and timezone;
  - visible text tree with rects; element rects for anchors;
  - vector export with real text and fonts;
  - capturable tooltips and drop-down lists;
  - window capture including the frame.
- **Add-ins:** tool windows as inspectable content (text, elements, list data); add-in buttons and shortcuts; embedded browser content reachable; `TB_ADDIN_TEST` honoured.

## Key files

- **Transport and input:** `scripts/lib/tb-cdp.mjs`, `tb-input.mjs`, `tb-click.mjs`
- **Core lifecycle, compile and build:** `scripts/lib/tb-ide.mjs`
- **Console, add-ins, editor, compile traffic:** `scripts/lib/tb-ide-console.mjs`, `tb-ide-addins.mjs`, `tb-editor.mjs`, `tb-wire.mjs`
- **Settings isolation and pipe client:** `scripts/lib/tb-defaults.mjs`, `tb-ide-control.mjs`
- **Lanes, sessions, runs, tests:** `scripts/lib/tb-lane.mjs`, `tb-session.mjs`, `tb-run.mjs`, `tb-tests.mjs`, `tb-operate.mjs`, `tb-addin.mjs`, `tb-wait-record.mjs`, `tb_windows.py`
- **Screenshot modules:** `scripts/lib/shot-page.mjs`, `shot-theme.mjs`, `shot-menus.mjs`, `shot-panels.mjs`, `shot-debug.mjs`, `shot-code.mjs`, `shot-explorer.mjs`, `shot-tabs.mjs`, `shot-tooltip.mjs`, `shot-geometry.mjs`, `shot-shown.mjs`, `shot-open.mjs`, `shot-first-run.mjs`, `shot-freeze.mjs`, `shot-time.mjs`, `shot-build.mjs`, `shot-tear.mjs`, `shot-settle.mjs`
- **Screenshot tool and CLIs:** `scripts/shoot_docs.mjs` (header :151-204, `capture` :1401), `scripts/tbrun.mjs` (header :86-144), `scripts/tbbuild.mjs`
- **SVG and annotations:** `scripts/svgshot/quiet.mjs`, `annotate.mjs`, `capture.mjs`, `snapshot-svg.mjs`
- **Test kits:** `test/ide/starting-kit.mjs`, `projects-kit.mjs`, `building-kit.mjs`, `troubleshooting-kit.mjs`, `compiler-client.mjs`; `test/addin/hover.mjs`, `pages.mjs`, `scenario.mjs`
- **Notes:** `WIP.Harness.md` (:276-475, :943-1000, :1125-1243), `WIP.Screenshots.md` (:107-302, :474-518, :787-896, :1427-1523)
- **tblaunch contract (prior art):** tbLauncher's [`src/launcher/CONTRACT.md`](https://github.com/Sunderland-Ober-Consulting/tbLauncher/blob/main/src/launcher/CONTRACT.md) §2.8
