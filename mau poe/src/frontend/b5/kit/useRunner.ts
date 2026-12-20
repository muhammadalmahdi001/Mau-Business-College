import { useCallback, useEffect, useRef, useState } from "react";
import { poe, PoeApiError } from "../../api/poeClient";
export interface RunState<T = any> {
  status: "idle" | "running" | "done" | "error";
  result: T | null;
  error: PoeApiError | null;
  ms: number | null;
  ranAt: string | null;
}
/** Calls one service on demand. Only the latest call's outcome is kept; a slow earlier response never overwrites a newer one. */
export function useRunner<T = any>(code: string) {
  const [s, set] = useState<RunState<T>>({
    status: "idle",
    result: null,
    error: null,
    ms: null,
    ranAt: null,
  });
  const seq = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    seq.current++;
    set({ status: "idle", result: null, error: null, ms: null, ranAt: null });
  }, [code]);
  const run = useCallback(
    async (input: unknown) => {
      const my = ++seq.current;
      const t0 = performance.now();
      set((p) => ({ ...p, status: "running", error: null }));
      try {
        const result = await poe.call<T>(code, input);
        if (alive.current && my === seq.current)
          set({
            status: "done",
            result,
            error: null,
            ms: Math.round(performance.now() - t0),
            ranAt: new Date().toISOString(),
          });
        return result;
      } catch (e: any) {
        const err =
          e instanceof PoeApiError
            ? e
            : new PoeApiError(0, "NETWORK", e?.message ?? "request failed");
        if (alive.current && my === seq.current)
          set({
            status: "error",
            result: null,
            error: err,
            ms: Math.round(performance.now() - t0),
            ranAt: new Date().toISOString(),
          });
        return undefined;
      }
    },
    [code],
  );
  return { ...s, run };
}
