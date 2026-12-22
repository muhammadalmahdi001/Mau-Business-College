import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { canAccessPath, portalHomeForRole, roleScreenPaths } from "../lib/role-access";
import { apiFetch, getRole, signOut } from "../lib/api";
import { useSessionReady } from "../lib/use-session-ready";
import { LoadingState } from "./portal/StateViews";
import AiAssistantButton from "./AiAssistantButton";
import {
  DeniedScreenContext,
  EffectiveRoleContext,
  EffectiveRoleGrantContext,
  type EffectiveRoleGrant,
} from "./portal/EffectiveRoleContext";

export default function RequirePortalAccess() {
  const location = useLocation();
  const ready = useSessionReady();
  const role = getRole();
  const [access, setAccess] = useState<{
    path: string;
    roles: string[];
    grants: EffectiveRoleGrant[];
    deniedScreens: string[];
  } | null>(null);
  const [accessError, setAccessError] = useState<{ path: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!role) return;
    let cancelled = false;
    apiFetch<{
      roles: string[];
      grants: EffectiveRoleGrant[];
      deniedScreens: string[];
    }>("/me/access")
      .then(({ roles, grants, deniedScreens }) => {
        if (
          !Array.isArray(roles) ||
          !roles.every((value) => typeof value === "string") ||
          !Array.isArray(grants) ||
          !grants.every(
            (grant) =>
              typeof grant.role === "string" &&
              Array.isArray(grant.screenPaths) &&
              grant.screenPaths.every((value) => typeof value === "string") &&
              Array.isArray(grant.apiPermissions) &&
              grant.apiPermissions.every((value) => typeof value === "string"),
          ) ||
          !Array.isArray(deniedScreens) ||
          !deniedScreens.every((value) => typeof value === "string")
        ) {
          throw new Error("The access service returned an invalid permission register.");
        }
        if (!cancelled) setAccess({ path: location.pathname, roles, grants, deniedScreens });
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
  if (!canAccessPath(role, location.pathname, access.roles, access.grants, access.deniedScreens)) {
    const fallback = [
      portalHomeForRole(role),
      ...roleScreenPaths(role),
      "/admin/my-security",
      "/student/profile",
    ].find(
      (path) =>
        path !== location.pathname &&
        canAccessPath(role, path, access.roles, access.grants, access.deniedScreens),
    );
    if (fallback) return <Navigate to={fallback} replace />;
    return (
      <div role="alert" className="mx-auto mt-10 max-w-xl border border-line bg-white p-6">
        <h1 className="font-display text-xl">Access has been restricted</h1>
        <p className="mt-2 text-sm text-ink/70">
          No other screen is available to this account. Contact an administrator for access or sign out.
        </p>
        <button type="button" className="btn-primary mt-4" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    );
  }
  return (
    <EffectiveRoleContext.Provider value={access.roles}>
      <EffectiveRoleGrantContext.Provider value={access.grants}>
        <DeniedScreenContext.Provider value={access.deniedScreens}>
          <Outlet />
          <AiAssistantButton />
        </DeniedScreenContext.Provider>
      </EffectiveRoleGrantContext.Provider>
    </EffectiveRoleContext.Provider>
  );
}
