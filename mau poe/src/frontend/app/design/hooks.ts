import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export function useStableId(prefix = "poe"): string {
  return `${prefix}-${useId().replace(/:/g, "")}`;
}

export function useMediaQuery(query: string): boolean {
  const get = () =>
    typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false;
  const [m, setM] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}

export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial);
  return {
    open,
    show: useCallback(() => setOpen(true), []),
    hide: useCallback(() => setOpen(false), []),
    toggle: useCallback(() => setOpen((o) => !o), []),
    set: setOpen,
  };
}

/** Calls `fn` when Escape is pressed while `active`. */
export function useEscape(active: boolean, fn: (e: KeyboardEvent) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") ref.current(e);
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [active]);
}

export const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),summary';
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("inert") && el.getClientRects().length > 0,
  );
}

/** Traps Tab inside `ref` while active, focuses `initial` (or first focusable) on open and returns focus to the opener on close. */
export function useFocusTrap(
  ref: { current: HTMLElement | null },
  active: boolean,
  opts: { initialFocus?: () => HTMLElement | null | undefined; restore?: boolean } = {},
) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  useLayoutEffect(() => {
    if (!active) return;
    const root = ref.current;
    if (!root) return;
    const opener = document.activeElement as HTMLElement | null;
    const target = optsRef.current.initialFocus?.() ?? focusableIn(root)[0] ?? root;
    target.focus({ preventScroll: true });
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = focusableIn(root);
      if (!items.length) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const cur = document.activeElement;
      if (e.shiftKey && (cur === first || cur === root)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus();
      } else if (!root.contains(cur)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", on);
    return () => {
      document.removeEventListener("keydown", on);
      if (optsRef.current.restore !== false && opener && document.contains(opener))
        opener.focus({ preventScroll: true });
    };
  }, [active]);
}

/** Locks page scroll while active (dialogs, sheets). */
export function useScrollLock(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    const prev = document.body.style.overflow;
    const pad = document.body.style.paddingRight;
    const sw = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (sw > 0) document.body.style.paddingRight = `${sw}px`;
    return () => {
      document.body.style.overflow = prev;
      document.body.style.paddingRight = pad;
    };
  }, [active]);
}

/** Roving tabindex for toolbars, tabs, radio-like groups. Returns an onKeyDown for the container and the active index state. */
export function useRovingFocus(
  count: number,
  opts: {
    orientation?: "horizontal" | "vertical" | "both";
    loop?: boolean;
    initial?: number;
    onMove?: (i: number) => void;
  } = {},
) {
  const { orientation = "horizontal", loop = true, initial = 0, onMove } = opts;
  const [index, setIndex] = useState(initial);
  const refs = useRef<Array<HTMLElement | null>>([]);
  const move = useCallback(
    (i: number) => {
      setIndex(i);
      refs.current[i]?.focus();
      onMove?.(i);
    },
    [onMove],
  );
  const onKeyDown = (e: KeyboardEvent) => {
    const prevKeys =
      orientation === "vertical"
        ? ["ArrowUp"]
        : orientation === "horizontal"
          ? ["ArrowLeft"]
          : ["ArrowUp", "ArrowLeft"];
    const nextKeys =
      orientation === "vertical"
        ? ["ArrowDown"]
        : orientation === "horizontal"
          ? ["ArrowRight"]
          : ["ArrowDown", "ArrowRight"];
    let i = index;
    if (nextKeys.includes(e.key)) i = index + 1 >= count ? (loop ? 0 : count - 1) : index + 1;
    else if (prevKeys.includes(e.key)) i = index - 1 < 0 ? (loop ? count - 1 : 0) : index - 1;
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = count - 1;
    else return;
    e.preventDefault();
    move(i);
  };
  return {
    index,
    setIndex,
    move,
    onKeyDown,
    register: (i: number) => (el: HTMLElement | null) => {
      refs.current[i] = el;
    },
  };
}

export type ThemeChoice = "light" | "dark" | "system";
const THEME_KEY = "poe.theme";
function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "system";
  } catch {
    return "system";
  }
}
export function applyTheme(t: ThemeChoice) {
  const el = document.documentElement;
  if (t === "system") el.removeAttribute("data-theme");
  else el.setAttribute("data-theme", t);
}
/** Light / dark / system, remembered in localStorage when it is available. */
export function useTheme(): { theme: ThemeChoice; setTheme: (t: ThemeChoice) => void } {
  const [theme, set] = useState<ThemeChoice>(readTheme);
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  const setTheme = useCallback((t: ThemeChoice) => {
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      /* storage unavailable */
    }
    set(t);
  }, []);
  return { theme, setTheme };
}
/** Call once at start-up so the saved theme is applied before first paint. */
export function initTheme() {
  applyTheme(readTheme());
}

export function useCopy(): (text: string) => Promise<boolean> {
  return useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }, []);
}
