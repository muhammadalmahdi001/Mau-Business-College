import { createContext, useContext, useMemo } from "react";
import { DEFAULT_LABELS, type Labels } from "./labels";
import { DEFAULT_TZ } from "./format";

export interface DesignContextValue {
  labels: Labels;
  locale: string;
  timeZone: string;
  dir: "ltr" | "rtl";
}
const Ctx = createContext<DesignContextValue>({
  labels: DEFAULT_LABELS,
  locale: "en-GB",
  timeZone: DEFAULT_TZ,
  dir: "ltr",
});

export interface DesignProviderProps {
  labels?: Partial<Labels>;
  locale?: string;
  timeZone?: string;
  dir?: "ltr" | "rtl";
  children?: any;
}
/** Wrap the app once. Pass translated labels (Kiswahili etc.) to override the English defaults. */
export function DesignProvider({
  labels,
  locale = "en-GB",
  timeZone = DEFAULT_TZ,
  dir = "ltr",
  children,
}: DesignProviderProps) {
  const value = useMemo(
    () => ({ labels: { ...DEFAULT_LABELS, ...(labels ?? {}) }, locale, timeZone, dir }),
    [labels, locale, timeZone, dir],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useDesign(): DesignContextValue {
  return useContext(Ctx);
}
export function useLabels(): Labels {
  return useContext(Ctx).labels;
}
