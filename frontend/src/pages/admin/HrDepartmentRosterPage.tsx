// B2 — Department roster (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrDepartmentRosterScreen from "../../components/portal/b2hr/HrDepartmentRosterScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrDepartmentRosterPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrDepartmentRosterScreen />
    </PortalShell>
  );
}
