# twinBASIC IDE automation protocol --- specification, draft 4

The protocol an IDE offers so that a program can operate it, read it and take pictures of it
without a person at the keyboard. It is written for the implementer of an IDE; the reasons for
its shape are in [DESIGN.md](DESIGN.md), and what the twinBASIC documentation's tools need of it
in [REQUIREMENTS.md](REQUIREMENTS.md). Two implementations are meant to exist: the one in
tblaunch over the current IDE's page, and the Skia IDE's own. Both are built on
`tbIDEAutomation`, the library this repository holds, and its conformance suite runs against
either by its pipe's name.

**Status: draft 4, 2027-01-01, protocol version 1.16; every owner decision taken.** A member
marked *optional* is one an implementation may leave out and must then leave out of
`capabilities`.

## Conventions

- Types are written as TypeScript-like shapes. `int` is a JSON integer, `number` a JSON number,
  `base64` a string holding base64 without line breaks. A member marked `?` may be absent, and an
  absent member means its default.
- **Coordinates** are client pixels of the IDE's main window at scale 1, `x` to the right and `y`
  down from the client area's top left, as numbers (fractions allowed). `Rect` is
  `{x, y, w, h}`, `Point` is `{x, y}`. A capture's pixel size is its rect's size times `scale`.
- **Places in code** are `{file, line, column}`, `line` and `column` counted from 1; `file` is
  the IDE's own path for the file (`/<Project>/Sources/<name>` today). `Range` is
  `{start: Place, end: Place}` with the same file.
- **Severity** is the LSP's: `1` error, `2` warning, `3` info, `4` hint.
- Strings are UTF-8 throughout. A path on disk is a Windows path as the IDE would show it.
- Every request has `timeout?: int` milliseconds (default 30000) beside its own members, and
  every answer below is the `result` member of the answer envelope.
- `Version` is an `int` that grows whenever the thing it is attached to changes; two reads with
  the same version are the same data.

## 1. Starting an IDE in automation mode

```
twinBASIC.exe [<project.twinproj>] --automation <pipe-name> --profile <dir> [--addins <dir>]...
```

- **`--automation <name>`** puts the IDE in automation mode and names its pipe,
  `\\.\pipe\<name>`. The client chooses the name; it should carry the client's pid and a random
  part. A name already in use ends the IDE with exit code 2 and one line on stderr.
- **`--profile <dir>`** names the folder the IDE keeps every piece of file state in. The folder
  may be empty; the IDE makes what it needs inside it and writes nothing else to the user's
  profile. Required in automation mode.
- **`--addins <dir>`**, repeatable, names the folders whose `win32\` and `win64\` subfolders hold
  the add-ins to load, in place of the install's and the user's folders. With none given, no
  add-in is loaded.
- The one positional argument is a project to open; with none the IDE starts at its start page.
- In automation mode the IDE: creates the pipe before it reads any setting or creates any
  window; reads and writes the registry only as section 3's `registry` says; does not register
  the `.twinproj` association; sends no error report and makes no network request the client
  has not allowed (section 3); does not force the foreground or require it; shows no window the
  client cannot answer (sections 5.5 and 7); reports a command-line error as an `exiting` event
  and exit code 2, never a message box.
- **The pipe**: byte mode, message boundaries by line (section 2); local clients only
  (`PIPE_REJECT_REMOTE_CLIENTS`); a DACL granting access to the starting user alone. One client
  at a time; a second connection is refused while one is open. The IDE waits 20 s for the
  first client and exits with code 1 if none connects.
- **The IDE's processes end with it.** Once the IDE's process has ended, no process it started
  is running (its compilers, its helpers, a browser it hosts), and nothing it started holds a
  file in the profile: the client may remove the profile as soon as it has the exit code.
- **Exit codes**: 0 after `quit {code: 0}` or an orderly exit; the code given to `quit`
  otherwise; 1 the client left (under `onDisconnect: "exit"`) or never connected; 2 a bad
  command line or a pipe that could not be made; 3 an internal failure before `ready`.
- **The environment** is the client's business and reaches the IDE's children unchanged; the
  IDE passes `TB_ADDIN_TEST` through to the compiler and so to add-ins.

## 2. Framing

- **One JSON object per line**, UTF-8, ended by `\n` (a `\r` before it is allowed), each way.
  A line is at most 64 MB. A line that is not a JSON object, or a longer line, ends the
  connection: what follows it cannot be trusted. The IDE answers it
  `{"id": null, "error": {"code": "badLine", ...}}`, answers nothing read after it, closes the
  connection, and then acts as when the client leaves (section 1's exit code 1 under
  `onDisconnect: "exit"`). An unknown member is ignored.
- **Request** `{"id": any, "method": string, "params"?: object}`. `id` is any JSON value but
  `null` that the client chooses, and is returned as written; `null` is the id of `badLine`.
- **Answer** `{"id": any, "result": object}` or
  `{"id": any, "error": {"code": string, "message": string, "data"?: object}}`. Answers may come
  out of order.
- **Event** `{"event": string, "seq": int, "params": object}`. `seq` starts at 1 and grows by one
  over every event sent on the connection, whatever its name.
- **Subscriptions.** Nothing is delivered until subscribed to, except `hello`, `ready` and
  `exiting`. `subscribe {events: string[]}` and `unsubscribe {events: string[]}` take event
  names or `"<domain>.*"`. Events are delivered in the order they happened.
- **Concurrency.** Reads (any request not marked as an action) run at any time, several at
  once. **Actions**, the requests marked **A** in section 5's tables, run one at a time: a second
  action while one runs is refused with `busy` and the running one's `id` in `data`. They are the
  requests that give input, run a command, work through the UI or draw a capture: `input.*` but
  `input.lastPress`, `element.click`, `command.execute`, `capture.*` but `capture.text`, `test.*`,
  and the requests of the views that operate them. A request that changes a setting
  (`ide.set*`, `registry.write`, `clipboard.set`, `compiler.tapDetail`), queues an answer
  (`dialog.queueAnswer`), hands the IDE a compiler (`compiler.provide`, `compiler.refuse`,
  `compiler.launch`) or passes a method to the browser (`web.devtools`) is not an action, and is
  never refused `busy`.
  One action runs beside another: `compiler.restart` beside a `debugger.evaluate` that has been
  answered `timeout`, which it ends (section 5.12).
- **Answers** are the actions that a running action may wait for: `dialog.answer`,
  `dialog.setField`, `dialog.close`, `project.proceed`, `project.cancel`, `test.releaseStage` and
  `test.releaseResponses`. An answer runs while another action runs, so that an action whose
  dialog or hold the client answers can finish; an answer is refused `busy` only while another
  answer runs, with that answer's `id` in `data`.
- **Time limits.** Every request has `timeout`. A request not finished by then is answered
  `timeout`, with `data: {state: <the ide view>}`. A wait whose result can say that what it
  waited for did not come (`wait.idle`, `wait.change`, `wait.event`, `element.wait`,
  `console.wait`) is answered with that result at its timeout instead. When the UI thread does
  not respond at a request's timeout, the request is answered `timeout`, these waits included:
  `data.state` then has `responsive: false`.
- **Large payloads.** Pictures and the SVG go as `base64` or `string` members of ordinary
  answers; there is no binary frame.

### 2.1 Errors

| code | meaning | `data` |
|---|---|---|
| `badLine` | the line is not a JSON object, or is over 64 MB; the connection closes (section 2) | |
| `invalidParams` | a member missing, of the wrong type or out of range | `{member}` |
| `unknownMethod` | a method this protocol does not have | |
| `unsupported` | a method or feature this implementation does not serve (not in `capabilities`) | `{capability}` |
| `busy` | an action is running | `{id}` |
| `timeout` | the request's `timeout` passed | `{state}` |
| `notReady` | a request that needs the UI before `ready` and would not wait | |
| `noSuchElement` | no element matches; no menu item has the name; the dialog or notification has no such button or field; no panel, tool window or saved layout has the name; no debugger row has the path; the error panel has no such button; no designer control or property has the name; no option, keyboard shortcut group or theme has the name; no frame has the id | `{selector}`; `{path}`; `{handle, button}`, `{handle, field}`; `{panel}`, `{target}`, `{id}`, `{name}`; `{path}`; `{button}`; `{control}`, `{name}`; `{name}`, `{group}`; `{frame}` |
| `ambiguous` | a selector that must match one matches several | `{count}` |
| `stale` | a handle whose element, dialog or notification is gone | `{handle}` |
| `notVisible` | the element is off screen or hidden and cannot be scrolled into view; the menu item or dialog button is not drawn | `{handle}`; `{path}`; `{handle, button}` |
| `zeroSize` | the element has no size | `{handle}` |
| `covered` | another element is at the point | `{by: Node}` |
| `landedElsewhere` | the press landed outside the target | `{on: Node | null}`: `null` for an element that had gone before it could be read |
| `noProject` | no project is open | |
| `dialogOpen` | a modal state makes the request meaningless | `{dialog}` |
| `compilerDown` | the compiler is not running or is in Safe Mode | `{state}` |
| `notIdle` | `requireIdle` was asked and the UI is not idle | `{pending}` |
| `unknownCommand` | `command.execute` or `keymap.bind` of an id the IDE has not | `{id}` |
| `disabled` | the command, menu item or button is disabled | `{id}` of a command; `{path}` of a menu item; `{handle, button}` of a dialog's button |
| `licencePending`, `uiLocked` | `build.start` cannot be taken yet | |
| `forbidden` | a capture would draw a forbidden pattern | `{pattern, text}` |
| `refused` | the IDE declines on grounds of its own; `message` says which | |
| `webRefused` | a `web.devtools` method outside the allow-list | `{method}` |

## 3. Lifecycle

### 3.1 `hello` (event, first line, unsubscribed)

```
{ protocol: {major: 1, minor: 10}, ide: {build: int, version: string, product: string},
  pid: int, capabilities: string[], arch: "win32" | "win64" }
```

`capabilities` lists every method and event name served, and the feature tokens of section 10.

### 3.2 `configure` (request; the client's first)

Must be the first request. Until it is answered the IDE has read no setting and created no
window. All members optional; defaults are the safe ones.

```
{ onDisconnect?: "exit" | "stay",                       // default "exit"
  firstRun?: boolean,                                   // default false
  licence?: "registry" | "none",                        // default "registry"
  registry?: { tree?: RegistryKey, passThrough?: string[] },
  network?: "on" | "off" | "record",                    // default "record"
  networkAllow?: string[],                              // default []
  clipboard?: "system" | "private",                     // default "private" (capability clipboard.private), else "system"
  shell?: "run" | "intercept",                          // default "intercept"
  exitRequests?: "honour" | "record",                   // default "honour"
  projectOpens?: "honour" | "hold",                     // default "honour"
  clock?: { fixed?: string, start?: string, timezone?: string },
  substitutions?: Substitution[], forbidden?: string[],
  quiet?: boolean,                                      // default true
  tooltipDelayMs?: int,
  window?: { clientSize?: {w: int, h: int}, scale?: number, state?: "normal" | "maximized" },
  recents?: { projects?: string[], vb6?: string[] },
  compiler?: { source: "launch" | "client", first?: CompilerEndpoint } }  // default {source: "launch"}
-> { applied: string[] }                                // the members taken
```

- `firstRun: true`: the IDE behaves as on a fresh machine (the agreements, the error-reporting
  question and the first-run options show), writing nothing. `false`: the agreements count as
  given where the registry tree lacks them.
- `licence: "none"`: the IDE runs as the unlicensed edition, the real key untouched; it empties
  `passThrough`.
- **`registry`** (capability `registry`). `tree` is the registry as the IDE sees it; see 3.3. `passThrough` lists key
  paths read from the real registry, read-only, where the tree lacks them; the default is the
  licence's keys. The IDE writes only into the tree.
- `network: "off"` fails every request at once; `"record"` fails it and raises
  `network.requested {url, method}`; `"on"` lets it through. Error reports never leave the IDE in
  automation mode whatever this says.
- **`networkAllow`** is the origins whose requests go through under `"off"` and `"record"` too, with no
  `network.requested`, so that a client can have the IDE, an add-in or a page in the IDE reach a server
  of the client's own while nothing else leaves. An origin is a scheme (`http`, `https`, `ws` or `wss`),
  a host and, where it is not the scheme's own, a port: `http://127.0.0.1:5000`. It has no user name,
  no path and no wildcard; anything else is `invalidParams` with `{member: "networkAllow"}`. A request
  goes through when its URL has the scheme, the host and the port of an entry. The host is compared as
  it is written, without regard to case, so `localhost` and `127.0.0.1` are two hosts. A request that
  follows a redirect is checked by itself. This is protocol 1.15's: an IDE of 1.14 ignores it in
  `configure`.
