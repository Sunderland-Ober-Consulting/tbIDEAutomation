# The port of the documentation's tools

Read this before changing `port/` or its jobs. [WIP.md](../WIP.md) has the rules; the specification
sections named here are `spec/SPEC.md`'s.

## The files

| File | What it is |
|---|---|
| `protocol-build.mjs` | the documentation's `compileProject` (`scripts/lib/tb-build.mjs`), with `build`, `llvm` and `run`. Its steps are functions of their own: `openIde`, `firstCompile`, `compileFor`, `licenceOf`, `endIde`, `endIdeSync` |
| `protocol-run.mjs` | `pressBuild` and `captureRun` (`tb-ide.mjs`, `tb-run.mjs`): a `[RunAfterBuild]` procedure's output, from the console's, build's and run's events |
| `protocol-tests.mjs` | `runTest` (`tb-tests.mjs`): one `[TestCase]` Sub, over `debugger.evaluate` in the `test` context |
| `protocol-session.mjs` | `IdeSession` (`tb-session.mjs`): one IDE that opens project after project. The class is the documentation's own, with a driver over `project.close`, `project.open`, `project.get` and `compiler.setTarget` |
| `protocol-lane.mjs`, `lane/` | what the documentation's `Lane` and the lane tests take from the IDE. `lane/` holds a module for each of the four they import (`tb-ide`, `tb-ide-console`, `tb-ide-addins`, `tb-operate`), and `edits.mjs`, the lines of a test that hold JavaScript for the page and what stands for each: `RULES` for every test, `EDITS` for one |
| `lane/kit-edits.mjs`, `lane/kit.mjs`, `lane/next.mjs` | the edits of the four kits that lane tests share (`building-kit`, `projects-kit`, `starting-kit`, `troubleshooting-kit`) and of the tests over them; what stands for the kits' page code, imported as `port:kit.mjs`; and what a test asks of the next IDE its lane starts |
| `lane/page-edits.mjs` | the edits of the tests that read a few things from the page by themselves, and of `test/addin/hover.mjs`, which four tests share. What stands for them is in `lane/kit.mjs` too |
| `lane/help-edits.mjs`, `lane/help.mjs` | the edits of `addin:help`, and what stands for its page code, imported as `port:help.mjs`. It reads colours from a capture with the suite's PNG reader, `test/conformance/lib/png.mjs`, which has to go with the port |
| `lane/menus-edits.mjs`, `lane/menus.mjs` | the edits of `addin:menus`, and what stands for its page code, imported as `port:menus.mjs`: the open menus, the bar, and the theme's colours as a tool window draws them |
| `lane/customising-edits.mjs`, `lane/customising.mjs` | the edits of `ide:customising`, and what stands for its page code, imported as `port:customising.mjs`: the theme applied, the Manage Keyboard Shortcuts and Manage Panel Layouts dialogs, and how long the IDE stood still |
| `controls.mjs` | the controls of a dialog or a tool window for a client to go through, whoever put them there, each with its tooltip, what holds it and its actions (protocol 1.16) |
| `protocol-operate.mjs` | the helpers a lane test clicks, types and reads with: what `tb-operate`, `tb-click`, `tb-input` and `tb-editor` do, by the same names. `lane/targets.mjs` says what a click target of the page becomes |
| `over-protocol.mjs` | the module hook that runs a tool of the documentation unchanged over the port: `node --import ./port/over-protocol.mjs <tool>`, or through `NODE_OPTIONS` for a tool that starts others |
| `tb-build-shim.mjs` | what every import of `tb-build.mjs` gets under the hook |
| `tb-run-shim.mjs` | what `tbrun.mjs`, and no other module, gets for `tb-ide`, `tb-ide-console`, `tb-run` and `tb-tests`. It lists every name `tbrun` imports, so that a new one there is an error here |
| `tb-session-shim.mjs` | what `check_examples.mjs`, and no other module, gets for `tb-session` |
| `compare.mjs`, `compare-tools.mjs`, `compare-repro.mjs`, `compare-examples.mjs`, `compare-lanes.mjs` | run the sweep's batches, the tools' cases, `bug_repro verify`, `check_examples` and the lane tests both ways, and report the differences |
| `selftest.test.mjs`, `session.test.mjs`, `tests.test.mjs`, `operate.test.mjs`, `capture.test.mjs`, `edits.test.mjs`, `kit.test.mjs` | the port against one IDE; the session against one; the helpers against one and over scripted answers; `runTest` against one and over scripted answers; `captureRun` over scripted events with no IDE; and `lane/edits.mjs` against the documentation's tests as they are now, with no IDE; and `lane/kit.mjs` over scripted answers |

`PORT_EXE` names the protocol's IDE, `PORT_ARGS` its arguments' template, `TB_DOCS` the
documentation's checkout. `operate.test.mjs` also takes `PORT_IDE`, the twinBASIC.exe that a tblaunch runs, and
`PORT_ADDINS`, a folder with `NotifyAddin` built.

## What goes to the documentation repository with the port

Changes to that repository's own files, which the port needs and nothing there needs before it. They are kept in `port/handover/` until the port is handed over (owner, 2026-12-31).

| File | What it changes |
|---|---|
| `datasheet-probe.patch` | `test/addin/probes/datasheet`: a second toolbar button, `DatasheetProbeCommands`, opens a tool window with a text box and a Run button, which give the probe its commands. The window is one of its own because `datasheet.test.mjs` counts the fields of the datasheet's. It compiles clean on both arches, and has run in no IDE |

## What is ported

| Tool | State |
|---|---|
| `sweep_attributes`, `tbbuild`, `probe_build_twice` | whole |
| `tbrun` | all but `--keep`, `--show` and `--port`, each refused with a message. `--tests` agrees with CDP, in its compile cases and its `[TestCase]` Subs, which need tblaunch 76.0 or later |
| `bug_repro` | its `compile`, `build`, `run` and `test` reproducers; the lane, probe and cli ones do not go through `tbbuild` or `tbrun` |
| `check_examples` | its compile-only run, `--build` and `--llvm`, over all 3,765 samples. `compare-examples.mjs` takes `--propose` and `--fresh` too, which have not been compared yet; `--show` is refused |
| lane tests | `addin:entry`, `addin:env` and `addin:parent` as they are, and `ide:restart-file-order` and `ide:assert` with a few lines changed (`edits.mjs`). `assert` needs tblaunch 79.0 or later. `ide:debugger`, with its edits, and `addin:detach` as it is agree on tblaunch 82.0 and BETA 1067, 32-bit |
| `addin:references` | whole: its first 13 cases as they are, and the two of Q4, which tick a package on the References page and untick it (`lane/page-edits.mjs`) and need tblaunch 81.0 or later. Every case agrees with CDP on BETA 1067, with tblaunch 85.0 too |
| `ide:packages`, `ide:hover-values`, `addin:keys`, `addin:integration-toggle` | whole, on tblaunch 85.0, 32-bit, and BETA 1067; and the P16 cases of `addin:widgets` (`lane/page-edits.mjs`) |
| `ide:code-find`, `ide:quick-find-keys`, `addin:reload` | whole, on tblaunch 87.0, 32-bit, and BETA 1067 (2027-01-01; a unit each in `jobs/port-lanes.job.json`, a minute at most) |
| `ide:hover-description`, `ide:completion-row-zero`, `addin:symbols` | whole, on the same (a unit each; under half a minute for the three, side by side) |
| `addin:sample10` | whole, as it is, since it holds no line for the page, on tblaunch 88.0, 32-bit, and BETA 1067. It needs the library's 0.59.2 in tblaunch ("What the lane tests found") |
| `ide:breakpoints` | 10 of its 12 cases on the same; the other two fail by design ("What the debugger tests wait for") |
| `ide:object-browser` | 18 of its 22 cases on tblaunch 89.0, 32-bit, and BETA 1067 (2027-01-01; the unit `object-browser`, under two minutes). The other four choose a library in the box Project / Library, which tblaunch does not give as a field ("What the lane tests found") |
| `addin:toolwindow-layouts` | 9 of its 12 cases on the same. One fails by design, and the two of a docked window lost by a layout cannot be made over the protocol ("What the lane tests found") |
| lane tests written | none but those above has run: three of the debugger's: "What the debugger tests wait for"; thirteen over the shared kits: "What the kit tests wait for"; and thirty-two that read a few things by themselves: "What the other tests wait for". |

