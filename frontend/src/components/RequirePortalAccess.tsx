import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { canAccessPath, portalHomeForRole } from "../lib/role-access";
import { apiFetch, getRole } from "../lib/api";
import { useSessionReady } from "../lib/use-session-ready";
import { LoadingState } from "./portal/StateViews";
import AiAssistantButton from "./AiAssistantButton";
import { EffectiveRoleContext } from "./portal/EffectiveRoleContext";

export default function RequirePortalAccess() {
  const location = useLocation();
  const ready = useSessionReady();
  const role = getRole();
  const [access, setAccess] = useState<{ path: string; roles: string[] } | null>(null);
  const [accessError, setAccessError] = useState<{ path: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!role) return;
    let cancelled = false;
    apiFetch<{ roles: string[] }>("/me/access")
      .then(({ roles }) => {
        if (!Array.isArray(roles) || !roles.every((value) => typeof value === "string")) {
          throw new Error("The access service returned an invalid role list.");
        }
        if (!cancelled) setAccess({ path: location.pathname, roles });
      })
      .catch((error) => {
        if (!cancelled) {
          setAccessError({
            path: location.pathname,
            message: error instanceof Error ? error.message : "Could not verify your access.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [location.pathname, retry, role]);

  if (!role && !ready) return <LoadingState label="Signing you in…" />;
  if (!role) return <Navigate to="/login" replace state={{ from: location }} />;
  if (accessError?.path === location.pathname && access?.path !== location.pathname) {
    return (
      <div role="alert" className="mx-auto mt-10 max-w-xl border border-line bg-white p-6">
        <h1 className="font-display text-xl">Access could not be checked</h1>
        <p className="mt-2 text-sm text-ink/70">{accessError.message}</p>
        <button type="button" className="btn-primary mt-4" onClick={() => setRetry((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }
  if (!access || access.path !== location.pathname) {
    return <LoadingState label="Checking your access…" />;
  }
  if (!canAccessPath(role, location.pathname, access.roles)) {
    return <Navigate to={portalHomeForRole(role)} replace />;
  }
  return (
    <EffectiveRoleContext.Provider value={access.roles}>
      <Outlet />
      <AiAssistantButton />
    </EffectiveRoleContext.Provider>
  );
}
