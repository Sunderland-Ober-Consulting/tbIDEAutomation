// What a click target of the documentation's tb-click.mjs is over the protocol. A target there names an
// element of the page, by its id or by a CSS selector; here it is a Selector (SPEC.md section 4).
//
// The page's ids stand in PAGE_IDS, each with the automation id this expects of the IDE. SPEC.md gives
// `toolbar.build` alone as an example; the others follow its rule for ids and are proposals
// (topics/port.md, "What the helpers ask of an IDE").
//
// A CSS selector says where an element is in the page, which no other IDE has. What can be kept of it:
//   #<id>              in a tool window, the add-in's own id
//   anything + text    the text, in the tool window when one is named; a button for the two classes that are
//                      always buttons
// The rest (an id of a dialog's button, a class alone) says nothing without the page, and is refused by
// name: the test's own line then goes into edits.mjs.

const PAGE_IDS = {
  buildIcon: "toolbar.build",
  trashIcon: "toolbar.clean",
  restartIcon: "toolbar.restart",
  rootMenuFile: "menu.file",
  rootMenuEdit: "menu.edit",
  rootMenuView: "menu.view",
  rootMenuProject: "menu.project",
  rootMenuFormat: "menu.format",
  rootMenuDebug: "menu.debug",
  rootMenuRun: "menu.run",
  rootMenuTools: "menu.tools",
  rootMenuAddins: "menu.addins",
  rootMenuWindows: "menu.window",
  rootMenuHelp: "menu.help",
};
const BUTTON_CLASS = /\.(?:msgBoxButton|errorWidgetButton)$/;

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
 * elements, whose root the caller puts in the selector as `within`. Throws for a target that only the
 * page can give.
 */
export function selectorOf(target) {
  if (typeof target === "string") {
    // An add-in's button is in no tool window, so its id is the add-in's own (SPEC.md section 4).
    const button = /^addinButton-(.+)$/.exec(target);
    if (button) return { selector: { id: button[1], role: "button" } };
    if (Object.hasOwn(PAGE_IDS, target)) return { selector: { id: PAGE_IDS[target] } };
    throw new Error(`not ported to the protocol: the page's element ${named(target)}`);
  }
  const { css, text, toolWindow, last } = target;
  const id = toolWindow && /^#([\w-]+)$/.exec(css)?.[1];
  if (!id && text === undefined) throw new Error(`not ported to the protocol: the page's element ${named(target)}`);
  const selector = {
    ...(id ? { id: `${toolWindow}/${id}` } : {}),
    ...(BUTTON_CLASS.test(css) ? { role: "button" } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(last ? { last: true } : {}),
  };
  return toolWindow && !id ? { selector, toolWindow } : { selector };
}
