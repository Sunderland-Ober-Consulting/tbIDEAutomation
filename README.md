# tbIDEAutomation
A library and a specification for automating the twinBASIC IDE.

An IDE that implements the protocol listens on a named pipe that its client names on the command
line. Over it, a program can configure the IDE before it shows a window, operate it with commands
and real input, read its state (editor, project, problems, console, debugger, dialogs, menus, tool
windows) as data, wait until it is idle, and take deterministic raster and SVG pictures of it.
Nothing runs code inside the IDE: it is a protocol, not a script host.

- [spec/SPEC.md](spec/SPEC.md) --- the protocol (draft).
- [spec/DESIGN.md](spec/DESIGN.md) --- why it is shaped as it is.
- [spec/REQUIREMENTS.md](spec/REQUIREMENTS.md) --- what its first client needs from an IDE.

**Status: draft.** The specification becomes final once an implementation on top of the current
IDE runs and the twinBASIC documentation's tools use the protocol alone.