**A lane test goes through `Lane` and the helpers' names**, so one that drives the IDE through them alone runs as it is. What
a test itself sends with `c.evaluate` fails with `not ported to the protocol: evaluate ...`, which is the list of what it
still needs: each goes into `lane/edits.mjs`, after which `node --test port/edits.test.mjs` (`TB_DOCS` set, a second, no IDE) says
whether it fits. `` c.evaluate(`executeIdeCommand("<id>")`) `` needs no edit: a rule makes it `c.command`, in every test. An IDE shown or kept, and a lane that shares its IDE, are
refused. `compare-lanes.mjs` takes no lane that names `settings`: the documentation's own runner guards the user's
saved settings for those.

## What the helpers ask of an IDE

On tblaunch 78.0 these run (`operate-*` of `jobs/port-tblaunch.job.json`): `click` on the toolbar's Build, Clean and Restart buttons, `messageBoxes`,
`answerMessageBox` and `notifications`. The rest run against the stand-in alone: 78.0 and 79.0 serve neither `element.*`, `input.*`, `menu.*` nor
`editor.*`, and a helper then throws the IDE's `unsupported`. The stand-in has no Clean, Restart or About command and loads no add-in, so it skips
those cases. tblaunch 83.0 serves `element.*`, `input.*` and `menu.*`, and not `editor.*`. `click` and `pressKey` run on it in the lane tests that agree (an add-in's toolbar buttons, the error panel's, F5 and F8);
`operate.test.mjs` has not run on it yet.
The notification comes from `port/addin/NotifyAddin`, which the job builds. Before a test runs over the helpers on a real IDE, that IDE has to give:

- **The commands** `tbBuild_Start`, `tbBuild_Clean` and `tbCompiler_Restart`. A click on the toolbar's Build, Clean or Restart button is
  `command.execute` here (owner, 2026-12-30: a tool issues commands, and a click is for showing that a button works), and one on a menu of
  the bar is `menu.open` by its text.
- **An add-in's toolbar button** as `addin/<add-in>/<id>`, or `addin//<id>` when the IDE cannot tell whose it is (SPEC.md section 4), with role `button`. A test names the button alone, so the
  helper looks under each add-in of `compiler.get`.
- **The focus in the code editor** after `editor.setCursor` and `editor.setSelection` (SPEC.md section 5.8). The helpers throw when
  `focused` is false.
- **A list view's items** through `element.items` on the element with the add-in's own id.

A tool window's text is put together from its innermost elements, since an element's `text` is its own alone.

**Refused by name**, since only the page can say what they are: the dialogs' `#SAVEBTN` and `#OKBTN`, and `.modalTitleBarCloseBtn`. The
tests that click them need a line each: `samples`, `vb6-import` and `references` have theirs, and `packages` does not yet.

**A test's own `Input.dispatchMouseEvent`** goes to `input.pointer`, one event for one. A key event a test sends itself is refused.

## What the debugger tests wait for

`ide:assert` agrees with CDP on tblaunch 79.0 and BETA 1067 (the unit `assert` of `jobs/port-lanes.job.json`, about 25 s), and `ide:debugger` on 82.0 (the unit `debugger`, about 35 s). `ide:break-into`,
`ide:watches` and `ide:memory` are written and have run on no IDE. `ide:breakpoints` runs on 88.0 (the unit `breakpoints`, about a minute). Beyond what 77.0 serves, each needs `command.*` and `debugger.get`, which 79.0 has, and:

| Test | Also needs |
|---|---|
| `debugger` | `debugger.errorPanel.press`, `input.key` |
| `break-into` | `debugger.addWatch`, `editor.get`, `editor.decorations` |
| `watches` | `debugger.addWatch`, `debugger.watches`, `editor.open`, `editor.setCursor`, `input.key` |
| `breakpoints` | `editor.*`, `input.key`, `language.pending`, `test.holdResponse` on the `language` channel, `test.responseHeld` and `test.releaseResponses` |
| `memory` | `debugger.memory.*` of protocol 1.6, `menu.*`, `layout.get` |

**Two cases of `breakpoints` fail by design**, with `not ported to the protocol: ...`: "F9 that clears ..." and "F9 that sets ...", each with
Ctrl+S before its change is sent. They run two commands in one task of the page, so that the page's timer cannot fire between them. `LEFT` in
`edits.mjs` names the line.

**`wait.idle`'s `editor` does not wait for F9 in tblaunch**: up to 88.0 a change that holds breakpoints alone is no edit to it (`wrapLanguage` of its `DebugHook.twin`), where SPEC.md section 6 has it as one (DESIGN.md decision 62). A save right after that wait
can overtake the change, and the breakpoint is back after a restart. So the port waits after F9 until `language.pending` counts no request but a held one, after a pause, since the page sends the change from a timer.

Read from SPEC.md, and seen on no IDE:

- a call stack frame's `text` is the procedure's name alone (`Main`), as the page's frame has it;
- the line stopped on has the page's class `activeDebugLineClass` in `editor.decorations`' `classes`, whose names SPEC.md leaves to the IDE;
- `debugger.memory.show` answers `valid: true`, with the rows as they were, for the names whose value the page cannot turn into an address (`memory`'s
  `d`, `flag` and `udt`: the page throws and marks nothing);
- `debugger.memory.get`'s `address` is the cell the page gives the focus to;
- `language.pending` counts an answer that `test.holdResponse` holds (tblaunch 88.0 does so).

