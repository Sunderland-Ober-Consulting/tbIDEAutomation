# tbIDEAutomation --- Working Notes

This file is the contract: what a session needs before touching anything here. `CLAUDE.md` is a
gitignored forwarder to it (`@WIP.md`), never committed; it also imports the gitignored
`LOCAL.md` (see [Local checkouts and git](#local-checkouts-and-git)).

## Which file to open

Notes that only one kind of work needs are in `topics/`, one file per topic. **None of them is
loaded automatically**: open the one covering what you are about to change.

| About to | Read first |
|---|---|
| work on the `WebViewBackend`, or anything tblaunch has to provide | [topics/tblaunch.md](topics/tblaunch.md) --- what it serves and what comes next, its control pipe, the prior art this protocol grew from, and how work with its session goes |
| work on `port/`, or compare a tool over the protocol with its CDP run | [topics/port.md](topics/port.md) --- the port's files, what is ported, the differences that stay, and what a comparison depends on |

**Where a note belongs: this file holds what every session must follow.** A rule or a fact that
only one kind of work needs goes in the `topics/` file that work opens first, with a row in the
table above. The reason for a rule goes with the rule. History goes nowhere: git keeps it.

## What this repository is

Wayne Phillips is moving the twinBASIC IDE off WebView2 onto a UI framework of his own, written in
twinBASIC and drawn with Skia through tbSkia. The twinBASIC documentation's tools operate the IDE
today over the Chrome DevTools Protocol, by reading the page's JavaScript objects and sending input
to the page; none of that survives the move. This repository holds:

- **`spec/SPEC.md`**: the protocol an IDE offers so that a program can operate it, read it and take
  pictures of it over a named pipe. Written for the implementer of an IDE.
- **`spec/DESIGN.md`**: why the protocol is shaped as it is, the alternatives weighed, the
  decisions taken, and the questions for Wayne.
- **`spec/REQUIREMENTS.md`**: everything the documentation's tools do to the IDE today, each item
  tagged `[G]` (a real need), `[A]` (a real need met today by a WebView-specific mechanism) or
  `[W]` (a workaround that needs no counterpart). The protocol is complete when every `[G]` and
  `[A]` item has a call, or a stated reason why it needs none.
- **`src/tbIDEAutomation/`**: the library, a twinBASIC package (`Package TWINPACK`), kept as the
  unpacked project tree (`Settings`, `Sources/*.twin`). Its `.twinproj` and `.twinpack` are built,
  never committed. Every name the library makes global starts with `Ia`, so that a project that
  compiles the sources in beside its own (tblaunch) meets none of its own names: a module's public
  names are global to a project, and a parameter or local named like a global is error TB5134.
  A module member without the prefix is `[MustBeQualified]`, so that callers write
  `<module>.<member>`; a constant without it is a `[MustBeQualified]` `Property Get`, since the
  attribute does not apply to a `Const`. `tools/check-names.mjs` and the `test/clash` project
  check both in the unit job.
- **`test/unit/`**: the library's unit tests, a project of its own whose `tBLaunch.json` includes
  the library's sources, so that the package holds no test. Its `[TestCase]` Subs run with
  `tblaunch run --tests`.
- **`test/pipe/`**: the pipe's tests, in an exe that tblaunch builds and runs
  (`tblaunch run test\pipe --exe`), with the unit tests' fakes included. **A test of a thread of
  the library's runs in a built exe, never under `--tests`**: `--tests` runs each case inside the
  compiler, where code on a thread of its own does not run as built code does.
- **`test/conformance/`**: the conformance suite (SPEC.md section 11), in Node (`node --test`),
  run against any IDE: `node test/conformance/run.mjs <exe> [<args as JSON>]`, the arguments
  holding `{pipe}` and `{profile}` and defaulting to SPEC.md section 1's, and the project a case
  opens going where they hold `{project}`, or before them all. It starts each IDE on
  a private desktop leased from `tbbroker`, through the documentation repository's
  `scripts/lib/tb-ide.mjs` (`TB_DOCS`). It holds the cases every IDE must pass whatever it
  shows: lifecycle, framing, subscriptions, waits and time limits, the private clipboard, the
  registry tree, the options, keymap and theme, the designer, substitutions, the test hooks, the embedded browsers, the
  modal states (the IDE's own save prompt and a native picker), input (the Build button, a context
  menu, an add-in's shortcut), isolation (a saved setting in the registry tree, and the test hooks'
  package-server request and link), and the project, explorer, editor, language service, problems, compiler, build
  and console over the fixture project `fixture/ConformanceDemo` (an unpacked project folder, copied into the temp
  folder and given on the command line or to `project.open`), each skipped when the IDE does not list what it needs.
  The designer's cases open a second fixture, `fixture/DesignerDemo`, whose form has two controls;
  `evaluate.test.mjs` opens `fixture/TestDemo`, whose test cases `debugger.evaluate` runs (decision 33);
  the build's and the debugger's open `fixture/BuildDemo`; and `afterbuild.test.mjs` opens the four
  `fixture/AfterBuild*`, one for each way a build with a `[RunAfterBuild]` procedure ends (decision
  30). **A fixture that an IDE builds is first built with tblaunch**, since the stand-in does not check it
  as the compiler does.
  The protocol's names come from `IaCatalogue.twin` and SPEC.md section 10 (`lib/catalogue.mjs`).
- **`test/standin/`**: a stand-in IDE, a built exe over the library whose backend serves the
  lifecycle, the registry tree, a project and an editor held in memory (`Work.twin`; the editor takes keys), a
  compiler of its own over them (`Compiler.twin`: compile events, problems, restart, target), a
  build and a console (`Build.twin`: build events, a `[RunAfterBuild]` Sub and its refusal,
  `console.execute` of a Sub's `Debug.Print`),
  a debugger and its commands (`Debugger.twin`: a run of a Sub's statements that pauses at
  breakpoints and errors, its locals, watches and memory), a form designer (`Designer.twin`),
  options, keyboard shortcuts and themes (`Preferences.twin`), and captures of a window it draws
  for itself (`Capture.twin`), its text through the substitutions, notifications and the test
  hooks (`Hooks.twin`: the loadProject and startCompiler holds), two embedded browser frames
  with no browser behind them (`Web.twin`), and an element tree, input, a menu bar, a context menu,
  a save prompt and a native picker (`Screen.twin`), with no real window: what the suite runs
  against to test itself.
- **`port/`**: the documentation's tools ported to the protocol (stage 5), prototyped here and
  handed to the documentation repository once they agree with their CDP runs. `over-protocol.mjs`
  runs a tool unchanged, with `protocol-build.mjs` and `protocol-run.mjs` in place of the CDP code, and
  a lane test with `protocol-lane.mjs` and `protocol-operate.mjs` (the helpers that click, type and read),
  and the `compare*.mjs` run a tool both ways and report where the answers differ
  ([topics/port.md](topics/port.md)).

The history of `spec/` before this repository existed came across from the twinBASIC
documentation repository's `ide-automation` branch, where the design was done.

## Decisions (owner, 2026-12-25)

- **A protocol, not a script host.** The IDE listens on a named pipe, and tools control it through
  that. Nothing runs JavaScript, or any other code, inside the IDE through the protocol.
- **Dogfood: the protocol is implemented on top of the current IDE, in twinBASIC.** That shows the
  protocol is complete, since the documentation's tools have to run on it, and gives Wayne a
  whole, working implementation to take and adapt to his framework and Skia.
- **The split** (`spec/DESIGN.md` section 12; decision 20, taken 2026-12-26).
  `tbIDEAutomation` is a twinBASIC library that does not depend on the UI under it: protocol,
  dispatch, model types, settling, substitution, and the compiler link (`CompilerLink`, fed
  through an `ICompilerFeed`), since Wayne keeps the compiler interface. A UI gives it an
  `IIdeBackend`, made by an `IIdeBackendFactory`. **The tbLauncher repository carries the front
  end and every backend**, so that no repository is added: tblaunch picks a backend with
  `--backend`, feeds `CompilerLink` from its relay, and is given this library's path, never a
  layout. The backends are the stand-alone WebView backend (tblaunch's IDE mode, hosting the
  IDE's pages itself), a twinBASIC.exe backend that automates the shipped IDE from outside, only
  if time allows, and a scripted backend for testing. Wayne gets the library, `SPEC.md` and the
  conformance suite, and writes a Skia backend.
- **tblaunch's `--control` channel stays until tblaunch's own tests and probes drive the IDE over
  the protocol**, or are retired. The documentation's tools reach the IDE over the DevTools port
  alone, and no job runs them over the channel.
- **Settings.** Isolation by a profile folder (`--profile`). The licence is read from the registry
  by default, but the client may give the registry's contents as a JSON structure when it connects
  the pipe, and the IDE then reads and writes that instead; the library keeps such a fake registry
  as JSON, for tests and the like. **Add-ins see the fake registry too, as a goal**: specified now
  (`registry.addins`), implemented later.
- **Vector pictures** are SVG written by the IDE. The bridge from Skia's recorded drawing to SVG is
  a separate project, **tbSkiaSVGInterop** (its own repository), so that Wayne does not have to
  write it.
- **Scope: the protocol automates the whole IDE, arbitrary add-ins included, to the extent that
  the IDE interacts with them.** The Webpage pane and everything an add-in shows through the IDE
  (tool windows and their iframes, buttons, shortcuts, editor widgets, hover providers, designers,
  message boxes) are in. A window an add-in opens on its own, outside the IDE, is not.
- **`web.devtools` stays, read-only**: the embedded browser's DevTools protocol passed through for
  the Webpage pane and tool-window iframes, for reading, capturing and input only. An IDE whose web
  content is not a Chromium browser leaves the capability out.
- **The compiler's source is the client's choice**, in `configure`: the IDE starts its own
  compiler, or connects to one the client provides (`compiler.client`; `spec/DESIGN.md` decision
  21). A stand-in compiler serves Wayne's own testing, and lets a launcher stand between the IDE
  and its compiler.
- **Every recommendation of `spec/DESIGN.md` section 13, decisions 1 to 19, was taken**, with the
  changes above. Decision 20 was taken on 2026-12-26, as the split above says. Decisions 22 to
  26 (a wait on an unresponsive UI thread answers `timeout`; a bad line is answered `badLine`
  before the close; menu paths ignore case and `&`; `except` for `wait.idle` and `wait.change`;
  the text's version is the file's own) were taken on 2026-12-27.
- **`compiler.get` lists the add-in folders** (owner, 2026-12-28; `spec/DESIGN.md` decision
  27): `addinsRoots: string[]`, the `--addins` folders in order, in protocol 1.2, with
  `addinsRoot` kept as the first one's `<arch>` subfolder.
- **Each add-in in `compiler.get` names the folder it came from** (owner, 2026-12-29;
  `spec/DESIGN.md` decision 31): `root`, an entry of `addinsRoots` or `null` when the IDE cannot
  tell, beside `file`, in protocol 1.4.
- **`editor.open` opens a designer, and the open designer is the active tab's** (owner,
  2026-12-29; `spec/DESIGN.md` decision 29): no `designer.open`, and the protocol stays at 1.3.
- **`build.ended` comes once a build can no longer be refused, and `run.started` follows it**
  (owner, 2026-12-29; `spec/DESIGN.md` decision 30): for a `[RunAfterBuild]` procedure, at its
  refusal, first output, pause or end.
- **`project.proceed` and `project.cancel` run before `ready`** (owner, 2026-12-29;
  `spec/DESIGN.md` decision 32): under `projectOpens: "hold"` the command line's open is held too,
  and `ready` waits for the answer to it.
- **`debugger.evaluate` in the `test` context has exact answers** (owner, 2026-12-29;
  `spec/DESIGN.md` decision 33): a case that failed has an `error`, one that did not run a
  `message`, and one that outlasts its `timeout` keeps the actions `busy` until it ends, but for
  `compiler.restart`, which ends it (decision 34).
- **Tools issue commands; a click shows that a button works** (owner, 2026-12-30; `spec/DESIGN.md`
  decision 37): no list of ids is fixed, a `Selector` has `command`, and the commands keep the
  twinBASIC IDE's ids, in protocol 1.5. With it: the editor's requests give the focus, an add-in's
  toolbar button is `addin/<add-in>/<id>`, `text` is an element's own, and `visible` is true of one
  scrolled out of view (decisions 35, 36, 38 and 39).
- **The memory pane gives its state** (owner, 2026-12-31; `spec/DESIGN.md` decision 40): its expression, whether it is valid, and
  each cell `read`, `loading` or `unreadable`, in protocol 1.6. An expression it cannot show is `valid: false`, no error.
- **A dialog can be answered before `ready`, and the gaps the port met are closed** (2026-12-31, on the owner's word; `spec/DESIGN.md` decisions 41
  and 42): `dialog.startPage`'s `section` and `focused`, `pickerArgs.fileName` and the state `dropTarget`, in protocol 1.7.
- **The explorer's rows say whether a file is linked, and whether it is missing on disk** (owner, 2026-12-31;
  `spec/DESIGN.md` decision 43): `linked` and `missing` in a row's `data`, in protocol 1.8.
- **`element.click` sends `clickCount` presses, and the wheel's deltas are no distance** (owner,
  2026-12-31; `spec/DESIGN.md` decisions 44 and 45), in protocol 1.9. `input.pointer` `click` still
  carries the count it is given on one press.
- **A backend may have its element tree read when asked** (owner, 2026-12-31; `spec/DESIGN.md`
  decision 46): `IaElementSource` in place of `IaElementTree`, each request working on a reading of
  its own. The stand-in has a live tree; `ReadingTests.twin` tests the other kind.
- **An add-in's toolbar button is `addin//<id>` when the IDE cannot tell whose it is** (owner, 2026-12-31; `spec/DESIGN.md` decision 51), in protocol 1.10.
- **Four gaps that the lane tests met are closed** (owner, 2026-12-31; `spec/DESIGN.md` decisions 47 to 50): `colour` of `capture.text`'s
  runs, `documentation` of `language.signatureHelp` with `declaredAt` and the meaning of `lazy` in `language.completion`, the role `link`,
  and `unknownCommand` from `editor.command`, in protocol 1.10.
- **`editor.get` gives the selection of every cursor** (owner, 2026-12-31; `spec/DESIGN.md` decision 52): `selections`, the main cursor's first, in protocol 1.11.
- **A dialog's `handle` is its element's** (owner, 2026-12-31): SPEC.md section 5.5 says so, and `modal.test.mjs` checks it, from 0.53.0. The protocol stays at 1.11.
- **`editor.widgets` says whether signature help is `expanded`** (owner, 2026-12-31; `spec/DESIGN.md` decision 53), in protocol 1.12.
- **The state `pressed` is a toggle button's that is on** (owner, 2027-01-01; `spec/DESIGN.md` decision 54), not a button held down. The protocol stays at 1.12.
- **An IDE may refuse `editor.undoTo` a version that its undo does not reach** (owner, 2027-01-01; `spec/DESIGN.md` decision 55), but never
  one that a request has answered while the file stays open, unless an edit followed an undo past it. The protocol stays at 1.12.
- **`designer.get` says which controls are `locked`, and a control of a control array is named with its index**, `Command2(0)` (owner, 2027-01-01;
  `spec/DESIGN.md` decisions 56 and 57), in protocol 1.13.
- **A CodeLens entry is an element of role `link` inside its editor** (owner, 2027-01-01; `spec/DESIGN.md` decision 58), in protocol 1.14.
- **A client allows its own servers by their origins**, `networkAllow`, and the rest stays recorded (owner, 2027-01-01; `spec/DESIGN.md` decision 59), in protocol 1.15.
- **A backend may refuse an action of the layout**, with the reason, at once (owner, 2027-01-01; `spec/DESIGN.md` decision 60). The protocol stays at 1.15.
- **A dialog's controls are elements, whoever put them there, and an element has its `tooltip`** (owner, 2027-01-01; `spec/DESIGN.md` decision 61), in protocol 1.16. The library
  has nothing for a particular add-in's editor: a client goes through its controls as through any others (`port/controls.mjs`).
- **A change of breakpoints is an edit to `wait.idle`'s `editor`**, from the key on and not from the sending (owner, 2027-01-01; `spec/DESIGN.md` decision 62). The protocol stays at 1.16.
- **A request of which only the server is known is `network.requested` with the method `CONNECT`, and a copy without text empties the private clipboard** (owner, 2027-01-01;
  `spec/DESIGN.md` decision 63). The protocol stays at 1.16.
- **An IDE may refuse a project folder that another run has open** (owner, 2026-12-30), as tblaunch does. SPEC.md says
  nothing about it, and the suite gives each IDE a folder of its own.
- **The pipe host queues the console's lines together** (owner, 2026-12-29), at the end of the next
  `Pump` or before any other line, so that a flood costs less (`IaSoonOutput`, `IaPipeHost`).
- **SPEC.md's readings are approved** (2026-12-28): where the specification left a case open,
  the reading the library and the suite follow is now the protocol's. One example is
  `compiler.crashed`'s `restarts` as the Safe Mode count.
- **The specification is not published, and does not go to Wayne, until both hold**: the
  implementation on the current IDE runs, and the documentation's tools operate the IDE through the
  protocol alone, with no CDP left. Then it becomes public and properly documented.

## The repositories around this one

| Repository | What it has to do with this one |
|---|---|
| [twinBASIC documentation](https://github.com/twinbasic/documentation) | the tools that use the protocol, and the source of `REQUIREMENTS.md`; its client, `scripts/lib/tb-automation.mjs`, stays there; its sessions write the public documentation once publishing is allowed |
| [tbLauncher](https://github.com/Sunderland-Ober-Consulting/tbLauncher), whose program is tblaunch (session `tbLauncher-10`); a submodule at `ext/tbLauncher` | hosts the `WebViewBackend`; its control pipe is the prior art this protocol grew from; its tblaunch packs and unpacks this repository's twinBASIC projects, and builds and tests them ([topics/tblaunch.md](topics/tblaunch.md)) |
| [tbSkiaSVGInterop](https://github.com/Sunderland-Ober-Consulting/tbSkiaSVGInterop) | writes the SVG of a vector capture from the recorded drawing; `SPEC.md` section 8.3 says what the IDE does for it |
| [PicoLanes](https://github.com/Sunderland-Ober-Consulting/PicoLanes), the Lanes project (its runner Drover, its server Warden); a submodule at `ext/PicoLanes` | runs this repository's builds and tests (`jobs/`, [Building and testing](#building-and-testing)) |

**Nothing in tblaunch changes from here.** This work is coordinated with tblaunch's session,
`tbLauncher-10`, and a message to it goes only on the owner's word
([topics/tblaunch.md](topics/tblaunch.md)).

## Local checkouts and git

- **Repositories are named by their origins.** Where they are checked out on the owner's machine
  is in `LOCAL.md`, which git ignores and `CLAUDE.md` also imports. A checkout's path never goes
  into a committed file.
- **tbLauncher is a submodule at `ext/tbLauncher`**, from its GitHub origin, pinned at its tag
  `58.0`. A new checkout runs `git submodule update --init`. The pin is always a tag the owner
  names, never a branch, so that a build here names the tblaunch it used. The submodule is
  read-only from here: a change to tblaunch is `tbLauncher-10`'s, and moving the pin is a commit
  here on the owner's word.
- **When a tblaunch newer than `58.0` is needed, it is a released one, fixed by its version and its
  SHA-256** (owner, 2026-12-29), not a move of the submodule's pin: from 58.2 on, tblaunch compiles
  this library in, and the sources would then depend on each other in a circle. The submodule comes
  back into use once tbLauncher can build a core without its IDE mode, and so without this library.
  Releases carry the `.twinproj` alone so far; how the exe comes from one is still to be settled
  ([topics/tblaunch.md](topics/tblaunch.md)).
- **PicoLanes is a submodule at `ext/PicoLanes`**, from its GitHub origin, pinned at its release
  tag `spec-0.37.0`. As with tbLauncher, the pin is a tag the owner names, the submodule is
  read-only from here, and moving the pin is a commit here on the owner's word. The Lanes session
  says when a release is out; every project moves to it together, because jobs that declare a
  shared service at two versions take turns instead of sharing it.
- **This repository uses SHA-1 object names**, as tbLauncher, tbSkiaSVGInterop and the
  documentation repository do: a repository can hold a submodule only of its own object format,
  and history can be fetched from any of them directly.

## Building and testing

- **Every build and test is a Drover job in `jobs/`**, run from `ext/PicoLanes/python` as
  `python -m drover run ../../../jobs/<job>.job.json`, under Warden, with no `--width` and no
  `--alone`. A job starts a twinBASIC program only through tblaunch, which takes its desktop from
  `tbbroker`; the job holds the shared `tbbroker` service as Lanes defines it. Logs go to
  `out/drover/<job>/`, which git ignores.
- **A job builds the tblaunch it uses from the submodule**, into its own folder, so that a run
  names the tblaunch it used: the tag of the pin. The build needs the documentation repository
  (for `impexp` and the broker's sources), given as the job's `docs` parameter, the checkout that
  `LOCAL.md` lists: `--param docs=<checkout>`.
- **Change nothing in the checkout while a job runs**, a submodule included: the units read the
  sources, the scripts and Drover from it as they start. Jobs of this checkout take turns.
- **A job file's `version` is the version of Lanes' specification it is written for**, not the
  job's own: `lanes` and `busy` of a service need `0.10`.
- **`tools/affected.mjs` runs what a change needs**, since the machine is shared with other
  projects' work: `node tools/affected.mjs` maps the changed paths (the working tree against
  `HEAD`, or `--since <rev>`) to the jobs, the units (Drover's `--only`, which brings each
  unit's builds), the unit cases (the unit job's `cases`) and the suite files (the conformance
  job's `suite`), prints the commands, and runs them with `--run` (`--docs`, or `TB_DOCS`). A
  path its table does not know picks everything. `--all` runs the jobs whole.
- **When a change only adds tests, run the new ones alone** (owner, 2026-12-31), not the suite they join: `node --test
  --test-name-pattern=<pattern>` for the port's checks, the unit job's `cases` and the conformance job's `suite`. A tag
  still needs everything since the last one.
- **`jobs/unit.job.json`** builds tblaunch, compiles the package on win32 and win64
  (`tblaunch compile src\tbIDEAutomation`), and runs the unit tests on both
  (`tblaunch run test\unit --tests`), and the pipe's tests on both (`tblaunch run test\pipe --exe`),
  and compiles `test\replay\Replayer` on both, so that a change of its include list needs no replay.
  Its `cases` parameter, comma-separated `Fixture.Sub` names, narrows the unit tests; empty is
  every case.
  Under load, a `--tests` case can fail with the compiler's "main thread is busy", which
  tbLauncher's notes count a load failure: `tools/run-tests.mjs` runs the unit tests and runs such
  a case again, up to twice, with `--only`. Any other failure is not run again.
- **`jobs/conformance.job.json`** builds tblaunch, the stand-in and the suite's add-in
  (`test/conformance/addin/ConformanceAddin`) on win32 and win64 (`tblaunch build ... --out`),
  and runs the conformance suite against each, with the add-in's folder as `run.mjs --addins`.
  The stand-in loads no add-in, so the add-in's case skips there. The SVG case draws the SVG with
  the documentation repository's `scripts/svgshot/diff.mjs`, in its headless Chromium.
  Its `suite` parameter, comma-separated file names without `.test.mjs`, narrows the suite;
  empty is every file.
- **`jobs/tblaunch.job.json`** runs the conformance suite against an installed tblaunch's
  `ide`, 32-bit and 64-bit (`tblaunch.exe`, `tblaunch64.exe`), with tblaunch's args template;
  its `tblaunch` parameter is the install's folder, which is not written into the job, and
  `suite` narrows it as the conformance job's does. It packs `ConformanceDemo` for the picker case
  (`run.mjs --picker-file`), since the page's File > Open takes files alone. It holds the shared `llvm-cache` service, as
  Lanes defines it, since a case of `afterbuild.test.mjs` compiles with LLVM.
- **`jobs/port.job.json`** runs `port/selftest.test.mjs`, `port/tests.test.mjs`,
  `port/session.test.mjs` and `port/operate.test.mjs` against the stand-in on win32 and win64, and
  `port/capture.test.mjs`, `port/edits.test.mjs` and `port/kit.test.mjs`, which need no IDE. Five more run by hand, against an installed tblaunch (parameter
  `tblaunch`), and write their reports to `out/port/`, which git ignores:
  **`jobs/port-tblaunch.job.json`** runs the self-test, the session's tests, `port/operate.test.mjs` (with the add-in
  `port/addin/NotifyAddin`, which it builds) and `port/compare.mjs` on both arches, the last over `batches` batches (default 4); **`jobs/port-tools.job.json`** runs `port/compare-tools.mjs`,
  its cases split over eleven units per arch, `tbrun`'s in the units `run-*` and `tests-*`;
  **`jobs/port-examples.job.json`** runs `port/compare-examples.mjs`, `check_examples` in four parts by
  page, with 32-bit and 64-bit tblaunch, compile only (`compile-*`), with `--build`
  (`build-*`), with `--llvm` (`llvm-*`), with `--propose` (`propose-*`) and, for one part, with `--fresh` (`fresh-*`);
  **`jobs/port-lanes.job.json`** runs `port/compare-lanes.mjs`, the lane tests that are ported; and
  **`jobs/port-repro.job.json`** runs `port/compare-repro.mjs` in twelve shards, which `only`,
  comma-separated slugs, narrows. Their `ide` names the twinBASIC.exe of the BETA that both sides
  run (default: the one the documentation's `findIde` picks, the newest).
- **`jobs/replay.job.json`** holds `IaCompilerLink` against real compiler traffic. It opens
  `test/replay/Project` in tblaunch's IDE with `--wire`, on a private desktop leased from
  `tbbroker`, through tbLauncher's `experiments/webview-ide/run-tbide.mjs`: **`tblaunch ide`
  started directly opens on the desktop it runs on, the user's**, since only `run --exe` leases
  a desktop itself. Then `test/replay/capture.js` edits a file
  for a second compile round and writes the relay's own round events. `tools/wire-replay.mjs`
  turns the capture into a replay file; `test/replay/Replayer`, a built exe, feeds it to the link
  on win32 and win64; `tools/check-replay.mjs` compares the link's rounds with the relay's. The
  capture, the events and the rounds are copied to `out/replay/`, which git ignores, since a
  capture holds the machine's paths. The replay models the compiler as busy while it sends
  within 22 ms (`Replayer`'s header), since a capture has no thread states.
- **`jobs/release-check.job.json`** goes before every tag ([Releasing](#releasing)). It
  stages the package from the commit's blobs (`tools/repack.py stage`, parameter `commit`,
  default `HEAD`), has the compiler build it on win32 and win64 (`tblaunch build --register`, so
  that `Settings` stays as committed: without it `build` adds `project.dllRegisterAfterBuild`),
  and checks that `tools/repack.py pack` of the commit equals each built package byte for byte.
  Its `ci` unit rehearses the workflow from a depth-1 fetch of the commit, so it passes only
  once `tools/repack.py` is committed. `affected.mjs --since-tag` always runs it.

## Versions and tags

- **The repository's version follows semantic versioning, and is not the protocol's version.**
  The protocol's version is in `spec/SPEC.md` and changes only when the protocol does. The
  repository's version covers what other projects take from here: the library's interface, the
  backend interface, and the conformance suite. Each tag's message names the protocol version it
  carries, so that `0.1.0` is not read as protocol 0.1.
- **0.x promises no stability**, while the specification is unpublished. In 0.x, the minor version
  goes up for anything a consumer has to adapt to (a changed call, a changed backend interface, a
  new requirement of the suite); the patch version goes up for fixes, and for wording of the
  specification that changes no behaviour.
- **`1.0.0` is the release of stage 6**, when the specification is published and goes to Wayne.
- **The library says its version** in `src/tbIDEAutomation/Sources/IaLibrary.twin`
  (`IaLibraryVersion`, with the package's `Settings` in step). Between tags it names the version
  the next tag is to carry, so that a program compiling the sources in can check what it has. A tag
  goes only on a commit where the two agree with the tag's name.
- **A tag is a bare version, such as `0.1.0`**, with no `v`, as tbLauncher's `58.0` is, so that
  a pin reads the same in every repository. It is an annotated tag, so that it has a date and a
  one-line message.
- **A tag goes on a commit of `main`, and is pushed with that commit or after it.** Nothing refers
  to a tag until it is on `origin`.
- **Before a tag, what changed since the last tag has passed** (owner, 2026-12-27): the
  session runs `node tools/affected.mjs --since-tag --run` on the commit it is about to tag, so
  that the runs cover everything since the previous tag, not only the last edit.
- **The session commits and tags; the owner pushes** (owner, 2026-12-26 and 2026-12-30). A session commits
  finished work once what it needs has passed, without asking. It puts the tag on each
  commit whose version (`IaLibrary.twin` and `Settings`) is one no tag has yet, as soon as the
  commit is made, and says so. Pushing tags and branches to `origin` is the owner's, as pushing a
  commit is.

## Releasing

- **A GitHub release for each tag pushed** (`.github/workflows/release.yml`): the release holds
  one file, `tbIDEAutomation-<version>.twinpack`, the library as a twinBASIC package.
  `tools/repack.py pack` writes it on an Ubuntu runner, from the tag's blobs alone, with no
  compiler. The release's text is the tag's message, the commit and the protocol version
  (`repack.py notes`). The run fails when the tag's name is not the library's version.
- **The packer writes what the compiler writes.** A package the compiler builds from
  `src/tbIDEAutomation` uses impexp's container. Each folder lists its entries in the reverse of
  impexp's order, and each file entry has revision 4. `Settings` is the blob as it is, since the
  compiler writes it again only when the build changed a setting. Every other text file has CR LF
  line ends.
  The win32 and win64 builds write the same bytes, so one file serves both. Packing needs no
  documentation checkout, no lock file and no submodule, unlike tbLauncher's `repack.py`.
- **Before a tag**, on its commit: `affected.mjs --since-tag --run` (it includes
  `jobs/release-check.job.json`); then the tag, pushed after `main`. The workflow uses the tag's
  own `tools/repack.py`, so a tag whose commit has none (every tag up to `0.33.0`) is not
  released by its push. A tag whose push started no run is released by hand:
  `gh workflow run release -f tag=<tag>`, or Actions > release > Run workflow.
- **A tag's message is Markdown on the release's page**: put a name such as `addin//<id>` in backticks, or the page can hide `<id>`.
- **After the push, look at the run** (`gh run list --workflow release`), before another session is told of the tag. One that failed on
  GitHub's side, such as an HTTP 500, is run again by the owner: `gh run rerun <run>`.

## Stages

1. Requirements --- done (`spec/REQUIREMENTS.md`).
2. Design --- done (`spec/DESIGN.md`).
3. Specification --- `spec/SPEC.md` draft 4, protocol 1.16, every owner decision taken, and
   its readings approved (owner, 2026-12-28).
4. The library here (every domain is in), and the `WebViewBackend` in tblaunch, which serves one
   domain after another.
5. The conformance suite here; the documentation's tools ported to the protocol one at a time,
   each run compared with its CDP run, until no tool uses CDP. Ported so far: `sweep_attributes`,
   `tbbuild`, `probe_build_twice`, `tbrun` and `check_examples`. `bug_repro` runs through `tbbuild` and
   `tbrun`, and all its reproducers that go through them have been compared.
   The lane tests have begun: nineteen run over the protocol whole, and thirty-eight more are
   written and wait for what an IDE has yet to serve ([topics/port.md](topics/port.md)).
6. Handing it to Wayne, and publishing the specification.

## Rules

- **The owner decides.** A decision marked (owner) is changed only on the owner's word.
- **Running the IDE.** The documentation repository's rules for starting twinBASIC hold here
  too, and its `WIP.md` and `WIP.Harness.md` have the reasons: BETA 1007 is the oldest build
  anything runs; every IDE gets `--no-save-ide-settings --no-update-recent-files`, and never
  `--reset-ide-settings`; an IDE or any twinBASIC program runs on a private desktop, never the
  user's; desktops, slots and ports come from `tbbroker`, and nothing chooses a port; an IDE is
  ended by its pid, never by image name. No install path is written into any file, because it
  contains a user name.
- **Nothing writes outside this repository and the temp folder.**
- **A user name never reaches a committed file**, a commit message included.
- **Wayne Phillips' own sources are never used**: not fetched, not looked for, not kept.
- **Commits**: concise one-line messages; no `Co-Authored-By:` or "Generated with" trailer. The
  session makes them itself, and never pushes: that is the owner's. `gh` is read-only; anything that writes to GitHub is the owner's.
- **Prose** is plain English for an international audience: active voice, present tense, one idea
  per sentence, no imported metaphors, no vague compliments. State what the IDE does; do not report
  having measured or observed it.
