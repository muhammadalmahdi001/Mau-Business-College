// A40 UX020 — "Give feedback" on every page: category, optional 1–5 rating and a message, sent with the page the person is on. Keyboard friendly (Esc closes), thanks the person, and keeps a draft while the box is open.
import { FormEvent, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { apiFetch } from "../../lib/api";
import { getToken } from "../../lib/token-store";
const CATS = [
  ["confusing", "Something is confusing"],
  ["bug", "Something is broken"],
  ["idea", "I have an idea"],
  ["accessibility", "Hard to use (accessibility)"],
  ["praise", "Something works well"],
  ["other", "Other"],
];
export default function FeedbackWidget() {
  const loc = useLocation(),
    [open, setOpen] = useState(false),
    [cat, setCat] = useState("confusing"),
    [msg, setMsg] = useState(""),
    [rating, setRating] = useState<number | null>(null),
    [state, setState] = useState<"idle" | "sending" | "thanks" | "error">("idle"),
    [err, setErr] = useState(""),
    area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (open) area.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  if (!getToken()) return null;
  async function send(e: FormEvent) {
    e.preventDefault();
    setState("sending");
    try {
      await apiFetch("/registry-ux40/feedback", {
        method: "POST",
        body: JSON.stringify({
          route: loc.pathname,
          category: cat,
          message: msg,
          ...(rating ? { rating } : {}),
        }),
      });
      setState("thanks");
      setMsg("");
      setRating(null);
    } catch (x) {
      setErr((x as Error).message);
      setState("error");
    }
  }
  return (
    <div className="fixed bottom-3 right-3 z-40 print:hidden">
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setState("idle");
          }}
          className="rounded-sm bg-navy px-3 py-1.5 text-xs text-paper shadow"
        >
          Give feedback
        </button>
      )}
      {open && (
        <form
          onSubmit={send}
          role="dialog"
          aria-modal="false"
          aria-label="Give feedback"
          className="w-72 space-y-2 rounded-sm border border-line bg-white p-3 text-sm shadow-lg"
        >
          {state === "thanks" ? (
            <>
              <p role="status">Thank you — we read every message.</p>
              <button
                type="button"
                autoFocus
                onClick={() => setOpen(false)}
                className="rounded-sm bg-navy px-3 py-1 text-xs text-paper"
              >
                Close
              </button>
            </>
          ) : (
            <>
              <label className="block text-xs">
                What is it about?
                <select
                  value={cat}
                  onChange={(e) => setCat(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-line p-1"
                >
                  {CATS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                Tell us more
                <textarea
                  ref={area}
                  required
                  minLength={5}
                  maxLength={2000}
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  rows={4}
                  className="mt-1 w-full rounded-sm border border-line p-1"
                />
              </label>
              <fieldset className="text-xs">
                <legend>How is this page? (optional)</legend>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label
                      key={n}
                      className={`cursor-pointer rounded-sm border px-2 py-0.5 ${rating === n ? "bg-navy text-paper" : "border-line"}`}
                    >
                      <input
                        type="radio"
                        name="rating"
                        className="sr-only"
                        checked={rating === n}
                        onChange={() => setRating(n)}
                      />
                      {n}
                    </label>
                  ))}
                </div>
              </fieldset>
              {state === "error" && (
                <p role="alert" className="text-xs text-red-700">
                  {err}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  disabled={state === "sending"}
                  className="rounded-sm bg-navy px-3 py-1 text-xs text-paper"
                >
                  {state === "sending" ? "Sending…" : "Send"}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-sm border border-line px-3 py-1 text-xs"
                >
                  Cancel
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </div>
  );
}