**An evaluation that ends the program with an access violation** (`? 1` at a stop inside `DoEvents`, as in `break-into`), on tblaunch 79.0, 32-bit, and
BETA 1067: `console.execute` answers at once, with `paused: false`, `reason: null` and the `runtime error ... NATIVE EXCEPTION: ACCESS_VIOLATION` line in
`lines`. The exception's own report, the second such line, comes after the answer as `console.line`. `debugger.get` then gives `paused: false`,
`running: false` and an empty call stack, where the page stays in break mode. So `edits.mjs` has `crashed()` of `break-into` assert `paused` false and
an empty call stack, and one line marked, whichever it is. That the mark, the package's file and an enabled Stop stay, as in the page, has been seen on
no IDE over the protocol. `compiler.restart` puts the IDE right for the next run.

## What the kit tests wait for

`ide:starting`, `ide:building`, `ide:building-hklm`, `ide:building-llvm-box`, `ide:build-path-appdata`, `ide:projects-loss`,
`ide:projects-import-crash`, `ide:projects-import-lf`, `ide:projects`, `ide:projects-linked`, `ide:linked-watch`, `ide:troubleshooting` and `addin:designers` (thirteen tests, `linked-watch-import` and so on) are written and
have run on no IDE. `troubleshooting-missing` is about the files
that twinBASIC.exe's own host misses, which another IDE's host does not have.

| Test | Needs of an IDE |
|---|---|
| all | `dialog.*` with the pickers, `network.requested`, `shell.requested`, `wait.idle` for `licence` and `unlocked`, `command.*` |
| `build-path-appdata` | nothing more. The first to try |
| `building-hklm` | a box answered before `ready` (protocol 1.7); `project.settings` |
| `building-llvm-box` | the Compiling... box in `dialog.list`, `dialog.closed`, `ide.get`'s `locked` |
| `building` | `menu.*`, `input.*`, `dialog.startPage`, `project.get`, `project.settings`, a picker's `fileName` (1.7) |
| `projects-import-crash`, `projects-import-lf`, `projects-loss` | `explorer.*`, `menu.items`, `input.*`, `editor.tabs`, `project.files`, `project.readFile`; `projects-loss` also `element.*` with the state `dropTarget` (1.7), `project.open` |
| `starting` | `dialog.startPage` with `section` and `focused` (1.7), `element.*`, `input.*`, `clipboard.set`, `registry.changed`, `project.import`, `project.opening` with `projectOpens: "hold"`, and `configure`'s `recents` and `firstRun` |
| `projects`, `projects-linked`, `linked-watch` | what `projects-loss` needs but `dropTarget`, which `projects` alone needs of them, and `editor.text`. `projects`: `explorer.setMode` and the object view's rows, `dialog.close`, `ide.internalError`. The other two: a row's `linked` and `missing` (1.8), an element of role `tooltip`, a submenu's `checked`, and the Hex Editor add-in loaded |
| `troubleshooting` | `editor.*`, `input.*`, `menu.*`, `project.get` with `traceMode`, `compiler.setTarget` to `nocompile`, `debugger.get`, `element.*`; and a linked package read from the APPDATA of its environment |
| `designers` | `explorer.*`, `menu.items`, `input.*`, `editor.*` with a tab's `closeBounds`, `element.*`, `designer.get` with kind `custom`, `designer.toolbox` with an add-in's items as its tiles |

**What the edits of `troubleshooting` and `designers` take for granted**, read from SPEC.md and seen on no IDE:

- an alert of the page's is a box with one button in `dialog.list`, up until it is answered;
- the box titled `shutdown` that a missing linked package gives is a native `messageBox`. `compiler.get` waits while it is up, so the badge is then
  that of the last `compiler.services`;
- no error report is sent, and one that the IDE would send comes as `network.requested`;
- an add-in's designer is an element of role `designer` whose descendants show its texts, `designer.get`'s `file` is `null` for one that
  `Editors.Open` was given, and a tab's `dirty` is the mark it shows;
- the selected item of the TOOLBOX has the state `selected`, on the element at the middle of its tile or on one that holds it and is no larger.

**Whether a file is linked, and whether it is missing on disk**, is `linked` and `missing` of its row in `explorer.get` (`linkState` of `lane/kit.mjs`). The two icons
of the row are not checked.

**The guard** that each kit puts in the page is `guard()` of `lane/kit.mjs`: the IDE's events, and an answer to each picker as it opens. A
fresh page of `starting-kit` is a new IDE, so `ide:starting` starts about 35 of them.

**20 cases fail by design**, with `not ported to the protocol: ...`, and `KIT_LEFT` in `kit-edits.mjs` names their lines: the six of `building` on Package Publishing,
which set the page's variables; the one of `building-llvm-box` that opens a second box from the page; and nine of `starting`: four on the marks in a search row, one that
clicks the dialog's description line, and four on `--no-save-ide-settings`. Two more are of `troubleshooting`: the restart with the
page's DevTools open, and the IDE started with `--debug`. Two are of `designers`: what the page keeps of each registration, and the icons of the Project
Explorer's rows. The control beside the four on `--no-save-ide-settings`, on the build target, means nothing in a run without that flag.

**Two checks went with the page's own state**, the variables `g_UseLastMassagedSettings` and `g_IsLoadingVBP` of `starting`, whose effects its tests check beside them.

**With `troubleshooting` and `designers`** went the title bar's tooltip, a tab's icon, and whether the page holds a file changed apart from its tab's mark. That last
one is still seen, since closing the tab asks about the changes or does not.

**Three more went with `projects`**: the HTML that Copy of a file puts on the clipboard, since the private clipboard holds text alone; the name that an imported type library has in
Project Settings before they are saved, whose row is still checked; and the click on Toggle file view, for which `explorer.setMode` stands. An alert of the page's is
taken for a box with one button (`alerts`), its text without the word `alert`. All of this has been seen on no IDE.

**The damaged project of `projects-loss` never finishes loading**, so its IDE starts with no project and opens it with `project.open`.

## The References page

What tblaunch 81.0 gave of it, on BETA 1067, and what `openReferences` and `tickReference` of `lane/kit.mjs` rely on:

- **A dialog's `handle` in `dialog.list` was no element's**, and could name another one, such as a hidden menu. From 82.0 it is its element's, as SPEC.md section 5.5 says. `rootOfDialog` of `lane/kit.mjs` finds the element by its role `dialog` and its bounds, and every helper that looks inside a dialog goes through it.
- **The tick box was a `panel` with no text and no state**, the first element of its row, 46 pixels wide. From 82.0 it is a `checkBox` with `checked`, as SPEC.md section 4 says. A press on it ticks the package. The one `checkBox` of a row is another column's (ActiveX controls), far to the right, so `tickRow`
  takes a check box to the left of the row's label alone, and the row's first element when there is none.
- **The lists arrive one after another**, over 2 to 5 s: the box is up with nothing drawn, then come the project's own references, then the 4,000 elements of the COM
  references, hidden. The page counts as loaded once it is drawn and has not changed for 2 s.
- The list that is not chosen is in the tree, not `visible`.
- **The references ticked and not applied yet have no counterpart.** `project.settings` gives them once applied, so the tests compare them there, by `id`: the first Apply
  writes other names for the references that were there.

