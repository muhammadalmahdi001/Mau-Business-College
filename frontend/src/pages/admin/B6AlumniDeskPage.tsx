// B6 — Alumni desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import AlumniStaffScreen from "../../components/portal/b6alu/AlumniStaffScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6AlumniDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AlumniStaffScreen />
    </PortalShell>
  );
}
