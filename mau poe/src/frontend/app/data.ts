import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, get, type PlainError } from "./api";

export interface Resource<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
  stale: boolean;
}
/** Loads one read model. Keeps the last good data while reloading, cancels on leave, and exposes a plain error with a retry. */
export function useResource<T>(path: string | null, deps: unknown[] = []): Resource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [n, setN] = useState(0);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    const ac = new AbortController();
    if (last.current !== path) {
      setData(null);
    }
    last.current = path;
    setLoading(true);
    setError(null);
    get<T>(path, ac.signal)
      .then((d) => {
        if (!ac.signal.aborted) {
          setData(d);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (e?.name === "AbortError") return;
        setError(e as ApiError);
        setLoading(false);
      });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, n, ...deps]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { data, error, loading, reload, stale: loading && data !== null };
}
export type { PlainError };

/** Runs an action with a busy flag and a plain error, so buttons show a spinner and the screen shows what went wrong. */
export function useAction<A extends unknown[], R>(fn: (...a: A) => Promise<R>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PlainError | null>(null);
  const run = useCallback(
    async (...a: A): Promise<R | undefined> => {
      setBusy(true);
      setError(null);
      try {
        return await fn(...a);
      } catch (e) {
        setError(
          e instanceof ApiError
            ? e.plain
            : {
                title: "Something went wrong",
                why: "We could not finish that.",
                next: "Try again.",
                reference: "",
                code: "unknown",
              },
        );
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [fn],
  );
  return { run, busy, error, clear: () => setError(null) };
}

import { fetchBlobUrl } from "./api";
/** Loads a protected file and returns a local address for it (or null while loading or if it cannot be shown). */
export function useBlobUrl(link: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!link) {
      setUrl(null);
      return;
    }
    const ac = new AbortController();
    let made: string | null = null;
    fetchBlobUrl(link, ac.signal)
      .then((u) => {
        made = u;
        if (ac.signal.aborted) URL.revokeObjectURL(u);
        else setUrl(u);
      })
      .catch(() => setUrl(null));
    return () => {
      ac.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [link]);
  return url;
}