## What the lane tests found

On tblaunch 87.0, 32-bit, and BETA 1067 (2027-01-01; the commits and the tag `0.59.2` of that day say 86.0, by mistake):

- **A docked tool window is lost by a layout only where it is docked at the outermost level**, as the layout is that `addin:toolwindow-layouts` writes into the page. Docked beside the DEBUG CONSOLE, it is closed, its add-in told, and made again,
  over CDP too. `layout.dock`, as a person's drop, puts a panel beside another (beside the toolbar too), so the two cases of a docked window fail over the protocol, and neither side is wrong. BUGS-TO-REPORT.md of the documentation has the window lost wherever it is docked.
- **An element that an add-in gave an id is `toolWindow/<window>/<id>` in tblaunch**, where the port looked for `<window>/<id>`. SPEC.md section 4 says "prefixed by its tool window's id", which can be read either way. `ownId` of `protocol-operate.mjs` takes both.
- **The buttons of the FIND / REPLACE panel are labels in something that is clicked**, not of role `button`, and stand level with its boxes: `clickFindPanel` of `lane/kit.mjs`.
- **A press at the code editor's right edge moves no caret**, though `element.hitTest` gives the editor there; the minimap is the likely reason. `clearPointOnLine` takes the point nearest to the text.
- **`element.click` of a target that is partly hidden and whose centre something else covers**, as the edge that resizes a tool window, is `covered` with no scroll, though `element.scrollIntoView` brings it into view. The library scrolls it from 0.59.2 (`TryAim` of `IaInput.twin`), and `sample10` passes whole on tblaunch 88.0, which has that.

## What the other tests wait for

Thirty-three tests, with their edits in `lane/page-edits.mjs`, `addin:help`'s in `lane/help-edits.mjs`, `addin:menus`' in `lane/menus-edits.mjs` and `ide:customising`'s in `lane/customising-edits.mjs`, written and run on no IDE, but for `ide:packages`, `addin:keys`, `ide:hover-values`, `addin:integration-toggle`, the P16 cases of `addin:widgets`, and the eight of tblaunch 87.0 above:

| Test | Needs of an IDE |
|---|---|
| `ide:debugging` | `editor.*` with `editor.replace`, `editor.decorations` and `editor.widgets`, `debugger.get`, `debugger.variables`, `debugger.errorPanel.press`, `console.execute`, `layout.get`, `element.*` with the rows of the VARIABLES panel and the box that edits a value there, `input.*`, `shell.requested` |
| `ide:forms` | `designer.get` with `locked` (1.13), `designer.properties`, `designer.toolbox`, `editor.open` of a designer's file, `editor.tabs` with a tab's `closeBounds`, `project.readFile`, `project.files`, `explorer.*`, `menu.*`, `input.*`, `dialog.*`, `layout.get`, `notification.list`, `element.*` with the zoom box, the boxes of PROPERTIES, the rows of HISTORY and the tooltips |
| `ide:customising` | `theme.get` with `colours`, and custom themes read from the APPDATA of its environment; `menu.items` with `checked`, `menu.close`, the commands `tbThemes_ShowList`, `tbKeyboardShortcuts_ShowManageKeyboardShortcuts` and `tbPanels_ShowManagePanelLayouts`; `dialog.list`, `dialog.answer`, `dialog.opened` for the page's alerts, `notification.shown`, `ide.internalError`, `element.*` in a dialog with a button's `enabled`, `element.hitTest`, `input.*`, `keymap.get`, `layout.get` with `saved` |
| `ide:drag-drop-option` | `editor.open`, `element.tree` with the EDITOR panel's header, `input.pointer`, `menu.items` with `checked`, `menu.close`, `options.get` |
| `ide:export` | `project.settings`, `project.setSettings`, `project.export`, `element.tree` with the console's drawn rows |
| `ide:completion-before-edit` | `editor.open`, `editor.text`, `test.compilerEndpoints` with a `language` channel that asks for no key |
| `ide:folding-before-breakpoint` | what `completion-before-edit` needs, and `editor.setCursor`, `input.key`, and `compiler.tap` with `compiler.tapDetail` |
| `ide:hover-description` | `language.hover`, `editor.open`, `editor.revealLine`, `editor.positionRect`, `editor.widgets`, `input.pointer`. It agrees with CDP whole on tblaunch 87.0, 32-bit, and BETA 1067 (2027-01-01; the unit `hover-description`) |
| `ide:completion-row-zero` | `editor.*` with `editor.widgets`, `input.key`, `input.text`, `language.completion` with `lazy`. It agrees with CDP whole on tblaunch 87.0, 32-bit, and BETA 1067 (2027-01-01; the unit `completion-row-zero`) |
| `ide:code-find` | what `quick-find-keys` needs but `editor.setText` and `editor.command`, and `editor.revealLine`, `editor.positionRect`, `element.hitTest`, `dialog.opened` for the page's alerts, the panel's options with `checked` and `enabled`, and Quick Find's toggles and the count of its matches |
| `ide:console-completion` | what `console-space` needs but `options.set` |
| `ide:console-space` | `console.input`, `language.pending`, `options.set`, `editor.open`, `editor.setCursor`, `editor.get`, `layout.get`, `element.find` and `element.click` on the console's input, `input.key`, `input.text`, `debugger.get` |
| `ide:hover-values` | `editor.open`, `editor.setCursor`, `editor.positionRect`, `editor.revealLine`, `editor.decorations`, `editor.widgets`, `input.pointer`, `input.key`, `debugger.get`. It agrees with CDP whole on tblaunch 85.0, 32-bit, and BETA 1067 (2027-01-01; the unit `hover-values`) |
| `ide:language` | `editor.open`, `editor.setCursor`, `editor.get`, `editor.decorations`, `input.key`, `input.text`, `menu.bar`, `menu.open`, `menu.invoke`, `options.get`, `problems.get`, and the language packs of its environment's APPDATA read beside the install's |
| `ide:object-browser` | `element.tree`, `element.click` and `element.items` with the Object Browser's lists, `dialog.list` and `dialog.setField` with its box Project / Library as a field, `menu.*`, `input.*`, the private clipboard, `registry.read`, and `editor.open`, `editor.get`, `editor.text`, `editor.setCursor`, `editor.setSelection`, `editor.positionRect` |
| `ide:packages` | `dialog.queueAnswer` with the picker `openPackage`, `compiler.tap` with `compiler.tapDetail`, `element.*` with the References page's ticks, `project.files`, `project.get`, `editor.open`, `editor.setText`. It agrees with CDP whole on tblaunch 85.0, 32-bit, and BETA 1067 (2027-01-01; the unit `packages` of `jobs/port-lanes.job.json`, about two minutes) |
| `ide:quick-find-keys` | `editor.*` with `selections` (1.11), `editor.command` and `editor.setText`, `input.*`, `layout.get`, `element.*` with the boxes and buttons of Quick Find inside the code editor, `dialog.*` |
| `ide:samples` | `editor.open`, `editor.setCursor`, `input.key`, and `dialog.*` with the rows of Project Settings among a dialog's `fields` |
| `ide:vb6-import` | `dialog.*` with the pickers `openProjectVBP` and `saveProjectAs`, `dialog.startPage`, `element.tree`, `element.click`, `input.key`, `project.get`, `project.files`, `compiler.get`'s `services` |
| `ide:zoom` | `options.get`, `ide.get`'s `zoom`, `capture.text`, `menu.bar`, `element.find` by `command`, `input.key` with the keypad's codes, `registry.changed`, `dialog.*` |
| `addin:symbols` | `editor.open`, `language.hover`, `language.definition`, `language.signatureHelp` and `language.completion` of protocol 1.10, `project.files` with the packages' sources. It agrees with CDP whole on tblaunch 87.0, 32-bit, and BETA 1067 (2027-01-01; the unit `symbols`) |
| `addin:console-colour` | `console.lines`, `layout.get`, `layout.float`, `capture.text` with a run's `colour` (1.10), `project.get` with `traceMode`, `element.click` |
| `addin:panes` | `web.frames`, and `web.devtools` with `DOM.*`, `CSS.getComputedStyleForNode` and `Page.getLayoutMetrics`; `ide.setNetwork` with `networkAllow` (1.15), `ide.internalError`, `toolWindow.list`, `element.*` with an add-in's own ids and the frame's `focused`, `capture.text` of an element, `input.pointer` with the wheel, `input.key`, `theme.get` |
| `addin:reload` | `element.find`, `element.tree`, `toolWindow.list`, `input.key` |
| `addin:keys` | `element.tree` with the status bar and its fields, `input.pointer`, `input.key`, `menu.items`, `editor.open`, `editor.setCursor`, `editor.get`, `editor.text`, `editor.setText`, `editor.widgets` with `expanded` (1.12). It agrees with CDP whole on tblaunch 85.0, 32-bit, and BETA 1067 (2027-01-01; the unit `keys`, about half a minute). The lane `keys-help` names `settings`, so `compare-lanes.mjs` does not take it |
| `addin:integration` | what `integration-toggle` needs, and `editor.replace`, `capture.text`, `options.get` and `options.set` with the option `aiModels`, `layout.get` with `z`, `toolWindow.list`, `element.tree`, `dialog.opened` for the page's alerts; `ide.setNetwork` with `networkAllow` (1.15); and the CodeLens entries as links in the code editor (1.14) |
| `addin:integration-toggle` | `editor.open`, `editor.command` with its error of 1.10, `editor.positionRect`, `editor.widgets`, `input.pointer`, `element.click`. It agrees with CDP whole on tblaunch 85.0, 32-bit, and BETA 1067 (2027-01-01; the unit `integration-toggle`, a minute and a half) |
| `addin:sample15` | `toolWindow.list`, `element.*` with `element.items`, `input.text`, `editor.get`. Its lane names `settings`, so `compare-lanes.mjs` does not take it yet |
| `addin:help` | what `panes` needs, with the frame's `host` and `Emulation.setEmulatedMedia`, and `capture.raster`, `theme.get` with `colours`, `layout.float`, `layout.set` and `layout.reset`, `window.get` and `window.setClientSize`, `editor.widgets`, `editor.setSelection`, `notification.list`, `shell.requested`, `options.get`, `compiler.restart`, `dialog.list` with the elements of Manage Panel Layouts, and the states `pressed`. Its lanes, `help` and `help-offline`, name `settings`, so `compare-lanes.mjs` does not take them yet |
| `addin:menus` | `menu.bar`, `menu.items` with an add-in's entries and their `checked`, `menu.close`, `element.find` by the role `menu` and by an add-in's own ids, `explorer.get`, `explorer.reveal`, `explorer.expand`, `input.*` with the right button, `project.files`, `project.readFile`, `notification.shown`, the command `tbThemes_ShowList`, `theme.get` with `colours`, `capture.raster` with a menu open, `capture.text` with a run's `colour` |
| `addin:ico-cur` | `editor.open` of a file that an add-in's designer opens, `editor.tabs`, `editor.get`, `designer.get`, `element.find`, `element.tree` |
| `addin:widgets` | `editor.open`, `editor.setCursor`, `editor.positionRect`, `editor.widgets` with the add-ins' widgets, `element.tree` under a widget's `root`, `input.key`, `input.pointer`. Its P16 cases agree with CDP on the same (the unit `widgets`, with `--cases`) |
| `addin:toolwindow-layouts` | `layout.*`, `toolWindow.list`, `element.tree`, `element.click`, `input.pointer`, `input.key`, `dialog.list`, `dialog.setField`, and the command `tbPanels_SaveCurrentPanelLayoutAs` |

