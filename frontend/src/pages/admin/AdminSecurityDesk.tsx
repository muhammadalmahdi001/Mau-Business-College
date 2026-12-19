// A61 — the security desk (SEC, /registry-sec, /registry-sec36, /registry-sec37).
import PortalShell from "../../components/portal/PortalShell";
import SecurityDesk from "../../components/portal/security61/SecurityDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSecurityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SecurityDesk manage />
    </PortalShell>
  );
}
