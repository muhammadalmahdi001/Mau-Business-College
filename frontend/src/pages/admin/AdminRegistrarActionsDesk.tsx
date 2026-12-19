// A65 — Registrar actions (admin).
import PortalShell from "../../components/portal/PortalShell";
import { RegistrarActionsDesk } from "../../components/portal/rgs65/RgsDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminRegistrarActionsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RegistrarActionsDesk />
    </PortalShell>
  );
}