**What these edits take for granted**, read from SPEC.md and seen on no IDE:

- a completion row's `kind` is `variable` and its `detail` the type, `""` where the list shows none (tblaunch 87.0 gives it so);
- a console line is one run of `capture.text`, or its text is the end of one; the pane is titled `DEBUG CONSOLE`, and floated 700 pixels high it draws them all;
- an export that fails is `refused`, and `project.setSettings` takes the settings whole;
- the ... icon of the EDITOR panel's header is a `button` with no name, text or command, level with the title `EDITOR 1` and under the same element, as tblaunch's sources give it (`panelMenuIcon`);
- the option of Drag And Drop Selection is named `monaco.dragAndDrop`, as the page names it;
- an add-in's toolbar button has its caption as `name`;
- a panel layout: the panel of a tool window has the window's title; `layout.reset` applies the default layout as Window > Panel Layouts does; the box that asks
  for a layout's name takes Enter after `dialog.setField`; and `layout.float` keeps no place for the window, so that it takes the add-in's suggested size when it is shown again;
- a tool window that the IDE has lost is still in `toolWindow.list`, with the same `root`, which `element.tree` of the IDE's window no longer holds, though it holds that of a hidden one;
- `editor.open` of an `.ico` or a `.cur` file opens the add-in's designer that registered itself for it, as a double-click does, and its status line is in the text of the element of role `designer`;
- a row of Project Settings is a field of its dialog whose `label` begins with the row's caption, drawn or scrolled out of view; that of Startup Object is a `combo` whose `value` is
  `Default: (none)` when the project names none, and takes `(none)`;
- the card Import from VBP... shows its name as a text of its own, and a double-click on it opens the picker `openProjectVBP`; `#OKBTN` of New Project Options is its button Continue; and
  `project.get`'s `path` is the file the picker `saveProjectAs` was given, as it was written;
- Quick Find's boxes are elements of role `textBox` inside the one of role `editor`, named `Find` and `Replace`, and its button's name begins with `Replace All`; `closeFindWidget` closes it.
  tblaunch gives these from 83.0 on; 82.0 gives no element inside the code editor but the caret and the error panel;
