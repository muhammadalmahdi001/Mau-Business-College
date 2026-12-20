import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiError, get, getToken, onSessionExpired, post, setToken, type PlainError } from "./api";
import { initTheme } from "./design";

export interface NavItemData {
  id: string;
  route: string;
  icon: string;
  labelKey: string;
  count: number | null;
  tab?: boolean;
  section?: "work" | "insight" | "manage";
}
export interface SessionData {
  user: { id: string; name: string; roles: string[] };
  persona: string | null;
  personas: string[];
  roleKey: string | null;
  navigation: NavItemData[];
  brand: {
    name: string;
    tagline: string | null;
    supportEmail: string | null;
    supportPhone: string | null;
  };
  support: { email: string | null; phone: string | null };
}
export interface NoticeItem {
  id: string;
  at: string;
  kind: string;
  params: Record<string, any>;
  route: string;
  unread: boolean;
}
interface Ctx {
  state: "loading" | "out" | "in" | "error";
  session: SessionData | null;
  error: PlainError | null;
  expired: boolean;
  notices: NoticeItem[];
  unread: number;
  refresh: () => Promise<void>;
  refreshNotices: () => Promise<void>;
  markRead: (ids?: string[]) => Promise<void>;
  signedIn: () => Promise<void>;
  signOut: () => void;
  /** Changes workspace; `to` is the path to open in it (default: its home screen). */ switchPersona: (
    p: string,
    to?: string,
  ) => void;
}
const C = createContext<Ctx>({} as Ctx);
export const useSession = () => useContext(C);

export function SessionProvider({ children }: { children?: any }) {
  const [state, setState] = useState<Ctx["state"]>(getToken() ? "loading" : "out");
  const [session, setSession] = useState<SessionData | null>(null);
  const [error, setError] = useState<PlainError | null>(null);
  const [expired, setExpired] = useState(false);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      let as = "";
      try {
        as = sessionStorage.getItem("poe.as") ?? "";
      } catch {
        /* ignore */
      }
      const s = await get<SessionData>(`/session${as ? `?as=${encodeURIComponent(as)}` : ""}`);
      setSession(s);
      setState("in");
      setExpired(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setState("out");
        return;
      }
      setError(e instanceof ApiError ? e.plain : null);
      setState("error");
    }
  }, []);
  const refreshNotices = useCallback(async () => {
    try {
      const n = await get<{ items: NoticeItem[]; unread: number }>("/notifications");
      setNotices(n.items);
      setUnread(n.unread);
    } catch {
      /* the bell keeps its last state */
    }
  }, []);
  const markRead = useCallback(async (ids?: string[]) => {
    try {
      const n = await post<{ items: NoticeItem[]; unread: number }>(
        "/notifications/read",
        ids ? { ids } : { all: true },
      );
      setNotices(n.items);
      setUnread(n.unread);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    initTheme();
    if (getToken()) void refresh();
  }, [refresh]);
  useEffect(
    () =>
      onSessionExpired(() => {
        setExpired(true);
        setState("out");
        setSession(null);
      }),
    [],
  );
  useEffect(() => {
    if (state !== "in") return;
    void refreshNotices();
    const t = window.setInterval(() => void refreshNotices(), 60_000);
    return () => window.clearInterval(t);
  }, [state, session?.persona, refreshNotices]);

  const value = useMemo<Ctx>(
    () => ({
      state,
      session,
      error,
      expired,
      notices,
      unread,
      refresh,
      refreshNotices,
      markRead,
      signedIn: async () => {
        setState("loading");
        await refresh();
      },
      switchPersona: (p: string, to?: string) => {
        try {
          sessionStorage.setItem("poe.as", p);
        } catch {
          /* ignore */
        }
        history.replaceState(null, "", to ?? "/");
        window.dispatchEvent(new PopStateEvent("popstate"));
        void refresh();
      },
      signOut: () => {
        try {
          sessionStorage.removeItem("poe.as");
        } catch {
          /* ignore */
        }
        setToken(null);
        setSession(null);
        setNotices([]);
        setUnread(0);
        setExpired(false);
        setState("out");
        history.replaceState(null, "", "/");
      },
    }),
    [state, session, error, expired, notices, unread, refresh, refreshNotices, markRead],
  );
  return <C.Provider value={value}>{children}</C.Provider>;
}
