// A51 — small shared pieces for the hand-built student and trainer screens: loading a route, accessible tabs, dates, and a form row.
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { apiFetch } from "../../lib/api";
import { ErrorState, LoadingState } from "./StateViews";

export function useGet<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(!!path);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) {
      setBusy(false);
      return;
    }
    let live = true;
    setBusy(true);
    setErr("");
    apiFetch<T>(path)
      .then((d) => live && setData(d))
      .catch((e) => live && setErr((e as Error).message || "Could not load this."))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, n, ...deps]);
  return { data, err, busy, reload: useCallback(() => setN((x) => x + 1), []) };
}

/** Shows the loading, error and ready states of a useGet in one place. */
export function Loaded<T>({
  q,
  children,
  empty,
}: {
  q: { data: T | null; err: string; busy: boolean; reload: () => void };
  children: (d: T) => ReactNode;
  empty?: ReactNode;
}) {
  if (q.busy && !q.data) return <LoadingState />;
  if (q.err) return <ErrorState message={q.err} onRetry={q.reload} />;
  if (q.data === null || q.data === undefined) return <>{empty ?? null}</>;
  return <>{children(q.data)}</>;
}

export function Tabs({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  const move = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value);
    const to =
      e.key === "ArrowRight"
        ? i + 1
        : e.key === "ArrowLeft"
          ? i - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? tabs.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    const t = tabs[(to + tabs.length) % tabs.length];
    onChange(t.id);
    requestAnimationFrame(() => document.getElementById(`t51-${t.id}`)?.focus());
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={move}
      className="flex gap-1 overflow-x-auto border-b border-line"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          id={`t51-${t.id}`}
          role="tab"
          type="button"
          aria-selected={t.id === value}
          aria-controls={`p51-${t.id}`}
          tabIndex={t.id === value ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={`min-h-[44px] shrink-0 whitespace-nowrap px-3 py-2 text-sm ${t.id === value ? "border-b-2 border-navy font-medium text-navy" : "text-ink/65 hover:text-ink"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
export const TabPanel = ({ id, children }: { id: string; children: ReactNode }) => (
  <div role="tabpanel" id={`p51-${id}`} aria-labelledby={`t51-${id}`} className="mt-4 space-y-4">
    {children}
  </div>
);

export const when = (v?: string | null) =>
  v ? new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
export const day = (v?: string | null) =>
  v ? new Date(v).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—";
export const words = (s?: string | null) =>
  s ? s.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "";
export const toIso = (local: string) => (local ? new Date(local).toISOString() : "");

/** Runs one request from a screen and reports the plain result. */
export function useAction(onDone?: () => void) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const run = useCallback(
    async (path: string, method: string, body?: unknown, ok = "Saved.") => {
      setBusy(true);
      setErr("");
      setMsg("");
      try {
        await apiFetch(path, {
          method,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        setMsg(ok);
        onDone?.();
        return true;
      } catch (e) {
        setErr((e as Error).message || "That did not work. Try again.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [onDone],
  );
  return {
    run,
    busy,
    msg,
    err,
    clear: () => {
      setMsg("");
      setErr("");
    },
  };
}
export const Notice = ({ msg, err }: { msg?: string; err?: string }) => (
  <>
    {msg && (
      <p role="status" className="text-sm text-green-800">
        {msg}
      </p>
    )}
    {err && (
      <p role="alert" className="text-sm text-red-700">
        {err}
      </p>
    )}
  </>
);

export function Row({
  label,
  children,
  hint,
}: {
  label: string;
  children: (id: string) => ReactNode;
  hint?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {hint && (
        <p id={`${id}-h`} className="text-xs text-ink/60">
          {hint}
        </p>
      )}
      <div className="mt-1">{children(id)}</div>
    </div>
  );
}