- the console's input is the lowest `textBox` in the pane titled `DEBUG CONSOLE`, and a click gives it the focus;
- `language.pending` counts the requests that the console makes for its list, each made within 50 ms of its key. An IDE that leaves them out would have the test type on before the list has come;
- `menu.bar` has the IDE's eleven menus first, in the page's order, File to Help, and an add-in's after them, so `ide:language` knows a menu by its place when a pack has changed its caption;
- `editor.decorations` gives a line one `marker`, and of the two errors on one line of `ide:language` either may be it, with the code before the message or without. So the messages are read from `problems.get`, and
  each mark is checked to be one of its own line's. The rows that the panel draws are not read;
- the tap gives a `textDocument/didChangeV2` its header alone as `params`: `contentChanges` is `null` for a change with no text, and `""` for one whose text follows the header;
- the debugger's hover over a value is `editor.widgets`' `hover`, its `text` with the three spaces that the page shows after a name (`b:   255  (&HFF)`);
- Ctrl+Space asks for the console's list. `console-completion` cannot see that it asked, as the page's test does: a list that has not opened within 500 ms of the last answer counts as none. Its text is
  typed, where the page's test sets it, with Escape before each space, which leaves the list closed;
- the option of the IntelliSense mode is named `intellisenseMode`, as the page names it, with the value `MODERN`;
- an option or a scope of the FIND / REPLACE panel is a `checkBox`, a radio button too, with its caption as `name` or as a label level with it, the nearest box to the label being its own; and a greyed one is not `enabled`;
- Quick Find's toggles are of role `checkBox`, their names beginning `Use Regular Expression` and `Match Case`, and what it says of its matches is one element's text, `? of 3`, `1 of 3` or `No results`;
- the page's `alert`, which tblaunch accepts at once, comes as `dialog.opened` with a native `messageBox`, so `pageAlerts` reads the event (tblaunch's contract, section 2.8). `alerts` of the kits reads
  `dialog.list` instead, for a box that stays up, so on tblaunch it would miss these: to settle when a kit test first runs there;
- a box of the FIND / REPLACE panel comes after its label (`Find What:`, `Replace With:`) in the element tree. It is read while the panel shows, where the page's test reads it once closed;
- `ide.get`'s `zoom` is the IDE Font Size divided by 13; the menu bar's text is drawn at the IDE Font Size, in pixels at 1x, and its first item is one run of `capture.text`; and the
  options are saved as the value `GENERAL`, one `registry.changed` for each save;
- a click on a package's tick changes that row's `checked` alone, and neither the other rows nor their order. The page's working copy of the references, which `packages` compares over CDP after each click, has no
  counterpart, so `toggleReference` compares the rows shown;
- in the Object Browser, each list is an element of role `list` with the page's name (`Components`, `Members`, `Search results`), which has the focus after a click in it; a row has the state `selected`, and its glyph, its name and the text at
  its right are elements of its own; Browse, Results and Aa have the state `pressed` while they are on (SPEC.md section 4); and the open filter or sort list is the last thing in the window;
- a code editor that takes no typing has the state `readOnly`, and Monaco's box for Rename Symbol is a `textBox` inside the editor;
- a press where the status bar is empty takes the focus from everything (`focusNothing`), and Monaco's command palette takes it from the code editor;
- the VARIABLES pane holds one element of role `tree`, whose rows are `treeItem`s with a `text` that begins with the variable's name, and no letter or digit right after it; the box that edits a value is the only `textBox` in the pane, and
  End, then Shift+Home, select what it holds;
- `debugger.variables` gives a value as the panel draws it, a wrong one until the next refresh included, and asking for it neither refreshes the panel nor closes the box that edits a value;
- `console.execute` at a pause adds the line entered to the console first, as `? s`, and then what it prints;
- `shell.requested`'s `command` is the whole command line that the page gives its `root.Shell`, unencoded (`cmd.exe /c start "link" "https://..."`);
- `designer.get` gives a control's `Left`, `Top`, `Width` and `Height` in twips, 15 to a pixel, as PROPERTIES shows them, and at once after a command that moves controls and records no change;
- `project.readFile` of a form's open file gives the form as a save would write it, without the changes that the designer shows and has not sent;
- `designer.get` lists no control for the form itself, so the form is taken as selected when no control is, and its place is reckoned from a control on it (`formBounds`);
- the designer's zoom box is a `comboBox` whose `value` is the zoom in per cent, `element.items` gives its choices, and a second click closes its list and leaves it the focus. By tblaunch's sources, 83.0 gives the value and the choices;
- a box of PROPERTIES is a `textBox`, `comboBox` or `checkBox` level with its name and right of it, and a value's `title` is shown as an element of role `tooltip`;
- a double-click on a file's row opens a read-only designer file, and one with bad JSON, as far as the IDE goes (`openRow`), where `editor.open` may refuse or wait;
- the words that a hover shows in bold are a run of their own in `capture.text`, with a `weight` of 600 or more, and the lines it shows are runs inside its `bounds` (`hoverRuns`);
- the AI models are the option `aiModels`, whose value is the list itself where its default is a list, as the page declares it, and the list's JSON in base64 where its default is a string. The page restarts the
  compiler by itself when they change, so `setAiModels` waits for a new `pid`, and the test restarts the compiler only when none comes;
- **the default `network: "record"` fails a request to a server of the test's own too**, since SPEC.md makes no exception for this machine. So `panes`, whose tool window shows a page of the test's, and `integration`,
  whose AI service is the test's, name that server's origin in `networkAllow` of `ide.setNetwork` once their IDE is open (`allowServer`, protocol 1.15). The IDE's other requests are still recorded, and fail;
- `web.devtools` answers for the frame's own document, also when the frame shares the IDE page's process: `DOM.getDocument` is the frame's page, and a box model and a scroll position are in the frame's coordinates;
- an exception that the page's own script does not catch is `ide.internalError`, with the browser's text as its `message`;
- the frame in a tool window has the add-in's id for it, and is `focused` while the keyboard focus is in its page; a tool window's `root` has the place of its content;
- a tool window that was given no id has the id `""`, and its elements the ids `/<id>`;
- a tool window whose add-in is gone keeps the add-in's elements, not `visible`, beside the text `(currently unavailable)`;
- `menu.bar` and `menu.items` leave out what an add-in has hidden, or give it no `bounds`, and a separator counts as drawn, with `bounds` or without;
- an add-in's entry with `Checked = True` has `checked: true`. By tblaunch's `plan/PLAN-menus.md` (fact 6), 83.0 does not tell an add-in's tick from another picture, so `addin:menus`' case on an entry's looks fails there until it does;
- an open menu is an element of role `menu`, whose `bounds` begin where the menu does;
- `theme.get` gives `MenuBackColor` by that name, and for a custom theme the `group` of the base that is applied, also where the theme list says `(undefined)`;
- `keymap.get` has no `custom` group in an IDE whose registry tree starts empty, and a group added in the dialog is `active` once saved;
- a custom theme chosen again is applied with the text that Reload from disk last read.

**`hover.mjs`**, which `integration`, `widgets` and `help` share, is edited whole: a link in a hover, or in an add-in's widget, is an element of role `link` (1.10).

