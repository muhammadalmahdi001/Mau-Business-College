import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/** Small history-API router: the server already serves the app for every path, so links are real URLs and back/forward work. */
export interface Location {
  path: string;
  query: URLSearchParams;
  hash: string;
}
interface RouterApi {
  location: Location;
  navigate: (href: string, opts?: { replace?: boolean }) => void;
  blocker: (fn: ((href: string) => boolean) | null) => void;
}
const Ctx = createContext<RouterApi>({
  location: { path: "/", query: new URLSearchParams(), hash: "" },
  navigate: () => {},
  blocker: () => {},
});
export const useRouter = () => useContext(Ctx);
export const useLocation = () => useContext(Ctx).location;
export const useNavigate = () => useContext(Ctx).navigate;

const read = (): Location => ({
  path: window.location.pathname.replace(/\/+$/, "") || "/",
  query: new URLSearchParams(window.location.search),
  hash: window.location.hash.replace(/^#/, ""),
});

export function RouterProvider({ children }: { children?: any }) {
  const [location, setLocation] = useState<Location>(read);
  const [guard, setGuard] = useState<{ fn: ((href: string) => boolean) | null }>({ fn: null });
  useEffect(() => {
    const on = () => setLocation(read());
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  const navigate = useCallback(
    (href: string, opts?: { replace?: boolean }) => {
      if (guard.fn && !guard.fn(href)) return;
      if (/^https?:\/\//.test(href)) {
        window.location.assign(href);
        return;
      }
      (opts?.replace ? history.replaceState : history.pushState).call(history, null, "", href);
      setLocation(read());
      window.scrollTo(0, 0);
      // Move focus to the page so keyboard and screen-reader users start at the top of the new screen.
      requestAnimationFrame(() => {
        const m = document.getElementById("main");
        m?.focus({ preventScroll: true });
      });
    },
    [guard],
  );
  const blocker = useCallback((fn: ((href: string) => boolean) | null) => setGuard({ fn }), []);
  const value = useMemo(() => ({ location, navigate, blocker }), [location, navigate, blocker]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export interface Route {
  pattern: string;
  render: (p: Record<string, string>) => any;
}
/** Matches `/evidence/:id` style patterns; the first match wins. */
export function matchRoute(
  routes: Route[],
  path: string,
): { route: Route; params: Record<string, string> } | null {
  for (const r of routes) {
    const a = r.pattern.split("/").filter(Boolean);
    const b = path.split("/").filter(Boolean);
    if (a.length !== b.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < a.length; i++) {
      if (a[i].startsWith(":")) params[a[i].slice(1)] = decodeURIComponent(b[i]);
      else if (a[i] !== b[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { route: r, params };
  }
  return null;
}
