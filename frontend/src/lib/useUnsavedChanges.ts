// A40 UX009 — warns before leaving a form with unsaved edits: the browser prompt on reload / close, and a confirmation when a link inside the app is clicked. Pass `dirty` (true once the person has typed something that is not yet saved).
// A55: the in-app prompt is now the app's own confirm dialog (it used a native browser confirm). The click is held, the dialog asked, and — if the person chooses to leave — the same link is clicked again.
import { createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import ConfirmDialog from "../components/portal/ConfirmDialog";

function ask(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: boolean) => {
      resolve(v);
      setTimeout(() => {
        root.unmount();
        host.remove();
      }, 0);
    };
    root.render(
      createElement(ConfirmDialog, {
        open: true,
        title: "Leave this page?",
        confirmLabel: "Leave",
        danger: true,
        onConfirm: () => done(true),
        onCancel: () => done(false),
        children: message,
      }),
    );
  });
}

export function useUnsavedChanges(
  dirty: boolean,
  message = "You have unsaved changes. Leave without saving?",
) {
  useEffect(() => {
    if (!dirty) return;
    let passing = false;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = message;
      return message;
    };
    const onClick = (e: MouseEvent) => {
      if (passing || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey)
        return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (
        !a ||
        a.target === "_blank" ||
        a.hasAttribute("download") ||
        (a.getAttribute("href") ?? "").startsWith("#")
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      void ask(message).then((leave) => {
        if (leave) {
          passing = true;
          a.click();
          passing = false;
        }
      });
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, message]);
}
