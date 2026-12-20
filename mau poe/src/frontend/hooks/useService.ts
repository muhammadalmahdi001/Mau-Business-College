import { useEffect, useState } from "react";
import { poe, PoeApiError } from "../api/poeClient";
export interface QueryState<T> {
  data: T | null;
  error: PoeApiError | null;
  loading: boolean;
}
/** Runs a read-style service call whenever `key` changes; ignores stale responses. */
export function useService<T = any>(code: string, input: unknown, key: string): QueryState<T> {
  const [s, set] = useState({ data: null, error: null, loading: true } as QueryState<T>);
  useEffect(() => {
    let alive = true;
    const ctl = new AbortController();
    set((p: QueryState<T>) => ({ ...p, loading: true }));
    poe
      .call<T>(code, input, ctl.signal)
      .then((data) => alive && set({ data, error: null, loading: false }))
      .catch(
        (e: any) =>
          alive &&
          set({
            data: null,
            error:
              e instanceof PoeApiError ? e : new PoeApiError(0, "NETWORK", String(e?.message ?? e)),
            loading: false,
          }),
      );
    return () => {
      alive = false;
      ctl.abort();
    };
  }, [code, key]);
  return s;
}
