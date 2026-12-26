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

**The channel stays until the documentation's tools are on the protocol** (owner, 2026-12-26).
The documentation repository reaches it only when a run asks for it: a lane given a
`pipeLauncher` (`scripts/lib/tb-lane.mjs`, `scripts/lib/tb-ide-control.mjs`), which
`shoot_docs --pipe-launcher`, `shot_ab --pipe-launcher` and `shot_review`'s pipe option set;
`scripts/lib/tblaunch-install.mjs` finds the installed tblaunch and its client module. Every other
run uses the DevTools port. That repository's session finds that screenshotting loses nothing
without the channel (2026-12-26). tbLauncher's own jobs still use it: `jobs/docs-shots-pipe.job.json`
and `jobs/pipe-order.job.json` run the documentation's `shoot_docs --pipe-launcher`, through
`experiments/docs-shots/setups-run.mjs --pipe`. Its session finds neither needed as a check on
tblaunch (2026-12-26). But tblaunch's own tests and probes start `ide --control`: the `webview-ide`
`control-*` units, `window-toggle`, `control-pipe`, `control-crash`, `compiler-race` and the
other probes, `control-lanes` and `fold-hold`, and the refusal cases of `landing`. So the order is:
1. tblaunch's session gives up the two jobs;
2. the documentation's tools drop `--pipe-launcher` and their pipe client;
3. tblaunch drops `--control`, once its own tests and probes drive the IDE over the protocol, or
   are retired. That changes tblaunch's channel code (`IdeControl.twin` and the option's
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