- **A request of which the IDE knows only the server**, such as a secure one that it sees at a proxy, is
  raised with `method: "CONNECT"` and the server's origin with the path `/` as its `url`:
  `https://example.com/`, or `https://example.com:8443/` where the port is not the scheme's own. The
  scheme is `wss` (or `ws`) where the IDE knows that the request opens a WebSocket, and `https` where it
  cannot tell. When it cannot tell the scheme, `networkAllow` lets the request through if it has an entry
  with that host and port under any scheme that the request can have. An IDE gives the whole URL and the
  request's own method wherever it knows them.
- `clipboard: "private"` (capability `clipboard.private`): the IDE's copy and paste use a store
  of its own, read and written by `clipboard.*`. An IDE that does not list the capability
  refuses `"private"` with `unsupported`, here and in `ide.setClipboard`, and `configure` then
  takes nothing; its default is `"system"`.
- `shell: "intercept"`: a command or URL the IDE would run on the user's behalf (a link, "open
  containing folder", a help page) is not run and `shell.requested {command?, url?}` is raised.
  The IDE's own process management (its compilers and helpers) is not a shell command and is
  never intercepted.
- `exitRequests: "record"`: File > Exit and the close box run the IDE's own save prompt and
  then raise `ide.exitRequested {reason}` instead of exiting.
- `projectOpens: "hold"`: every open, from any source, raises `project.opening` and waits for
  `project.proceed` or `project.cancel` (section 5.7).
- `clock.fixed` stops the IDE's wall clock at that instant; `clock.start` runs it from there;
  `timezone` is an IANA name. The IDE's own displays of time (console timestamps, logs, history,
  "time taken") read this clock. Nothing else does: the client's own timing is its own.
- `substitutions`, `forbidden`: section 9.
- `quiet: true`: no caret blink, no animation or transition, tooltips appear and vanish at once,
  no hover effect from a parked pointer.
- `window.scale` is the render scale the IDE lays out for (1 by default, whatever the monitor);
  `clientSize` the client area in those units.
- **`compiler`** says where the IDE's compilers come from. `"launch"`: the IDE starts its
  compilers and connects to them itself. `"client"` (capability `compiler.client`): the IDE starts
  no compiler process but those the client asks for with `compiler.launch`, and connects to compilers the client provides (section 5.9, "A compiler the
  client provides"). `first` is the endpoint of the first compiler, so that the IDE does not ask
  for it. An IDE that does not serve `compiler.client` refuses `"client"` with `unsupported`, and
  `configure` then takes nothing.

`configure`'s members hold for the connection, but for these, which a request changes later with
the member's shape (a member that is not an object is sent under its own name, as in
`ide.setQuiet {quiet: false}`): `clock` (`ide.setClock`), `network` and
`networkAllow` (`ide.setNetwork {network?, networkAllow?}`, with at least one of them),
`clipboard` (`ide.setClipboard`), `shell` (`ide.setShell`), `quiet` (`ide.setQuiet`),
`tooltipDelayMs` (`ide.setTooltipDelay`), `substitutions` and `forbidden`
(`ide.setSubstitutions {substitutions?, forbidden?}`), `recents` (`ide.setRecents`),
`exitRequests` (`ide.setExitRequests`) and `projectOpens` (`ide.setProjectOpens`).
`window.clientSize` and `window.state` change by `window.setClientSize` and `window.setState`;
`window.scale` does not change. `onDisconnect`, `firstRun`, `licence`, `registry` and `compiler`
do not change after `configure`.

### 3.3 The registry tree

```
RegistryKey = { [subkeyName: string]: RegistryKey, "": { [valueName: string]: RegistryValue } }
RegistryValue = string | { type: "REG_SZ" | "REG_EXPAND_SZ" | "REG_DWORD" | "REG_QWORD" | "REG_BINARY" | "REG_MULTI_SZ", data: string | int | base64 | string[] }
```

A key's values sit under its `""` member; a plain string is a `REG_SZ`. A `REG_DWORD`'s `data`
is an int, a `REG_QWORD`'s a string of decimal digits (JSON numbers do not hold 64 bits), a
`REG_BINARY`'s base64, a `REG_MULTI_SZ`'s an array of strings. Any other type (`REG_NONE`,
`REG_LINK`, the resource types) is refused with `invalidParams`. Key names are written as the
IDE reads them, from the hive down: `{"HKEY_CURRENT_USER": {"Software": {...}}}`. **Key and
value names compare case-insensitively**, as the registry's do, and keep the case they were
written with; a tree with two names differing only in case is `invalidParams`. A `passThrough`
entry is a key path with backslashes,
`HKEY_CURRENT_USER\Software\VB and VBA Program Settings\twinBASIC_IDE\Licence` for one. The
IDE reads from the tree exactly as it would from the registry: an absent key or value is "no
value", which it treats as a fresh install does, but for the agreements under `firstRun: false`
(section 3.2). Every write goes into the tree, which
`registry.read` returns and `registry.changed` reports; the IDE never writes the real registry. The
tree is kept by the implementation for the connection's life and is not persisted.

**Add-ins and the tree** (capability `registry.addins`). An add-in runs in the compiler's
process, and its `SaveSetting`, `GetSetting`, `GetAllSettings`, `DeleteSetting` and any other
registry access it makes through the runtime go to the real registry unless redirected. The
goal: when the client provides a tree, the compiler's process reads from and writes into that
same tree, so that an add-in under test sees what the client seeded and the client sees, through
`registry.read` and `registry.changed`, what the add-in wrote, and nothing reaches the real
registry from either process. An implementation that serves this lists `registry.addins`; one
that does not yet serve it leaves the token out, and then an add-in's reads and writes reach
the real registry as before, which a client that tests add-ins must snapshot and put back
itself. The IDE's own reads and writes go to the tree in either case.

### 3.4 `ready` (event, unsubscribed)

`{ project: string | null, window: {bounds: Rect, clientSize: {w: int, h: int}, scale} }` once
the main window exists and the `ui` condition holds (section 6), and, for a project named on the command line,
the `io` condition too: the project is loaded and its file tree complete. Under `projectOpens:
"hold"` that open is held like any other, and `ready` waits for the client's answer to it; when it
is cancelled, `ready` comes with `project: null`. `clientSize` is in
whole units of `scale`, as `configure`'s is; `bounds` may hold fractions. The first compile is
not waited for; `compile.ended` says when it has ended. A request that needs the UI before
`ready` waits for it unless it says `waitReady: false`, in which case it is `notReady`.
`project.proceed` and `project.cancel` do not wait for `ready` but for a held open (section 5.7), and
the dialog requests do not wait for it as section 5.5 says.

### 3.5 `quit` (request) and `exiting` (event, unsubscribed)

`quit {code?: int}` ends the IDE with that exit code, saving nothing and asking nothing. The last
line on the pipe is `exiting {code, why: "quit" | "clientLeft" | "exit" | "failure" | "commandLine", message?}`.

### 3.6 Crashes and health

| event | params | when |
|---|---|---|
| `compiler.crashed` | `{pid, file: string | null, restarts: int}` | the compiler process ended other than by request; `file` names the file it was working on when known |
| `compiler.restarted` | `{pid, arch, why: "start" | "request" | "crash" | "target"}` | a compiler started |
| `compiler.safeMode` | `{}` | the IDE gave up restarting and compiles nothing |
| `ide.internalError` | `{message, where}` | an unhandled error in the IDE's own code |
| `ide.log` | `{line}` | a line of the IDE's own log |
| `ide.exitRequested` | `{reason: "menu" | "closeBox" | "command"}` | under `exitRequests: "record"` |

`restarts` is the number of crashes the IDE counts towards Safe Mode, this crash included. The
IDE's own rule says which crashes it counts and what starts the count again, for example only
crashes within a time of each other. `compiler.safeMode` follows the crash at which the IDE gives
up.

`ide.get` is answered from the channel's thread even when the UI thread does not respond, so a
client can tell busy from dead.

## 4. Types

```
Handle = int                                   // an element, valid until the element is destroyed
Node = { handle, id: string, role: Role, name: string, text: string, bounds: Rect,
         visible: boolean, enabled: boolean, focused: boolean, states: string[],
         properties: object, childCount: int, frame?: string }
Role = "window" | "panel" | "toolbar" | "button" | "menuBar" | "menu" | "menuItem" | "tab" |
       "tabStrip" | "list" | "listItem" | "tree" | "treeItem" | "editor" | "textBox" | "checkBox" |
       "comboBox" | "dialog" | "statusBar" | "statusField" | "splitter" | "scrollBar" | "tooltip" |
       "toolWindow" | "designer" | "designerControl" | "webContent" | "image" | "label" | "link" |
       "caret" | "custom"
Selector = { id?: string, role?: Role, name?: string, text?: string, textStartsWith?: string,
             command?: string, within?: Handle, visibleFirst?: boolean, nth?: int, last?: boolean }
Substitution = { find: string, regex?: boolean, replace: string, where?: ("draw" | "views")[] }
CompilerEndpoint = { url: string, key?: string }  // the compiler's root channel, as the IDE connects to its own
Item = { index: int, text: string, columns?: string[], visible: boolean, selected: boolean,
         bounds: Rect | null, data?: object, children?: Item[], expanded?: boolean }
```

