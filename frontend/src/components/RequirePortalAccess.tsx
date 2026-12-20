import { Navigate, Outlet, useLocation } from "react-router-dom";
import { canAccessPath, portalHomeForRole } from "../lib/role-access";
import { getRole } from "../lib/api";
import { useSessionReady } from "../lib/use-session-ready";
import { LoadingState } from "./portal/StateViews";
import AiAssistantButton from "./AiAssistantButton";

export default function RequirePortalAccess() {
  const location = useLocation();
  const ready = useSessionReady();
  const role = getRole();
  if (!role && !ready) return <LoadingState label="Signing you in…" />;
  if (!role) return <Navigate to="/login" replace state={{ from: location }} />;
  if (!canAccessPath(role, location.pathname)) {
    return <Navigate to={portalHomeForRole(role)} replace />;
  }
  return (
    <>
      <Outlet />
      <AiAssistantButton />
    </>
  );
}
