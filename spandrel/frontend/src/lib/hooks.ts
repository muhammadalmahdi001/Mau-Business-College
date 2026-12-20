import { DependencyList, useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "../api/client";

export interface Async<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (v: T | undefined) => void;
}

/** Runs `fn` on mount and whenever `deps` change. Stale responses are ignored. Pass `enabled=false` to hold off. */
export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList, enabled = true): Async<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const r = await fnRef.current();
      if (my === seq.current) setData(r);
    } catch (e) {
      if (my === seq.current) setError(errorText(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (enabled) run();
    else setLoading(false); /* eslint-disable-next-line */
  }, [...deps, enabled]);
  return { data, error, loading, reload: run, setData };
}

/** Wraps a mutation: tracks busy and error state, returns the result or undefined on failure. */
export function useAction<A extends any[], R>(fn: (...a: A) => Promise<R>, opts?: { onError?: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...a: A): Promise<R | undefined> => {
      setBusy(true);
      setError(null);
      try {
        return await fn(...a);
      } catch (e) {
        const m = errorText(e);
        setError(m);
        opts?.onError?.(m);
        return undefined;
      } finally {
        setBusy(false);
      }
      // eslint-disable-next-line
    },
    [fn],
  );
  return { run, busy, error, setError };
}

export function useInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (ms === null) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** A piece of state remembered in localStorage (per-browser convenience only; never required for correctness). */
export function usePersisted<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem("spandrel." + key);
      return s ? JSON.parse(s) : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (n: T) => {
      setV(n);
      try {
        localStorage.setItem("spandrel." + key, JSON.stringify(n));
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [v, set];
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Spandrel`;
  }, [title]);
}

/** Simple form-state helper: `const f = useForm({a: ""}); <input {...f.bind("a")} />`. */
export function useForm<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = useCallback(<K extends keyof T>(k: K, v: T[K]) => setValues((p) => ({ ...p, [k]: v })), []);
  const bind = useCallback(
    (k: keyof T) => ({ value: values[k] ?? "", onChange: (e: any) => set(k, e.target.value) }),
    [values, set],
  );
  const reset = useCallback(() => setValues(initial), [initial]);
  return { values, set, bind, reset, setValues };
}
