// A63 — Academic Integrity (admin).
import PortalShell from "../../components/portal/PortalShell";
import { IntegrityOfficeDesk } from "../../components/portal/int63/IntegrityDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminIntegrityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <IntegrityOfficeDesk />
    </PortalShell>
  );
}
