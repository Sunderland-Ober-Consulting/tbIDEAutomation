# tblaunch --- the host of the WebView backend

tblaunch is the owner's launcher, written in twinBASIC, in the public repository
[tbLauncher](https://github.com/Sunderland-Ober-Consulting/tbLauncher). In its IDE mode it hosts the install's IDE
page in a WebView2 window of its own: it owns the WebView2 (the DevTools protocol in process,
`CapturePreview`), implements the page's host object (settings, dialogs, `Shell`), relays every
compiler socket, runs the page server and the compilers in its job, and serves a client-named
pipe. That is why the `WebViewBackend` lives there (owner, 2026-12-25).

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

## Working with its session

- **tblaunch's session (`launcher-re 21`) makes every change to tblaunch**, on the owner's word.
  Nothing in tblaunch is changed from here.
- **Its repository is being split first** (owner, 2026-12-25): `peload`, which does not depend on
  twinBASIC, leaves for a repository of its own, done by `launcher-re 21` with `launcher-re 20`
  (which works on `peload`), and is filtered out of the launcher repository's history. tblaunch's
  public repository is tbLauncher.
- **Briefing `launcher-re 21` on the backend waits for the owner's word**, which comes after that
  split. Until then, send it nothing about this project.
- **tblaunch consumes this library by a path it is given**, never by a relative layout, as it
  already compiles sources from the documentation repository (`scripts/impexp/`, `scripts/broker/`).