**The References page's ticks**: an embedded package that is ticked has a second tick, in the column Location, so a row's own is the leftmost. In Enabled Libraries the tick shares its cell with the grip that the row is dragged by, and tblaunch 85.0
gives that cell as a `panel` with no `checked`; `packageRows` of `lane/kit.mjs` takes such a row as ticked, since the list has the enabled references alone, and expects it gone after an untick.

**In `zoom` a save counts only when it reaches the registry tree**: one that writes the value already there may raise no event, so "a press at 8px saves nothing" is weaker than over CDP,
where each call of the page's `saveIDEOptions` counts. The width of the page's scroll bar, which the test reports and does not check, is gone.

**Checks that went with the page's own state**: the string that the page keeps for TB0022 once it has read the pack, in `language`, whose message shows the same cut; the add-ins' shortcuts by name in `reload`, where the key is pressed beside each; the ids of the commands that
the page keeps, in `integration-toggle`; and in `completion-row-zero` a row's lazy index and whether it was asked for, so the row is known as the one with no type. In `console-colour` a line's `kind`, `ide`, stands for the
class the page gives it.

**One case of `toolwindow-layouts` fails by design**, with `not ported to the protocol: ...`: the control that writes `floatingToolWindowsData`, the place the page keeps for a
floating window (`LEFT` in `edits.mjs`). The checks that no such place was written went with it. The test makes its layouts as a user does: it shows the window, floats or docks it, saves the
layout, hides the window and applies the default layout, which has the add-in make the window again. The docked layout has the window at the right of the DEBUG CONSOLE.

**Two cases of `addin:panes` fail by design**, with `not ported to the protocol: ...` (`LEFT` in `edits.mjs`), both P4's: the inline handlers of the add-in's HTML set variables in the IDE's own page, and an element's `onclick` is read there. The
first checks that the HTML is drawn before it fails, and the second that the add-in is told of no error. The other eleven are whole. With them went the CSS `display` that the page gives a tool window's root; that the window shows, and that the
frame fills it, are checked. The frame is scrolled back by the wheel, and the page's colour scheme is read from the background that its style sheet gives it in dark mode.

**`addin:help`**, 97 cases, runs to its end but for seven, which fail by design with `not ported to the protocol: ...` (`HELP_LEFT` in `help-edits.mjs`), each after what it can check:

- the click over a page of another site, since nothing sets the `src` of an add-in's frame;
- the three on the page-side fixes: whether a fix is in the IDE's page is a variable there. The boxes are checked first, and left ticked;
- Ctrl+F in Manage Keyboard Shortcuts, whole: the selection in a text area is not given;
- All packages from the hidden pane, since a click needs what shows. That the pane follows the window is checked;
- the docked pane under a layout with no record of the add-in's, since a layout saved through the IDE has one.

**The detached window stays on DevTools.** It is a form of the add-in's own with a WebView2, outside the IDE, and the add-in opens that control's port for the test. `OWN_WINDOW` in `edits.mjs` names those connections (`win`, `docs`, `conn`),
so that `edits.test.mjs` does not take their lines for the IDE's page. With `addin:help` went: the gear's `aria-expanded`, its stroke and its font; the paddings of the pane's header; and whether the scroll bar of the results shows, for which the rows
that do not fit stand. The status of a page is asked from the test, a link of the page's breadcrumbs is clicked where the page was sent elsewhere by script, and Tab moves the focus from the gear to the first box. It takes for granted:

- `theme.get` names its colours as the page's properties without `--theme` (`GeneralPanelBackColor`);
- the frame's `bounds` in `web.frames` are where its page begins, and `DOM.getDocument` gives a `documentURL` with its fragment, and another `backendNodeId` for each document;
- the bounds of a tool window's panel include its header, and those of its `root` do not;
- `window.get`'s `bounds` begin where the client area does, and every display has one scale;
- in the offline lane the network is `on`, since the port of the add-in's server is not known before it starts.

**In `ide:customising`**, whole, no case fails by design:

- the page's count of the themes it expects and has loaded went, and so did the text it holds of each. That Reload from disk has read a file it does not apply is seen at the end, when the theme is chosen again and has the edit;
- the page's heartbeat is `heartbeat` of `lane/customising.mjs`: `element.hitTest`, which the UI has to answer, over and over, and the longest time one took;
- whether Save Changes is greyed is read from its element. By tblaunch's `BoxHook.twin`, 85.0 gives each button of the box on top as `enabled` in `dialog.list`, greyed or not.

**In `addin:menus`**, whole, no case fails by design. What went with the page's own state:

- its table of each add-in's entries, in the case on `Menus.RemoveAllAddedEntries`. The bar, and the entries of the File menu and of the Project Explorer's menu, are still compared before and after;
- six of the eight `--themeAddin*` values on a tool window. The probe's box is drawn in two of them, its background and its text, which are read from a capture. `theme.get` gives all eight of the theme's own;
- the picture's data. The probe's picture is a square of `#238BE6`, so the test looks for that colour in the item, and for none of it in the ticked one, whose picture the tick replaces;
- what is selected in the box that names a new file. A name typed there replaces it and leaves the extension, which is checked.

**The three cases P17 of `addin:widgets` fail by design**, with `not ported to the protocol: ...`: they register a hover provider in the page by JavaScript, as an add-in could, and nothing runs in the IDE through the
protocol. The first checks the IDE's own hover before it fails. The three cases P16, on the widgets that an add-in adds through its API, are whole.

**In `debugging`**, by tblaunch's sources, 83.0 gives no element inside a tree's row. The box that edits a value (`renameInput` in the page) may be drawn in the row, and then `variableBox` of `lane/kit.mjs` finds none, and the six cases that
double-click a row fail. The same holds for the box that renames a row of the Project Explorer (`textBoxFocused`, `focusedBox`). Its session was sent word of this on 2027-01-01, and its uncommitted sources for contract 84 list that box (`textBox`) as the one element inside a row.

**In `forms`**, the designer's own messages to the IDE (`onChanged`, `onSignificantChange`) have no counterpart. The tests read beside them whether the tab is marked as changed, the form as the IDE holds it, and what Ctrl+Z
does. With them went the count of two changes for two presses of Up Arrow in the zoom box. What Ctrl+A selects in a PROPERTIES box is seen from a letter typed after it.

**`object-browser` on tblaunch 89.0**: 18 of 22 cases agree with CDP, the copy button's over the private clipboard among them. The other four stop at `obSetLibrary`: the dialog's `fields` has no Project / Library, since tblaunch
gives a field only to a box with one text to fill (`PageBoxes.twin`), and `dialog.setField` is how SPEC.md section 5.5 has a `combo` chosen. `element.items` gives the libraries. What those cases do after that step has run on no IDE over the protocol.

**In `object-browser`**, whether a row is in italics has no counterpart: the base class's name beside it, which is checked, says the same. By tblaunch's sources, 83.0 gives the rows and the parts of the Object Browser as elements, but not its lists,
a row's `selected`, a button's `pressed`, or an editor's `readOnly`. Its session was sent word of these on 2027-01-01.

