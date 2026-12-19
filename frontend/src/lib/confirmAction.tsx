// A30 UX003 — accessible replacement for window.confirm. Resolves true on confirm, false on cancel/Esc/backdrop.
// Mounts the existing state-driven ConfirmDialog in its own root, so pages only need `await confirmAction("...")`.
import { createRoot } from "react-dom/client";
import ConfirmDialog from "../components/portal/ConfirmDialog";

export function confirmAction(
  message: string,
  opts: { title?: string; confirmLabel?: string; danger?: boolean } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: boolean) => {
      root.unmount();
      host.remove();
      resolve(v);
    };
    const [first, ...rest] = message.split("\n\n");
    root.render(
      <ConfirmDialog
        open
        title={opts.title ?? "Please confirm"}
        confirmLabel={opts.confirmLabel ?? "Yes, continue"}
        danger={opts.danger ?? /delete|remove|revoke|discard|cannot be undone/i.test(message)}
        onConfirm={() => done(true)}
        onCancel={() => done(false)}
      >
        <p>{first}</p>
        {rest.map((r, i) => (
          <p key={i} className="mt-2">
            {r}
          </p>
        ))}
      </ConfirmDialog>,
    );
  });
}
