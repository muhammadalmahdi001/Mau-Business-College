// Notes dock: a scratchpad per project that lives in this browser. Write findings, commands to try, or a lab report,
// preview it as formatted text, and download it. Nothing is sent to the service.
import { h, mount, session, callout, download, copyText, debounce } from "./kit.js";
import { renderMarkdown } from "./markdown.js";

const key = (projectId) => `netlab_notes:${session.me?.id || "anon"}:${projectId}`;

const STARTER = `## What I found

- 

## What I changed

- 

## Still to check

- 
`;

export function notesPanel(ctx) {
  const root = h("div", { class: "cols c2", style: { alignItems: "start" } });
  let text;
  try {
    text = localStorage.getItem(key(ctx.projectId()));
  } catch {
    text = null;
  }
  const stored = text !== null;
  if (!stored) text = STARTER;

  const editor = h(
    "textarea",
    {
      rows: 14,
      spellcheck: "true",
      "aria-label": "Notes",
      style: { minHeight: "260px", fontFamily: "var(--sans)", fontSize: "14px" },
    },
    text,
  );
  const status = h(
    "span",
    { class: "hint" },
    stored ? "Loaded from this browser." : "Not saved yet.",
  );
  const preview = h("div");

  const drawPreview = () =>
    mount(
      preview,
      editor.value.trim()
        ? renderMarkdown(editor.value)
        : h("p", { class: "muted" }, "Start typing to see the formatted version."),
    );
  const save = debounce(() => {
    try {
      localStorage.setItem(key(ctx.projectId()), editor.value);
      status.textContent = `Saved in this browser at ${new Date().toLocaleTimeString()}.`;
    } catch {
      status.textContent = "This browser would not store the notes. Download them to keep a copy.";
    }
  }, 500);
  editor.addEventListener("input", () => {
    status.textContent = "Saving…";
    save();
    drawPreview();
  });

  const insertCommand = (label, snippet) =>
    h(
      "button",
      {
        class: "btn sm",
        type: "button",
        onclick: () => {
          const at = editor.selectionStart ?? editor.value.length;
          editor.value = `${editor.value.slice(0, at)}${snippet}${editor.value.slice(at)}`;
          editor.focus();
          editor.selectionStart = editor.selectionEnd = at + snippet.length;
          editor.dispatchEvent(new Event("input"));
        },
      },
      label,
    );

  const selection = () =>
    ctx.selection()?.type === "device"
      ? ctx.selection().id
      : ctx.selection()?.type === "link"
        ? ctx.selection().id
        : "the network";
  const lastTrace = () => {
    const t = ctx.lastTrace();
    return t?.length
      ? `\n- Last traffic test: ${t.length} events, ${t.filter((e) => e.kind === "drop").length} drops.\n`
      : "\n- No traffic test run yet.\n";
  };

  mount(
    root,
    h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row wrap" },
        insertCommand("Heading", "\n## "),
        insertCommand("Bullet", "\n- "),
        insertCommand("Code block", "\n```\ncommand here\n```\n"),
        insertCommand(`Add the selected item`, `\n- Looking at **${selection()}**`),
        insertCommand("Add the last test result", lastTrace()),
      ),
      editor,
      h(
        "div",
        { class: "row" },
        status,
        h("span", { class: "grow" }),
        h(
          "button",
          { class: "btn sm", type: "button", onclick: () => copyText(editor.value) },
          "Copy",
        ),
        h(
          "button",
          {
            class: "btn sm",
            type: "button",
            onclick: () =>
              download(
                `${ctx.project().name.replace(/[^\w.-]+/g, "_")}-notes.md`,
                editor.value,
                "text/markdown",
              ),
          },
          "Download as Markdown",
        ),
        h(
          "button",
          {
            class: "btn sm danger",
            type: "button",
            onclick: () => {
              editor.value = STARTER;
              try {
                localStorage.removeItem(key(ctx.projectId()));
              } catch {
                /* ignore */
              }
              status.textContent = "Reset.";
              drawPreview();
            },
          },
          "Reset",
        ),
      ),
    ),
    h(
      "div",
      { class: "stack" },
      callout(
        "",
        "Notes stay in this browser. They are not part of the project, so clearing site data or using another browser loses them. Download a copy for anything you need to keep.",
      ),
      preview,
    ),
  );
  drawPreview();
  return { node: root, onShow: () => editor.focus() };
}