- **`id`** is the element's automation id: a dotted path of the control's place in the IDE,
  given by the IDE to every control it names and stable across builds while the control exists
  (`toolbar.build`, `menu.project.settings`, `panel.problems`, `dialog.projectSettings.ok`,
  `statusBar.errorCount`, `editor.tabs`); an element given none has `<parent-id>/<role>[<n>]`,
  stable within a session. The command a control runs, where there is one, is
  `properties.command` (`tbBuild_Start`), never part of the id. Which ids an IDE gives is its own
  choice, so a client finds a control that runs a command by the command. An add-in's element keeps
  the id the add-in gave it, prefixed by its tool window's id and a slash; a button that an add-in
  puts on the IDE's toolbar has the id `addin/<add-in>/<id>`, with the add-in's `name` in
  `compiler.get` and the id the add-in gave the button. An IDE that cannot tell which add-in a button
  belongs to leaves the name out, `addin//<id>`, and never guesses (protocol 1.10's). Two add-ins that
  use one id then have buttons of the same id, which a client tells apart by their `name`.
- **`text`** is the text the element itself shows, never its children's: a container that shows none
  of its own has `""`.
- **`visible`** is false when the element, or one that holds it, is hidden. An element that is shown
  and lies outside the view of what scrolls it is visible, and `element.bounds` says `clipped`.
- **What has an element.** Every control that a dialog or a tool window shows, and every text in it, has an element, whoever put it
  there: the IDE, or an add-in that has changed what a dialog of the IDE's holds. The IDE does not say which, and a client
  needs no knowledge of the add-in. Of what holds other elements:
  - one that stands for a thing of its own has an element, and holds its parts: a row of a table or a list, a tile, a
    group of options, anything that can be clicked, has the keyboard focus, or has a name, a tooltip or a state. A row is a
    `listItem`, and another group a `panel`;
  - one that only lays others out may be left out. Its parts are then the children of what holds it.

  Where a control says what it is, the IDE gives that. In content that is HTML, the `role` attribute and the `aria-*`
  attributes count as the tag does: `aria-label` is the `name`; `aria-pressed`, `aria-checked`, `aria-selected` and
  `aria-expanded` give the states `pressed`, `checked`, `selected`, and `expanded` or `collapsed`; and
  `aria-disabled` makes `enabled` false. A `role` with no counterpart here is a `panel` when the element holds others, and
  otherwise a `label`. This is protocol 1.16's: an IDE of 1.15 can leave such an element out, or give it with less.
- **The editor's caret** is an element of role `caret`, a child of its editor, so that a
  selector can name it (`wait.idle`'s `except`).
- **A link** in a hover of the editor, or in an add-in's widget there, is an element of role `link`, a
  descendant of the hover or of the widget's `root`, with the link's label as its `text`. So a client
  finds it by its label and presses it with `element.click`, which scrolls a long hover to it. The role
  is protocol 1.10's: an IDE of 1.9 answers a selector that names it `invalidParams`.
- **A CodeLens entry**, a text that the IDE or an add-in puts above a line of code to run a command, is
  an element of role `link` too, a descendant of its editor, with the entry's title as its `text`.
  `element.click` on it runs its command with its arguments. Entries that stand side by side above one
  line are an element each, and an entry with no command is a `label`. An entry whose line is out of
  the editor's view may have no element, so a client brings the line into view first
  (`editor.revealLine`). The entries come after the file has opened, and again after an edit, so a
  client waits for one with `element.wait`. This is protocol 1.14's: an IDE of 1.13 gives the entries as
  it chooses, or not at all.
- **`states`** holds what applies of `selected`, `checked`, `expanded`, `collapsed`, `dirty`,
  `loading`, `active`, `pressed`, `hovered`, `readOnly`, `modal`, `dropTarget`. `pressed` is
  the state of a button that stays on until it is clicked again, or until another of its group is clicked,
  while it is on. A button that the mouse holds down is not `pressed` for that. `dropTarget` is
  protocol 1.7's: while a drag is under way, the IDE gives it to the element it marks as the one that
  would take the drop, such as a folder's row in the Project Explorer.
- **`properties`** is the widget's own: a text box's `value`, a check box's `checked`, a tab's
  `file`, a list's `itemCount`, a tool window's `addin`. Any element can have `tooltip`, the text that its own tooltip shows
  when the pointer rests on it, left out when it has none. It is given whether the tooltip shows or not, and also when the
  `name` is the same text. `tooltip` is protocol 1.16's.
- A `Selector` matches an element when every member given holds: `id`, `role` and `name`
  are equal, case included; `text` equals the element's text with the white space at both ends
  removed, and `textStartsWith` begins it; `command` equals the element's `properties.command`, case
  included (protocol 1.5's: an IDE of 1.4 ignores it). `within` searches the descendants of that element,
  not the element itself; without it the search covers the whole window. The matches are taken
  in tree order (each element before its children, the children in the IDE's order), and with
  `visibleFirst` (default true) the visible matches come first and the hidden ones after them,
  each group in tree order. `nth` then picks the n-th of them (from 0) and `last` the last; the
  two cannot both be given. A `within` whose element is gone is `stale`.

## 5. Domains

Each table lists requests as `method {params} -> result` and events as `event {params}`.
A request marked **A** is an action (section 2).

### 5.1 `ide`, `window`, `registry`, `settings`, `clipboard`

| request | result |
|---|---|
| `ide.get {}` | `{ ready, locked: boolean, responsive: boolean, theme: string, zoom: number, pid, compilerPid, project: string | null, version: Version }` |
| `ide.setZoom {zoom}` **A** | `{}` |
| `ide.setClock`, `ide.setNetwork`, `ide.setClipboard`, `ide.setShell`, `ide.setQuiet`, `ide.setTooltipDelay`, `ide.setSubstitutions`, `ide.setRecents`, `ide.setExitRequests`, `ide.setProjectOpens` | as `configure`'s member |
| `window.get {}` | `{ title, state, bounds, clientSize, scale, version }` |
| `window.setClientSize {w, h}` **A**, `window.setState {state}` **A** | `{}` after the layout settled |
| `registry.read {key?}` | `{ tree: RegistryKey }`, the whole tree or the key named |
| `registry.write {key, name, value: RegistryValue | null}` | `{}`: the value `name` of key `key` (`""` the key's default value); `null` deletes |
| `settings.get {}` | `{ values: object, version }`: the profile's settings as the IDE holds them |
| `clipboard.get {}` | `{ text: string | null, formats: string[] }` |
| `clipboard.set {text}` | `{}` |

Under `clipboard: "private"` the store holds text only: `clipboard.get` answers
`{text: null, formats: []}` until the first copy or `clipboard.set`, and `formats: ["text"]` after. A copy that has no text, such
as one of files in the Project Explorer, empties the store: the answer is `{text: null, formats: []}`
again, and the IDE's own Paste still pastes what was copied.

| event | params |
|---|---|
| `window.titleChanged` | `{title}` |
| `registry.changed` | `{key, name, value}` |
| `settings.changed` | `{key}` |
| `network.requested` | `{url, method}` under `network: "record"` |
| `shell.requested` | `{command?, url?}` under `shell: "intercept"` |

### 5.2 `element`

| request | result |
|---|---|
| `element.find {selector, all?: boolean}` | `{ nodes: Node[] }`; with `all` false (default) the one best match, `noSuchElement` when none |
| `element.describe {handle}` | `{ node: Node }` |
| `element.tree {root?: Handle, depth?: int}` | `{ nodes: Node[], children: {[handle]: Handle[]} }` from the window or `root` |
| `element.items {handle, from?: int, count?: int}` | `{ items: Item[], total: int, version }`: a list's or tree's items as data, drawn or not |
| `element.bounds {handle}` | `{ bounds: Rect, visible: boolean, clipped: boolean }`: `clipped` is true when part of `bounds` lies outside the bounds of an ancestor, the window included |
| `element.hitTest {x, y}` | `{ node: Node, path: Handle[] }`: the element at the point, then each ancestor out to the window; `invalidParams` for a point outside the window |
| `element.scrollIntoView {handle}` **A** | `{ bounds }` once the scroll has ended; `notVisible` when nothing can bring it into view |
| `element.click {selector | handle, button?: "left" | "right" | "middle", clickCount?: int, modifiers?: Modifiers, waitMs?: int}` **A** | `{ node: Node, at: Point, landedOn: Node }` |
| `element.hover {selector | handle, waitMs?: int}` **A** | `{ at: Point }` |
| `element.wait {selector, state?: "present" | "visible" | "gone", timeout?}` | `{ node: Node | null }` |

`element.click` waits up to `waitMs` (default 5000) for the target to exist, have a size and be
uncovered at its centre; scrolls it into view only when it is partly hidden or covered; moves
the pointer to the centre, presses and releases; and reports the element the first press landed on,
failing with `landedElsewhere` when that is neither the target nor inside it. A target whose
centre is covered by a scrollable ancestor's edge is scrolled; one covered by a sibling is
`covered`, but is scrolled first when it is partly hidden. The release is not checked, because a control may act on the press and close.
`clickCount` (1 to 3, default 1) is the number of presses, each with its release, counted from 1 as
a person's are, so a double click is `clickCount: 2`. An IDE of protocol 1.8 sends one press that
carries the count. `element.hover` aims as `element.click` does, with the same `waitMs` and the
same errors, and then moves the pointer to the centre without pressing.

| event | params |
|---|---|
| `element.destroyed` | `{handle}` |

### 5.3 `input`

```
Modifiers = { ctrl?: boolean, shift?: boolean, alt?: boolean, win?: boolean }
```

| request | result |
|---|---|
| `input.pointer {action: "move" | "down" | "up" | "click" | "doubleClick" | "wheel", x, y, button?, clickCount?, modifiers?, deltaX?, deltaY?}` **A** | `{}` |
| `input.drag {from: Point, to: Point, steps?: int, button?, modifiers?, holdMs?: int}` **A** | `{}`: move, press, `steps` intermediate moves, release |
| `input.key {action: "down" | "up" | "press", key: string, code: string, vk?: int, modifiers?}` **A** | `{}`; `press` is down then up |
| `input.text {text, delayMs?: int}` **A** | `{}`: one key press per character, with the shift state each needs |
| `input.lastPress {}` | `{ at: Point | null, landedOn: Node | null, when: int | null }`: the last press of the connection, whatever request made it; each member null before the first; `when` in milliseconds of the IDE's monotonic clock, the one its timeouts run on |

Injected input enters the IDE where the operating system's messages are translated into the
framework's pointer and key events: after the message loop, before hit testing and focus. A
widget cannot tell injected from real input; a shortcut matched on a key-down and key-up pair
fires; the pointer's position persists between calls (a `move` then a `down` is a press at the
moved-to point); the window need not be the foreground window nor on a visible desktop. `key`
and `code` are the names a US keyboard gives (`"a"`, `"KeyA"`; `"Enter"`, `"Enter"`; `"F9"`,
`"F9"`), `vk` the virtual key where it matters; without `vk` the IDE takes the one a US keyboard
gives for `code`.

Every pointer and key event carries the modifiers held. A request of one event (`input.pointer`
`move`, `down`, `up` and `wheel`) sends that event alone, carrying them. A request of several
(`input.pointer` `click` and `doubleClick`, `input.drag`, `input.key`, `input.text`,
`element.click`) presses each modifier key before its events, in the order ctrl, shift, alt,
win, and releases them after, in reverse. `input.key` `down` presses the modifiers then the key;
`up` releases the key then the modifiers.

- `input.pointer` `click` is a move, a press and a release, the two carrying `clickCount`
  (1 to 3, default 1); `doubleClick` is a move and two presses and releases, counted 1 and 2;
  `wheel` is a move, then one wheel event with `deltaX` and `deltaY` (default 0). They are the
  event's own values, positive to the right and down, and not a distance: how far a control
  scrolls for them is its own matter, and one that scrolls by steps may move as far for a small
  value as for a large one. A client that needs a certain place in view sends an event, looks, and
  sends the next; `element.scrollIntoView` brings an element into view in one call.
- `input.drag` makes `steps` moves (1 to 1000, default 10) at even spacing from `from`, the
  last at `to`; `holdMs` (default 0) is a pause after the press. A client that looks at a drag under
  way (an element's `dropTarget`) makes it of `input.pointer`'s `down`, `move` and `up`.
- `input.text` presses Shift around each character that needs it on a US keyboard, presses
  Enter for a line end (`\n`, `\r\n` or `\r`) and Tab for a tab, and waits `delayMs`
  (default 0) between characters. A character that no US key types is `invalidParams` before
  any key is pressed.

### 5.4 `command`, `menu`

| request | result |
|---|---|
| `command.list {}` | `{ commands: {id, caption, enabled, keys: string[]}[], version }` |
| `command.get {id}` | `{ id, caption, enabled, keys }` or `unknownCommand` |
| `command.execute {id, args?: any[]}` **A** | `{ dispatched: true }` once the command is posted to the IDE's queue; `unknownCommand`, `disabled` |
| `menu.bar {}` | `{ items: MenuItem[] }` |
| `menu.items {}` | `{ open: MenuItem[][] }`: each open menu's items, outermost first; empty when none is open |
| `menu.open {path: string[], waitMs?: int}` **A** | `{ items: MenuItem[] }`, the last menu opened, as a user would: a press on the bar item, a hover on each submenu item |
| `menu.invoke {path: string[], waitMs?: int}` **A** | `{}`: `menu.open` of all but the last name, then a click on the last item |
| `menu.close {}` **A** | `{}` once no menu is open: Escape, once for each open menu |

**Tools operate the IDE through its commands.** `command.execute` does what a menu item or a toolbar
button does, whatever the IDE's layout; `element.click` on such a button is for showing that the button
works. A command keeps the id it has in the twinBASIC IDE, among them `tbBuild_Start`,
`tbBuild_Clean`, `tbCompiler_Restart` and the `tbDebug_*` commands.

```
MenuItem = { text, enabled, checked?: boolean, keys?: string, submenu: boolean, separator: boolean, bounds: Rect | null, id?: string, command?: string }
```

`path` names items by their `text`, compared without regard to case, once the white space at
both ends and every mnemonic marker are removed from both: a single `&` is removed and `&&`
stands for one `&`, so `File` matches `&File` and `Save && Close` matches `Save & Close`. A
separator matches no name. `path[0]` is an item of the menu bar, and each later name is an
item of the menu the one before opened. `menu.open` and `menu.invoke` first close every open
menu, as `menu.close` does. Each item is moved onto at the centre of its `bounds`; the bar item
is pressed and released there with the left button, and the last item of `menu.invoke` is
clicked there. Every item but the last of `menu.invoke` must have a submenu, or the request
fails `invalidParams` with `member: "path"`. Within `waitMs` (default 5000) of the request's
start each item must be found, enabled and drawn, and each menu must open, or close for
Escape; when one is not, the request fails with the reason it last found: `noSuchElement`,
`disabled` or `notVisible` with `{path}`, the names up to the item; or `refused` when a menu
did not open (with `{path}` up to its item) or did not close.

A context menu is opened with `input.pointer {action: "click", button: "right"}` and read with
`menu.items`; `menu.close` closes it.

| event | params |
|---|---|
| `menu.changed` | `{}` |

### 5.5 `dialog`, `notification`

```
Dialog = { handle: Handle, kind: "dialog" | "messageBox" | "progress" | "native" | "startPage",
           title, text, buttons: {caption, default: boolean, enabled: boolean, bounds}[],
           fields: {id, label, kind: "text" | "check" | "combo" | "list" | "path", value, bounds}[],
           bounds: Rect, modal: boolean,
           picker?: Picker, pickerArgs?: {title?, filter?, initialFolder?, fileName?, multi?: boolean} }
Picker = "chooseFolder" | "openFiles" | "openIconCursor" | "openImage" | "openPackage" |
         "openProject" | "openProjectVBP" | "openTypeLibrary" | "saveProjectAs" | "messageBox"
```

| request | result |
|---|---|
| `dialog.list {}` | `{ dialogs: Dialog[], version }`, bottom to top |
| `dialog.wait {title?, kind?, timeout?}` | `{ dialog: Dialog }` |
| `dialog.answer {handle, button?: string, path?: string, paths?: string[]}` **A** | `{}`: a click on the button by caption, or the picker's answer; an empty answer is Cancel |
| `dialog.setField {handle, field, value}` **A** | `{}` |
| `dialog.close {handle}` **A** | `{}`: the close box or Escape |
| `dialog.queueAnswer {picker, answer: string | string[] | ""}` | `{}`: the next native call of that kind takes this answer without an event's round trip |
| `dialog.startPage {}` | `{ sections: {id, title, items: {name, path, bounds: Rect | null, selected}[]}[], section: string | null, search: string, focused: string | null }`: the New / Open Project dialog's content |
| `notification.list {}` | `{ notifications: {handle, text, buttons: string[], bounds}[] }` |
| `notification.press {handle, button}` **A**, `notification.dismiss {handle}` **A** | `{}` |

| event | params |
|---|---|
| `dialog.opened` | `{dialog: Dialog}` |
| `dialog.closed` | `{handle, answer?: string | string[]}` |
| `notification.shown` | `{handle, text}` |

A native call the IDE makes on its UI thread (a picker, a message box) holds that thread until
answered; the thread takes the queue while it waits (section 7, rule 2), so `dialog.opened` is
raised for it, `dialog.answer` answers it and waits get their own results. An unanswered native call is cancelled after its
`timeout` (the IDE's default 60 s) and `dialog.closed {answer: ""}` says so.

**A dialog's `handle` is its element's.** The element of a dialog of the IDE's own has the role `dialog` and the
dialog's `bounds`, and the two have one `handle`, whatever the dialog's `kind`. So a client reads what the dialog shows with
`element.tree {root: handle}` and finds an element in it with a selector's `within`. A native call has no element, and
its handle names none.

**The controls of a dialog**, those that an add-in has put in it included, are all found with one request, in tree order:
`element.find {selector: {within: handle, visibleFirst: false}, all: true}`. `element.tree {root: handle}` gives the same elements with what
holds what. `buttons` and `fields` list the ones that the dialog has of its own, for `dialog.answer` and `dialog.setField`; an IDE need not
list an add-in's there. A control that is drawn again, as after a click that changes the dialog, can be another element with
another `handle`, and the old one is then `stale`. So a client that has changed something waits for `ui` (section 6) and lists the
controls again.

`dialog.list` lists the IDE's own dialogs bottom to top, and above them the native calls
waiting, oldest first. A native call has `kind: "native"` and its `picker`; it is not drawn, so
its `bounds` and each button's are null. A message box's `text` and `buttons` are the box's; a
picker has no buttons and has `pickerArgs`, whose `fileName` is the name the picker offers for the
file (`saveProjectAs`), left out when it offers none. `fileName` is protocol 1.7's. A button's `default`
is true of the one the dialog marks as the button that Enter presses. Tab can move that mark, and
`default` goes with it.

**Before `ready`.** The project of the command line can show a dialog while it loads, and `ready` waits
for the load. So `dialog.list`, `dialog.wait` and `dialog.queueAnswer` never wait for `ready`, and
`dialog.answer`, `dialog.setField` and `dialog.close` do not wait for it while a dialog is up. One of
these three sent when none is up waits for a dialog or for `ready`, whichever comes first; with
`waitReady: false` it is `notReady`. The dialogs of the IDE's start and native calls are answered in the
same way. An IDE of protocol 1.6 makes each of these requests but `dialog.list` wait for `ready`.

**The New / Open Project dialog.** `dialog.startPage` is `refused` when the dialog is not up. `section` is
the `id` of the section the dialog shows, `null` when it shows none, and an item's `bounds` are null
when it is not drawn. `focused` says what in the dialog has the keyboard focus: `search` for its search box,
`section:<id>`, `item:<path>` or `button:<caption>`, and `null` when nothing in the dialog has it. An item
that is `selected` need not be the focused one. `section` is protocol 1.7's.

`dialog.wait` answers with the topmost dialog whose `title` and `kind` are as given (each, when
given, equal, case included): at once when one is up, and otherwise once one opens. When none
has opened within `timeout`, it fails `timeout`.

`dialog.answer` takes at most one of `button`, `path` and `paths`. `button` names a button by
its `caption` with the white space at both ends removed, case included; it is clicked at the
centre of its `bounds`. `path` answers a picker, and `paths` a picker with `multi`. An answer
with none of the three is Cancel: a native call returns `""`, and an IDE's dialog closes as
`dialog.close` closes it. `dialog.answer`, `dialog.setField` and `dialog.close` fail `stale`
with `{handle}` for a dialog that is not up; `noSuchElement` with `{handle, button}` for a
caption the dialog does not have; `disabled` and `notVisible` with `{handle, button}` for a
button that is disabled or not drawn; and `invalidParams` for a member the dialog does not take:
`path` or `paths` of a dialog that is not a picker, `paths` of a picker without `multi`,
`button` of a picker.

`dialog.setField` takes a string for a `text`, `combo`, `list` or `path` field and a boolean for
a `check` field; it fails `noSuchElement` with `{handle, field}` for a field the dialog does not
have. A native call has no fields. `notification.press` and `notification.dismiss` fail `stale`
with `{handle}` for a notification that is not shown, and `notification.press` fails
`noSuchElement` with `{handle, button}` for a button it does not have.

`dialog.queueAnswer` answers are taken in the order queued, one by each native call of that
picker. A call a queued answer takes raises `dialog.opened` and then `dialog.closed`, and is never
listed. `dialog.closed` carries a native call's answer always, and an IDE's dialog's when
`dialog.answer` pressed one of its buttons: that button's caption.

While a native call waits, the IDE serves the channel's reads (section 7, rule 1),
`dialog.list`, `dialog.wait`, `dialog.queueAnswer`, `notification.list`, and `dialog.answer` and
`dialog.close` of a native call. Every other request waits until the call has returned, and is
answered `timeout` when its `timeout` passes first. The `unlocked` condition (section 6) does not
hold while a native call waits. A native call the IDE makes before `configure` has been
answered, or after the connection has ended, returns `""` at once and raises no event.

| event | params |
|---|---|
| `splash.shown` | `{}` the start-up splash is up (held by `test.holdStage {stage: "splash"}`) |

### 5.6 `layout`, `toolWindow`

| request | result |
|---|---|
| `layout.get {}` | `{ panels: {id, title, shown, docked: boolean, side?: string, bounds, z: int, addin?: string}[], active: string, saved: string[], version }` |
| `layout.show {panel}` **A**, `layout.hide {panel}` **A** | `{ bounds }` once drawn and still |
| `layout.float {panel, rect}` **A** | `{}` |
| `layout.dock {panel, target: string, side: "left" | "right" | "top" | "bottom" | "tab"}` **A** | `{}` |
| `layout.set {name}` **A**, `layout.reset {}` **A** | `{}` |
| `toolWindow.list {}` | `{ windows: {id, title, addin, visible, docked, bounds, root: Handle}[] }` |
| `toolWindow.show {id}` **A**, `toolWindow.hide {id}` **A** | `{}` |

A tool window's content is in the element tree under `root`; a `listview` or
`virtuallistview` in it answers `element.items`; an `iframe` in it is a `webContent` node
(section 5.16).

`panel` and `target` name a panel, and `id` a tool window, by its `id`, case included; a name the
IDE does not have fails `noSuchElement` with the member and the name given (`{panel}`,
`{target}`, `{id}`). `layout.set` of a name that is not in `saved` fails `noSuchElement` with
`{name}`. `layout.float`'s `rect` is in client pixels at 1x, with `w` and `h` above 0.
`layout.dock` docks `panel` at `side` of `target`, another panel; `"tab"` puts it in `target`'s
tab group. Of two floating panels, the one with the higher `z` is in front.

Each action is answered once its change shows, in `layout.get` or `toolWindow.list` (the panel
shown or hidden, floating or docked, the layout `active`, the tool window visible or not), and
the `ui` condition (section 6) has held for 100 ms since the IDE applied the change: drawn and
still. `layout.show` and `layout.hide` answer the panel's `bounds` then, null when it is hidden.
`layout.changed` is raised each time `layout.get`'s `version` changes.

An action that the IDE cannot do is `refused` with the reason, at once and not at its `timeout`: a side
`"tab"` in an IDE whose panels have no tabs, a `target` that nothing can be docked beside, such as a
floating or a hidden panel, or a saved layout that cannot be applied. A refused action changes nothing, but
for a layout that failed while it was applied: `layout.get` then gives the panels as it left them.

| event | params |
|---|---|
| `layout.changed` | `{}` |

### 5.7 `project`, `explorer`

| request | result |
|---|---|
| `project.get {}` | `{ path: string | null, id: string | null, loaded, dirty, closing, traceMode, target: "win32" | "win64" | "nocompile", unsavedTransactions: int, version }` |
| `project.settings {}` | `{ settings: object }` the project's Settings as JSON |
| `project.setSettings {settings: object}` **A** | `{}` as the Project Settings dialog applies them |
| `project.files {folder?: string}` | `{ items: {path, name, type: "folder" | "twin" | "bas" | "cls" | "frm" | "designer" | "json" | "resource" | "package" | "reference" | "other", packagesFolder?: boolean}[] }` |
| `project.readFile {path}` | `{ text?: string, data?: base64 }` as the IDE holds it, saved or not |
| `project.open {path}` **A** | `{}` once `project.opened`; the whole File > Open path with no dialog |
| `project.close {discard?: boolean}` **A** | `{}` once closed; `discard` answers the save prompt |
| `project.new {template, name, folder}` **A** | `{ path }` |
| `project.saveAll {}` **A** | `{}` once every file is on disk |
| `project.saveAs {path}` **A** | `{}` |
| `project.import {path}` **A** | `{}`: a `.vbp` or files, with the dialogs the IDE shows answered by the client |
| `project.export {dir}` **A** | `{ files: string[] }` |
| `project.setTraceMode {on: boolean}` **A** | `{}` |
| `project.proceed {}` **A**, `project.cancel {}` **A** | `{}` under `projectOpens: "hold"` |
| `explorer.get {}` | `{ rows: Item[], mode: "object" | "file", filter: string, selected: string[], version }`; an `Item`'s `data` is `{path, type, linked: boolean, missing: boolean}` |
| `explorer.expand {path}` **A**, `explorer.collapse {path}` **A**, `explorer.select {paths}` **A**, `explorer.reveal {path}` **A** | `{ bounds }` |
| `explorer.setMode {mode}` **A**, `explorer.setFilter {text}` **A** | `{}` |

In the file view, a row's `linked` is true of a file that the project holds as a link to a file on disk
(File storage > Linked File), and `missing` is true of a linked file whose file on disk is not there or
cannot be read, as the row's icon shows. Both are false of a folder and of a file kept in the project. In
the object view an IDE can leave both out. A change of either gives `explorer.get` a new `version`, so that
`wait.change` can wait for it. Both are protocol 1.8's.

`project.close` with `discard` answers the save prompt of a project with changes itself: `true`
discards them, `false` saves them, and no prompt is shown. Without `discard` the IDE shows its
prompt as a dialog, which the client answers through the dialog domain (section 5.5); the
request answers once the project has closed, and is `refused` when the prompt is cancelled. A
project with no changes closes with no prompt.

A project that has no file on disk yet, such as a new one never saved, is open: `project.get` has
`loaded: true` and `path: null`, and no request answers it `noProject`.

`project.proceed` and `project.cancel` answer the oldest open held, and are `refused` when none is.
Before `ready` they run as soon as an open is held. One sent earlier waits for the open, so that a
client that missed `project.opening`, since it can subscribe only once `configure` is answered,
can still answer it; it is `refused` when `ready` comes first. With `waitReady: false` and no open
held it is `notReady`.

| event | params |
|---|---|
| `project.opening` | `{path, source: "commandLine" | "menu" | "recent" | "startPage" | "dragDrop" | "api"}` |
| `project.opened` | `{path}` once loaded and the file tree complete |
| `project.closed` | `{path}` |
| `project.saved` | `{files: string[]}` |
| `project.dirtyChanged` | `{dirty}` |

### 5.8 `editor`, `language`

```
EditorState = { file: string | null, kind: "code" | "designer" | "other" | null, line, column,
                selection: Range | null, selections: Range[], selectedText, lineText, lineCount, focused, scrollTop: int,
                visibleRange: {firstLine, lastLine}, version }
Tab = { handle, name, file, selected, dirty, loading, bounds, closeBounds: Rect | null }
```

| request | result |
|---|---|
| `editor.get {}` | `EditorState` |
| `editor.text {file?}` | `{ text, version }` |
| `editor.tabs {}` | `{ tabs: Tab[], recentlyClosed: string[] }` |
| `editor.open {file, line?, column?}` **A** | `EditorState` once the cursor is final: the editor's own reveal and decoration work after an open has ended |
| `editor.setCursor {line, column}` **A**, `editor.setSelection {range}` **A** | `EditorState` |
| `editor.replace {range, text}` **A**, `editor.setText {text}` **A** | `{ version }` once the compiler has acknowledged the edit |
| `editor.undoTo {version}` **A** | `{ version }` |
| `editor.closeTab {handle}` **A**, `editor.selectTab {handle}` **A** | `{}` |
| `editor.revealLine {line, at?: "top" | "center"}` **A** | `{}` |
| `editor.setHiddenRanges {ranges: {firstLine, lastLine}[] | null}` **A** *optional, capability `editor.hiddenRanges`* | `{}`: the lines are left out of the editor's layout, so a code picture shows two places of a file as one; `null` shows all. Without the capability the client composes such a picture from two captures |
| `editor.positionRect {line, column}` | `{ rect: Rect, visible: boolean }` |
| `editor.find {text, nth?: int}` | `{ places: Place[] }` |
| `editor.decorations {firstLine?, lastLine?}` | `{ lines: {line, breakpoint: boolean, marker?: {severity, message}, excluded: boolean, folded: boolean, bookmark: boolean, classes: string[]}[] }` |
| `editor.widgets {}` | `{ hover?: {text, links: string[], bounds}, signatureHelp?: {signatures: string[], active: int, parameter: int, expanded: boolean}, completion?: {rows: {label, kind, detail}[], selected: int, bounds}, addin: {id, bounds, root: Handle}[] }` |
| `editor.command {id, args?}` **A** | `{}`: an editor command by its own id |
| `language.hover {file, line, column}` | `{ markdown: string | null }` |
| `language.definition {file, line, column}` | `{ places: Place[] }` |
| `language.completion {file, line, column, lazy?: boolean}` | `{ items: {label, kind, detail, insertText, declaredAt: Place | null}[], incomplete: boolean }` |
| `language.signatureHelp {file, line, column}` | `{ signatures: string[], documentation: (string | null)[], active: int, parameter: int }` |
| `language.pending {}` | `{ count: int }` requests to the compiler not yet answered |

| event | params |
|---|---|
| `editor.changed` | `{file, version}` |
| `editor.editAcknowledged` | `{file, version}` the compiler has taken the edit |
| `editor.revealed` | `{file, line}` an open's reveal ended |
| `editor.tabsChanged` | `{}` |

**The focus.** `editor.open`, `editor.setCursor` and `editor.setSelection` give the keyboard focus to
the editor they act on, the code editor or the designer, before they answer, so that `input.text` and
`input.key` sent next reach it.

**Several cursors.** `selections` has a range for each cursor of the code editor, the main one's first,
so its length is the number of cursors. The range of a cursor with nothing selected is empty: its
`start` and its `end` are the cursor's place. `line`, `column`, `selection`, `selectedText` and
`lineText` are the main cursor's, and `selection` is `null` when that one selects nothing. `selections`
is `[]` when no code editor is active. `editor.setCursor` and `editor.setSelection` leave one cursor.
`selections` is protocol 1.11's: an IDE of 1.10 has no such member.

**Signature help** shows the documentation of its signatures folded or expanded. `expanded` of
`editor.widgets`' `signatureHelp` is true while the IDE shows the whole of it, and false while it is
folded, whether or not a signature has any documentation. `expanded` is protocol 1.12's: an IDE of 1.11
has no such member.

**An editor command** that the editor does not have is `unknownCommand` with `{id}` (protocol 1.10; an
IDE of 1.9 answers an error of its own choice).

**What the compiler gives of a name.** With `lazy: true`, `language.completion` answers once each item
has what the IDE asks the compiler for as it shows the item's row: its `detail` and its `declaredAt`,
the place where the name is declared. The `column` of `declaredAt` is 1 when the compiler gives the
line alone, and `declaredAt` is `null` for a name with no declaration in a file. Without `lazy`, an item
has what the compiler's first answer gives: `detail` can be `""`, and `declaredAt` `null`.
`language.signatureHelp`'s `documentation` has an entry for each of `signatures`, in their order: its
documentation as markdown, `null` when it has none. `declaredAt` and `documentation` are protocol
1.10's.

**The text's version** is the file's own: the `version` of `editor.text`, `editor.changed` and
`editor.editAcknowledged`, the answer of `editor.replace`, `editor.setText` and `editor.undoTo`,
and the param of `editor.undoTo`. Each edit of the file gives a version that file has not had,
and two texts of the file with the same version are the same text. `editor.undoTo` puts back the
text the file had at that version, and the file's version is that version again; a version the
file has not had is `invalidParams`.

`editor.undoTo` always reaches a version that `editor.text`, `editor.replace`, `editor.setText` or
`editor.undoTo` has answered, while the file stays open and no edit has followed an undo past that version.
An IDE may answer `refused`, and leave the text as it is, for any other version the file has had: one that
only an event named, one that an edit after an undo has dropped, or one from before the file was last
closed. `message` says which.

`editor.get`'s `version` is the view's (section 4), and
`wait.change` on `editor.text` counts a change of any file's text.

**Closing a tab.** `editor.closeTab` does what a press of the tab's close box does. For a file with unsaved
changes the IDE shows its save prompt as a dialog, which the client answers through the dialog domain
(section 5.5); the request answers once the tab has closed, and is `refused` when the prompt is cancelled.

**A designer's file.** `editor.open` of a form's or a report's designer file (`project.files` gives
it the type `designer`) opens it in its designer, in a tab of its own, as a double-click on it in
the Project Explorer does; no other call is needed to open a designer. `line` and `column` have no
effect. It answers once `designer.get` gives that file with its controls, and the designer takes
input: nothing the IDE shows while it loads or synchronises the form covers it. While a designer is
the active tab, `editor.get` has its `file`, `kind: "designer"`, `line`, `column` and `lineCount`
0, no selection, `selections: []` and empty texts. `editor.setCursor`, `editor.setText`, `editor.undoTo` and
`editor.revealLine`, which act on the active code editor, are then `refused`.

### 5.9 `problems`, `compile`, `compiler`

```
Problem = { severity: 1 | 2 | 3 | 4, code: string, message, file, line, column }
Counts = { errors, warnings, infos, hints }
```

| request | result |
|---|---|
| `problems.get {}` | `{ counts: Counts, rows: Problem[], seq: int, filters: {hints, infos}, version }`: counts and rows from one state |
| `problems.setFilters {hints?, infos?}` **A** | `{}` |
| `compiler.get {}` | `{ state: "starting" | "idle" | "compiling" | "down" | "safeMode", pid, arch, services: {text, state: "operational" | "limited" | "unavailable", tooltip}, licence: {set: boolean, edition: string | null}, lastCompile: {seq, counts, ms} | null, addins: {name, file, root: string | null, loaded: boolean, error?: string}[], addinsRoots: string[], addinsRoot: string, version }` |
| `compiler.restart {}` **A** | `{ pid }` once the new compiler has compiled the project |
| `compiler.setTarget {target: "win32" | "win64" | "nocompile"}` **A** | `{ pid }` once compiled; `nocompile` with no project open puts the IDE in Safe Mode on purpose, and a target with none takes it out |
| `compiler.tapDetail {on: boolean}` *capability `compiler.tap`* | `{}`: whether the tap's events carry the request's `params` and the answer's `body` (as JSON from a JSON channel, as base64 from a binary one) |

Rows of files with the same base name are ordered by their full names; every other row keeps
the IDE's order. The invariant: `rows.length` equals the sum of `counts`, filters aside.

`addins` lists the add-ins the main compiler has loaded or tried to load, as it reports them.
`root` is the folder the add-in came from: the entry of `addinsRoots` as it stands there, or `null`
when the IDE cannot tell. `file` is the add-in's file as a full path, or `""` when the IDE cannot
tell which file it is. A `file` that is given lies in its `root`'s subfolder named by `arch`, and
`root` is then given too. Both name the client's own folder, never a copy or a link that the IDE
loads the add-in through. Two add-ins of one name from two folders are two entries, each with its
own `root`. `root` is protocol 1.4's: an IDE of 1.3 has no such member.
`addinsRoots` lists the folders the IDE loads add-ins from: the full path of each `--addins`
folder (section 1), in the order given, without a trailing separator, and `[]` when none was
given. The compiler loads those of each folder's subfolder named by its `arch`. `addinsRoot` is
the first entry of `addinsRoots` followed by `\` and `arch`, or `""` when `addinsRoots` is empty; it
is kept for clients of protocol 1.1, and `addinsRoots` replaces it.

| event | params |
|---|---|
| `compile.started` | `{seq, pid}` |
| `compile.ended` | `{seq, pid, counts, rows: Problem[], ms, files: string[]}` once the compiler has answered for every file of the project |
| `compiler.request` | `{channel: "root" | "fs" | "language" | "debugger", id, method, ms, params?}` *capability `compiler.tap`*; `params` is sent while `compiler.tapDetail {on: true}` holds |
| `compiler.response` | `{channel, id, ok, ms, body?}` *capability `compiler.tap`*; `body` likewise |
| `compiler.licence` | `{set, edition}` |
| `compiler.services` | `{state, text}` |

A `compiler.response` has the `id` of its `compiler.request`, of the same type, whatever form the
compiler's own answer gives it in, and so has `test.responseHeld`. An answer to a request that the
IDE did not see has `ms` -1.

The sequence number grows by one per compile of one compiler process; a compile the IDE joins
to an earlier one (the compiler's first two) is one sequence number. A compile from before a
restart never completes after it.

**A compiler the client provides** (capability `compiler.client`; under
`configure {compiler: {source: "client"}}` only). It lets a client put a compiler of its own in
place of the IDE's: a stand-in that answers as the tests need, or a real compiler started and
watched by the client.

| request | result |
|---|---|
| `compiler.provide {id, endpoint: CompilerEndpoint}` | `{}`: the IDE connects to that compiler for the request `id` of `compiler.wanted` |
| `compiler.refuse {id, message?}` | `{}`: the IDE treats it as a compiler that failed to start |
| `compiler.launch {id}` | `{}`: the IDE starts that compiler itself, as under `source: "launch"` |

| event | params |
|---|---|
| `compiler.wanted` | `{id, arch, why: "start" | "request" | "crash" | "target", main: boolean}`: the IDE would start a compiler now, and waits for `compiler.provide`, `compiler.refuse` or `compiler.launch` with that `id` |
| `compiler.released` | `{id}`: the IDE has closed every connection to that compiler and does not use it again |

- The IDE raises `compiler.wanted` for every compiler it would start: the main one at start-up,
  at a restart, after a crash and at a change of target, and any compiler it starts beside the
  main one (`main: false`). `configure`'s `first` answers the first `compiler.wanted` of the main
  compiler, which is then not raised.
- `compiler.launch` lets a client provide only some compilers: a stand-in for the main one with
  the real compiler beside it, or the other way round. A compiler the IDE starts this way is the
  IDE's own: it has a `pid`, `test.killCompiler` reaches it, its process ending is a crash, and
  the IDE ends its process when it stops using it. Its restarts raise `compiler.wanted` again, so
  the client chooses each time.
- The IDE connects to a provided compiler as it connects to one it started: it opens the root
  channel at `endpoint`, and every other channel where that compiler says. It sends it what it
  would send its own compiler, the licence included under `licence: "registry"`.
- The IDE never starts, ends or waits for a provided compiler's process. Where it would end a
  compiler (a restart, a change of target, its own exit), it closes its connections to a provided
  one, ends the process of one it launched, and raises `compiler.released` for either. When every
  connection to a provided compiler closes from the compiler's side, the IDE treats it as a
  crash: `compiler.crashed`, then `compiler.wanted` with `why: "crash"`, and
  Safe Mode after as many restarts as for a compiler of its own.
- Until a `compiler.wanted` is answered, `compiler.get` says `starting` and the `compiler` idle
  condition does not hold. The IDE sets no time limit; the client's own `timeout` applies.
- `pid` is `null` in the events and results that carry it for a provided compiler.
  `test.killCompiler` is `refused`: the client ends its own compiler. The compiler's process,
  and so `registry.addins` and the environment add-ins see, is the client's.

### 5.10 `build`, `run`

| request | result |
|---|---|
| `build.start {kind?: "build" | "clean"}` **A** | `{ started: true }`; `licencePending` while the licence is not validated, `uiLocked` while a modal or progress box holds the UI, `compilerDown` |
| `build.get {}` | `{ last: {kind, ok, output: string | null, refusal: string | null, phases: {name, ms}[], log: string[]} | null }` |

| event | params |
|---|---|
| `build.started` | `{kind}` |
| `build.ended` | `{kind, ok, output, refusal, log}` |
| `run.started` | `{what: "runAfterBuild" | "debug" | "preview", pid?: int}` |
| `run.ended` | `{what, exitCode?: int}` |

`build.start` is answered once the build has started, not once it has ended: `build.ended` tells
the end. A build that ends before it is said to start is answered first, then `build.ended`
follows. The IDE raises `build.started` and `build.ended` for every build, those started with its
own Build button included.

**A build with a `[RunAfterBuild]` procedure.** The IDE runs the procedure once the output is
written, and the build can still be refused then, before the procedure's first statement. So
`build.ended` comes once the build can no longer be refused: at the refusal, or at the first of
the procedure's first output (a clear of the console included), a pause, and the run's end.
`run.started` with `what: "runAfterBuild"` follows it, never comes before it, and `run.ended`
tells the run's end. A refused build has `ok: false` and the reason in `refusal`; its `output`
still names the file if one was written, and no `run.*` event follows. `log` holds the build's own
lines, not the procedure's.

A procedure that prints nothing and does not pause holds `build.ended` until its run ends. The
IDE sets no limit of its own, so a client that builds such a project sets one.

`run.started` and `run.ended` are not raised for `console.execute`, whose answer tells how its run
went.

### 5.11 `console`

```
ConsoleLine = { id: int, kind: "print" | "ide" | "error" | "link" | "input" | "other", time: string, text: string }
```

| request | result |
|---|---|
| `console.lines {since?: int, count?: int}` | `{ lines: ConsoleLine[], first: int, last: int, cleared: int, version }`: `since` is a line id (exclusive); `cleared` counts clears so far |
| `console.clear {}` **A** | `{}` |
| `console.execute {text}` **A** | `{ lines: ConsoleLine[], paused: boolean, reason: string | null }` once the run has ended or has paused |
| `console.setTimestamps {on}` **A** | `{}` |
| `console.input {}` | `{ text, completion: {rows: string[], selected} | null }` |
| `console.wait {since: int, pattern?: string, regex?: boolean, quietMs?: int, timeout?}` | `{ line: ConsoleLine | null, quiet: boolean }`: the first line after `since` matching `pattern`, or `quiet: true` once no line came for `quietMs` |

`console.execute` answers when the run it started ends, or when it first pauses, whichever comes
first. At an end, `paused` is false and `reason` null. At a pause (a breakpoint, a break, or a
runtime error), `paused` is true and `reason` is the one `debugger.stopped` gives (section
5.12); the run stays paused, and the client continues or stops it with the debugger's commands
or `debugger.errorPanel.press`. A run that pauses gives no "time taken" line before the answer.
After a pause, the run's later lines come as `console.line`, and its end as `debugger.changed`
with `running` false. `lines` holds the lines added since the request, as `console.lines` holds
them. `paused` and `reason` are protocol 1.3's: an IDE of 1.2 answers only at the end.

`text` is exactly what was printed, white space kept. A line continued (`Debug.Print x;` then
more) keeps its id and raises `console.appended`, whose `text` is the text appended, not the
line's whole text.

Line ids start at 1 and grow by one per line. A clear does not reset them, and no id is used
twice. `console.lines` answers the lines held whose id is above `since` (every line held when
`since` is not given), and with `count`, the first `count` of them. `first` and `last` are the
ids of the first and the last line held. When no line is held, `last` is the latest id given (0
before any) and `first` is `last + 1`, so that `last` is always a mark for a later `since`.

`console.wait` looks at the lines held above `since` when it starts, and at each line added or
appended to after that. Without `pattern` any such line fits. A `pattern` is a literal unless
`regex` is true, and matches a line whose text holds it, case included. A line is checked
again when text is appended to it, against its whole text. `quiet` counts from the latest line
added or appended to, and from the request at the earliest. An IDE that cannot check a regular
expression (one that does not list `substitutions`) refuses `regex: true` with `unsupported` and
`capability: "substitutions"`.

| event | params |
|---|---|
| `console.line` | `{line: ConsoleLine}` |
| `console.appended` | `{id, text}` |
| `console.cleared` | `{lines: ConsoleLine[], by: "program" | "command" | "projectClose"}` with the lines erased |

### 5.12 `debugger`

```
TreeRow = { path: string[], name, value: string, type: string, expanded: boolean, hasChildren: boolean, editable: boolean, children?: TreeRow[] }
MemoryRow = { address: string, bytes: string, text: string, cells: ("read" | "loading" | "unreadable")[] }
Memory = { expression: string, valid: boolean, rows: MemoryRow[], address: string }
```

| request | result |
|---|---|
| `debugger.get {}` | `{ running, paused, place: Place | null, reason: string | null, errorPanel: {header, text, frame: int, buttons: string[], bounds} | null, callStack: {frame: int, text, place}[], stackReady: boolean, version }` |
| `debugger.variables {expand?: string[][]}` | `{ rows: TreeRow[] }` with the given paths expanded |
| `debugger.watches {}` | `{ rows: TreeRow[] }` |
| `debugger.addWatch {expression}` **A**, `debugger.clearWatches {}` **A** | `{}` |
| `debugger.expand {panel: "variables" | "watches" | "callStack", path}` **A** | `{ row: TreeRow }` |
| `debugger.setValue {panel, path, value}` **A** | `{ row }` |
| `debugger.breakpoints {}` | `{ breakpoints: Place[] }` |
| `debugger.setBreakpoint {file, line}` **A**, `debugger.clearBreakpoint {file, line}` **A**, `debugger.clearBreakpoints {}` **A** | `{ breakpoints }` once the editor's margin shows it |
| `debugger.evaluate {expression, context: "repl" | "test"}` **A** | `{ ok: boolean, value?: string, message?: string, error?: {description, lineNumber?} }`; `test` runs a `[TestCase]`, as below |
| `debugger.hover {file, line, column}` **A** | `{ text: string | null }`: the debug hover's value at a place while paused |
| `debugger.errorPanel.press {button}` **A** | `{}` after the panel has stopped moving |
| `debugger.memory.show {expression}` **A** | `Memory` once the pane has taken the expression |
| `debugger.memory.get {}` | `Memory` |

Run, stop, step and break are `command.execute` of the IDE's commands (`tbDebug_StartOrContinue`,
`tbDebug_Stop`, `tbDebug_StepInto`, `tbDebug_StepOut`, `tbDebug_BreakInto`,
`tbDebug_RunOrPreview`, `tbDebug_ToggleBreakpoint`).

A row's `path` is the names of the rows from the panel's top row down to it. `children` is present
when the row is expanded and its children are loaded, and absent otherwise.

`debugger.variables` expands each path in `expand`, and each path's parents, a parent before its
child. `debugger.expand` expands one row. Both answer once every row asked for shows its children
and the `ui` condition has held for 100 ms after the last expansion. A row already expanded
needs no wait. A path that names no row is `noSuchElement` with `{path}`: the panel has no row of
that name, or its parent shows its children and none of them has the name.

`debugger.setValue` and `debugger.hover` need the debugger paused, and are `refused` without a
pause. `setValue` of a row that is not `editable` is `refused`. `setValue` answers the row as the
panel shows it once the value is taken, or `row: null` when the row has gone. `debugger.evaluate`
is `compilerDown` while the compiler is not running or is in Safe Mode.

In the `test` context, `expression` is `<Module>.<Sub>`, a Sub without parameters, and the IDE runs
it in the compiler's test mode. The answer comes when the case has ended:

- it passed: `{ok: true}`;
- it failed: `{ok: false, error: {description, lineNumber?}}`, for a failed assertion, an unhandled
  run-time error and an access violation alike. `lineNumber` is left out when the compiler gives no
  line;
- it did not run: `{ok: false, message}`, with no `error`. No such Sub exists, for example, or the
  compiler was busy, and then the client can send it again.

A failure ends its own case only, and the next one runs. A case never pauses the debugger or shows
the error panel, and it raises no `run.*` event. What it prints goes to the console.

The compiler cannot be asked to stop a case. One still running at the request's `timeout` is
answered `timeout` and stays the running action, so that every later action is `busy` until the case
ends. Only `compiler.restart` is taken meanwhile: it becomes the running action, and the case ends
with its compiler. This holds for the `repl` context too. A restart that fails leaves the case
running and the actions `busy`.

`debugger.addWatch` answers once the Watches panel shows a new row for the expression, and
`debugger.clearWatches` once it shows none. Each then waits for the `ui` condition to hold for
100 ms.

Breakpoints are by line: a breakpoint's place has `column` 1. `setBreakpoint` on a line that holds
one already, and `clearBreakpoint` on a line that holds none, answer at once. `setBreakpoint` is
`refused` for a file or a line that does not exist, a blank line and a comment. An IDE may take one on
another line where the program never stops, such as a `Dim` without a value.

`errorPanel.header` is the panel's heading, with the error's number (`Run-time error 9 (00000009)`),
and `text` the error's description alone (`Subscript out of range`), without any caption the panel
draws beside it. `errorPanel` can be null while the program is still paused with `reason` `error`: the
panel can be closed, and it is not shown while another file or frame is.

`debugger.errorPanel.press` with no error panel shown is `refused`. A button the panel does not
have is `noSuchElement` with `{button}`. The panel moves after it is drawn, so the IDE presses only
once the panel's bounds have not changed for 100 ms and the `ui` condition has held as long. It
answers once the press has been taken.

**The memory pane.** `expression` is what its box holds, `""` before anything is entered. `valid` is
false while the pane marks the expression as one it cannot show, and true otherwise. A row's
`address` and `text` are as the pane's columns show them, and its `bytes` are its cells as the pane
shows them, with one space between. `cells` has the state of each cell, in the same order: `read`,
`loading` while its byte has been asked for and has not come, or `unreadable` when it cannot be
read. `address` is the address the expression names, in upper-case hexadecimal digits with no prefix
and no leading zeros. It is the whole address, also where the rows show less of it, and `""` while
the pane has shown none.

`debugger.memory.show` enters the expression as a user does. It answers once the rows show it, or the
pane has marked it, or the pane has left both as they were; a cell can still be `loading` then. An
expression the pane cannot show is no error: it answers `valid: false`, with the `rows` and the
`address` of before. `expression`, `valid`, `cells`, and the `address` of `debugger.memory.show`'s
answer are protocol 1.6's.

`debugger.get`'s `version` grows when anything it gives changes. `debugger.changed` is raised when
`running`, `paused` or `place` changes. `debugger.stopped` is raised each time the debugger comes
to a pause, with the place and the reason the IDE gives (`breakpoint`, `step`, `break`, `error`,
`stop`). `debugger.errorPanel` is raised when the panel is shown and when it goes.

| event | params |
|---|---|
| `debugger.changed` | `{running, paused, place}` |
| `debugger.stopped` | `{place, reason}` |
| `debugger.errorPanel` | `{shown: boolean}` |

### 5.13 `designer`

| request | result |
|---|---|
| `designer.get {}` | `{ kind: "form" | "report" | "custom" | null, file, controls: {name, type, bounds, properties: object, selected, locked: boolean}[], zoom: number, grid: boolean, id: string, version }` |
| `designer.select {names: string[]}` **A** | `{}` |
| `designer.setProperty {control, name, value}` **A** | `{}` |
| `designer.properties {}` | `{ rows: TreeRow[], alphabetic: boolean }`: the Properties panel |
| `designer.toolbox {}` | `{ tiles: {name, bounds, group}[] }` |

Moving and sizing a control, the context menus and the toolbox are operated by `input.*` and
`element.click`; a custom designer (an add-in's) exposes its content in the element tree.

The open designer is the one the active tab shows. `editor.open` of its file opens it (section
5.8), and `editor.selectTab` goes back to it. With a code tab active, or no tab, no designer is
open, whatever the other tabs hold.

`designer.get` with no designer open has `kind: null`, `file: null`, no controls, `zoom` 1,
`grid: false` and `id: ""`. `zoom` is a factor: 1 for 100 %. A control's `properties` are the
Properties panel's values by name, as JSON values; its `bounds` are `null` when it is not drawn.
`version` grows when anything `designer.get` gives changes.

**A control of a control array** has its index after its name, in brackets: `Command2(0)`. Its `name` is
so in `controls`, in `designer.select`'s `names` and as `designer.setProperty`'s `control`, so that each
control has a name of its own. Its `properties` have the plain `Name` and the `Index`. This is protocol
1.13's: an IDE of 1.12 names such a control as it chooses.

**`locked`** is true of a control that the designer holds in place (Format > Lock Controls), from the moment
the designer locks it, whether or not the form's file says so yet. It is protocol 1.13's: an IDE of 1.12
has no such member.

`designer.select` and `designer.setProperty` need a designer open, and are `refused` without one.
`designer.select`'s `names` are the controls to select, and no other; an empty list clears the
selection. A name no control has is `noSuchElement` with `{name}`. It answers once exactly the
controls named are selected and the `ui` condition has held for 100 ms.

`designer.setProperty`'s `control` that no control has is `noSuchElement` with `{control}`, and a
`name` the control has no property of is `noSuchElement` with `{name}`. A `value` not of the JSON
type of the property's value (a `null` value takes any) is `invalidParams` with `{member:
"value"}`. A value the IDE does not take is `refused`, with the IDE's reason. It answers once the
control's property has the value given (for `Name`, once a control has the new name, with an index or
without one, and for `Index`, once the control has the name that goes with it) and the `ui` condition has
held for 100 ms.

### 5.14 `options`, `keymap`, `theme`

| request | result |
|---|---|
| `options.get {}` | `{ options: {name, value, default, differs: boolean, schema?: object}[], version }` |
| `options.set {values: object}` **A** | `{}` applied as the Options dialog applies |
| `options.reset {}` **A** | `{}` |
| `keymap.get {}` | `{ groups: {name, active, custom: boolean, bindings: {command, keys}[]}[] }` |
| `keymap.setActive {groups: string[]}` **A**, `keymap.bind {group, command, keys}` **A** | `{}` |
| `theme.get {}` | `{ name, group: "dark" | "light", colours: object }` |
| `theme.set {name}` **A** | `{}` once applied and drawn |
| `theme.list {}` | `{ themes: {name, group, custom: boolean}[] }` |

| event | params |
|---|---|
| `options.changed` | `{names: string[]}` |
| `theme.changed` | `{name, group}` |

An option's `value` and `default` are JSON values, and `differs` is whether the two differ.
`options.get`'s `version` grows when an option's value changes, and `options.changed` then names
each option whose value changed.

`options.set`'s `values` is an object of option names and values, with at least one member. A name
that no option has is `noSuchElement` with `{name}`. A value is `invalidParams` with `{member:
"values.<name>"}` when it is not of the JSON type of the option's default (a `null` default takes
any value), or not one of the `enum` of the option's `schema` when the schema has one.
`options.set` answers once each option given has the value given, `options.reset` once every
option has its default; each then waits for the `ui` condition to hold for 100 ms.

`keymap.setActive` makes the groups given the active ones, and no other; a group that does not
exist is `noSuchElement` with `{group}`. `keymap.bind` binds the command to the keys in a custom
group, in place of any keys the command had there; `keys: ""` removes the command's binding from
the group. A group that does not exist is `noSuchElement` with `{group}`, a group that is not
`custom` is `refused`, and a command the IDE has not is `unknownCommand` with `{id}`. Keys are
written as `command.list` writes them, such as `Ctrl+Shift+B`, and compare without regard to case.
Each answers once `keymap.get` shows the change and the `ui` condition has held for 100 ms.

`theme.get`'s `group` is the group `theme.list` gives the theme, and `colours` the theme's colours
by name, as CSS colours. `theme.set` of a name `theme.list` does not give is `noSuchElement` with
`{name}`; it answers once `theme.get` names the theme and the `ui` condition has held for 100 ms.
`theme.changed` is raised when the theme's name or group changes.

### 5.15 `wait`

| request | result |
|---|---|
| `wait.idle {for?: Condition[], quietMs?: int, except?: Selector[], timeout?}` | `{ idle: boolean, frame: int, pending: Condition[] }` |
| `wait.change {view: string, from: Version, quietMs?: int, except?: Selector[], timeout?}` | `{ version, changed: boolean }`: returns when the view's version differs from `from`, or (with `quietMs`) once it has not changed for that long; with `except`, a change that alters only what the excepted elements show is not counted, and `changed` says whether a counted change came or the version already differed from `from` when the wait began |
| `wait.event {event: string, timeout?}` | `{ event, params } | { timedOut: true }` |
| `wait.frames {count: int, timeout?}` | `{ frame }` after `count` frames presented |

```
Condition = "ui" | "compiler" | "debugger" | "io" | "editor" | "licence" | "unlocked" | "all"
```

Section 6 defines each condition. `except` names the elements whose own changes a wait ignores,
such as the editor's caret or a clock in the status bar: each selector stands for every element
it matches, as `element.find {all: true}`, matched again whenever the wait looks, and one that
matches nothing excepts nothing.

| event | params |
|---|---|
| `ui.frame` | `{n}`: a frame was presented, the n-th |

### 5.16 `capture`, `web`

```
Target = { handle?: Handle, rect?: Rect, window?: boolean }   // exactly one
```

| request | result |
|---|---|
| `capture.raster {target, scale?: 1 | 2 | number, background?: "theme" | "transparent" | string, keep?: Handle[], exclude?: Handle[], requireIdle?: boolean, theme?: "dark" | "light"}` **A** | `{ png: base64, bounds: Rect, scale, substituted: {pattern, count}[] }` |
| `capture.vector {target, keep?, exclude?, theme?}` **A** *capability `capture.vector`* | `{ svg: string, bounds, fonts: {family, weight, style, file, glyphs: int[]}[], images: int, unsupported: string[], substituted }` |
| `capture.text {target}` | `{ runs: {text, bounds, font: {family, size, weight, style}, colour: string | null, clipped: boolean, node: Handle}[] }` |
| `capture.window {frame?: boolean, hwnd?: int}` **A** | `{ png, bounds, frameBounds }`: a top-level window of the IDE's process, the main one by default |
| `web.frames {}` | `{ frames: {id, host: Handle, url, bounds, kind: "webpagePane" | "toolWindow" | "addinElement"}[] }` |
| `web.devtools {frame, method, params?}` | `{ result }` of the browser's DevTools method |
| `web.subscribe {frame, events: string[]}` | `{}`: the browser's events as `web.event {frame, method, params}` |
| `web.navigate {frame, url}` **A** | `{}` for the Webpage pane |

- **Raster.** The layout is at scale 1 and the pixels at `scale`; the drawing is software
  rasterisation with grey-level antialiasing, so two captures of a still state are identical.
  `background: "transparent"` (capability `capture.alpha`) draws only `keep` (and their subtrees) on alpha 0; `exclude` hides
  subtrees; a colour string draws on that colour. A colour is `#rgb`, `#rrggbb` or `#rrggbbaa`,
  in hexadecimal digits of either case; anything else is `invalidParams`. A colour whose alpha is
  below `ff` needs `capture.alpha`, as `"transparent"` does: without it, the capture is
  `unsupported`. `keep` is given only with `background: "transparent"`; with any other
  background it is `invalidParams`. A picture is at most 16384 pixels a side: a target and a
  `scale` that would make a larger one are `invalidParams`. `theme` switches for the capture and back. A
  `webContent` node in the target is composited from the browser's pixels. A child window of the
  IDE's own in the target (a WebView2) is composited in under capability `capture.childWindows`;
  without it, the area is drawn as the framework sees it. `requireIdle` fails
  with `notIdle` rather than capture a moving page. Bounds are snapped outward to whole pixels.
- **Text.** A run's `colour` is the colour its text is drawn in, as `#rrggbb`, or as `#rrggbbaa` when
  the text is partly transparent, in lower-case digits. It is `null` for text that is not drawn in one colour.
  `colour` is protocol 1.10's.
- **Vector.** Section 8.2 says what the SVG must hold. `fonts` lists each font file drawn with
  and the glyph ids used, for subsetting. A `webContent` node is a blank rectangle in the SVG
  with `data-web-frame="<id>"`; the client draws the frame from a snapshot taken through
  `web.devtools` and places it.
- **`web.devtools`** passes a method through to the embedded browser's DevTools protocol for
  that frame, **for reading, input and capture only**: but for the input methods, which act as a user does,
  nothing on the list changes the page.
  The methods allowed, one by one:
  - reading the document: `DOM.enable`, `DOM.disable`, `DOM.getDocument`,
    `DOM.getFlattenedDocument`, `DOM.describeNode`, `DOM.querySelector`, `DOM.querySelectorAll`,
    `DOM.getAttributes`, `DOM.getOuterHTML`, `DOM.getBoxModel`, `DOM.getContentQuads`,
    `DOM.getNodeForLocation`, `DOM.getFrameOwner`, `DOM.pushNodesByBackendIdsToFrontend`,
    `DOMSnapshot.enable`, `DOMSnapshot.disable`, `DOMSnapshot.captureSnapshot`;
  - reading styles and fonts: `CSS.enable`, `CSS.disable`, `CSS.getPlatformFontsForNode`,
    `CSS.getComputedStyleForNode`, `CSS.getMatchedStylesForNode`, `CSS.getInlineStylesForNode`;
  - the accessibility tree: `Accessibility.enable`, `Accessibility.disable`,
    `Accessibility.getFullAXTree`, `Accessibility.getPartialAXTree`, `Accessibility.queryAXTree`;
  - capture and resources: `Page.enable`, `Page.disable`, `Page.captureScreenshot`,
    `Page.getLayoutMetrics`, `Page.getFrameTree`, `Page.getResourceTree`,
    `Page.getResourceContent`;
  - input: `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `Input.insertText`,
    `Input.dispatchDragEvent`, `Input.setInterceptDrags`;
  - media for a capture: `Emulation.setEmulatedMedia`.

  Everything else is `webRefused`: `Runtime`, `Debugger`, `Fetch`, `Network`, `Emulation`
  otherwise, `Page.navigate`, `Page.reload`, `Page.addScriptToEvaluateOnNewDocument`,
  `DOM.setAttributeValue`, `DOM.setOuterHTML`, `DOM.removeNode`, `DOM.setNodeValue`,
  `DOM.setFileInputFiles`, `DOM.resolveNode`, `DOM.requestNode` among them. The events of the
  domains above (`DOM.*`, `Page.loadEventFired`, `Page.frameNavigated`) may be subscribed to.
  `Input.*` coordinates are the frame's own; `element.click` on an element inside a frame does
  the translation. An IDE whose embedded web content is not a Chromium browser with a DevTools
  protocol does not list the `web` capability; its `webContent` nodes are then captured as
  pixels and operated by `input.*` at their bounds, and nothing inside them is readable.
- **The `web` requests** in detail. `frame` is a frame's id as `web.frames` gives it, compared
  exactly; an id no frame has is `noSuchElement {frame}`. `web.devtools`' `method` is compared
  exactly with the list above, case included; `params` is an object, `{}` when left out, and
  the answer's `result` is the browser's result, `{}` when it gives none. An error the browser
  answers is `refused`, with the browser's message. `web.subscribe`'s `events` are event names
  (`DOM.documentUpdated`) or `"<Domain>.*"`, each of a domain of the list above (`DOM`,
  `DOMSnapshot`, `CSS`, `Accessibility`, `Page`, `Input`, `Emulation`); any other is
  `webRefused` with the event in `method`. The list replaces the frame's earlier one; an empty
  list ends the frame's events; the end of the connection ends every frame's. `web.event` is an
  event as any other (section 2, "Subscriptions"): it is sent for an event in the frame's list
  only to a client subscribed to `web.event` or `web.*`. `web.navigate` of a frame whose kind is
  not `webpagePane` is `invalidParams {member: "frame"}`; it is answered once the page has
  loaded and the `ui` condition has then held for 100 ms; a page that does not load is
  `refused`.

### 5.17 `test` (optional, each a capability)

| request | result |
|---|---|
| `test.showNotification {text, buttons?: string[]}` **A** | `{ handle }` |
| `test.setRecentlyClosedTabs {files: string[]}` **A** | `{}` |
| `test.killCompiler {}` **A** | `{ pid }`: ends the compiler process as a crash would |
| `test.holdStage {stage: "splash" | "connectFileSystem" | "loadProject" | "startCompiler" | "licence"}` **A** | `{}`: the IDE pauses at that stage next time (the splash stays up; the file system is not connected, which shows the LIMITED badge; ...), until `test.releaseStage` |
| `test.releaseStage {}` **A** | `{}` |
| `test.holdResponse {channel, method, count?: int}` **A** | `{}`: the next `count` (default 1) answers of that method from the compiler are held before the IDE sees them, each raising `test.responseHeld {channel, id, method}` |
| `test.releaseResponses {}` **A** | `{ released: int }`: the held answers are delivered in order |
| `test.compilerEndpoints {}` **A** | `{ channels: {name, url, key?}[] }` |
| `test.requestPackageList {}` **A** | `{ url }`: the IDE asks its package server for the list of packages, as its package manager does |
| `test.openLink {url}` **A** | `{}`: the IDE opens the link as it opens a link of its own |

| event | params |
|---|---|
| `test.responseHeld` | `{channel, id, method}`: an answer `test.holdResponse` holds |

Served only in automation mode, listed in `capabilities` as `test.<name>`.

`test.showNotification` takes `text` and, when given, `buttons`; with no `buttons` the
notification has none. It answers once `notification.list` gives the notification and the `ui`
condition has held for 100 ms. `test.setRecentlyClosedTabs` sets the list `editor.tabs` gives
as `recentlyClosed`, newest first; an empty `files` clears it. It answers once the `ui`
condition has held for 100 ms.

`test.killCompiler` answers at once with the pid it ended, and the crash follows as section 5.9
has it (`compiler.crashed`). With no compiler process of the IDE's own (none running, or one the
client provides) it is `refused`.

`test.holdStage` holds one stage at a time: a later call replaces an earlier one not yet reached.
A hold is used once the IDE reaches the stage. A stage the IDE cannot hold now (one it passes
only at start-up, which has passed) is `refused` with the IDE's reason; a `stage` not in the
list is `invalidParams`. `test.releaseStage` lets the stage the IDE waits at go on, forgets a
hold not yet reached, and answers `{}` when nothing is held.

`test.holdResponse` takes `channel` as section 5.9 names the compiler's channels and `method`
a non-empty string: the opcode's name on `root` and `fs`, the request's method on `language`,
the command on `debugger`. `count` is an integer from 1. A channel on which the IDE cannot hold
answers is `refused`. Holds add up; `test.releaseResponses` delivers every held answer and
forgets the holds not used.

`test.compilerEndpoints` lists the main compiler's channels, root first, and none while no
compiler is connected; `key` is left out for a channel that has none.

`test.requestPackageList` makes its request through the IDE's `network` setting (section 3.2):
under `"record"` the request fails and `network.requested {url, method}` is raised before the
answer; under `"off"` it fails; under `"on"` it is sent. It answers, with the URL asked for, once
the request has been made, whatever its reply. `test.openLink` takes an `http:` or `https:` URL
(any other `url` is `invalidParams`) and opens it through the IDE's `shell` setting: under
`"intercept"` nothing runs and `shell.requested {url}` is raised before the answer; under `"run"`
the system opens it. Either is `refused` with the IDE's reason when the IDE cannot do it. They
exist so that a client can check `network` and `shell` (section 11) with a request and a link the
IDE makes as its own, whatever else the IDE requests or opens.

## 6. Idle conditions

`wait.idle` holds until every condition in `for` (default `["ui"]`) has held for `quietMs`
(default 100 ms) without a break, or until `timeout`.

| condition | holds when |
|---|---|
| `ui` | the input queue is empty; no layout is dirty; no paint is pending; no animation or transition is running; no deferred UI work is queued; the frame counter has not advanced in `quietMs`; no tooltip is appearing or fading. With `except`, a frame whose changed area lies wholly within the bounds of excepted elements, and the layout, paint, animation and deferred work that produce only such a frame, do not break the condition |
| `compiler` | the compiler is running (not `down`, not `safeMode`: either ends the wait at once with `idle: false` and `pending: ["compiler"]`, and `compiler.get` says which); no compile is in flight; the last `compile.ended` is at least 300 ms old; no restart is in progress |
| `debugger` | not between a run, continue, step or break request and its stop or end; the call stack and variables are populated when paused |
| `io` | no project load, save, import or export in progress; the file tree is complete |
| `editor` | no reveal or decoration work from an open is pending; every edit has been acknowledged. A breakpoint set or cleared is an edit here, though the text stays as it was: the condition does not hold from the key, command or request that made the change until the compiler has acknowledged it, the time before the change is sent included |
| `licence` | the licence has been validated |
| `unlocked` | no modal dialog, native call or progress box holds the UI |
| `all` | every one of the above |

A `Version` on a view changes only when the view's data changes, never on a redraw.

## 7. Threads and modal states

The rule an implementation is most likely to get wrong, so it is stated on its own:

1. **The channel is served off the UI thread.** A thread reads lines and a thread writes them;
   neither runs UI code. A request that needs the UI is posted to the UI thread's queue and
   taken there. `ide.get` is answered from the channel's thread, from a copy of the ide view
   that the UI thread publishes. An implementation may answer any other request that needs no
   UI code from the channel's thread too. A wait is never answered with a result while the UI
   thread does not respond: a model that the UI thread keeps current is not current then.
2. **The UI thread takes the queue inside every loop it runs**, its main message loop and any
   nested loop a modal dialog, a menu or a drag runs. So `dialog.answer`, `menu.items`,
   `input.*` and `capture.*` work while a modal dialog is up, and a native call the IDE makes
   (a message box, a picker) is answered from the queue (section 5.5). In-window modal layers
   with no nested loop are the simpler design and the one recommended.
3. **A blocked UI thread blocks no answer.** When the UI thread does not take the queue within a
   request's `timeout`, the request is answered `timeout` with `data.state`, a wait that answers
   its own result at its timeout (section 2) included, and `ide.get` reports
   `responsive: false`. Nothing on the channel waits without a limit.
4. **No window is shown that the client cannot answer**: every message box, picker and prompt,
   the IDE's own or the operating system's, goes through the dialog model.
5. **The UI thread takes at most a bounded slice of channel work per turn** (50 ms, as tblaunch
   does), so that timers, paints and input get their turn and `wait.idle`'s `ui` condition can
   hold while the channel is busy.

## 8. Capture formats

### 8.1 Raster

PNG, 8-bit RGBA, the size `bounds` times `scale`. Alpha is 255 everywhere for an opaque
background. Text is drawn with grey-level antialiasing, never subpixel. The same state at the
same size gives the same bytes.

### 8.2 Vector (SVG)

The SVG of a target is written from the framework's recorded drawing by `tbSkiaSVGInterop`
(section 8.3). It must satisfy:

- `width`, `height` and `viewBox` equal to the raster's `bounds` at scale 1, so that the two
  can be laid over each other.
- Every text run is a `<text>` (or `<tspan>`) with `font-family`, `font-weight`, `font-style`
  and `font-size`, the glyphs' `x` positions one by one, and the text as characters; never
  text as paths. Where a glyph has no character (a ligature, an icon font), `data-glyphs`
  carries the glyph ids.
- Fills, strokes, gradients, clips, transforms, opacity and blend modes as SVG's own. An
  effect SVG has no construct for (a blur, a colour matrix on a group) is drawn as an `<image>`
  of its box and named in `unsupported`.
- Images as `<image>` with a `data:` URI of their own pixels, PNG.
- No `<script>`, no external reference, no `<foreignObject>`.
- The `fonts` list beside it names each font file used, with the glyph ids, for the client to
  subset.

### 8.3 What the IDE does for a vector capture

The IDE draws a widget subtree through a canvas it can swap: for the screen, the Skia surface;
for `capture.vector`, the recorder `tbSkiaSVGInterop` provides, a class carrying the drawing
calls of tbSkia's `SkCanvas`. The IDE's whole obligation is to draw the target subtree into the
recorder it is handed, with the same calls, clips and transforms as for the screen, and to
return what the bridge wrote. The recorder's record, its format (`tbdl`) and how the SVG is
written from it are the `tbSkiaSVGInterop` repository's specification, not this one's; an
implementation that records on its own writes that format. The bridge also takes an in-memory
`SkPicture` where the IDE's Skia has `SkSVGCanvas`, by playing it back onto one; that is the
bridge's option, not a requirement on the IDE.

## 9. Substitutions

`configure.substitutions` is a list applied in order to every text run as it is laid out for
drawing (`where` holds `"draw"`), and, when `where` holds `"views"`, to the text members of the
views' answers. A substitution never changes the IDE's own state: a path shown as another path
is still read back by the IDE as the real one. `find` is a literal unless `regex` is true; a
regular expression is ECMAScript's syntax, with `$1` groups in `replace`. Each capture's
`substituted` reports which rules fired and how often.

Substitutions are the route for everything a picture must show fixed that is neither a clock
reading nor a state the client sets: the tool's folder as a virtual path, the build number
(`BETA 1064` as `BETA 1234`, `0.15.1064` as `0.15.1234`), the status bar's memory counters, an
object's or a variable's address in the debugger and the memory pane, a designer's
`FormDesignerId`, and a measured duration such as the console's `(time taken: 0.0021175s)`,
which a fixed clock does not fix, since it is a difference of two readings.

`forbidden` is a list of literals or `/regex/` strings; a capture whose drawn text matches one
fails with `forbidden`, naming the pattern and the text, before any pixel is returned. The
views are not checked. A literal matches a run of drawn text that holds it, case included.

A rule without `where` applies to drawing alone. A rule replaces every occurrence, left to right:
a literal `find` with `replace` as it is written, a `regex` one with `replace`'s `$$`, `$&`,
`` $` ``, `$'` and `$1` to `$99` expanded, as ECMAScript's `replace` with the `g` flag does (a
group that took no part gives the empty string). A `views` rule applies to every string in the
answer of a view, the reads whose result carries a `version` (section 5.15, `wait.change`), and
never to a member's name. A capture's `substituted` has one entry `{pattern, count}` for each
rule that replaced anything in its drawing, in the rules' order: `pattern` is the rule's `find`
and `count` the number of replacements.

A regular expression is ECMAScript's syntax without flags, over UTF-16 code units. An IDE may
refuse a construct it does not take (lookbehind, named groups, `\p`, a repetition count above
1000): `configure` and `ide.setSubstitutions` answer such a `find`, or a `forbidden` `/regex/`,
with `invalidParams` naming it (`substitutions[0].find`, `forbidden[1]`), and `console.wait`
answers such a `pattern` with `invalidParams {member: "pattern"}`. A `forbidden` regular
expression that the IDE gives up on, as too costly to decide, has the capture `refused`.

A capture is never answered with its drawn text unchecked. An IDE that cannot check a `/regex/`
pattern (one that does not list `substitutions`) refuses every capture while such a pattern is
set, with `unsupported` and `capability: "substitutions"`, before it draws. An IDE that cannot
tell which text a capture drew refuses that capture with `refused` while any pattern is set.

## 10. Capabilities and versioning

- `hello.protocol` is `{major, minor}`. A client refuses a `major` it does not know. Within a
  major, a later `minor` only adds: methods, events, optional members, enum values the client
  must tolerate.
- `capabilities` lists every method and event name served, plus feature tokens:
  `capture.vector`, `capture.alpha`, `capture.childWindows`, `capture.window`, `clock.fixed`,
  `clock.timezone`, `substitutions`, `compiler.tap`, `compiler.client`, `web`, `registry`, `registry.addins`,
  `clipboard.private`,
  `network.record`, `shell.intercept`, `projectOpens.hold`, `exitRequests.record`,
  `editor.hiddenRanges`, and each `test.<name>` served.
- A request for a method the protocol has and the IDE does not list, or for a feature it does
  not list, is `unsupported`; a method the protocol does not have is `unknownMethod`. A client
  decides by the list, never by the build number.

## 11. Conformance

The conformance suite of the `tbIDEAutomation` repository runs against a server by pipe name
and asserts, among the rest:

- modal states (section 7): with a message box of the IDE's own open, and again with a native
  picker call pending on the UI thread, `ide.get`, `dialog.list` and `wait.idle {for:
  ["unlocked"]}` answer within their limits, `dialog.answer` closes the box and the picker's
  caller gets the answer given, and no request hangs past its `timeout`; a dialog that the command
  line's project shows as it loads is listed and answered before `ready`, which then comes;

- the controls of a dialog and of an add-in's tool window (section 4): each is an element, a row holds its parts, and states and
  tooltips are given; after a click that draws them again, the list has the new state;

- framing: an unknown method is `unknownMethod`; an unknown member is ignored; answers carry the
  `id` as written; `seq` is gapless per connection;
- lifecycle: no window exists before `configure` is answered; `ready` follows; `quit` gives
  `exiting` as the last line and the exit code asked; closing the pipe ends the IDE under
  `onDisconnect: "exit"`; the real registry and the user's profile are byte-identical before
  and after a run with no add-in loaded, or with `registry.addins` served;
- determinism: two `capture.raster` of a still state are identical; a view read twice between
  two `wait.idle` is identical; `problems.get` after `compile.ended` has counts equal to the
  rows;
- input: a click on a covered element is `covered`; `element.click` on the Build button starts a
  build; a key pair fires an add-in shortcut, and a click on an add-in's toolbar button, found by its
  id, reaches the add-in; a click on an add-in's CodeLens entry, found by its title, runs the entry's
  command; a right click opens a context menu read by
  `menu.items`;
- console: `console.execute` of a Sub that ends answers `paused: false`, and of one that raises an
  error answers `paused: true` with `reason: "error"` and the lines it printed first;
- build: with a `[RunAfterBuild]` procedure, `build.ended` comes at the procedure's first output, at
  its pause, or at its end when it prints nothing, and `run.started` follows it; a build refused as
  the procedure starts ends with `ok: false`, the `refusal` and no `run.*` event;
- debugger: `debugger.evaluate` in the `test` context answers a case that passes, one that fails, one
  that does not exist and one that outlasts its `timeout` as section 5.12 has them; a breakpoint does
  not pause a case; and `compiler.restart` ends a case that has timed out, after which the next runs;
- designer: `editor.open` of a form's designer file answers with `kind: "designer"`, and
  `designer.get` gives the form's controls at once; with a code tab active it gives none;
- explorer: in the file view every row has `linked` and `missing`, and no row is `missing` that is not
  `linked`; a project with no linked file has neither true;
- add-ins: `compiler.get`'s `addinsRoots` is `[]` without `--addins`, and names the `--addins`
  folder with it, and `addinsRoot` agrees with both; an add-in's `root` is `null` or an entry of
  `addinsRoots`, and a `file` that is given lies under it;
- isolation: with `network: "record"` a package-server request (`test.requestPackageList`) is
  `network.requested` and nothing leaves, also while `networkAllow` names another origin; with `shell: "intercept"` a link (`test.openLink`) is
  `shell.requested`; a `SaveIDESetting` the
  IDE makes appears in `registry.read` and nowhere real;
- capture: a `forbidden` word in the clip fails the capture; `capture.vector`'s text runs match
  `capture.text`'s; the SVG at scale 1 and the PNG at scale 2 agree to the judge's bar.

The same suite runs against the Skia IDE unchanged.
