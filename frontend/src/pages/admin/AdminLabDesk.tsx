// A64 — Virtual Business Lab (admin).
import PortalShell from "../../components/portal/PortalShell";
import { LabAdminDesk } from "../../components/portal/vbl64/VblDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminLabDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <LabAdminDesk />
    </PortalShell>
  );
}
