// Keyboard help: press ? anywhere (outside a text box) to see the shortcuts, with the ones for the screen you are on first.
import { h, dialog, table } from "./kit.js";
import { SHORTCUTS } from "./reference.js";

// A key press inside a text box is typing, not a shortcut.
const isTyping = (target) =>
  !!target?.closest?.('input, textarea, select, [contenteditable="true"]');

export function installHelp() {
  document.addEventListener("keydown", (event) => {
    if (
      event.key !== "?" ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      isTyping(event.target)
    )
      return;
    event.preventDefault();
    showHelp();
  });
}

export function showHelp() {
  if (document.querySelector('.dialog[aria-label="Keyboard help"]')) return;
  const inWorkspace = location.hash.startsWith("#/project/");
  const canvasOnly = (action) =>
    /device|canvas|cable|key|Escape/i.test(action) && !/terminal|palette|Ctrl/i.test(action);
  const rows = inWorkspace
    ? [...SHORTCUTS.filter(([a]) => canvasOnly(a)), ...SHORTCUTS.filter(([a]) => !canvasOnly(a))]
    : [...SHORTCUTS].reverse();
  const box = dialog({
    title: "Keyboard and mouse",
    wide: true,
    content: h(
      "div",
      { class: "stack" },
      h(
        "p",
        { class: "muted" },
        inWorkspace
          ? "You are in a workspace, so the canvas shortcuts come first."
          : "Open a project to use the canvas shortcuts.",
      ),
      table(
        [
          { label: "Action", render: ([a]) => h("b", null, a) },
          { label: "What it does", render: ([, w]) => w },
        ],
        rows,
        { dense: true },
      ),
      h("p", { class: "hint" }, "Press ? again any time to see this list."),
    ),
    buttons: [{ label: "Close", kind: "primary" }],
  });
  box.body.closest(".dialog")?.setAttribute("aria-label", "Keyboard help");
}
