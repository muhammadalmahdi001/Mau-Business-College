import { useCallback, useState } from "react";
import { poe, PoeApiError } from "../api/poeClient";
export interface ActionState<T> {
  data: T | null;
  error: PoeApiError | null;
  busy: boolean;
}
/** On-demand service call (for buttons and forms). Unlike useService it never runs by itself and keeps the last result until the next run or reset. */
export function useServiceAction<O = any, I = unknown>(code: string) {
  const [s, set] = useState({ data: null, error: null, busy: false } as ActionState<O>);
  const run = useCallback(
    async (input: I): Promise<O | null> => {
      set((p: ActionState<O>) => ({ ...p, busy: true, error: null }));
      try {
        const data = await poe.call<O, I>(code, input);
        set({ data, error: null, busy: false });
        return data;
      } catch (e: any) {
        set({
          data: null,
          error:
            e instanceof PoeApiError ? e : new PoeApiError(0, "NETWORK", String(e?.message ?? e)),
          busy: false,
        });
        return null;
      }
    },
    [code],
  );
  const reset = useCallback(() => set({ data: null, error: null, busy: false }), []);
  return { ...s, run, reset };
}
