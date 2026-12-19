// A63 — Student Support (admin).
import PortalShell from "../../components/portal/PortalShell";
import SupportDesk from "../../components/portal/sup63/SupportDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSupportDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SupportDesk />
    </PortalShell>
  );
}
