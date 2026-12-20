import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, auth, errorText } from "../api/client";

export interface Me {
  user_id: string;
  tenant_id: string;
  role: string;
  name?: string;
  display_name?: string;
  email?: string;
  permissions: string[];
  features?: Record<string, boolean>;
  preferences?: any;
  [k: string]: any;
}
interface Ctx {
  me: Me | null;
  status: "loading" | "anonymous" | "ready" | "error";
  error: string | null;
  features: Record<string, boolean>;
  maintenance: any;
  can: (perm: string) => boolean;
  canAny: (...p: string[]) => boolean;
  feature: (f: string) => boolean;
  refresh: () => Promise<void>;
  signIn: (token: string, remember?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
}
const C = createContext<Ctx>(null as any);
export const useSession = () => useContext(C);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [maintenance, setMaintenance] = useState<any>(null);
  const [status, setStatus] = useState<Ctx["status"]>(auth.get() ? "loading" : "anonymous");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!auth.get()) {
      setMe(null);
      setStatus("anonymous");
      return;
    }
    try {
      const [m, f] = await Promise.all([api.get<Me>("/me"), api.get<any>("/features").catch(() => ({}))]);
      setMe(m);
      const flags = (f && (f.features || f.flags)) || (m.features as any) || f || {};
      setFeatures(flags && typeof flags === "object" && !Array.isArray(flags) ? flags : {});
      setStatus("ready");
      setError(null);
      api
        .get<any>("/health/ready")
        .then((h) => setMaintenance(h?.maintenance || null))
        .catch(() => undefined);
    } catch (e: any) {
      if (e?.status === 401) {
        setMe(null);
        setStatus("anonymous");
      } else {
        setError(errorText(e));
        setStatus("error");
      }
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(
    () =>
      auth.subscribe(() => {
        if (!auth.get()) {
          setMe(null);
          setStatus("anonymous");
        }
      }),
    [],
  );

  const value = useMemo<Ctx>(() => {
    const perms = new Set(me?.permissions || []);
    const isAdmin = me?.role === "admin";
    return {
      me,
      status,
      error,
      features,
      maintenance,
      can: (p) => isAdmin || perms.has(p) || perms.has("*"),
      canAny: (...ps) => isAdmin || ps.some((p) => perms.has(p) || perms.has("*")),
      feature: (f) => features[f] !== false,
      refresh: load,
      signIn: async (token, remember) => {
        auth.set(token, remember);
        setStatus("loading");
        await load();
      },
      signOut: async () => {
        auth.clear();
        setMe(null);
        setStatus("anonymous");
      },
    };
  }, [me, status, error, features, maintenance, load]);

  return <C.Provider value={value}>{children}</C.Provider>;
}
