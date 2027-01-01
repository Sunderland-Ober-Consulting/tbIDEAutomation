// What a click target of the documentation's tb-click.mjs is over the protocol. A target there names an
// element of the page, by its id or by a CSS selector.
//
// A tool operates the IDE through its commands (SPEC.md section 5.4), so a click on a button of the
// IDE's own is its command here, COMMANDS, and one on a menu of the bar opens the menu, MENUS. That the
// buttons themselves work is the conformance suite's to show (input.test.mjs).
//
// A button of the debugger's error panel, ERROR_PANEL_BUTTON, is debugger.errorPanel.press.
//
// Any other target is a Selector (SPEC.md section 4). A CSS selector says where an element is in the page,
// which no other IDE has. What can be kept of it:
//   #<id>              in a tool window, the add-in's own id
//   anything + text    the text, in the tool window when one is named; a button for the class that is
//                      always one
// The rest (an id of a dialog's button, a class alone) says nothing without the page, and is refused by
// name: the test's own line then goes into edits.mjs.

/** The toolbar's buttons, by the page's ids: the command each runs. */
export const COMMANDS = { buildIcon: "tbBuild_Start", trashIcon: "tbBuild_Clean", restartIcon: "tbCompiler_Restart" };
/** The menus of the bar, by the page's ids: the text of each. */
export const MENUS = {
  rootMenuFile: "File",
  rootMenuEdit: "Edit",
  rootMenuView: "View",
  rootMenuProject: "Project",
  rootMenuFormat: "Format",
  rootMenuDebug: "Debug",
  rootMenuRun: "Run",
  rootMenuTools: "Tools",
  rootMenuAddins: "Add-Ins",
  rootMenuWindows: "Window",
  rootMenuHelp: "Help",
};
/** The class of the error panel's buttons, which debugger.errorPanel.press presses by their text. */
export const ERROR_PANEL_BUTTON = ".errorWidgetButton";
const BUTTON_CLASS = /\.msgBoxButton$/;

/** A target as a message names it, as tb-click.mjs names it. */
export function named(target) {
  if (typeof target === "string") return `#${target}`;
  return [
    target.css,
    target.text !== undefined ? `with the text ${JSON.stringify(target.text)}` : "",
    target.toolWindow ? `in tool window ${target.toolWindow}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * The target as `{ selector, toolWindow }`: `toolWindow` is given when the search is of that window's
 * elements, whose root the caller puts in the selector as `within`, and `addinButton`, an add-in's own id
 * for its toolbar button, when the caller has to find whose it is. `own` is the add-in's own id of an element in
 * `target.toolWindow`, for which the caller gives the selector its `id`. Throws for a target that only the
 * page can give.
 */
export function selectorOf(target) {
  if (typeof target === "string") {
    const button = /^addinButton-(.+)$/.exec(target);
    if (button) return { addinButton: button[1] };
    if (Object.hasOwn(COMMANDS, target)) return { selector: { role: "button", command: COMMANDS[target] } };
    if (Object.hasOwn(MENUS, target)) return { selector: { role: "menuItem", text: MENUS[target] } };
    throw new Error(`not ported to the protocol: the page's element ${named(target)}`);
  }
  const { css, text, toolWindow, last } = target;
  const id = toolWindow && /^#([\w-]+)$/.exec(css)?.[1];
  if (!id && text === undefined) throw new Error(`not ported to the protocol: the page's element ${named(target)}`);
  const selector = {
    ...(BUTTON_CLASS.test(css) ? { role: "button" } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(last ? { last: true } : {}),
  };
  if (id) return { selector, own: id };
  return toolWindow ? { selector, toolWindow } : { selector };
}
