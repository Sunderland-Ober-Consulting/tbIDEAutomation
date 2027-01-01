# The IDE automation API --- design proposal

A proposal for the API the Skia IDE is to offer the documentation's tools, written for the
owner's decisions. This repository's [WIP.md](../WIP.md) holds the decisions already made; [REQUIREMENTS.md](REQUIREMENTS.md) holds what the tools do
to the IDE today, each item tagged `[G]` (a genuine need), `[A]` (a genuine need met today by a
WebView-specific mechanism) or `[W]` (a workaround needing no counterpart), with section 19 as
the summary of needs; `SPEC.md` will hold the API itself once the shape proposed here is
settled. This file says *why* the API should be shaped as it is: the alternatives weighed and
the reasons for each choice, and [section 11](#11-completeness-against-requirementsmd) says which
call meets each need of REQUIREMENTS.md section 19, or why none does. The owner accepted the
proposal on 2026-12-25 with four changes (a JSON registry the client supplies, the
`tbSkiaSVGInterop` bridge, tblaunch's move to a public repository of its own, and the API
covering add-ins and embedded web content as far as the IDE reaches them), recorded in
`WIP.md` and folded in below; section 13 says which recommendation each decision took. The
library this describes, `tbIDEAutomation`, and the bridge, `tbSkiaSVGInterop`, are each a
repository of their own (owner); this file, `SPEC.md` and `REQUIREMENTS.md` are in the first. A
file named here without a repository is the twinBASIC documentation repository's, where the
tools live.

What it rests on: the three owner's decisions (a protocol, not a script host; careful design
first; dogfood on the current IDE, in twinBASIC); the lead's note of 2026-12-25 that the
specification stays in the repository until the implementation runs *and every tool operates the
IDE through the API alone, with no CDP left*; a census of every DevTools method and every page
object the tooling touches (`scripts/shoot_docs.mjs`, `scripts/lib/tb-*.mjs`, `shot-*.mjs`,
`scripts/svgshot/`, the lanes under `test/ide/` and `test/addin/`); the harness, screenshot,
help add-in and broker notes; and what tblaunch, the owner's twinBASIC host for the IDE's page,
already is (its `PLAN-launcher.md` and `plan/PLAN-phase6-channel.md`, read for its architecture
and its control channel; nothing of Wayne Phillips' own sources was used or looked for).

## 1. The proposal in one page

- **Transport.** One named pipe per IDE, *named by the client* and passed on the command line
  (`--automation <pipe>`), byte mode, local clients only, ACL to the user who started the IDE.
  No port anywhere: the broker's rule that no tool chooses a port holds by construction. The
  pipe exists before any window does; closing it ends the IDE unless the client asked otherwise.
- **Framing.** One JSON object a line, UTF-8, as tbbroker and tblaunch's channel already speak;
  request, answer and event envelopes in the JSON-RPC shape; binary payloads (pictures) as
  base64 members. No 64 KB line limit.
- **Lifecycle.** `hello` from the IDE first (protocol version, build, capabilities), then the
  client's `configure` *before the IDE reads a setting or shows a window*: the profile folder,
  the clock, the text substitutions, what happens on disconnect. Then `ready`. `quit` ends it;
  `exiting` is the last line.
- **Settings isolation is a fact of the run, not a feature a tool remembers to use**:
  `--profile <dir>` puts every piece of file state in a folder of the client's, and
  `configure.registry` gives the IDE the registry's contents as JSON, which it reads in place
  of the real one and writes into instead of the real one (owner, D4); an empty profile and an
  empty tree are the defaults, with the licence passed through from the real registry unless
  the client says otherwise. `--addins <dir>` names the add-in roots. The real registry, the
  `.twinproj` association and the user's `%APPDATA%` are untouched in automation mode, and no
  error report leaves the process.
- **Object model, two layers.** A generic *element tree* (automation id, role, name, bounds,
  states) for aiming input and framing captures; and *typed views* (editor, project, problems,
  console, debugger, dialogs, menus, tool windows, status, compiler) read whole in one call, so
  that what a tool reads is the IDE's own model, never the pixels, and never two reads that can
  race.
- **Two ways to act.** *Commands* by id (`tbDebug_StartOrContinue`: the IDE's own command
  registry, which already has names and keys); and *input* injected at the framework's input
  layer, indistinguishable to a widget from a mouse or keyboard. `element.click` is the
  everyday call: scroll into view, hit-test, refuse when covered, then real input at the centre.
- **Settling is first class.** `wait.idle` over named conditions (UI quiet, compiler quiet,
  debugger quiet, I/O quiet), a frame counter, and a version number on every view and every
  event, so a tool waits for *the thing* instead of a MutationObserver, a fonts promise or a
  sleep. Animations and carets are off in automation mode.
- **Capture is deterministic and vector-capable.** `capture.raster` of an element, a rectangle
  or the window at a scale, opaque or transparent with a kept set (cut-outs), drawn by software
  Skia: two captures of a still page are byte-identical. `capture.vector` gives an SVG with
  text as text, each font named, images embedded, for the site's SVG pictures; the SVG is
  written by `tbSkiaSVGInterop`, a bridge we write from the framework's recorded drawing to
  SVG, so that the IDE's part is to record (owner, D7). The clock is the client's and text
  substitutions (user name, virtual paths, build number) are applied as the text is drawn, so a
  picture is private and stable by construction.
- **The API reaches everything the IDE shows, add-ins and embedded web content included**
  (owner, D14): a tool window's content, an iframe in it, the Webpage pane, an add-in's buttons,
  shortcuts, editor widgets, hover providers, designers and message boxes are in the element
  tree, take input and are captured. A window an add-in opens on its own outside the IDE is
  not the IDE's and is outside the API. Web content the IDE hosts is reached through the
  `web` domain, an allow-listed pass-through to the embedded browser's own protocol for
  reading, input and capture, never for running script.
- **Modal state never blocks the channel.** The channel is served off the UI thread; UI work is
  queued and taken on it, inside any modal loop too; every dialog the IDE opens is an event with
  an answer call, and a native one (file picker, message box) goes through an indirection the
  client can answer without a window.
- **Dogfood seat.** A twinBASIC library, `tbIDEAutomation` (framing, dispatch, the model types,
  settling, substitution, capability negotiation), with a backend interface; the first backend
  is the WebView2 page, implemented in **tblaunch**, which already hosts the page, owns
  `hostAppObject`, relays the compiler's sockets, serves a client-named pipe with the right ACL
  and dies with its client (owner, D9; tblaunch is to become public in a repository of its own,
  so the library is consumed by a path tblaunch is given, never by today's relative layout).
  Wayne takes the library, the spec and the conformance suite and writes the second backend;
  the WebView2 backend is the throwaway.
- **Complete means every tool runs on it alone.** The conformance suite, in the
  `tbIDEAutomation` repository, runs against any server by pipe name; the tools are ported one at a time (`tbbuild` and
  `tbrun`, then the lanes, then `shoot_docs` with `--svg`), each run compared with its CDP run,
  and CDP is removed last.

The decisions this asks of the owner are in [section 13](#13-decisions-for-the-owner).

## 2. What the API replaces

The census shows CDP in five roles, and the API needs a replacement for each. Counts are of
call sites, as a measure of weight, not of need.

| Role today | How it is done | Call sites | Replacement |
|---|---|---|---|
| **Input** | `Input.dispatchMouseEvent`, `dispatchKeyEvent`, `dispatchDragEvent`, with `tb-click`'s aim-and-check and `tb-input`'s key names | 35 + 10 + 2 | `input.*` at the framework's input layer; `element.click` with the aim rule inside the IDE |
| **Reading state** | `Runtime.evaluate` of page objects: `toolWindowsById`, a list view's `dataNodes`, `window.editor`, `openEditors`, `fs.tree`, `fp2Item`, `context.codeExecuting`, a panel's `tree.rootFolder`, the problems panel's rows and the four counters, the console's list, `compilerLicence`, `liveIDEOptions`, `getProjectSettings` | ~190 expressions in `shoot_docs.mjs` alone | typed views, read whole |
| **Acting** | `executeIdeCommand("tb...")`, about 60 distinct ids; `restorePanelLayout`, `tbTheme_*`, `openEditors.openFile`, `editor.setValue`, `importFileByPath`, `debugSocket.request("evaluate")` | 60 ids | `command.execute`; `layout.*`, `theme.*`, `editor.*`, `project.*`, `debugger.*` |
| **Capture** | `Page.captureScreenshot` with a clip, `Emulation.setDeviceMetricsOverride` for 2x, `setDefaultBackgroundColorOverride` for alpha, a style sheet hiding all but the kept elements, a quiet style sheet against carets and animations, `--disable-gpu`; the DOM snapshot, `CSS.getPlatformFontsForNode` and canvas pixels for SVG | 3 + 12 + 2; the whole of `svgshot/` | `capture.raster`, `capture.vector` |
| **Hooks** | `Page.addScriptToEvaluateOnNewDocument` for the settings hook, the IDE fixes and the privacy rewrites (`SHOWN_ROOT`, `SHOWN_BUILD`, `SHOWN_CONSOLE_TIME`), `Fetch.failRequest` against the error-report address, `Network.*` to follow the compiler's sockets for the compile wait, `Emulation.setTimezoneOverride` | 6 + 1 + 4 | `--profile`, `configure` (clock, substitutions, no reporting), `compile.*` events |

Two things on that list are not the IDE's to replace. The *IDE fixes* applied in the page
(`IDE_FIXES`) patch defects of the current IDE; the new IDE either has the defect or not, and a
fix at run time is not something an API should offer. And the pictures of *running programs*
(`captureWindow`, through `tb_windows.py`) and of *Office hosts* are Windows' windows, which no
IDE API reaches; they stay as they are.

Two more are web content, and the owner decided them (D14): **the API automates the whole IDE,
arbitrary add-ins included, to the extent that the IDE interacts with them.** So the Webpage
pane (a second WebView2 the host lays over the page) and an iframe inside an add-in's tool
window are inside the API, reached through the `web` domain (section 6), and so is everything
else an add-in shows through the IDE. The help add-in's *detached* window, a WebView2 our own
add-in opens outside the IDE, is not something the IDE interacts with, so it is outside the
API: making it testable is our work on our add-in. The Skia IDE will presumably still embed a
WebView2 for web content, which is why the `web` domain is a pass-through to that browser's own
protocol rather than a second element model.

## 3. Principles

1. **A protocol, not a script host** (owner). Nothing in the API evaluates code in the IDE, and
   nothing reaches an internal object by name. Every capability is a named request with a
   schema. The dogfood backend *does* run JavaScript in the page: that is inside the
   implementation, which is the host, and nothing of it shows through the pipe.
2. **Reading is from the model, never from the pixels.** The harness learned this on the
   DEBUG CONSOLE (a virtual list draws what fits) and the problems panel (the view hides hints
   and infos); the API reads the IDE's own data, and a view is read whole in one answer so that
   its parts cannot disagree.
3. **Input is what a widget would get from a person.** A click is a pointer that moves, presses
   and releases at a point; a key is a down and an up with the modifiers around them; the
   framework's widgets cannot tell the difference, because the events enter where the OS's
   would. A semantic action (`command.execute`) is offered beside it, never instead of it: the
   lanes that test the IDE's own input handling need the real thing.
4. **Every wait is for a stated condition.** The IDE says when it is idle and what it is still
   doing; every view and event carries a version; no client needs a sleep.
5. **Deterministic by construction.** Same state, same bytes: software rasterisation, a fixed
   clock, animations off, substitutions at draw time. Then the client's noise rules become a
   guard, not a workaround.
6. **Nothing of the machine depends on the API.** Private desktops, jobs, slots, work folders,
   the broker and Drover stay the tools' own, as they are for every program the tools start. The
   API must not *need* a visible window, the foreground or the user's desktop; it must not
   choose a port or make a folder outside what it was given.
7. **Complete means the tools run.** The API is finished when `tbbuild`, `tbrun`,
   `check_examples`, `sweep_attributes`, `package_tests`, `bug_repro`, every lane of
   `addin-test` and `ide-test`, and `shoot_docs` with `--svg` run on it with CDP gone; the
   conformance suite is how Wayne's implementation shows the same.
8. **Minimal surface, no second way.** One way to name an element, one way to wait, one capture
   call per output kind. What a client can do for itself (compare pictures, subset fonts, draw
   annotations, pack projects) is not in the API.

## 4. Transport and lifecycle

### Named pipe or loopback TCP

| | Named pipe | Loopback TCP |
|---|---|---|
| Who names the endpoint | the client, a random name on the command line; nothing to discover | a port: either chosen (forbidden here: Windows hands out 1024 and up, and a compiler's socket can sit on any) or picked by Windows and reported back through a file or stdout, as `DevToolsActivePort` is |
| Security | a DACL the IDE writes: the starting user only; `PIPE_REJECT_REMOTE_CLIENTS` | open to every local user and program unless the IDE adds a token handshake |
| Several IDEs on one machine | one pipe each, by construction | one port each, each discovered |
| Implementation cost in twinBASIC | `CreateNamedPipe` + overlapped I/O; tbbroker and tblaunch both do it today | Winsock; tblaunch has a WebSocket module, but a plain socket server is still more than a pipe |
| Cost for Wayne | the same calls, in his framework's process | the same, plus the port report |
| Client cost | Node's `net.connect` opens `\\.\pipe\<name>` as it is | the same, plus reading the port |
| Remote use | none | possible, but the docs' tools never need it |

**Recommendation: a named pipe, client-named.** It is the only option with no port and no
discovery step, it matches tbbroker's contract and tblaunch's channel, and the security story is
one `SetSecurityDescriptorDacl`. The name is `\\.\pipe\<name>` with `<name>` from the command
line, `--automation <name>`; the client puts its pid and a random part in it, as
`controlName()` in tblaunch's client does. A name already in use is a start-up failure (exit
code and an `exiting` line on stderr), never a second instance.

### Who connects, and how many

- **One controlling connection at a time.** The IDE accepts one client; a second connection
  attempt is refused while the first is open. Observers that only read could be allowed later as
  a capability; nothing in the tools needs it.
- **The pipe exists before any window**, and the IDE waits for the client to connect, with a
  limit (20 s, tblaunch's) after which it exits. So a client never races the IDE's start-up, and
  the first request can shape it (`configure`, below).
- **When the client's end closes, the IDE ends** (exit 1, every child with it), as tblaunch does
  on the owner's word: a tool that dies leaves no IDE on a desktop nobody sees. `configure`
  takes `onDisconnect: "exit" | "stay"`, for the one case that wants the other (`tbbuild --keep`
  and `try-help-addin`, which hand an IDE to a person).

### Handshake

1. The IDE opens the pipe and waits.
2. The client connects. The IDE's first line is the `hello` event: protocol version (major,
   minor), the IDE's build and version, the capability list (section 5), the pid, the compiler
   architecture it will start with.
3. The client's first request is `configure` (section 4, below). Until it arrives the IDE has
   read no setting and shown no window. A client that wants nothing sends an empty one.
4. The IDE starts up, and sends `ready` once the main window exists and the UI is idle, with
   `{project: <path or null>, window: {bounds, scale}}`. A request that needs the UI before
   `ready` waits for it.
5. A project named on the command line opens as usual; `project.opened` and the first
   `compile.ended` follow as events, so `tbbuild`'s wait is a wait for two events.

### Shutdown and crashes

- `quit {code}` ends the IDE with that exit code after it has written its `exiting` event
  `{code, why}`, the last line on the pipe. Open documents are not saved and no dialog asks.
- A forced end is the tool's job object, as today; the API does not promise anything about it.
- **Crashes are events.** `compiler.crashed {pid, file, restarts}` whenever the compiler process
  goes down, with the file it was working on when the compiler names one (the current IDE
  names it only from the second crash, in trace mode; the spec asks for it on every crash);
  `compiler.restarted {pid, arch}` for each restart; `compiler.safeMode` when the IDE gives up
  restarting (today's `nocompile` state, which a client must see, since a clean build and Safe
  Mode look alike in the status bar). **No report leaves the process in automation mode**: the
  API's contract, not a blocked address.
- `ide.log {line}` carries what the IDE would write to its own log, for diagnosing a run, and
  `ide.internalError {message, where}` every unhandled error in the IDE's own code (today the
  page's `error` and `unhandledrejection`, which the lanes collect and assert empty).

### Settings isolation, first class

Today three mechanisms stand in for one: `--no-save-ide-settings` and `--no-update-recent-files`
stop most writes; a CDP hook answers `GetIDESetting` with the defaults for a list of keys that
has to be reviewed at every BETA; the registry tidy puts back what still leaks (`ProjectState`,
the `.twinproj` association). The lanes add a private `APPDATA` to keep the user's add-ins out.

**Decided (owner, D4): a profile folder, and a registry the client supplies as JSON.** Two
stores, one rule each:

- **`--profile <dir>`** holds every piece of state the IDE keeps in *files*: in the new IDE
  presumably its options, layouts, keymaps and recents, if it moves them off the registry; in
  the current IDE nothing, since it keeps everything in the registry. An empty folder is a fresh
  install's. `--addins <dir>` (repeatable) names the add-in roots in place of the install's and
  the user's folders, so a lane needs no copy of the install for that reason alone. The
  environment still reaches add-ins (`TB_ADDIN_TEST`), as today.
- **`configure.registry`** is the registry as the IDE sees it: a JSON tree mirroring the keys
  the IDE reads (`HKCU\Software\VB and VBA Program Settings\twinBASIC_IDE` with its
  `IDESettings`, `ProjectState`, `RecentlyOpened` and `Window` subkeys, `HKCU\Software\Classes`
  for the association, and whatever else the IDE reads), each key an object of subkeys and
  values, each value a string (the IDE's settings are `REG_SZ`) or `{type, data}` for another
  type. **The IDE reads only from the tree, and every write goes into the tree and never to the
  real registry.** The client reads the tree back at any time (`registry.read`), and
  `registry.changed {key, value}` is an event, so a test that asserts "the IDE saved X under Y"
  reads it there. The tree is kept by `tbIDEAutomation` as a JSON structure, so the same fake
  registry serves the library's own tests. A key path listed in `passThrough` is read from the
  real registry, read-only, when the tree lacks it; the default list is the licence's keys,
  since LLVM needs a licence, and `configure.licence: "none"` empties the list. A tree given
  empty, with the default pass-through, is exactly today's run: defaults everywhere, the licence
  real, nothing written anywhere real. For the current IDE the tree therefore *is* the
  settings profile, and `tb-defaults.mjs`'s key list goes away: the IDE reads the tree for any
  key it likes, and gets "no value" for what the client did not put there.

#### Add-ins and the fake registry

An add-in runs in the compiler's process, not the IDE's, and its registry access goes through
the runtime's `SaveSetting` family and whatever `Declare`s it makes itself, to the real
`HKCU\Software\VB and VBA Program Settings\<app>`. The owner's goal is that the compiler's
process sees the same tree the IDE does, as the capability `registry.addins`, specified now and
implemented later. Serving it means redirecting the registry calls of a process the IDE did
not write, and there are three ways, from the cleanest to the one that needs nobody's
cooperation:

1. **The runtime forwards.** The twinBASIC runtime's registry layer, in the compiler's process,
   is given a channel to the IDE at start-up (a pipe name in the environment, or the
   compiler's own connection to the IDE) and, while it has one, answers `GetSetting` from the
   IDE's tree and sends each `SaveSetting` to it, which raises `registry.changed`. Covers the
   runtime's calls only, not an add-in's own `Declare` of `RegSetValueExW`. Wayne's to build,
   since it is inside the runtime.
2. **A private hive.** The IDE writes the tree out as a registry hive file, loads it with
   `RegLoadAppKey`, and the compiler's process calls `RegOverridePredefKey` to point its
   `HKEY_CURRENT_USER` at that key, at start-up, before any add-in loads; the IDE watches the
   key with `RegNotifyChangeKeyValue` and reads the writes back into the tree. Covers every
   registry call in the process, `Declare`s included, since the override is Windows' own. Needs
   one call at the compiler's start, which only the compiler's own code can make: Wayne's,
   again, but a line rather than a layer.
3. **Patching the imports.** The dogfood could redirect `advapi32`'s registry functions in the
   compiler's process by patching its import table, as tblaunch's probe stubs already patch
   `CreateProcessW` and the socket calls; the patched functions forward to the IDE's tree over
   a pipe. Needs nobody's cooperation and covers the runtime's calls; it is the route the
   dogfood would take if it served the capability, and the one reason it does not at first.

The recommendation to Wayne is the second: it is one call, it covers everything, and the hive
file is the tree's own serialisation. Until an implementation serves the capability, the
documentation repository's lane runner keeps its snapshot of the add-in applications a lane
names, as today.

Why a store and not answers over the channel: a round trip per key puts the client in the IDE's
start-up path, makes start-up wait on a pipe, and needs the list of keys the client knows, which
is what breaks at every BETA. A tree given once at `configure` costs one message, and a folder
one argument. The IDE flushes a profile write before it answers the request that caused it, so
a client that reads the folder sees the write; `settings.changed {key}` says when a setting
changed by whatever route.

### What `configure` takes

The first request shapes the run, and everything a tool sets up through a page hook today is a
member of it, each with a default that is the safe one for an unattended run:

| Member | Values | Replaces today |
|---|---|---|
| `onDisconnect` | `"exit"` (default) or `"stay"` | the die-with-client rule, and `--keep` |
| `firstRun` | `false` (default: the agreements count as accepted when the profile lacks them) or `true` (the licence agreement, the error-reporting question and the first-run options are shown, and nothing is written) | `shot-first-run.mjs`'s guard |
| `licence` | `"registry"` (default: read, never written) or `"none"` (the IDE runs as Community, the real key untouched) | `licenceKey = ""` in the page |
| `errorReporting` | always off in automation mode; not a member | the blocked `fetch` to the report address |
| `network` | `"on"`, `"off"` (every request fails at once) or `"record"` (fails, and `network.requested {url}` is raised) | `Network.setBlockedURLs`, the XHR patches, `getPackages` dropped |
| `clipboard` | `"system"` or `"private"` (default: a store of the IDE's own; `clipboard.get/set` read and write it) | the `navigator.clipboard` replacement |
| `registry` | `{tree, passThrough}` (above) | `tb-defaults.mjs`, the registry tidy, the recorded `SaveIDESetting`s of the kits |
| `shell` | `"run"` or `"intercept"` (default: a shell command or a URL the IDE would run *on the user's behalf* is not run, and `shell.requested {command | url}` is raised). The IDE's own process management (ending its compiler, starting its helpers) is never a shell command in the new IDE and is never intercepted; today's kits let exactly `taskkill /PID n /F` through for that reason | the `Shell` stub, tblaunch's `link` |
| `exitRequests` | `"honour"` (default) or `"record"` (File > Exit and the close box raise `ide.exitRequested {reason}` after the IDE's own save prompt, and the IDE stays) | the recorded `Exit` and `CloseWindow` |
| `projectOpens` | `"honour"` (default) or `"hold"` (an open from any source raises `project.opening {path, source}` and waits for `project.proceed` or `project.cancel`) | `blockOpen` and the recorded `frontPageOpenProject`, `showNewProjectOptions`, `closeProject*` calls |
| `clock` | `{fixed: "<ISO>"}` or `{start: "<ISO>"}`, with `timezone` | the `Date` replacement, `setTimezoneOverride`, the time rewrites |
| `substitutions`, `forbidden` | section 8 | the shown-text rewrites and the user-name check |
| `quiet` | `true` (default: no caret, animation, transition or tooltip fade) | `QUIET_CSS`, the tooltip timer fix |
| `tooltipDelayMs` | the hover delay before a tooltip, default the IDE's | the 1.5 s rests |
| `window` | `{clientSize: {w, h}, scale, state: "normal" | "maximized"}` | `setDeviceMetricsOverride`, `fixPageSize`, the maximised title bar |
| `recents` | `{projects: [...], vb6: [...]}` | `__tbRecents`, `__tbVb6Recents` |

Each of these is also a request of its own (`ide.setClock`, `window.setClientSize`, ...) for a
scenario that changes it mid-run. A command-line error in automation mode (a second positional
argument, a bad flag) is an `exiting` line with the reason, never a message box. The IDE's
bitness is not part of the API: the shipped IDE is a 32-bit process that starts 32-bit and
64-bit compilers, and tblaunch's IDE mode is the same.

### Ports, desktops and the broker

Nothing changes. The IDE is started on a private desktop by `tb_windows.py` in a job, as every
program is; the slot still names the folders; the pipe needs no lease. The one new requirement
on the IDE: **it must not need the foreground to work.** The current page calls
`HostForceFocus()` at load and the harness hides it on another desktop; the Skia IDE in
automation mode should neither force focus nor require it for input or capture.

## 5. Framing and message model

### Framing

Two candidates: one JSON object a line (NDJSON), as tbbroker and tblaunch's channel; or
length-prefixed frames (`u32 length` + UTF-8 JSON, optionally followed by a binary body).

**Recommendation: NDJSON**, with binary as base64 members. It is already the house format,
trivial to write and read in twinBASIC and Node, and readable in a log. The cost is base64 on
pictures (a 2x capture of a 1600 by 1000 window is a 1 to 3 MB PNG, 1.3 to 4 MB in base64) and a
line scan over multi-megabyte lines, neither of which matters at the tools' rates (a few
captures a second at most). Rules: a line is at most 64 MB; a line that is not a JSON object
is answered `badLine` (id `null`) and ends the connection (what follows cannot be trusted); unknown members are ignored. Length
prefixes stay the fallback if a measurement ever shows the scan to matter.

### Envelopes

- **Request** `{"id": <any JSON>, "method": "<domain>.<name>", "params": {...}}`.
- **Answer** `{"id", "result": {...}}` or `{"id", "error": {"code": "<token>", "message": "<text>", "data": {...}}}`.
  Answers may come out of order; a client matches by `id`.
- **Event** `{"event": "<domain>.<name>", "seq": <n>, "params": {...}}`, `seq` increasing by one
  over every event of the connection, so a client can tell a gap and can say `since`.
- A request is carried out or it is not: a compile with errors is a `result` that says so, and an
  `error` means the request was refused or failed. tblaunch's channel draws the same line.

### Concurrency

- Reads (views, element queries, waits) run at any time, several at once.
- **Actions are serialised**: one of `input.*`, `element.click`, `command.execute`, `capture.*`
  or a mutating view call runs at a time; a second one while one runs is answered `busy` with
  the running one's id. This keeps an input sequence intact and makes "what happened" attributable.
- Every request has a time limit the client gives (`timeout` in `params`, default 30 s); the
  IDE answers `timeout` with what it knows of the state rather than letting the request hang.

### Subscriptions

`subscribe {events: [names or "domain.*"]}` and `unsubscribe`. Nothing is delivered unsubscribed
(tblaunch's rule, which made `listen` in `tb-cdp.mjs` necessary). Events a tool is written to
wait for carry enough to act on without a follow-up read (a `compile.ended` carries the counts
and the rows' summary; `dialog.opened` carries the title, text and buttons).

### Errors

A fixed set of codes, each a token the client matches on, never the text:

`invalidParams`, `unknownMethod`, `unsupported` (a capability this build lacks), `busy`,
`timeout`, `noSuchElement`, `stale` (a handle whose element is gone), `notVisible`, `zeroSize`,
`covered {by}` (the aim rule), `noProject`, `dialogOpen {dialog}` (a modal state that makes the
request meaningless), `compilerDown`, `notIdle` (a capture asked with `requireIdle` while the UI
is not), `refused {why}` (a request the IDE declines on its own grounds, the message says why).

### Versioning and capabilities

`hello` carries `{protocol: {major, minor}, ide: {build, version, arch}, capabilities: [...]}`.
Additions (a new method, a new optional member, a new event) bump `minor`; a change in meaning
bumps `major`, and a client refuses a major it does not know. `capabilities` lists every method
and event name the build serves, and feature tokens for what is optional:
`capture.vector`, `capture.alpha`, `capture.childWindows`, `clock.fixed`, `substitutions`,
`test.*`. A client decides by capability, never by build number. The current harness's
`MIN_BUILD` becomes a `protocol.major` check.

## 6. The object model

### Two layers

A generic tree would make a client parse the IDE's structure to find a diagnostic's line; a set
of typed calls alone would leave no way to aim a click at a widget the spec never named. So two
layers, and the spec says which questions each answers.

**The element tree** is for *where* and *what is drawn*: aiming input, framing a capture,
anchoring an annotation, asserting that something is on screen.

```
node: { handle, id, role, name, text, bounds: {x, y, w, h} (client px, 1x),
        visible, enabled, focused, states: [...], properties: {...}, children: [handle...] }
```

- `id` is the **automation id**: a stable string the IDE gives a widget. The contract asked of
  Wayne: every control the IDE names (a toolbar button, a menu, a panel, a dialog's button, a
  tab, a status field) carries an id that does not change between builds while the control
  exists, a dotted path of the control's place (`toolbar.build`, `menu.project.settings`,
  `panel.problems`, `dialog.projectSettings.ok`); the command a control runs, where there is
  one, is in its `properties.command`, not in the id. A widget with no given id gets one from
  its path (`parent-id/role[n]`), stable within a session. An add-in's element keeps the id the
  add-in gave it, under its tool window's id.
- `role` is from a short fixed list (window, panel, toolbar, button, menu, menuItem, tab, list,
  listItem, tree, treeItem, editor, textBox, checkBox, dialog, statusField, splitter, custom).
- `handle` is an integer valid until the element is destroyed; `element.destroyed` is an event;
  a request on a dead handle is `stale`.
- `element.find {selector, within, all}` returns nodes. A selector is an object, not a query
  language: `{id}`, `{role, name}`, `{text}`, `{role, text, nth | last}`, any combination, with
  `within` a handle. Of the matches, the visible ones first (the rule `tb-click` learned on list
  views that keep rows they drew before).
- `element.tree {root, depth}` reads a subtree; `element.describe {handle}` one node with its
  properties (the widget's own: a checkbox's value, a text box's text, a tab's file).
- `element.scrollIntoView {handle}`.

**The typed views** are for *what the IDE knows*: read whole, versioned, consistent.

| View | Read | Change |
|---|---|---|
| `ide` | ready, UI locked (today's `lockUICount` and overlay), responsive (answered off the UI thread), theme, zoom, pid | `theme.set` (returns once applied), `ide.setZoom`; events `ide.exitRequested`, `ide.internalError`, `ide.log` |
| `window` | title, state, bounds, client size, scale | `window.setClientSize`, `window.setState`; event `window.titleChanged {title}` (the history a test keeps today) |
| `registry`, `settings` | the fake registry tree as it stands, writes included; the profile's settings | `registry.read {key}`, `registry.write {key, name, value}` (a test seeding mid-run); events `registry.changed {key, value}`, `settings.changed {key}` |
| `web` | the embedded browsers the IDE hosts (the Webpage pane, an iframe in a tool window, an add-in's `iframe` element): each a frame with its host element, URL and bounds; `web.devtools {frame, method, params}` passes a method of the browser's own DevTools protocol through, from a list named one by one in the spec and limited to reading (the DOM, its snapshot, styles and fonts, the accessibility tree, resources), input and capture; nothing that changes the page, runs script or navigates | `web.navigate {frame, url}` for the Webpage pane |
| `project` | path, dirty, closing, loaded, trace mode, settings (JSON), the files as the IDE holds them (`project.readFile`, `project.files` by folder: Sources, Resources, Packages, References, each with type), unsaved transactions | `project.open {path}` (the whole File > Open path, no dialog), `project.close {discard}`, `project.new`, `project.saveAll` (returns once written: today's "saving to disk [DONE]"), `project.saveAs`, `project.import {vbp}`, `project.export {dir}`, `project.setSettings`, `project.setTraceMode`; events `project.opening {path, source}` (source: commandLine, menu, recent, card, dragDrop, api), with `project.proceed/cancel` under `configure.projectOpens: "hold"`, `project.opened`, `project.closed`, `project.saved` |
| `explorer` | the Project Explorer's rows with their UI state: path, name, folder, collapsed, selected, shown, bounds; object or file view; the filter | `explorer.expand/collapse/select/reveal`, `explorer.setMode`, `explorer.setFilter`; rename, delete and drag through input |
| `editor` | the active editor: file, text, cursor, selection, focus, scroll position, visible range; the tabs (name, file, selected, dirty, loading, bounds); markers, decorations, folding and breakpoints by line; the position of a line and column on screen (`editor.positionRect`); the open widgets (hover text and links, signature help, the completion rows, add-in widgets) | `editor.open {file, line, column}` (returns once the cursor is final), `editor.setCursor`, `editor.setSelection`, `editor.replace {range, text}`, `editor.setText`, `editor.undoTo {version}`, `editor.closeTab`, `editor.revealLine`, `editor.command {id}` (an editor's own command by id) |
| `language` | the compiler's answers as the IDE asks them: `language.hover`, `language.definition`, `language.completion` (lazy too), `language.signatureHelp`, each at `{file, line, column}`; pending requests | |
| `problems` | the counts (four severities) and every row (severity, code, message, file, line, column), one answer, with the compile's sequence number | the filters (`showHints`, `showInfos`) |
| `console` | every line with a monotonic id, its kind (colour class: print, IDE, error, link), its time and its text as printed, whitespace exact; `console.lines {since: id}`; an appended line keeps its id and raises `console.appended` | `console.clear`, `console.execute {text}` (returns when the run ends or first pauses; decision 28), `console.setTimestamps`; events `console.line`, `console.cleared {lines}` with the lines erased |
| `compiler` | state (idle, compiling, down, safeMode), pid, arch, the services badge (OPERATIONAL, LIMITED, ... with its tooltip), licence (set, edition), the last compile's seq and counts, the add-in list as the compiler reports it and the add-in root folder; the request tap as events (`compiler.request/response {channel, id, method, ms}`) when subscribed | `compiler.restart`, `compiler.setTarget {arch | "nocompile"}` (Safe Mode on purpose, and off, with no project open) |
| `build` | the last build: verdict, output file, refusal, phases, the `[RunAfterBuild]` run's phases | `build.start {kind: "build" | "clean"}`, refused with `licencePending` or `uiLocked`; events `build.started`, `build.ended {ok, output, refusal, log}`, `run.started/ended` |
| `debugger` | running, paused, the stop place, the error panel (header, text, frame, buttons), the call stack, locals and watches as trees of `{name, value, type, expanded, children}`, the memory pane's rows, the breakpoints | `debugger.evaluate {expression, context: "repl" | "test"}` (the test context is `tbrun --tests`'s), `debugger.addWatch/clearWatches`, `debugger.setBreakpoint/clearBreakpoints {file, line}`, `debugger.expand {path}`, `debugger.setValue {path, value}`, `debugger.hover {file, line, column}`, `debugger.errorPanel.press {button}`, `debugger.memory.show {expression}`; the run and step commands through `command.execute` |
| `dialogs` | every dialog up, native boxes included, each with kind (dialog, messageBox, progress, native), title, text, fields, buttons and bounds, in stacking order; the New / Open Project dialog's sections, search, cards and rows with their item (name, path), selection and focus | `dialog.answer {dialog, button}`, `dialog.setField {dialog, field, value}`, `dialog.close`, `dialog.queueAnswer {kind, answer}`; events `dialog.opened/closed` |
| `notifications` | the non-modal notifications shown, with text and buttons | `notification.press`, `notification.dismiss`; event `notification.shown {text}` |
| `menus` | the menu bar's items; an open menu's items with text, enabled, checked, keys, submenu, bounds | `menu.open {path}`, `menu.invoke {path}`, `menu.close`; context menus by `input.pointer` right-click, then the same view |
| `layout` | the panels: id, shown, docked or floating, bounds, z-order; the active layout and the saved ones | `layout.show/hide {panel}`, `layout.float {panel, rect}`, `layout.dock {panel, target, side}`, `layout.set {name}`, `layout.reset`; a drag through `input.drag` |
| `toolWindows` | each add-in tool window: id, title, visible, docked or floating, bounds, its content's element subtree, a list view's items as data (every item, drawn or not) | `toolWindow.show/hide` |
| `designer` | the open form or report designer: the controls with name, bounds and properties, the selection, the zoom, the grid; the Properties panel's rows; the Toolbox's tiles | `designer.select {names}`, `designer.setProperty {control, name, value}`; moving, sizing and the context menus through input |
| `options` | the IDE options as the IDE holds them, with each one's default and whether it differs | `options.set {name, value}` (applied as the Options dialog applies), `options.reset` |
| `keymap` | the shortcut groups, the active ones, every binding | `keymap.setActive {groups}`, `keymap.bind {command, keys}` |
| `commands` | every command id with its caption, enabled state and keys | `command.execute {id, args}` (an unknown id is `unknownCommand`) |
| `clipboard` | the private clipboard's text | `clipboard.set {text}` |

A **list view** or a **tree** anywhere in the element tree (the console, the problems panel, a
tool window's list, the explorer) gives its items as data: every item, with `visible: false` on
the ones not drawn, so that the virtual-list lesson (11 of 120 lines scraped) is a rule of the
model, not of each client.

**Embedded web content** (D14). A WebView2 the IDE hosts appears in the element tree as one
node of role `webContent` with the frame's id, and the `web` domain is how a client reads
inside it: the browser's own DevTools protocol, which the host has in process
(`CoreWebView2.CallDevToolsProtocolMethod` and its event receivers), passed through for an
allow-list of domains. This is the one place the API carries another protocol, and it is
deliberate: web content is a DOM and the DevTools protocol is its model; a second element
model for it would be a translation Wayne would have to write and we would have to trust. The
allow-list keeps the owner's rule: `Runtime`, `Debugger`, `Page.addScriptToEvaluateOnNewDocument`
and anything else that runs script are refused with `webRefused` (SPEC.md section 5.16). Input to a frame goes
through `web.devtools` as `Input.*` at the frame's own coordinates, which the IDE translates
from client coordinates when the client asks `element.click` on an element inside the frame;
a raster capture composites the frame's pixels; a vector capture of a target that holds a
frame draws the frame's content from a DOM snapshot taken through `web.devtools`, by the
converter the documentation repository already has, so `capture.vector` of such a target is the IDE's SVG
with the frame's SVG placed in it by the client, not by the IDE.

Each view's answer carries `version`, which changes when the view changes, and each has a
`<view>.changed {version}` event. A client that wants "the rows once the compile has ended" waits
for `compile.ended {seq}` and reads `problems` once; the two cannot disagree because the counts
and the rows come in one answer.

### What a tool reads today that needs no call

Several reads today are the tooling checking its own hooks (`window.__tbDefaults`,
`__tbKeptClears`, `__shotAnswers`) or working around the view (`style.maxHeight = "none"` to
show a whole list). Those go. Several more set page internals to put the IDE into a state for a
picture (`packagePublisherName`, `licenceKey = ""`, `showModalNotification(...)`,
`g_RecentlyClosedTabs`): section 10 proposes a small, explicit set of **test hooks** for the ones
that have no honest route, and the owner decides whether each is wanted.

### Input

`input.pointer {action: move | down | up | click | doubleClick | wheel, x, y, button, modifiers, clickCount, delta}`,
`input.drag {from, to, steps, modifiers}`, `input.key {action: down | up | press, key, code, modifiers}`,
`input.text {text}` (one key press per character, as `typeText`, so an add-in that searches on
key-up sees each), `input.hover {x, y}`. Coordinates are client pixels at 1x. Keys are named as
a US keyboard names them (`key`, `code`, virtual key), the convention the IDE already matches
shortcuts on.

**Where the events enter.** The spec asks that injected input enter the framework where the
OS's messages are translated into the framework's pointer and key events: after the message
loop, before hit testing and focus. Then a widget cannot tell the two apart, a shortcut matched
on a key-up pair fires, a control that acts on the press acts, and nothing needs the foreground.
`SendInput` is not acceptable: it needs the foreground on a visible desktop.

**`element.click {selector | handle, button, modifiers, clickCount}`** is the call the tools use
most, and it carries the aim rule the harness learned the hard way: scroll the target into view
if it is partly hidden; find what is at its centre point; refuse with `covered {by}` when it is
something else, `zeroSize` when the element has none, `notVisible` when it is off screen; press;
and report in the result which element the press landed on, so that a page that moved between
the aim and the press is caught (`tb-click`'s one-shot `pointerdown` listener, now the IDE's own
knowledge). It waits for its target up to a limit, because an add-in's element is in the model a
moment before it is drawn. Which element *handles* a click remains the IDE's layout and the
scenario's problem, as today (Sample 15's label beside the line).

### Commands

`command.execute {id, args}` runs a command of the IDE's registry (the ids the keymap already
names, which `ide_js keymap` writes the Keyboard Shortcuts page from). `commands` lists them
with captions, enabled state and keys. A command's effect is observed through views and events,
never assumed; the result says only whether the command was dispatched.

## 7. Settling

Today the tools settle by: following the compiler's sockets for `compilationStarted` and
`publishDiagnostics` and believing a compile once it has been the latest for 300 ms and the
status bar agrees; MutationObservers on dialogs; `document.fonts.ready`; `.flashElement` gone;
a 700 ms wait after `revealLineInEditor`; `frames()` (two animation frames); and repeated
captures until two agree. Each is a guess at a signal the IDE has and does not give.

**`wait.idle {for: [...], quietMs, timeout}`** waits until every named condition has held for
`quietMs` (default 100) and answers `{idle: true, frame}` or `{idle: false, pending: [...]}` at
the timeout. The conditions, each precisely defined for Wayne:

- `ui`: the input queue is empty; no layout is dirty; no paint is pending; no animation is
  running (none is, in automation mode); no deferred UI work is queued; the frame counter has not
  advanced in `quietMs`.
- `compiler`: no compile is in flight, the last `compile.ended` is at least 300 ms old (a
  keystroke starts a compile of its own), and no restart is in progress. In Safe Mode the
  condition fails at once with `safeMode`, so a clean build and Safe Mode cannot be confused.
- `debugger`: not between a run or step request and its stop or end.
- `io`: no project load, save, import or export is in progress; the file tree is complete.
- `editor`: the editor has finished revealing and decorating after an open (today's 700 ms).
- `all`.

Two more conditions: `licence` (the licence has been validated, which a build needs or it fails
after five seconds) and `unlocked` (no modal or progress box holds the UI).

`ui.frame {n}` events (subscribable) give the frame counter for a client that wants to wait
for "two frames". Every view's `version` and every event's `seq` let a client wait for a
*change* (`wait.change {view, from: version, timeout}`), the replacement for the MutationObserver:
a menu opened or closed, a tab's spinner gone, a tree row present, a dialog stable (its version
unchanged for `quietMs`), a theme applied (`theme.set` returns when it is). The console gets the
one special wait, because `tbrun` and the add-in lanes live on it: `console.wait {since, pattern,
quietMs, timeout}` returns at the first line matching `pattern` after `since`, or once the console
has been quiet for `quietMs`.

The compile wait becomes: `compile.started {seq}` and `compile.ended {seq, counts, files}`
events from the IDE, which knows when its compiler has answered for every file, plus `wait.idle
{for: ["compiler"]}`. The three rules the harness keeps (a compile that had ended before the wait
began does not count; a compile is believed only once it has been the latest for 300 ms; a
compile from before a restart never counts) become one sequence number and one `compiler.pid`.

**Deterministic time.** `configure {clock: {fixed: "<ISO>"} | {start: "<ISO>"}}` makes the IDE
read its wall clock from the API (fixed, or running from the given instant) for everything it
shows: console timestamps, the import log, CodeLens times, "time taken" lines. `clock.set`
changes it. This replaces the `SHOWN_CONSOLE_TIME` and `SHOWN_IMPORT_TIME` rewrites and
`fixTimeTaken`, and it is what makes a picture of a console stable across runs. `tbrun`'s
timings are the client's own clock and unaffected.

## 8. Capture

### Raster

```
capture.raster { target: {handle | rect | "window"}, scale: 1 | 2, background: "theme" | "transparent",
                 keep: [handles], exclude: [handles], requireIdle: bool, theme: "dark" | "light" | null }
  -> { png: base64, bounds, scale, substituted: [...], forbidden: [...] }
```

- **Drawn by software Skia at the asked scale**, the layout at 1x: the same layout at 1x and 2x,
  which is what `--force-device-scale-factor=1` plus `setDeviceMetricsOverride` approximates
  today. The result is byte-stable for a still page: no compositor, no GPU, no alternating grey
  levels, so `settleCapture`'s back-to-back captures become a one-capture check.
- **`background: "transparent"` with `keep`** is the cut-out: the kept subtrees are drawn, the
  rest is alpha 0. Menus and their bars, dialogs with their shadow left out: the pictures the
  owner decided on.
- **Quiet by default in automation mode**: no caret, no blinking, no animation, no hover effect
  from a pointer that was parked, no focus ring unless `input` put the focus there. `configure
  {quiet: false}` turns the normal behaviour back on for a lane that tests it.
- **`theme`** switches for the capture and back, so a shot's two passes need no state of their
  own; `theme.set` stays for a scenario that wants the theme for longer.
- A target whose bounds include an embedded child window (a WebView2) has it composited in when
  `capture.childWindows` is a capability; otherwise the area is drawn as the framework sees it.
- **Not byte-stable today, byte-stable tomorrow**: the client keeps its noise rules as a guard,
  and the conformance suite asserts that two captures of a still state are identical.
- **`capture.window {frame: true}`** captures a top-level window of the IDE's process with its
  frame, as `captureWindow` does for a program today, for the pictures that need the frame.
- **`capture.text {target}`** returns the text runs drawn inside the target, each with its
  text, bounds and whether it is cut by the clip: what `TEXT_IN_CLIP` and `VISIBLE_TEXT` read from
  the DOM today, for the two-theme comparison and for an anchor by text.
- **Tooltips and drop-down lists are the IDE's own drawing** in the new framework (not a native
  `title` tooltip or a native `<select>`, which no capture holds today and a replica stands in
  for), so a hover with `configure.tooltipDelayMs` at 0 shows a tooltip at once, and a capture
  holds it.
- **Cropping a code picture** (hidden line ranges today) is a crop of the capture at the lines'
  bounds from `editor.positionRect`, on the client.

### Vector

```
capture.vector { target, keep, exclude, theme } -> { svg: text, fonts: [{family, weight, style, file, glyphs: [...]}], images: n, unsupported: [...] }
```

The site's SVG pictures are text as text in subset fonts, with hinting kept (owner); the current
converter rebuilds that from a DOM snapshot, Chromium's font choices per run and the page's
`@font-face` rules, in several thousand lines, and judges itself against the PNG. With Skia the
drawing *is* a list of operations, and the IDE can write it out.

What the spec requires of the SVG, whatever makes it:

- every text run as `<text>` (or `<tspan>`) with `font-family`, `font-weight`, `font-style`,
  `font-size` and per-glyph `x` positions, never as paths; the font files the runs were drawn
  with, listed in `fonts` by path with the glyph ids used, so the client subsets them as
  `subset_font.py` does today;
- images embedded as data URIs at their own pixels; clips and transforms as SVG clips and
  transforms; gradients as SVG gradients; a blur or an effect the SVG model lacks drawn as a
  raster of its own box, and named in `unsupported`;
- the same bounds and scale as the raster of the same target, so the two can be judged against
  each other as `diffSvg` does now.

**Decided (owner, D7): SVG written by the IDE, and we write the bridge from the recorded
drawing to SVG, `tbSkiaSVGInterop`, a repository of its own, so that Wayne does not have
to.** What the bridge takes as input decides what the spec asks of the IDE, and the candidates
are not equal:

| Input | What it is | Why not, or why |
|---|---|---|
| A serialised `SkPicture` (`.skp`) | Skia's own recording, written by `SkPicture::serialize` | Its format is private to the Skia version that wrote it, and the raster-only cut tbSkia links (`tb-skia-raster-kit\dist-cut`, with no record of the Skia commit) may not carry the serialiser; a bridge reading it would have to be built against that very Skia. Not an input |
| An `SkPicture` in memory, played back | tbSkia has `SkPictureRecorder` and `SkPicture.Playback(canvas)` | Playback draws into an `SkCanvas`; intercepting it means an `SkCanvas` subclass, which twinBASIC cannot make and the cut does not ship (`SkSVGCanvas` is Skia's `svg` module, not in a raster-only build). An input only if Wayne adds `SkSVGCanvas` to his build, in which case the bridge is thin |
| **A display list recorded above Skia** | the framework's own draw calls, recorded by a canvas the framework draws into instead of the surface: one record per call (the paths, rectangles, text runs with typeface, size, glyph ids and positions, images, clips, transforms, paints), in a format the bridge's own specification defines | Version-independent, needs no change to Skia, keeps text as text by construction, and is what a framework that wants to test its own drawing needs anyway. **The input** |

So the spec asks the IDE for one thing: **draw a widget subtree through a canvas the IDE can
swap**, the Skia surface for the screen and a recorder for a vector capture, where the recorder
is a twinBASIC class of `tbSkiaSVGInterop` with the drawing calls of tbSkia's `SkCanvas` (a
class rather than tbSkia's UDT, since a UDT's methods cannot be swapped under a caller). The
bridge then writes the SVG: `<text>` runs with the font's family, weight and style and
per-glyph positions, images as data URIs, clips, transforms and gradients as SVG's own, an
effect SVG lacks drawn as a raster of its box and named in `unsupported`, and the list of font
files and glyphs used, for the client's subsetting. `capture.vector` is the IDE calling the
recorder on the target subtree and returning what the bridge wrote. The bridge also takes an
in-memory `SkPicture` *if* the IDE's Skia carries `SkSVGCanvas`, by playing it back onto one
and post-processing the result to the same conventions; that path is a capability of the
bridge, not a requirement on the IDE. The recorder's record format and the SVG writer are the
`tbSkiaSVGInterop` repository's own specification; `SPEC.md` asks of the IDE only that it draw
a subtree into the recorder it is handed. The bridge needs tbSkia and nothing of the current
IDE, so it is built beside the dogfood, not after it.

### Substitutions and privacy

`configure {substitutions: [{find: <text | regex>, replace: <text>, where: ["draw", "views"]}],
forbidden: [<text | regex>]}`. A substitution applies as text is laid out for drawing (so a
picture shows `C:\tbshots\...`, `BETA 1234`, `0.15.1234`) and, where asked, in the text the views
return; `forbidden` patterns (the Windows user name) are checked against every text run of every
capture, and a capture that would draw one fails with `refused` naming the pattern, the rule the
tool enforces today after the fact. Captures report what they substituted (`substituted`), so a
run can say which pictures named the build, as `noteShown` does.

A substitution is also how a designer's `FormDesignerId` GUID and a memory address are shown
fixed. What this does not cover: a program's own window (drawn by Windows, pinned in the
fixture as today), and the Webpage pane's content (web, frozen as today).

### What leaves the API

Composites (the parts laid out in a full-window layer and captured as one) and annotations
(the SVG layer drawn in the page above everything) are drawn *in the page* today because the
page was the only renderer the tool had. With deterministic captures and exact element bounds,
both are a client-side composition over the captured PNGs and SVGs: `annotate.mjs` already
draws SVG from anchors, and a composite is a placement of clips. **Recommendation: keep both out
of the API** and move them to the client when `shoot_docs` is ported; the API gives bounds and
captures and nothing else. The judge, the noise rules, the ledger and the review tool are
unaffected.

## 9. Modal dialogs never block the channel

Three things block the page today: `alert()` (37 sites) blocks the renderer so that no CDP call
answers, and one opened before the connection cannot be answered at all; a synchronous host call
(a native `MessageBox`, a file picker) blocks the page's one thread; and a modal dialog of the
IDE's own is a layer in the page, which is harmless.

The contract for the Skia IDE:

1. **The channel is served off the UI thread**: a reader thread takes lines, a writer thread
   writes them, and requests that need the UI are posted to it and taken in its message loop
   (tblaunch's `Control` module does exactly this, bounded to 50 ms of channel work per turn).
   `ide.get` is answered from the channel's thread, from a copy of the ide view the UI thread
   publishes; other reads may be (decision 22).
2. **A nested modal loop still serves the queue.** If the framework runs a nested message loop
   for a modal dialog, that loop dispatches the channel's posted work too. In-window modal
   layers with no nested loop are the better design and the one to recommend to Wayne.
3. **Every dialog is an event and has an answer.** `dialog.opened {dialog}` with title, text,
   fields and buttons; `dialog.answer`. The IDE's own message boxes and notifications are in the
   `dialogs` and `notifications` views like any other.
4. **Native dialogs go through an indirection.** Where the IDE would call `MessageBoxW`,
   `GetOpenFileNameW` or a shell dialog, automation mode routes the call through a provider the
   channel can answer: `dialog.opened {kind: "native", picker, title, filter, initialFolder,
   multi}`, with `picker` one of the IDE's own picker kinds, each named in the spec
   (`chooseFolder`, `openFiles`, `openIconCursor`, `openImage`, `openPackage`, `openProject`,
   `openProjectVBP`, `openTypeLibrary`, `saveProjectAs`, `messageBox`), and the client's
   `dialog.answer {button | path | paths}` is what the call returns, an empty answer being
   Cancel; no window is shown.
   A client may also queue answers ahead (`dialog.queueAnswer`), as tblaunch's `answerDialog`
   does, for a call the IDE makes synchronously on the UI thread, where asking the client first
   would deadlock the thread that must deliver the answer. Unanswered after a limit, the dialog
   is cancelled and the event says so.
5. **Every request is answered within its limit**, with `timeout` and the IDE's state, so a
   client never hangs on a wedged IDE; a wait included, since nothing can tell truthfully
   whether the UI is idle while its thread does not respond (decision 22); and `ide.state` is answered from the channel's thread even
   when the UI thread is not responding, so the client can tell "busy" from "dead".

## 10. What is in the API, and what stays out

**In** (each because a tool does it today and it is the IDE's own knowledge or its own action):
the lifecycle, `configure`, the element tree and its selectors, `element.click`, the input
calls, the commands, the views and their mutators in section 6, `wait.*`, the clock, the
captures, the dialogs, the subscriptions and the capabilities.

**Out** (each because the client does it better, or it is not the IDE's):

- reading and writing files, packing and unpacking projects (`impexp`), staging a project copy
  with a build path (`tbbuild` keeps doing it);
- desktops, jobs, slots, ports, the broker, Drover;
- comparing pictures, noise rules, the SVG judge, font subsetting, annotations, composites,
  the ledger;
- evaluating code in the IDE, reaching an internal object, patching a defect at run time;
- the compiler's own sockets (a client of the API never speaks to the compiler; `tblaunch
  serve` and `compiler-client.mjs` are another tool with another purpose);
- the pictures of running programs, Office hosts and web pages;
- running an external browser or any program (an add-in under test prints `open <url>` and the
  client reads the console, as today).

**Borderline, proposed in:**

- `debugger.evaluate`: `shoot_docs` and `tbrun --tests` evaluate expressions as the DEBUG
  CONSOLE does; it is the IDE's own capability and has no other route.
- `project.setSettings`: shots set a template's build path; a person does it in a dialog, so
  the API may.
- `project.import {vbp}` with the dialogs answered: the VB6 import pictures.
- `profile`'s recents and the licence display: pre-seeded in the folder, not over the channel.

**Test hooks, for the owner to allow or refuse one by one.** A few pictures and lanes need a
state no honest action reaches: a package-publish success box (`showModalNotification` with a
fixed text), the "recently closed tabs" list, a compiler killed from outside as a crash kills it,
the services badge held at LIMITED by stopping the IDE at a start-up stage, and a second client
of the compiler's own sockets (`compiler-client.mjs`, for the two lanes that order frames to the
compiler by hand). Proposed: a `test.*` domain, served only in automation mode, listed in
`capabilities`, each call named in the spec and nowhere else:

- `test.showNotification {text, buttons}`;
- `test.setRecentlyClosedTabs {files}`;
- `test.killCompiler` (what a crash does, without a reproducer);
- `test.holdStage {stage}` and `test.releaseStage` (the IDE pauses before a named start-up
  stage, such as connecting the file system, and goes on when released);
- `test.compilerEndpoints` (the compiler's channel addresses and key, for a client of the
  compiler's protocol beside the IDE's; the tap in the `compiler` view is the ordinary route);
- `test.holdResponse` and `test.releaseResponses` (the compiler's next answer of a named
  method is held before the IDE sees it: the `breakpoints` lane holds a `didChangeV2` answer to
  show that an F9 in that window is kept, which observing the traffic cannot do).

Six, not an open door; anything else is a real command or a real state. The Community-edition
picture needs none: `configure {licence: "none"}`; the splash is `test.holdStage {stage:
"splash"}`; the clipboard wrappers of the lanes are `configure.clipboard: "private"`; a lane
that reads an answer's body uses the tap with `compiler.tapDetail`.

## 11. Completeness against REQUIREMENTS.md

Section 19 of [REQUIREMENTS.md](REQUIREMENTS.md) lists the needs; each has a call or a stated
reason for none.

| Need (REQUIREMENTS.md 19) | Met by |
|---|---|
| Isolation: no user settings read or written, defaults, first-run simulation | `--profile <dir>`, `configure.firstRun` |
| recent lists supplied by the client | `configure.recents` |
| no network or error reports unless allowed | `configure.network`, reporting always off |
| private clipboard | `configure.clipboard`, `clipboard.*` |
| non-visible desktop, no focus or foreground | a contract of automation mode (section 4); the desktop stays the tools' |
| Lifecycle: unique endpoint, IDE and compiler pids | the client-named pipe; `hello.pid`, `compiler.pid` |
| clean kill of the tree | the tools' job object, unchanged; `quit` for the orderly case |
| startup and blocked-state reporting, UI-thread responsiveness | `ready`, `exiting`, `ide.responsive` answered off the UI thread, `ide.log`, `ide.error` |
| disconnect ends the IDE, or not | `configure.onDisconnect` |
| Project: open, close, switch, dirty, save, in-memory files and settings, tree with UI state, New/Import/Export, Safe Mode and TRACE reset | `project.*`, `explorer`, `compiler.setTarget {"nocompile"}`, `project.setTraceMode` |
| Compiler: settled events with round, counts and diagnostics atomically | `compile.started/ended {seq, counts, rows}`, `problems` |
| restart and kill | `compiler.restart`; `test.killCompiler` |
| target get/set; licence state and an unlicensed mode | `compiler.setTarget`, `compiler` view; `configure.licence` |
| services state and startup stages | `compiler.services`; `test.holdStage` |
| add-in list and root folder | `compiler` view |
| LSP-equivalent queries | `language.*` |
| a request/response tap; endpoints for a second client | `compiler.request/response` events; `test.compilerEndpoints` |
| test-mode and REPL evaluate | `debugger.evaluate {context}` |
| Build and run: build/clean with refusal reasons, structured verdict and output, `RunAfterBuild` phases | `build.start`, `build.ended`, `run.*` |
| run/stop/step/break, preview, error-panel state and actions | `command.execute`, `debugger` view, `debugger.errorPanel.press`; a previewed form is a native window, captured as a program's is |
| Console: content with ids, kinds, timestamps, whitespace; marks; appended lines; clear events with the erased text; execute with a done signal | `console.*` |
| Debugger: state, location, breakpoints and margin, variable/watch/stack trees with expand and edit, memory pane, hover values | `debugger.*`, `editor` decorations |
| Editor: file, cursor, selection, text, focus; open at a place, settled; edit acknowledged; decorations, markers, folding; position geometry; hover/signature/completion state; editor commands by id | `editor.*`, `wait.idle {for: editor}` |
| UI: commands with enabled state; menu model and user-like invoke; dialog/message-box/notification stack; panels and layout; tabs; trees; virtual lists as data; designers; options; theme; zoom; shortcut groups | `commands`, `menus`, `dialogs`, `notifications`, `layout`, `editor.tabs`, `explorer`, the list rule, `designer`, `options`, `theme.*`, `ide.setZoom`, `keymap` |
| Input: real mouse, keyboard, double-click and drag through normal dispatch; hit-testing; press-landing feedback; hover timing | `input.*`, `element.click`, `element.hitTest {x, y}`, the result's `landedOn`, `configure.tooltipDelayMs` |
| Waiting: frame presented, UI idle, animations done, dialog stable, menu open/closed, tab loaded, theme applied | `wait.idle`, `ui.frame`, `wait.change`, `console.wait` |
| Capture: fixed logical size and scale; CPU deterministic, no LCD text; region PNG; transparent cut-outs; quiet mode; display-only substitution; clock and timezone; text tree with rects; element rects; vector export with real text and fonts; tooltips and drop-downs; window with frame | `configure.window`, `capture.raster`, `capture.vector`, `capture.text`, `capture.window`, `element.*` bounds, `configure.substitutions/clock/quiet` |
| Add-ins: tool windows as content, buttons and shortcuts, embedded browser content, `TB_ADDIN_TEST` | `toolWindows` and the element tree; the environment, unchanged; embedded browsers through `web` |
| The test kits' interceptions (REQUIREMENTS.md section 3): Shell, Exit and CloseWindow, the window title, page errors, held opens, recorded settings, the pickers | `configure.shell/exitRequests/projectOpens/registry`, `window.titleChanged`, `ide.internalError`, `project.opening`, `registry.changed`, `dialog.opened {picker}` |

**No call, by design**, each with its reason:

- A project's `project.id`, its build path and its compiler options: set in the staged copy by
  the tool, as today; the IDE honours them.
- An add-in's own settings (`SaveSetting`) are covered as a goal, not a call: the spec's
  `registry.addins` capability (owner, 2026-12-25: "add-ins should see the fake registry as a
  goal; we should specify it but leave implementation for later"). While an implementation
  leaves the token out, an add-in's registry access is real and the lane runner keeps its
  snapshot. What serving it takes is under [Add-ins and the fake registry](#add-ins-and-the-fake-registry).
- The help add-in's detached window, opened by our add-in outside the IDE: section 2 (D14).
- DevTools as a feature under test (`troubleshooting.test`): a WebView feature; the Skia IDE
  has it or not, and if it has a diagnostics console of its own, that is a command like any
  other.
- `--buildAndExit32/64`: an IDE switch, tested as one, not a harness path.
- Page-only cosmetic patches and `IDE_FIXES`: defects, fixed in the IDE or asserted by a lane.

## 12. The dogfood implementation on the current IDE

### The three seats, weighed

| Seat | Can reach | Cannot reach | Survives | Reusable by Wayne |
|---|---|---|---|---|
| **An add-in** (in the compiler's process, tbIDE SDK) | the editor's text and cursor, the file system, tool windows it made, the console, message boxes | an IDE command, the page's UI, any panel's data, input, capture, settings; and it is ended by `taskkill` at every compiler restart with no `Class_Terminate` | nothing across a restart | nothing of substance |
| **A process beside the IDE over the DevTools port** (our Node tooling, rewritten in twinBASIC) | everything CDP reaches | nothing the page does not expose; settings still by a page hook that races the page; dialogs opened before attaching | the IDE | the transport and dispatch, if written as a library |
| **tblaunch, the host** | everything: it owns the WebView2 (DevTools protocol in process, `CapturePreview`), implements `hostAppObject` (settings, dialogs, `Shell`), relays every compiler socket (compiles and diagnostics from the frames themselves), runs the page server and the compilers in its job, and already serves a client-named pipe with the owner's ACL and the die-with-client rule | the Webpage pane and an add-in's own WebView2 (as the port cannot either) | the IDE | the library, the spec, the suite; its backend is the throwaway |

The add-in seat is out: the SDK cannot run a command or see the page's UI (the facts in
the documentation repository's `WIP.HelpAddin.md`, "What the IDE gives an add-in"),
and the one way round it, inline handlers in `innerHTML`, is page script by the back door.
The DevTools-port seat is our Node code in another language, with the same hooks racing the same
page. **tblaunch is the host**, so the places the API needs to stand are places it already
stands: settings are answered where the page asks for them (`GetIDESetting`, with no hook and
no reload); a native dialog is a call *it* receives (`answerDialog`); the compile wait is the
frames it relays, not a Network domain; the pipe, its ACL and its lifetime are built and checked
against eleven of our lanes.

**Recommendation: tblaunch, with the API as a library split from it.**

### The split

*Decision 20 (owner, 2026-12-26) gave it this shape; "The compiler link, and the backends" below
has the reasons.*

```
tbIDEAutomation (library, twinBASIC, a repository of its own)
  Protocol      lines, envelopes, ids, errors, seq, subscriptions, limits
  Dispatch      method registry, capability list, hello/configure/ready, timeouts, the one-action rule
  Model         the node and view types and their JSON; selectors; handles
  Settle        the idle conditions as a state machine fed by the backend and CompilerLink;
                versions; wait.*
  Substitute    the find/replace and forbidden rules over text runs
  Capture       the capture requests' validation and results (the pixels come from the backend)
  CompilerLink  decodes the compiler's channels; the compile rounds, pending requests, edit
                versions; the compile, tap and process events; held answers
  ICompilerFeed        what a transport gives CompilerLink
  IIdeBackend          what a UI gives: the tree, hit-testing, input, commands, the views, raster
                       and vector capture of a subtree, the UI's idle state and events, dialogs,
                       and the IDE's own actions on its compiler
  IIdeBackendFactory   a name, and Create(options) returning an IIdeBackend
tbLauncher (the owner's launcher repository): the front end and every backend
  tblaunch      reads the command line, picks a factory (--backend <name>), creates the backend,
                feeds CompilerLink from its relay, and hands both to the library
  WebView backend      stand-alone: tblaunch's IDE mode, hosting the IDE's pages itself in a
                       WebView2 of its own, with hostAppObject and the page readers
  twinBASIC.exe backend   hosts the IDE in the shipped twinBASIC.exe and automates it from
                       outside; only if time allows
  scripted backend     no IDE behind it, with a scripted ICompilerFeed; for testing the library
                       and the conformance suite
Wayne's IDE
  SkiaBackend : IIdeBackend   over his framework, created directly; feeds CompilerLink from his
                       own compiler client
```

Why the library is a repository of its own (owner): the spec, the library and the conformance
suite travel together to Wayne, a change to the protocol is one commit there, and neither the
documentation repository nor tblaunch owns it. tblaunch already compiles two trees of the
documentation repository (`scripts/impexp/`, `scripts/broker/`) from a path it is given, so the
pattern of consuming a library by path exists. Why the backends live in the tbLauncher
repository: the WebView backend is tblaunch's IDE mode (the WebView2, `hostAppObject`, the page
server), the relay that feeds `CompilerLink` is tblaunch's, and that is the launcher session's code
to change, on the owner's word; and one repository for the front end and every backend adds no
new repository (owner, 2026-12-26). **tblaunch is to become public, in a
repository of its own without `peload`** (owner, D9), so the arrangement must not assume any
of today's layouts: the library is consumed by a path tblaunch is *given* at build time (a
checkout of the `tbIDEAutomation` repository, or the `.twinpack` built from it), and nothing in
the library names tblaunch's folders, or any other repository's, from inside.

The rule that some `shot-*` modules of the documentation repository stay loadable in a page
(its `WIP.Screenshots.md`, "The page code another runner loads") exists for tblaunch's in-page
script runner, which the `cdp` op carries and the API replaces:
the rule stands until `shoot_docs` is ported, and at the port the page-facing half of those
modules either becomes the WebView backend's page readers (page knowledge belongs to the
backend) or goes, and what is left is plain client code; the separate rule that tblaunch embeds
the picture-comparison modules (`shot-change`, `shot-caption`, `shot-settle`, `png-decode`) is
about comparing pictures, not the page, and can outlive the port. Changing either is the
owner's word, at the port.

What tblaunch already has of this: the pipe, the ACL, the client-named endpoint, the 20 s wait,
the die-with-client rule, the JSON lines, `hello` with a contract version, `subscribe`,
`answerDialog`, `quit`, the `ready`, `dialog`, `exiting`, `compiler`, `compilerEnded`,
`settled`, `console`, `build` and `safeMode` events, `--settings <app>` and `--appdata <dir>`
(the two halves of `--profile`), and the reader and writer threads with the 50 ms rule. What it
lacks is the whole of sections 6 to 8 as *named requests*: today its one operation of substance
is `cdp`, a script host by another name. The port of each tool is then: replace `c.evaluate` and
`c.send("Input...")` with the view and action calls, and delete what read the hooks.

### What is reusable and what is throwaway

Reusable by Wayne, by construction: the library (every line of it is backend-agnostic, which
the suite proves by running the same tests against both backends), `CompilerLink` in it, since
the compiler interface stays, `SPEC.md`, the conformance suite, and the Node client. Throwaway:
the WebView backend, every page reader in it (today's `tb-std.js` and our `scripts/lib` page
code), the twinBASIC.exe backend if it is written, and the CDP capture path. The ratio is the test of
the design: if most of the code written is backend, the API leaked the page.

### The compiler link, and the backends

*Decision 20, taken (owner, 2026-12-26). "The split" above is its result.*

**What prompts it.** First, the backend has two parts: the IDE's UI, and the link between the IDE
and its compiler. Wayne keeps the compiler interface in the new IDE (owner), so the second part
stays as it is, and only the first changes. A launcher can still place itself between the IDE and
the compiler, as tblaunch does today. Second, the owner wants the backend apart from tblaunch's
front end, with tblaunch choosing a backend through a factory.

**What a single backend interface files in the wrong place.** One `IAutomationBackend` would take in
everything the IDE learns from the traffic with its compiler, because tblaunch's relay is where
that traffic passes today, and all of it would then count as throwaway. Much of
`SPEC.md` comes from that traffic and from nothing in the UI:

| What the traffic gives | `SPEC.md` |
|---|---|
| the compile rounds: `compile.started`, `compile.ended` (sequence number, counts, rows, files) | 5.9 |
| the `compiler` idle condition | 6 |
| the tap: `compiler.request`, `compiler.response`, `compiler.tapDetail` | 5.9 |
| `language.pending`, `editor.editAcknowledged`, and the `{version}` answer of `editor.replace` and `editor.setText` | 5.8 |
| `compiler.licence`, `compiler.services` | 5.9 |
| `test.holdResponse` with `test.responseHeld`, and `test.compilerEndpoints` | 5.17 |
| the compiler process starting and ending: `compiler.crashed`, `compiler.restarted` | 3.6 |

When the compiler interface stays, the code that produces these works unchanged for Wayne's IDE.
The library holds it once, the conformance suite checks it against both IDEs, and Wayne does
not write it again. What stays with the UI is what the IDE decides: Safe Mode
(`compiler.safeMode`), when to restart, which target to build for, and when to start a build.

**The library's half in detail.**

```
CompilerLink   decodes the channels (root, fs, language, debugger; formImage and liveBackup
               pass through it too, and the tap reports the first four); keeps the compile rounds,
               the pending requests and the edit versions; feeds Settle; raises the compile,
               tap and process events; holds answers for test.holdResponse
ICompilerFeed  what a transport gives CompilerLink: each frame in either direction with its
               channel, the compiler process starting and ending, holding and releasing an answer
IIdeBackend    a single backend interface less the compiler. The tree, hit-testing, input,
               commands, the views, raster and vector capture of a subtree, the UI's idle state,
               the UI's events, dialogs; and the IDE's own actions on its compiler
               (compiler.restart, compiler.setTarget, build.start, Safe Mode)
```

**Who feeds CompilerLink.** Both ways use the same interface.

- *The IDE's own compiler client*, in the process that serves the pipe: the client passes each
  frame it sends and receives to the library, and lets the library hold an answer. This needs a
  hook at the client's send and receive, and no launcher. It is the default for Wayne's IDE.
- *A launcher between the IDE and the compiler*: tblaunch's relay does this today, because it
  answers the page's `CreateCompilerInstance` with the relay's root port, and rewrites the ports
  of the other five channels (fs, debugger, language, formImage, liveBackup) in the compiler's
  answer to `RequestInitialize`. Wayne's IDE starts its own compiler, with no host to answer for
  it, so the launcher needs the IDE to connect to a compiler it is given. `SPEC.md` now has that,
  `configure {compiler: {source: "client"}}`, as decision 21 says.

**The process that serves the pipe holds both halves.** If a launcher held `CompilerLink` and the
IDE held `IIdeBackend` in another process, one of them would pass the other's requests on, and
merge its events and idle conditions across the processes. The split does not do that.
tblaunch holds both halves, since it hosts the page and relays the frames. A launcher between
Wayne's IDE and its compiler serves tooling only (logging, fault injection, recording the
traffic), and does not serve the automation pipe.

**The wire format.** `CompilerLink` depends on the compiler's wire format. It is known from the
traffic, as tblaunch's relay decodes it today, and never from Wayne's sources. `SPEC.md` keeps
describing what the IDE reports and never the wire, so a change to the wire changes
`CompilerLink` alone. The tap events carry methods and bodies as the wire has them, as decision 19
already says.

**The backends, and where they live.** The WebView backend is not an adapter. It is the
WebView2 host: the WebView2, `hostAppObject`, the page server and the page readers, which is
tblaunch's IDE mode today. The relay stays in tblaunch's front end, where IDE mode uses it, and
in IDE mode it is the `ICompilerFeed`. `tblaunch serve` does not use the relay: it is a compiler
client of its own, so there `CompilerLink` would be fed from hooks at that client's send and
receive, as in "Who feeds CompilerLink" above. The other arrangement, a backend that calls back
into a host interface tblaunch implements, needs two interfaces kept in step, with the page
knowledge split across them; the split does not take it. **The tbLauncher repository carries the
front end and every backend** (owner, 2026-12-26), so that the move adds no repository; how it
arranges them is the launcher session's. This repository goes to Wayne and holds no backend.

The factory lets tblaunch carry more than one backend, chosen by `--backend`. A `SkiaBackend`
cannot be one of them: it runs inside Wayne's IDE, over his framework. The backends (owner,
2026-12-26):

1. *The WebView backend*, stand-alone: tblaunch hosts the IDE's pages itself, as its IDE mode
   does today.
2. *A twinBASIC.exe backend*: the shipped `twinBASIC.exe` hosts the IDE, and the backend
   automates it from outside, over its DevTools port, the seat weighed and set aside in "The
   three seats, weighed". A secondary concern: written only if time allows.
3. *A scripted backend with no IDE behind it*, with a scripted `ICompilerFeed`, for the library's
   own tests and for testing the conformance suite itself.

**The `--control` channel stays until tblaunch's own tests drive the IDE over the protocol.**
It is a second front end over the WebView backend, not a backend, and the factory does not need
it. The documentation's tools do not use it: they reach the IDE over the DevTools port alone, and
lose nothing by it, since the port gives the same pictures; the channel's one advantage there,
the settings script put in before the page loads, costs reliability under load and not
correctness, since a setup whose page ran no hook fails and is retried. tbLauncher runs no
documentation tool over it either. What still drives the IDE over `--control` is tblaunch's own
tests and probes: the `webview-ide` control units, `window-toggle`, `control-lanes`,
`compiler-race` and the other probes beside a raw compiler client. The channel goes once they
drive the IDE over the protocol, or are retired. The protocol's front end in tblaunch serves a
pipe as `--control` does, so dropping `--control` changes tblaunch's channel code; it is not a
deletion alone.

**What it changes in the count of reusable code.** `CompilerLink` moves from throwaway to
reusable, and the throwaway part shrinks to the UI half of the WebView backend. By the ratio test
of "What is reusable and what is throwaway", the split improves.

**What it asks of others.**

- Of the launcher session, on the owner's word: tblaunch's IDE mode made the WebView backend,
  its relay offered as an `ICompilerFeed`, the `--backend` switch, and the scripted backend.
- Of Wayne: a hook at his compiler client's send and receive, and `compiler.client` (decision 21;
  section 14).

`SPEC.md` does not change: the one thing the split needed, a compiler the client provides, is
decision 21.

### Threads, and how a host drives the library

One thread, the host's UI thread, calls everything in the library: `IaServer`, `IaPipeHost`,
`IaRegistry`, `IaCompilerLink` and the backend. In tblaunch, that thread is the form's loop. The
pipe's worker thread runs no library code but its own. It reads and writes the pipe, and answers
`ide.get` and timeouts while the UI thread is away (SPEC.md section 7). A transport that feeds
`IaCompilerLink` calls it on that same UI thread, and never waits in it. The link calls the
transport back (`IaCompilerFeed`) only from inside a call on that thread. So a hold decision is
made at once, before the transport sends the compiler's message on. `IaCompiler.twin`'s header
holds the rest of the transport's contract: times, connection numbers, fragments, closes.

The host runs `IaPipeHost.Pump` when the worker has something for it. There are two ways to learn
that. A host that waits in `MsgWaitForMultipleObjects` waits on `ReadEvent`. A host whose loop is a
window's calls `WakeWith(hWnd, msg)`: the worker then posts that message once, and posts the next
only after `Pump` has run. Between wakes the host still calls `Pump` at least once a second, from a
timer of 250 ms or so, because a second without a call makes `ide.get` answer `responsive: false`.
`Pump` takes at most `SliceMs` of work per call (SPEC.md section 7, rule 5), 50 ms unless the host
sets it lower, and posts the message again when it leaves work for later. tblaunch's loop also
serves the relay's sockets, so it sets 10 to 15 ms. The pipe needs no timer under 100 ms.

`IaCompilerLink` needs one while a compile waits for its settle. It says when it wants
`Tick` next (`DueMs`): every 5 ms while a compile waits, at once while the transport has bytes
from the compiler unread, and never otherwise. Each check asks the transport two questions
through `IaCompilerFeed`: whether every thread of the compiler is waiting (`IdleState`, which
`IaCompilerIdle` answers from the pid), and how many bytes it holds unread (`Unread`). The
rule is tblaunch's settle, ported unchanged (`IaSettle.twin`).

The library's sources are at `src/tbIDEAutomation/Sources` in a checkout, and `IaLibrary.twin`
there holds the library's version (`IaLibraryVersion`), apart from the protocol's version.

### Checking it: the conformance suite and the ports

- **The conformance suite**, in the `tbIDEAutomation` repository (Node, `node --test`; it
  starts an IDE, so it is outside any CI without one): one test per request and event in the
  spec, run against a server named by its pipe, plus the determinism tests (two captures of a
  still state are identical; a view read twice between two idle marks is identical; `wait.idle`
  after a compile is followed by `problems` whose counts match the status) and the refusal
  tests (a covered click, a stale handle, a forbidden word in a capture). The same suite runs
  against Wayne's IDE unchanged.
- **The Node client**, `scripts/lib/tb-automation.mjs` of the documentation repository:
  `connect(pipe)`, `request`, `on`, `wait`, typed helpers per view. Every tool there imports
  this and nothing of `tb-cdp`. It stays in the documentation repository, with the tools.
- **Porting order**, each tool behind a flag until its runs agree with its CDP runs over the
  corpus it serves: `tbbuild` and `tbrun` (compile, build, console, crash: the smallest surface
  and the most-run), then `check_examples`, `sweep_attributes`, `package_tests` and `bug_repro`
  (the same surface, many IDEs at once), then the `ide-test` lanes (input, editor, debugger,
  dialogs), then the `addin-test` lanes (tool windows, add-in events), then `shoot_docs`
  (capture, layout, theme, substitutions, SVG). Each port removes the CDP code it replaces, so
  the last port removes `tb-cdp.mjs`.

## 13. Decisions for the owner

Each with the recommendation above. **All taken on 2026-12-25 as recommended, except 4, 7, 9
and 14, changed as each says; the owner took 21, added later the same day, and 20, with changes, on 2026-12-26, and 22 to 26 on 2026-12-27** (recorded in this repository's `WIP.md`, "Decisions"). The
ones marked **asks the launcher session** need that session's work and so the owner's word to it
(any change to tblaunch is made by that session, never by us).

1. **Transport: a named pipe, named by the client on the command line; no TCP.**
   Recommended: yes.
2. **Framing: one JSON object a line, base64 for pictures, 64 MB lines.** Recommended: yes;
   length-prefixed frames only if a measurement shows the scan to matter.
3. **One client connection per IDE; closing it ends the IDE unless `configure` says `stay`.**
   Recommended: yes (tblaunch's rule, kept).
4. **Settings isolation as `--profile <dir>` and `--addins <dir>`, with the licence read from the
   registry and nothing written to it, rather than per-key answers over the channel.**
   Recommended: the folder. **Changed (owner):** the folder, and in addition the client may give
   the registry's contents as JSON at `configure`, which the IDE reads instead of the real one
   and writes into; `tbIDEAutomation` keeps the tree. Section 4 says how the two stores relate.
5. **The compile wait as the IDE's own `compile.started` / `compile.ended` events and
   `wait.idle {for: compiler}`, replacing the socket watch and the status-bar sampling.**
   Recommended: yes.
6. **The deterministic clock and the text substitutions inside the IDE (`configure`), replacing
   the page rewrites of the user's folder, the build number and the console times.**
   Recommended: yes; the client keeps checking captures for the user name as a second guard.
7. **Vector capture as SVG written by the IDE, with the font list; a display list as the named
   fallback.** Recommended: SVG. **Extended (owner):** SVG, "absolutely", and we write the bridge
   from the recorded drawing to SVG, `tbSkiaSVGInterop`; section 8 says its input is a display
   list recorded above Skia, and what that asks of the IDE.
8. **Annotations and composites move out of the IDE and into `shoot_docs`, drawn over the
   captures from element bounds.** Recommended: yes, at the `shoot_docs` port.
9. **The dogfood backend in tblaunch, the library in this repository, compiled into tblaunch as
   `impexp` and the broker's sources are.** Recommended: yes. **Asks the launcher session.**
   **Taken, with a consequence (owner):** tblaunch becomes public in a repository of its own,
   without `peload`; the library is consumed by a given path, never today's layout (section 12).
   **Then changed again (owner):** the library, `tbIDEAutomation`, and the bridge,
   `tbSkiaSVGInterop`, are each a repository of their own, not folders of the documentation
   repository; the specification and this file are in the first. **Then changed by decision
   20:** the backends live in the tbLauncher repository, behind a factory tblaunch picks from.
10. **A `test.*` domain of six named hooks (section 10) for the states no action reaches;
    nothing else of the page's internals.** Recommended: yes, those six, each listed in the
    spec; any refused means the picture or lane that needs it is taken another way or dropped.
11. **Automation mode never forces or needs the foreground, and the private desktop stays the
    tools' mechanism.** Recommended: yes.
12. **Both `element.click` (aim rule inside the IDE) and raw `input.*` are in the API; the tools
    use `element.click` unless they test input itself.** Recommended: yes.
13. **The ask to Wayne for automation ids on every named control, a dotted path of its place,
    stable across builds, with the command it runs as a property.** Recommended: yes, as the
    one convention the spec cannot do without.
14. **The Webpage pane and the help add-in's own window are out of the API**: raster or frozen
    pictures for the first; the add-in made testable by us for the second. Recommended: yes.
    **Overridden (owner):** the API automates the whole IDE, arbitrary add-ins included, to
    the extent that the IDE interacts with them. The Webpage pane and everything an add-in
    shows through the IDE are in, through the `web` domain where it is web content (sections 2
    and 6); the help add-in's detached window, opened outside the IDE, stays out. **The `web`
    domain itself is decided too (owner):** it stays, read-only plus input and capture, with
    its methods named one by one in the spec.
15. **The porting order** in section 12, each tool behind a flag until its runs agree, CDP
    removed with each port. Recommended: yes.
16. **The conformance suite is part of what goes to Wayne.** Recommended: yes.
17. **The isolation switches live in `configure` with the safe default** (network recorded,
    clipboard private, shell intercepted, reporting off), so a tool that forgets one is still
    safe. Recommended: yes.
18. **The language queries (hover, definition, completion, signature help) are in the API as
    the IDE's own calls to its compiler**, the add-in SDK having none. Recommended: yes.
19. **The compiler's request/response tap is a subscribable event; the raw endpoints are a
    test hook.** Recommended: yes.
20. **The compiler link in the library, and the backends behind a factory that tblaunch picks
    from** (section 12, "The compiler link, and the backends"). Recommended: yes. **Asks the
    launcher session.** **Taken (owner, 2026-12-26)**, with the two open questions answered: the
    tbLauncher repository carries the front end and every backend, so no repository is added; the
    backends are the stand-alone WebView backend, a twinBASIC.exe backend only if time allows,
    and a scripted backend for testing; the `--control` channel stays until the documentation's
    tools are on the protocol.
21. **The client chooses, in `configure`, whether the IDE starts its own compiler or connects to
    one the client provides** (`SPEC.md` section 3.2, and section 5.9, "A compiler the client
    provides"; capability `compiler.client`). **Taken (owner, 2026-12-25).** A stand-in compiler
    lets Wayne test the IDE without the real one, and lets a launcher stand between the IDE and
    its compiler, as tblaunch's relay does today. The choice belongs to the session's first
    request because the IDE starts its compiler before `ready`, and a choice made later would
    meet a compiler already running. With a provided compiler the IDE asks for each compiler it
    would start (`compiler.wanted`) and never starts or ends a process, so restarts, crashes,
    targets and a compiler beside the main one all go through the client. The client may answer
    one request with `compiler.launch`, and the IDE then starts that compiler itself, so a test
    can replace the main compiler and keep the real one beside it, or the other way round
    (owner, 2026-12-26).

22. **A wait while the UI thread does not respond is answered `timeout`**, with `data.state`
    and `responsive: false`, like any other request (`SPEC.md` sections 2 and 7). **Taken
    (owner, 2026-12-27).** The `ui` condition is about the UI thread's own queue, and nothing
    can evaluate it truthfully while that thread is away. Two alternatives were weighed. In the
    first, the channel's thread answers each wait's negative result itself; it cannot know
    `frame`, the true `pending` list, or the version of a view whose `wait.change` the UI thread
    never took. In the second, the channel's thread evaluates the waits on a model that the UI
    thread publishes; that model is stale while the thread is blocked and could answer
    `idle: true` for a hung IDE. So only `ide.get` must be served off the UI thread. A pending
    native call is not a blocked thread, since the thread takes the queue while it waits.
23. **A bad line is answered before the connection closes**:
    `{"id": null, "error": {"code": "badLine"}}`, then nothing more is answered, and the IDE
    acts as when the client leaves (`SPEC.md` section 2). **Taken (owner, 2026-12-27).** The
    client learns why the connection ended. A bad line may carry no readable id, so the answer's
    id is `null`, as JSON-RPC answers a parse error, and a client never uses `null` as an id.
    The library's channel thread checks each line's JSON syntax in full, so that a line whose
    braces balance but which is not JSON (`{"id":}`) is caught before any later line is answered.
24. **Menu paths ignore case and mnemonic markers** (`SPEC.md` section 5.4): `File` matches
    `&File`, `&&` standing for one `&`. **Taken (owner, 2026-12-27).** A client names an item as
    a person reads it. `waitMs` (5000) and the errors stay as specified.
25. **`wait.idle` and `wait.change` take `except: Selector[]`**, the elements whose own changes
    the wait ignores, such as the editor's caret or a clock (`SPEC.md` sections 5.15 and 6).
    **Taken (owner, 2026-12-27).** `configure.quiet` stops the caret's blink but not a caret
    that moves as text arrives, nor a clock, nor an add-in's own animated widget; selectors
    reach all of them. The caret becomes an element (role `caret`). A `ui` frame breaks the
    condition unless its changed area lies wholly within excepted elements. Captures take no
    `except`.
26. **The text's version is the file's own** (`SPEC.md` section 5.8): `editor.text`,
    `editor.changed`, `editor.editAcknowledged`, the answers of `editor.replace`,
    `editor.setText` and `editor.undoTo`, and `editor.undoTo`'s param carry the version of that
    file's text, not a view's version. **Taken (owner, 2026-12-27).** `editor.undoTo` needs a
    version that names one text of one file, as an editor's own version id does, and goes back
    to it; a view's version grows on every change of any file and could not. The view versions
    stay for `editor.get` and for `wait.change`, which counts a change of any file's text under
    `editor.text`.
27. **`compiler.get` lists the add-in folders as `addinsRoots: string[]`** (`SPEC.md` section
    5.9, protocol 1.2): the `--addins` folders, in order. **Taken (owner, 2026-12-28).** The
    member answers the check the documentation's tools make today (`checkAddinsRoot`): that the
    IDE took its add-ins from the folders it was given, not from the user's. The shipped IDE
    has one such folder, and `addinsRoot: string` was shaped on it; `--addins` is repeatable,
    and one string leaves every folder after the first unseen. A list the client can compare
    with what it passed answers the check whole. The alternatives weighed: the first folder
    alone (no change, half the answer); the folders joined in one string (a list every client
    has to split); no member at all under `--addins`, since the client chose the folders (then
    nothing shows the IDE took them). `addinsRoot` stays, as the first entry's `<arch>`
    subfolder, since a minor version only adds (section 10 of `SPEC.md`).
    **Later (owner, 2026-12-28): each add-in names where it came from**, its `file` filled or a
    folder of `addinsRoots` beside it, which shows where each loaded add-in was found rather
    than where the IDE was told to look. Decision 31 has its shape. Serving it waits on
    tblaunch: the compiler lists add-ins by name alone, and tblaunch cannot yet pair a name with
    its file.
28. **`console.execute` answers when the run pauses, not only when it ends** (`SPEC.md` section
    5.11, protocol 1.3): `paused: boolean` and `reason: string | null` in its result. **Taken
    (owner, 2026-12-28).** A run that hits a runtime error stops at the error, paused, and
    prints no "time taken" line until it is stopped. If the answer waited for the end, a client
    running code that may fail would wait out its timeout, or would have to watch
    `debugger.stopped` beside the request and stop the run itself. The documentation's tools
    run examples whose errors are the result they want (`bug_repro`, `tbrun`). The answer at
    the pause gives them the lines so far and why the run stopped, and leaves the run paused, so
    that the client can read the error panel, the stack and the variables before it stops it.
    The alternative weighed: answer only at the end, the reading the stand-in had (a pause is
    not an end), with `timeout` for a client that stops nothing. `reason` takes the names
    `debugger.stopped` gives, so that a client needs no second list. The two members are new,
    and a minor version only adds (section 10 of `SPEC.md`).
29. **`editor.open` opens a designer, and the open designer is the active tab's** (`SPEC.md`
    sections 5.8 and 5.13). **Taken (owner, 2026-12-29).** A form or a
    report is edited in a tab like any file, and the shipped IDE opens it by the same call as
    code; its page takes the current designer from the selected tab. The documentation's tools
    open every designer so (`openDesigner` in `shoot_docs.mjs`). The alternatives weighed: a
    `designer.open {file}` (a second name for one action, and two rules for when a tab is open);
    a double-click on the explorer's row (it needs the explorer, the element tree and input, so
    that no designer opens until an IDE serves all three). The answer waits for the form, since
    the compiler sends it after the tab opens. A backend over the shipped page cannot take the
    page's own report that the file is open for the end: a read-only designer file, such as a
    package's, never gives it. It waits until the designer has its form
    (`gotInitialFormData`) and the RESYNC cover is hidden. A change of the screen's scale
    brings that cover back over an open designer. No shape changes, so the protocol's version
    stays.
30. **`build.ended` waits until the build can no longer be refused, and `run.started` follows it**
    (`SPEC.md` section 5.10). **Taken (owner, 2026-12-29).** The compiler can refuse a build when
    it starts the `[RunAfterBuild]` procedure: BETA 1064 prints LLVM's refusal after
    `[BUILD] Executing` and after the run's `continued` event, before the procedure's first line
    (tbLauncher's `jobs/build-facts.job.json`). The alternatives weighed: an end at `Executing`
    or at `continued` (it says ok for a build that is then refused); a quiet period in the IDE
    (it can say the same on a slow machine); an end with the run, always (a program that keeps
    running holds the verdict after it has printed). The cost is a procedure that prints nothing
    and never ends, which holds `build.ended` until the run is stopped; the client's own limit
    covers it. A refused build raises no `run.*` event, since none of the procedure ran.
    `console.execute` raises none either, since its answer tells how its run went. No shape
    changes, so the protocol's version stays.
31. **Each add-in names the folder it came from, `root`, beside its `file`** (`SPEC.md` section
    5.9, protocol 1.4). **Taken (owner, 2026-12-29)**, as decision 27 foresaw. `root` is an entry
    of `addinsRoots`, or `null` when the IDE cannot tell; `file` stays as it is, `""` when the IDE
    cannot tell. The two are apart because an IDE can know the first without the second. The
    compiler lists add-ins by name alone, but it loads the folders one request at a time, and each
    request adds to what is loaded (tbLauncher's `plan/PLAN-addins.md`, facts 5 and 9). An IDE that
    asks for the list after each folder can tell which names that folder added; whether the list
    is in step there has not been measured. The file needs more: a folder with several DLLs does
    not say which name is whose. The alternatives weighed: `file` alone (it stays `""` until names
    pair with files, so a client learns nothing before then); `file` holding a folder when the file
    is unknown (one member with two meanings); an index into `addinsRoots` (shorter, but a client
    has to look it up, and a log line does not read by itself). `root` is always present, `null`
    included, so that a client tells "cannot tell" from an IDE of protocol 1.3.
32. **`project.proceed` and `project.cancel` run before `ready`** (`SPEC.md` sections 3.4 and 5.7).
    **Taken (owner, 2026-12-29).** Under `projectOpens: "hold"`, a project on the command line is
    held as an open from any other source is, and `ready` waits for that project. Were the
    client's answer to wait for `ready`, neither would come. The alternatives weighed: `ready` with
    the open still held and its project `null` (a client could no longer take `ready` to mean that
    the project it named is there); the command line's open never held (it is a source like the
    others, and a test of what opens at the start needs it). An answer sent before the open is held
    waits for it, since a client can subscribe to `project.opening` only once `configure` is
    answered, and may miss it. No shape changes, so the protocol's version stays.
33. **`debugger.evaluate` in the `test` context gets exact answers** (`SPEC.md` section 5.12).
    **Taken (owner, 2026-12-29).** `tbrun --tests` needs this call and no other. Its row said only
    that it runs a `[TestCase]` "as the test runner does", which does not tell a client how a failed
    case, a missing one and one that never ends are answered. The compiler's test mode gives the
    rules: BETA 1067 answers a failed assertion and a run-time error with their line and goes on to
    the next case, and passes over a `Stop`. Now and then it refuses a case with "main thread is
    busy", which is why a case that did not run is told apart from one that failed. The IDE does not
    list the cases: a client finds them in the sources, as the documentation's `tb-tests.mjs` does.
    Its compile cases need no call either, since they are judged from `compile.ended`'s rows. The
    alternatives weighed: a `test.runCase` (a second name for one action, in a domain that holds
    hooks for states no action reaches); a `test.runAll` with an event for each case (the IDE would
    need rules for finding, choosing and ordering cases, which each runner has of its own);
    `ok: true` with an `error` for a failed case, as the compiler answers it (a client that reads
    `ok` alone takes a failure for a pass). No shape changes, so the protocol's version stays.
    A breakpoint does not pause a case either (BETA 1064, both arches): the compiler sends no stop
    event in test mode, where the same Sub run from the console stops there. It does send
    `continued` and the thread's events for a case, so an IDE that takes `continued` for a run's
    start leaves a case's out.
34. **`compiler.restart` runs while a `debugger.evaluate` that timed out holds the actions**
    (`SPEC.md` sections 2 and 5.12). **Taken (owner, 2026-12-29).** The compiler cannot be asked to
    stop a case, so without this a case that never ends leaves a client nothing but `quit`. BETA
    1064 restarts its compiler while a case loops, and the new compiler runs the next one. The
    alternatives weighed: `quit` alone (each such case costs a new IDE); a request that cancels a
    case (the compiler has `terminateMainThreadIfBusy`, not measured, and what a thread ended so
    leaves behind is not known); every action let in after a timeout (the compiler refuses the next
    evaluation, and other actions would run beside one whose end is unknown). The evaluation before
    its timeout still keeps the restart `busy`, so that a restart never ends a case by accident. No
    shape changes, so the protocol's version stays.
35. **`editor.open`, `editor.setCursor` and `editor.setSelection` give the focus** (`SPEC.md` section
    5.8). **Taken (owner, 2026-12-30).** What a tool does next is type, and a click to take the focus
    would move the cursor. The alternatives weighed: the cursor's calls alone, or none of them.
36. **An add-in's toolbar button has the id `addin/<add-in>/<id>`** (`SPEC.md` section 4). **Taken
    (owner, 2026-12-30).** It is in no tool window, whose id would come first. The alternatives
    weighed: the add-in's id alone (two add-ins can use the same one) and `toolbar.<id>` (it can be
    one of the IDE's own).
37. **Tools issue commands, and a selector can name one** (`SPEC.md` sections 4 and 5.4). **Taken
    (owner, 2026-12-30).** `command.execute` is how a tool builds, cleans or restarts, and a click on
    a button only shows that the button works. No list of ids is fixed, so `Selector` has `command`,
    which finds the button of a command. That needs the commands' ids to be the same in every IDE,
    and they are the twinBASIC IDE's of today. The alternatives weighed: a short list of fixed ids,
    and a table of ids in each tool. Protocol 1.5.
38. **An element's `text` is its own, never its children's** (`SPEC.md` section 4). **Taken (owner,
    2026-12-30).** A search by text then finds the innermost element, where a web page's
    `textContent` finds each container around it too.
39. **`visible` is true of an element that is only scrolled out of view** (`SPEC.md` section 4).
    **Taken (owner, 2026-12-30).** `element.click` scrolls to such an element and refuses a hidden
    one, so the two have to differ; `element.bounds` has `clipped` for what is out of view.
40. **The memory pane gives its state, not its bytes alone** (`SPEC.md` section 5.12). **Taken (owner,
    2026-12-31).** A person sees which expression the box holds, whether it is marked, and which
    cells are still being read, and the documentation's `memory` test checks all three; the rows
    alone cannot tell a cell that is loading from one that cannot be read, since the pane draws both
    as `??`. An expression the pane cannot show answers `valid: false` and is no error, because the
    pane has taken it and shows so. The alternatives weighed: the element tree (what marks a box or a
    cell is the widget's own, so each client would have to know each IDE's), and `refused` for such
    an expression (what the pane then shows would be lost). Protocol 1.6.
41. **A dialog can be answered before `ready`** (`SPEC.md` sections 3.4 and 5.5). **Taken
    (2026-12-31, on the owner's word to close the gap).** A project that registers in `HKEY_LOCAL_MACHINE` shows a warning as it loads, and a
    damaged one shows a box. `ready` waits for the load, the load for the answer, and the answer
    waited for `ready`, so a client could only quit. An answer now runs once a dialog is up,
    as `project.proceed` runs once an open is held, and `dialog.wait` waits for the dialog alone, as
    `dialog.list` has always answered at once. The alternative weighed: `ready` as soon as a dialog is
    up (it would no longer say that the project is loaded). Protocol 1.7.
42. **What a person sees of three things more** (`SPEC.md` sections 4 and 5.5). **Taken
    (2026-12-31, on the owner's word to close the gaps).** The documentation's tests check them, and no call gave them: the section
    the New / Open Project dialog shows, and what in it has the focus (`section`, `focused`); the
    file name a Save As picker offers (`fileName`); and the folder marked while a row is dragged over
    it (the state `dropTarget`). The alternatives weighed: for the section and the focus, the element
    tree (each client would have to know how each IDE builds the dialog); for the mark, an answer
    member of `input.drag` (it tells of the last point alone, and only for a drag made in one
    request). Protocol 1.7.
43. **The explorer's rows say whether a file is linked, and whether it is missing on disk** (`SPEC.md`
    section 5.7). **Taken (owner, 2026-12-31).** A person sees both as the row's icon, and the
    documentation's tests of linked files check them. They are two members, not one of three values,
    since a missing file is still a linked one. The alternatives weighed: the row's tooltip (it has to be
    shown with the mouse, and its wording is the IDE's own), and members of `project.files` (it tells
    what the project holds, and the state of a file on disk is what the explorer shows and watches).
    Protocol 1.8.
44. **`element.click` with `clickCount` n is n presses, counted 1 to n** (`SPEC.md` section 5.2).
    **Taken (owner, 2026-12-31)**, in place of one press that carries the count (2026-12-26). A
    person's double click is two presses, and a control may act on the second alone when the first
    came before it: the code editor selects no word for one press that carries 2. `input.pointer`
    keeps both: `doubleClick` is the two presses, and `click` carries the count it is given, so that a
    client that has sent the first press can send the second. A press that landed on an element that
    had gone before it could be read is `landedElsewhere` with `on: null`, where it passed as a
    success. Protocol 1.9.
45. **`deltaX` and `deltaY` are the wheel event's own values, not a distance** (`SPEC.md` section
    5.3). **Taken (owner, 2026-12-31).** The code editor moves by the same step whatever the value,
    and a list drawn by an add-in by the value itself, so a distance would be a promise that the
    IDE cannot keep for every control. The alternative weighed: the IDE repeats the event until the
    distance is reached (it cannot tell how far a control scrolled, nor that it is at its end).
46. **A backend may have its element tree read when asked** (`IaElementSource`, `IaElement.twin`).
    **Taken (owner, 2026-12-31).** A backend whose elements live in a web page is asked on the
    thread that the page answers on, so it cannot answer within a call. The library asks for a
    reading, and works on that reading alone. The alternatives weighed: one call that refreshes the
    tree for everyone (a wait that looks at the tree while a click runs would change what the click
    is judged by), and a copy that the backend keeps in step with the page (the page changes
    thousands of times while a person types, and a hit test needs the order of stacking). A backend
    with a tree of its own implements `IaElementTree`, as before. The protocol does not change.
47. **`capture.text` gives the colour of each run** (`SPEC.md` section 5.16). **Taken (owner,
    2026-12-31).** An add-in gives `DebugConsole.PrintText` a colour, and whether the line is drawn in it
    is what the documentation's test asks; a console line's `kind` cannot tell. The alternative
    weighed: a colour in each `ConsoleLine` (the IDE would find it for every line of a flood, and a
    change of theme would change every line). Protocol 1.10.
48. **`language.signatureHelp` gives the signatures' documentation, and `language.completion` where an
    item is declared; `lazy` is defined** (`SPEC.md` section 5.8). **Taken (owner, 2026-12-31).** The
    compiler answers both, and the documentation's tests read them. The documentation is a list beside
    `signatures`, not members of it, since `signatures` holds strings and a minor version only adds.
    The compiler gives a completion's declaration by its line, so `declaredAt`'s `column` can be 1.
    Protocol 1.10.
49. **A link in a hover or an add-in's widget is an element of role `link`** (`SPEC.md` section 4).
    **Taken (owner, 2026-12-31).** A client presses it by its label. The alternative weighed: bounds in
    `editor.widgets`' `links` (they are strings, so a client of 1.9 would break, and a long hover has
    to be scrolled to its link). Protocol 1.10.
50. **`editor.command` of an id the editor does not have is `unknownCommand`** (`SPEC.md` section 5.8),
    as `command.execute` answers it. **Taken (owner, 2026-12-31).** No code was named, so a client could not tell
    it from another failure. Protocol 1.10.
51. **An add-in's toolbar button is `addin//<id>` when the IDE cannot tell whose it is** (`SPEC.md`
    section 4), beside decision 36. **Taken (owner, 2026-12-31).** The page is told a button's id and caption, and
    nothing that names its add-in, so with several add-ins loaded an IDE over it would have to guess,
    and a client could press the wrong button. An add-in's `root` is `null` for the same reason
    (decision 31). Protocol 1.10.
52. **`editor.get` gives the selection of every cursor**, `selections` (`SPEC.md` section 5.8). **Taken (owner,
    2026-12-31).** The documentation's tests check that a command selects every match, and that another
    leaves one cursor, which one selection cannot show. `selection` stays the main cursor's, since a minor
    version only adds. A cursor with nothing selected has an empty range and not `null`, so that a client counts the
    cursors and knows where each is. The library makes the first range itself, and a backend gives the others alone.
    Protocol 1.11.
53. **`editor.widgets` says whether signature help is `expanded`** (`SPEC.md` section 5.8). **Taken (owner,
    2026-12-31).** F1 expands and folds it, and the documentation's test of an add-in's F1 shortcut checks that it still
    does. The alternative weighed: the texts drawn, which do not change when a signature has no documentation, as in
    that test. Protocol 1.12.
54. **The state `pressed` is a toggle button's that is on** (`SPEC.md` section 4). **Taken (owner, 2027-01-01).** The
    specification named the state and did not say what it means. The Object Browser's Browse, Results and Aa are such
    buttons, and nothing else tells which is on. The other reading, a button held down by the mouse, tells a client only
    what its own `input.pointer` does. The protocol stays at 1.12, since the wording alone changes.
55. **An IDE may refuse `editor.undoTo` a version that its undo does not reach** (`SPEC.md` section 5.8). **Taken
    (owner, 2027-01-01).** A version that a request has answered is always reached while the file stays open, unless an
    edit has followed an undo past it. To reach every version, an IDE whose editor joins edits into one undo step has to
    keep a copy of the text for each edit. A client goes back to a version it was given, so it does not need that. The
    protocol stays at 1.12.
56. **`designer.get` says which controls are `locked`** (`SPEC.md` section 5.13). **Taken (owner, 2027-01-01).** Lock
    Controls does not mark the form as changed, so the form's file does not show the lock, and the documentation's test
    of that defect has to see it. Protocol 1.13.
57. **A control of a control array is named with its index**, `Command2(0)` (`SPEC.md` section 5.13). **Taken (owner,
    2027-01-01).** The controls of an array share one `Name`, so that `designer.select` and `designer.setProperty`
    could not tell them apart. The alternative, a member `index` beside `name`, would change the params of both.
    Protocol 1.13.
58. **A CodeLens entry is an element of role `link` inside its editor** (`SPEC.md` section 4), beside decision 49.
    **Taken (owner, 2027-01-01).** `REQUIREMENTS.md` has CodeLens as a real need, and no call gave the entries. An entry
    is pressed as a link is, so `element.find` and `element.click` serve it with no new call. The alternative, a list in
    `editor.widgets`, could give each entry's line as well, which no tool needs. Protocol 1.14. With it, `SPEC.md`
    section 5.6 says what `z` of `layout.get` means: the panel with the higher one is in front.
59. **A client allows its own servers by their origins**, `networkAllow` (`SPEC.md` section 3.2). **Taken (owner,
    2027-01-01).** Under `network: "record"` a request to a server of the test's own fails as well: a page that an
    add-in's tool window shows, or a stand-in for an AI service. `"on"` lets those through and everything else with
    them. The alternatives weighed: this machine's addresses let through always, which a client that records every
    request could not undo; and a fourth value of `network`, which would leave `"off"` without the list. The library
    compares the URL (`IaConfig.LetsThrough`), so that each backend need not. Protocol 1.15.
60. **A backend may refuse an action of the layout** (`SPEC.md` section 5.6). **Taken (owner, 2027-01-01).** The eight actions of `IaLayoutModel` take an
    `IaOperation`, as `SetBreakpoint` does: completed, the library waits for the change to show; failed, the client has
    `refused` and the reason at once. Before, what an IDE cannot do, such as a tab of panels or a panel docked beside a
    floating one, ended as `timeout`. `refused` was in the protocol already, so it stays at 1.15.
61. **A dialog's controls are elements, whoever put them there, and an element has its `tooltip`** (`SPEC.md` sections 4 and
    5.5). **Taken (owner, 2027-01-01).** An add-in can change what a dialog of the IDE's holds, as the help add-in's editors do in
    Manage Keyboard Shortcuts and Manage Panel Layouts. The owner wants nothing in the library for those two, and an easy way
    for a client to go through the controls there. `element.find` with `within` already lists a dialog's elements; what was
    missing is the rule on which elements there are. Without it an IDE can leave out a row that has no text of its own, and
    the client then has the row's parts and not what they belong to. The rule holds for a tool window too, which is where the
    suite's add-in can show it. The alternatives weighed: a request of its own for a dialog's controls, which would give what
    `element.find` gives; the add-in's controls in `dialog.list`'s `fields`, whose five kinds have no row and no toggle;
    and a mark on what an add-in added, which an IDE cannot always tell. `tooltip` is a property and not a member of
    `Node`, since most elements have none, and so the library needs no change. Protocol 1.16.
62. **A change of breakpoints is an edit to `wait.idle`'s `editor` condition** (`SPEC.md` section 6). **Taken (owner,
    2027-01-01).** The twinBASIC IDE sends such a change from a timer, and a save that goes before it saves the breakpoints
    as they were. A client that presses F9, waits for `editor` and saves is now safe, where the condition could hold before
    the change was sent. So the condition is broken from the key on, not from the sending. `editor.changed` and
    `editor.editAcknowledged` stay about the text and its versions. The alternative, to leave it out and have the client count
    `language.pending`, needs a pause of a guessed length first. The protocol stays at 1.16.
63. **A request of which only the server is known is a `CONNECT`, and a copy without text empties the private clipboard**
    (`SPEC.md` sections 3.2 and 5.1). **Taken (owner, 2027-01-01).** An IDE over a browser sees some requests, such as those of
    WebSockets and shared workers, only at a proxy, and of a secure one it learns the host and the port. `CONNECT` tells the
    client that the rest is not known. The port stays in the URL, since `networkAllow` compares it. The proxy cannot tell
    `https` from `wss`, so an entry of either lets the request through: at worst that reaches a server that the client named
    itself. The private clipboard holds text alone, so after a copy of files it says that there is none, and not the text
    of an earlier copy. The library's code does not change, and the protocol stays at 1.16.

## 14. Open questions, for the lead and for Wayne

Answered by the lead (2026-12-25), and folded in above: the test kits' interceptions are covered
once the Shell rule, `exitRequests`, `projectOpens`, the window-title event, `ide.internalError`
and the picker kinds are in (section 4, 6 and 9); tblaunch's 32-bit IDE mode is enough, and the
IDE's bitness is not part of the API; the page-loadable module rule ends with the in-page runner,
at the port, on the owner's word (section 12). `tbSkiaSVGInterop` is a repository of its own
(owner). An add-in's process seeing the fake registry is a specified goal, `registry.addins`,
implemented later (owner; section 4). The `web` domain stays, read-only as the spec writes it
(owner). Decision 20 is taken, with its two open questions answered (owner, 2026-12-26).

For Wayne, once the owner sends the spec:

- Do tool windows keep an HTML content model (the tbIDE `HtmlElements` API) in the new
  framework, and if so what draws them? The element tree must include them either way.
- Is the editor still Monaco in a WebView, a Skia-drawn editor of his own, or something between?
  The `editor` view is written to be agnostic, but the vector capture of a WebView-drawn editor
  is not possible from the IDE's side.
- Does his framework have a retained widget tree with ids, and a single input dispatch point?
  Both are assumed.
- Does his Skia build include, or can it include, the SVG backend? (Decision 7.)
- Does the new IDE move its settings off the registry on its own? (`--profile` then costs nothing.)
- The compiler interface stays (owner). Can his compiler client pass each frame it sends and
  receives to the library, and let it hold an answer? (Decision 20.)
- Can his IDE connect to a compiler at an endpoint it is given, and ask for one at each start,
  restart and change of target, instead of starting it? (Decision 21, `compiler.client`.)
