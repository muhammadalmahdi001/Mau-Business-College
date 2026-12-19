// A40 UX014 / UX017 — the "?" drawer: help articles for the page you are on (from /registry-ux40/help), the keyboard map (/registry-ux40/keyboard-map) and a link to the full help centre. A real dialog: focus moves in, Tab stays inside, Esc closes and focus returns to what opened it.
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { apiFetch } from "../../lib/api";
type Help = {
  title: string;
  articles: { id?: string; slug?: string; title: string; summary?: string }[];
};
type Key = { keys: string; does: string };
export default function ContextualHelpDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const loc = useLocation(),
    box = useRef<HTMLDivElement>(null),
    opener = useRef<HTMLElement | null>(null),
    [help, setHelp] = useState<Help | null>(null),
    [keys, setKeys] = useState<Key[]>([]);
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    apiFetch<Help>(`/registry-ux40/help?route=${encodeURIComponent(loc.pathname)}`)
      .then(setHelp)
      .catch(() => setHelp(null));
    apiFetch<Key[]>("/registry-ux40/keyboard-map")
      .then(setKeys)
      .catch(() =>
        setKeys([
          { keys: "Alt+S", does: "Skip to main content" },
          { keys: "?", does: "Open this help" },
        ]),
      );
    const t = window.setTimeout(
      () => box.current?.querySelector<HTMLElement>("button, a")?.focus(),
      0,
    );
    return () => {
      window.clearTimeout(t);
      opener.current?.focus?.();
    };
  }, [open, loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const trap = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const f = [...box.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
      if (!f.length) return;
      const first = f[0],
        last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trap, true);
    return () => document.removeEventListener("keydown", trap, true);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Help and keyboard shortcuts"
      className="fixed inset-0 z-[90] flex justify-end bg-black/40"
      onClick={onClose}
    >
      <div
        ref={box}
        className="h-full w-96 max-w-full overflow-y-auto bg-white p-4 text-sm shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Help for this page</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm bg-navy px-3 py-1 text-xs text-paper"
          >
            Close
          </button>
        </div>
        {help && (
          <section className="mt-3">
            <h3 className="font-medium">{help.title}</h3>
            {help.articles.length ? (
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {help.articles.map((a, i) => (
                  <li key={a.id ?? a.slug ?? i}>
                    <Link to="/help" onClick={onClose} className="underline">
                      {a.title}
                    </Link>
                    {a.summary ? (
                      <span className="block text-xs text-slate-600">{a.summary}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-slate-600">
                No article matches this page yet.{" "}
                <Link to="/help" onClick={onClose} className="underline">
                  Search the help centre
                </Link>
                .
              </p>
            )}
          </section>
        )}
        <section className="mt-4">
          <h3 className="font-medium">Keyboard shortcuts</h3>
          <dl className="mt-1 space-y-1">
            {keys.map((k) => (
              <div key={k.keys} className="flex justify-between gap-3">
                <dt className="font-mono text-xs">{k.keys}</dt>
                <dd className="text-right">{k.does}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