**In `addin:keys`**, the check that the IDE keeps the names of the add-ins' shortcuts in lower case went with the page's table of them.

**`addin:datasheet-copyevent` and `addin:datasheet` cannot be ported while their probe add-in stays as it is.** The tests give the add-in each command in a property that they
write on an element of its tool window (`probeCmd`, `probeInfo`, `probeRows`), and then click a button that is not displayed. The protocol writes no property, and clicks
only what shows. `port/handover/datasheet-probe.patch` gives the probe a text box and a button, so that `input.text` and `element.click` give the same commands. A click there takes the
focus from the grid. The probe's `state` command already prints the datasheet's state and its last error. The probe is the documentation repository's (`test/addin/probes/datasheet`). The control of `datasheet-copyevent`, which
reads the source of the page's `copyEvent`, has no counterpart.

## The help add-in's two editors

**`ide:keyeditor` and `ide:layouteditor` are not ported, and cannot be as they are.** Each runs a script of the help add-in's (`add-in/Resources/SCRIPTS/keyeditor.js`, `layouteditor.js`) in the IDE's page with `c.evaluate`, and tests what
the script draws in Manage Keyboard Shortcuts or Manage Panel Layouts. The protocol runs no code in the IDE. The owner wants nothing for the two editors in the library, and a client that goes through a dialog's controls whoever put them there:
protocol 1.16 and `controls.mjs`. Whether the tests are ported over that, or stay on DevTools, is open. By the sources, such a port would be:

- the lane builds the help add-in and loads it, and the add-in puts its editors in by itself, since their settings are on by default. They are in the real registry (`tbDocsHelp`), so `compare-lanes.mjs` refuses the lane as it is;
- the test's groups are seeded in the registry tree before the start, `CUSTOM_KEYBOARD_SHORTCUT_GROUPS` and the active ones, whose format has still to be found;
- a key's tooltip says where it comes from, whether the group removed it, and what it conflicts with, so no colour is read. A row that can be opened has `role="button"` and `aria-expanded`; one of the built-in group has no role;
- a change replaces all the rows of the shortcut editor, and each changed part of the layout editor, with new elements, so the old handles are `stale`;
- the checks on the script's own variables, and that it does not stack when it runs twice, would go.

It needs an IDE that follows protocol 1.16 and is drawn as a web page.

## Differences that stay

- **`ide:build-and-exit-silent`** has nothing to port. It runs twinBASIC.exe's own `--buildAndExit32`, with no IDE to operate.
- **`addin:ideserver`** has nothing to port. It asks how the web server of the IDE's page serves the files under the install's `ide` folder, and what a frame on that page's
  origin can reach. That server is part of an IDE drawn as a web page, no call of the protocol names it, and `test.compilerEndpoints` lists the main compiler's channels alone.
- **`ide:typing-after-open`** has nothing to port. It types within 700 ms of an open, while the page still puts the cursor back, and
  `editor.open` answers only once that has ended.
- **The error panel's label `DESCRIPTION:`** is the page's drawing. `debugger.get` gives the header and the text, so `ide:debugger` checks those.
- **`ide:drag-drop-option`** compares the IDE's option with the code editor's own `dragAndDrop`, which the protocol does not give. The port
  compares the option alone, so it does not show that the editor follows it. The menu item, its tick and the option are whole.
- **`listViewItems`** gives each item's text and not its HTML, which no test reads.
- **A click that fails** names the protocol's error and its data, and saves no picture of the page.
- **A lane's console** keeps the lines that the page erases by itself as the first project opens. The CDP tools mend that defect
  in the page (`console-cleared-at-open`); `ide:console-cleared`, which shows it, has nothing to port.
- **A crash that a test has asserted** is forgotten when a command clears the console, as over CDP, where the crash is a line of it.
- **A lane's add-ins** come from its copy of the install alone, through `--addins`. Under `--automation` tblaunch loads none from APPDATA,
  so `addin:appdata` and `addin:arch`, which are about those folders, are not ported.
- **A stop at an unhandled error.** CDP names the error and its line. The port does so where the IDE
  lists `debugger.stopped` and `debugger.get`, as the stand-in does. Elsewhere the quiet period ends
  the run, with the same exit code 5. `compare-tools.mjs` calls this difference known (`run-stops`).
- **`interface-extends-itself`** (`bug_repro`). Its compile never ends. The CDP code takes a page that
  stands still for a finished compile, and exits 5 when the build does not start; the port waits for
  `compile.ended` and exits 3 at the limit.
- **A `[RunAfterBuild]` procedure that prints nothing and never ends** meets the build's limit under
  `tbbuild` (code 5), where the CDP code takes the build as done after a quiet period.
- **`private-desktop-window-activation-delay`** (`bug_repro`) measures a window's times in the built
  exe, and changes its verdict from run to run on either side.
- **A compiler that goes down in a test case** ends the cases at once, with "the compiler went down";
  over CDP the case meets its limit. The cases after it are "not run" on both sides.
- **The project's build path has to be outside its folder**: tblaunch opens a copy in its profile.

## What the comparisons depend on

- **Both sides must run one BETA.** tblaunch takes the install of `--ide`, else of `TB_IDE`, else the
  newest BETA on the Desktop. The BETA that `installed.json` names is the one tblaunch was built with,
  not the one it runs. The compare scripts set `TB_IDE` to the BETA of their `--ide` for both sides. With
  two BETAs, `tbbuild` and `tbrun` still agreed on every case, and only `bug_repro` showed it: a
  difference in a control's behaviour, or in an event's signature, is the sign.
- **Jobs of this checkout take turns**, and one that waits 30 minutes gives up (exit 4, no unit run).
  Start one after the other has ended; `port-repro` takes about 35 minutes.
- **`port-examples`** splits `check_examples` by page into four parts (`t`, `u-z`, `a-s`, `reference`) that
  together hold every page. A part's exit code can be 1 on both sides, for a finding of the documentation's own.
  The `propose-*` units compile the unmarked samples too, and `fresh-*` gives each project of part `t` an IDE of its own.
  **Run its `llvm-*` units two at a time** (`--only`): six at once load the machine so that the CDP side meets
  its limits, a build's 10 s among them, and gives another report or none.
- **`--only` is one pattern**; give it once for each unit.
- **`bug_repro verify` packs beside the sources**, so it runs on a copy (`BUG_REPRO_BUGS`), never on the
  documentation's own `bugs/`.

## What the capture has to get right

- A compiler that crashes in a run prints its `NATIVE EXCEPTION` line after `run.ended`, so the console
  is read 1.5 s longer when no marker line came. In a build, the line is read from `console.lines`
  after `compiler.crashed`.
- An LLVM refusal after `[BUILD] Executing` ends the build with no `run.*` event (section 5.10). The
  quiet period ends that capture, as over CDP. BETA 1064 runs nothing of the procedure then, so the case
  where the procedure's `Debug.Cls` erases the refusal is held by `capture.test.mjs` alone.
- `tbrun` ends in `process.exit`, so it ends its IDE with `endIdeSync`, which sends `quit` and blocks.
