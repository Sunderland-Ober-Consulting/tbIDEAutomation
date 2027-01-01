# tblaunch --- the host of the WebView backend

tblaunch is the owner's launcher, written in twinBASIC, in the public repository
[tbLauncher](https://github.com/Sunderland-Ober-Consulting/tbLauncher). In its IDE mode it hosts the install's IDE
page in a WebView2 window of its own: it owns the WebView2 (the DevTools protocol in process,
`CapturePreview`), implements the page's host object (settings, dialogs, `Shell`), relays every
compiler socket, runs the page server and the compilers in its job, and serves a client-named
pipe. That is why the `WebViewBackend` lives there (owner, 2026-12-25).

## What it serves, and what comes next

tblaunch 88.0 (contract 88, installed 2027-01-01, on the library's 0.59.2, so protocol 1.16) serves the lifecycle, the registry tree, the compiler, its problems and its tap, the
console (but `console.input`), the build and the run, the project (reads, `open`, `close`, `saveAll`, and the hold of opens), `command.*`,
`dialog.*` for the page's boxes and the nine file pickers, `notification.*`, `element.*`, `input.*`, `menu.*`, and of the debugger `debugger.get`, its stops, the error
panel, the breakpoints, `debugger.evaluate` in the `test` context, `wait.idle` for `debugger` and `editor`, `editor.*`, from 86.0 `layout.*`, `toolWindow.*` and `dialog.setField`, from 87.0 `language.*`, and from 88.0 what protocol 1.16 asks of `element.*`, with the lists of the Object Browser. It withholds every other
name, so `hello` is the list to go by, and CONTRACT.md section 2.8 has the details. A box has `fields` only when it holds one text to fill, and then that one,
since the page's other fields have no id or label to go by. A command's `caption` comes from the page's menus, for
those that the menus have. With several add-ins loaded a toolbar button's id is `addin//<id>` (DESIGN.md decision 51).
A reading of 269 elements takes about 46 ms, and the first of a page of thousands about 0.5 s.

The suite of 0.59.2 has no failure on it: 165 cases, 111 pass, 54 are skipped (tbLauncher-10's run, 2027-01-01, BETA 1067). Among the passes are the click on an add-in's CodeLens entry, the signature help case of `expanded`, and the two cases of 0.59.0 about controls. `network` is not served yet.

**What comes next there is the owner's to pick**: no contract is begun after 88 (2027-01-01). 88 also mended a greyed button, and the ticks of an add-in's menu entries and of Enabled Libraries.

**What DESIGN.md decision 62 asks of it**: `wait.idle`'s `editor` does not hold from F9, `tbDebug_ToggleBreakpoint` or another change of breakpoints until the compiler has answered it, the time before the page's timer sends it included. 88.0 leaves such a change out (`contentChanges` is null). Its session was told on 2027-01-01.

**89.0 serves the private clipboard and the links** (tbLauncher-10, 2027-01-01; not run from here). After files are copied in the Project Explorer it clears the store (`IaClipboard.Clear`). On its 89.0 sources the suite of 0.59.2 gives 165 cases, 114 pass, 51 skipped, none failed.
It is installed since 2027-01-01. `ide:object-browser` waits for one thing of it: the box Project / Library of the Object Browser as a `combo` field of the dialog, with `dialog.setField` (topics/port.md, "What the lane tests found"). Its session was told on 2027-01-01.

**What DESIGN.md decision 63 asks of its `network`**, planned for contract 90: a request that only its proxy sees is raised with `CONNECT`, its port kept where it is not the scheme's own, and goes through when `LetsThrough` says yes to the `https` or the `wss` URL (or the `ws` one, if a plain WebSocket reaches the proxy as a `CONNECT` too). Its session was told of both points on 2027-01-01, before SPEC.md had them.

**What 0.59.1 mends for it** (found by its session, 2027-01-01): on the `language` channel the IDE sends a request's id as a number and the compiler answers with a string. `IaCompilerLink` matches the two from 0.59.1, so that
`test.holdResponse` holds a language answer, and `compiler.response` has its request's id and `ms`. The suite's case of `expanded` calls a procedure of its own, where `MsgBox` was no name in the fixture.

**What 0.59.2 mends for it**: `element.click` and `element.hover` scroll a target that is partly hidden when something that does not hold it covers its centre, as the edge that resizes a tool window. 87.0 answers `covered` there, and 88.0 clicks (`addin:sample10`).

**What protocol 1.7 (0.48.0) asks of it**: its page's boxes in `IaDialogModel.Dialogs` while the project loads, before `SignalReady`, with input
or `PressButton` working then; `IaNativeCall.FileName`; a button's `IsDefault` following the mark that Tab moves; and, once served,
`dialog.startPage`'s `section` and `focused` and the state `dropTarget`. Its session was told on 2026-12-31.

**What protocol 1.8 (0.49.0) asks of it**, once it serves `explorer.get`: `linked` and `missing` in each row's `data` (the page's nodes have `isLinked` and
`isError`), and `Changed "explorer.get"` when either changes. Its session was told on 2026-12-31.

**What 0.50.0 (protocol 1.9) gives it**: `IaElementSource` (`IaElement.twin`) in place of `IaElementTree`, for a page that is asked for its
tree. `Read(r)` is completed later with `r.Done tree`, or `r.Fail`: a tree that no longer changes, with the hit test at `r.X`, `r.Y` when
`r.HasPoint`, and the items of `r.ItemsOf`. Several readings can be under way at once. A press's `Done` then names the element it
landed on. `element.click` with `clickCount` n sends n presses. Its session was told on 2026-12-31.

**What contract 84 answers where SPEC.md leaves it open** (its session, 2027-01-01, BETA 1067):

- `editor.open` of `Settings`, and of a form in a read-only package, is `refused` and opens nothing. A form of the project opens in its designer, though `designer.*` is not served.
- The compiler formats a line that the cursor has left, and does so again after an undo to the text before it. So `editor.undoTo` answers the version asked for, and an `editor.changed` with a newer one can follow at once.
- `wait.idle`'s `editor` can hang on 79.0 to 83.0 after fast typing in a file of thousands of lines. 84 mends it.
- The box that a tree's row is edited in is a `textBox` with `value` and `focused`, under the `treeItem`, and a read-only editor has the state `readOnly`.

**What contract 85 adds to that** (its session, 2027-01-01). No test here takes any of it otherwise:

- An add-in's CodeLens entries are drawn anew when they are asked for again, as other elements, so a handle kept from before is `stale`: press one by its selector. The IDE's own entry names its module, `▶   run Module1.Main`.
- A completion's `kind` is the IDE's name with a small first letter (`variable`, `enumMember`, `info`), and the hint after `=`, `[datatype: Long]`, is a row of kind `info`. `selected` is -1 until an arrow key. `detail` is `""` for a row
  not drawn yet; the answer waits up to 1 s for the types on their way.
- The DEBUG CONSOLE's list and signature help are not in `editor.widgets`.
- `editor.decorations`: `folded` is true of each line that a fold hides, not of the line that stands for them; `excluded` is false of the `#If` and `#End If` lines and of blank lines between them; `marker` is the worst that begins on the line.
- `editor.command`: an add-in's command gets the members of `args` one by one, one of the editor's own only the first. One that fails is `refused`. It is answered after 5 s at most.
- Not checked there: an add-in's widget in a real editor, several signatures at once, and an entry of the IDE's with no command.

**What 0.58.0 gives it**, asked for by its session for the layout (contract 86; its `plan/PLAN-layout.md`): each action of `IaLayoutModel` takes an `IaOperation`, to `Complete` once the change is applied or to `Fail` with
`IaWire.ErrRefused`. Its session was sent word of it on 2027-01-01.

**How it plans to answer there** (2027-01-01), none of it otherwise here: `saved` has `<DEFAULT>` and `<FULLSCREEN>` first; `active` is `""` after any change of the panels; `side` is where a panel is from the code editor; a lost tool window
stays in `toolWindow.list`, not visible; a tool window's `addin` is `""` with several add-ins loaded; a panel's title can differ from its id (`PROBLEMS` is `DIAGNOSTICS`); and `dialog.setField` serves the boxes with one text to fill.
It found a docked tool window closed by a layout and made again, where `addin:toolwindow-layouts` has it lost: it measured with Global Search, and only a run of that test can tell.

**What protocol 1.16 (0.59.0) asks of it**, in its `ElementHook.twin` (SPEC.md section 4, "What has an element"): an element with a `role`, an `aria-*` state, a `tabindex` or a `title` is listed though it has no text of its own, a row as a
`listItem`; `aria-pressed`, `aria-expanded`, `aria-selected` and `aria-disabled` count; and the `title` is `properties.tooltip`, where 85.0 gives it as the `name` alone. Its session was sent word of it, that the tag is on `origin`, and of two mismatches read in its sources (an add-in's ticked menu entry with no `checked`, and a greyed
button that `dialog.list` gives as `enabled`), on 2027-01-01.

**What protocol 1.15 (0.57.0) asks of it**, where it applies `network`: `IaServer.Config.LetsThrough(url)` before it fails a request, and no `network.requested` for one that it lets through. That covers what an
add-in and a page in a frame ask for, and each request of a redirect. Its session was sent word of it, and that the tag is on `origin`, on 2027-01-01.

**What protocol 1.14 (0.56.0) asks of it**, with the editor's elements: each CodeLens entry that the editor draws, the IDE's own and an add-in's, as an element of role `link` inside the editor, its title
as `text`, and an entry with no command as a `label`. Its `z` in `layout.get` is higher for the panel in front. Its session was sent word of it, and that the tag is on `origin`, on 2027-01-01.

**What protocol 1.13 (0.55.0) asks of it**, once it serves the designer: `IaControl.Locked` (the page's `lockedControls`), and `IaControl.Name` with the index of a control of an
array, `Command2(0)`, which `SelectControls` and `SetProperty` are then given. Its session was sent word of it, and that the tag is on `origin`, on 2027-01-01.

**What protocol 1.12 (0.54.0) asks of it**, once it serves `editor.widgets`: `IaEditorWidgets.SignatureExpanded`, whether signature help shows the whole documentation (the page's
`sigHelpIsExpanded`). Left out, it says `false`. Its session was sent word of it, and that the tag is on `origin`, on 2027-01-01.

**What protocol 1.11 (0.52.0) asks of it**, once it serves `editor.get`: `IaEditorState.OtherSelections`, the ranges of the cursors after the main one, Nothing with one cursor. The library makes the
main one's range itself, so an editor served without it is right for one cursor. `ide:quick-find-keys` also needs Quick Find's boxes and buttons in the element tree, inside the code editor.
Its session was sent word of both, and that the tag is on `origin`, on 2026-12-31.

**What protocol 1.10 (0.51.0) asks of it**, as it serves each: `IaTextRun.Colour`, `#rrggbb` in lower case; `op.Documentation` beside `op.Strings` in
`SignatureHelp`; `IaCompletionItem.DeclaredAt` and `Detail` of every item under `lazy` (the page's `textDocument/lazyCompletion`, whose answer has the
file and the line, so column 1); role `link` for the links of a hover and of an add-in's widget; and `op.NotFound` in `Command` for an id the editor
does not have. Its session was told on 2026-12-31, and that the tag is on `origin`.

**The menus are contract 83's**, with the commands' captions and Quick Find's widget in the element tree: the boxes, the toggles, the buttons and
the count, whose elements stay in the page, not `visible`, once the widget is closed.

**The editor comes after them** (owner, 2026-12-31): `editor.*` of SPEC.md section 5.8, which more of the lane tests written for the protocol need than any other domain. Its session has the brief.
Before an order is recommended again, look at what that session has begun: the owner may have chosen there.

**The rest of the user interface follows** (SPEC.md 5.2 to 5.5), in an order that is the owner's: the private clipboard, the
network and `shell.requested`; `dialog.setField` and `dialog.startPage`. What is known of it for the backend:

- **Protocol 1.5's rules go before the brief** where they differ (DESIGN.md decisions 35 to 39). The backend fills in
  `properties.command` for each control that runs a command.
- **The page's File > Open takes files alone**, so the suite's picker case needs `run.mjs --picker-file`.
- **Input works on a private desktop**, and needs neither the foreground nor a visible window: the browser takes each event where it takes the operating system's.

## Its control pipe: the prior art

tblaunch already has an IDE control channel over a named pipe, given by `--control <name>`. Its
contract is section 2.8 of tbLauncher's
[`src/launcher/CONTRACT.md`](https://github.com/Sunderland-Ober-Consulting/tbLauncher/blob/main/src/launcher/CONTRACT.md); the
documentation repository's client for it is `scripts/lib/tb-ide-control.mjs`.

- **Wire format:** one JSON object per line. A request is `{id, op}`, the answer `{id, result}` or
  `{id, error, code}`, an event `{event}`. The pipe sends a `hello` event first, carrying
  `contractVersion`.
- **Ops:** `load`, `cdp`, `subscribe`, `unsubscribe`, `window`, `answerDialog` (queued answers to
  native dialogs), `log`, `quit`.
- **Events:** `compiler`, `compilerEnded`, `done`, `settled` (compile round, problem count, files),
  `console`, `build` (built, failed, refused or notStarted), `safeMode`, `dialog`, `link` (a URL
  the page asked to open, not opened), `exiting`.
- **Rules:** a client that leaves ends the run; no box is ever shown that nobody can answer; the
  IDE waits 20 s for its client.
- **Settings switches:** `--settings <app>`, `--appdata <dir>`, `--no-save`, `--default-settings`;
  the first two are the halves of this protocol's `--profile`.
- **IDE mode is 32-bit**, as the shipped `twinBASIC.exe` is; the compiler's architecture is
  chosen with `--arch win32|win64`. The IDE's bitness is not part of this protocol.

Its semantic events are what this protocol keeps. Its `cdp` op, a script host by another name, is
what this protocol replaces with named requests (`spec/DESIGN.md`, section 12).

**The channel stays until tblaunch's own tests and probes drive the IDE over the protocol**, or
are retired. No documentation tool uses it: they reach the IDE over the DevTools port alone, and
no tbLauncher job runs them over the channel. What starts `ide --control` is tblaunch's own: the
`webview-ide` `control-*` units, `window-toggle`, `control-pipe`, `control-crash`, `compiler-race`
and the other probes, `control-lanes` and `fold-hold`, and the refusal cases of `landing`.
Dropping the channel changes tblaunch's channel code (`IdeControl.twin` and the option's
handling), since the protocol's front end serves a pipe too.

## Working with its session

- **tblaunch's session (`tbLauncher-10`) makes every change to tblaunch**, on the owner's word.
  Nothing in tblaunch is changed from here.
- **`peload` is in a repository of its own**,
  [PELoader](https://github.com/Sunderland-Ober-Consulting/PELoader) (session `PELoader-10`), and
  tbLauncher holds none of it. tblaunch's public repository is tbLauncher.
- **This work is coordinated with `tbLauncher-10`**, and a message to it goes only on the owner's
  word.
- **The submodule at `ext/tbLauncher` is how this repository uses tblaunch**: to pack and unpack
  the library's twinBASIC projects (`impexp`), and to build and test them. Nothing in it is
  edited or committed from here.
- **Building tblaunch from the submodule** (tbLauncher's `topics/Building.md`) starts from the
  bootstrap pair in its `bootstrap/`, which `build.mjs` uses when it has no other tblaunch. **The
  bootstrap runs only a compiler of BETA 1010 or later**, and refuses an older one with exit 2;
  this repository's oldest build for running the IDE stays BETA 1007. Two things come from
  outside the submodule: a twinBASIC install, and the documentation repository, for the
  `impexp` and `broker` sources. tblaunch finds the documentation repository through `TB_DOCS`,
  then a `docs.path` file in its checkout (gitignored there), then the folder two levels above.
  From `ext/tbLauncher` that folder is this repository's root, which is wrong, so `TB_DOCS` or
  `docs.path` must name the checkout listed in `LOCAL.md`.
- **tblaunch consumes this library by a path it is given**, never by a relative layout, as it
  already compiles sources from the documentation repository (`scripts/impexp/`, `scripts/broker/`).

## A newer tblaunch than the submodule's

The pin stays at `58.0`, from before 58.2, the first tblaunch with this library compiled in. A newer one
is taken as a release, fixed by its version and SHA-256 (WIP.md, "Local checkouts and git").

- **A release holds `tblaunch-<version>.twinproj` and no exe.** 58.0 could build it as a job's first
  step; this has not been tried. The hash is then the `.twinproj`'s, since a build is not
  repeatable byte for byte. tbLauncher's `build.mjs` also sets bits in the exe's header.
- **The replay job needs more than an exe**: `tools/wire-replay.mjs` imports `probe/census.mjs` and
  `probe/applayer.mjs`, and the job runs `experiments/webview-ide/run-tbide.mjs`, all from the
  submodule.
- **A core without the IDE mode** (tbLauncher-10's judgement from the 74.0 sources, nothing built):
  small to make, as a second target of `build.mjs` that leaves out `Sources/Ide` and
  `Sources/Automation`; outside them only `Launcher.twin` uses what is inside, in three places. The
  lasting cost is building and checking both. The core still needs the documentation repository, for
  `impexp` and the broker, so it is best made after `impexp` has moved to tbLauncher and the broker
  to PicoLanes, and the owner has decided so (2026-12-30). The replay job would keep needing the IDE mode.

## What the compiler does in a test case

What a backend that serves `debugger.evaluate` in the `test` context (`spec/SPEC.md` section 5.12) has to
expect, over CDP in BETA 1064 on both arches. tblaunch has served it from 76.0:

- The compiler sends `continued` and thread events for a case, which must not raise `run.started`.
- A breakpoint does not pause a case, and no stop event comes. A `Stop` passes too (BETA 1067).
- A failed assertion and a run-time error come with their line, and the next case runs.
- "main thread is busy" is answered at once, as `success` false with that message, now and then for
  a case that nothing blocks. The case did not run, and can be sent again.
- **The pipe's thread answers a `timeout` by itself**, before the server's own clock says so. Whatever asks whether a
  request's time has run out goes through `IaCall.TimedOut`, which asks the output (`IaOutput.Taken`).
- The page's restart of the compiler takes about 2.6 s while a case loops, and the new compiler runs
  the next case.
