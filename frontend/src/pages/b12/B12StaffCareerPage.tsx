// B12 — B12StaffCareerPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b12/CareerAppointmentsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "../admin/adminLinks";

export default function B12StaffCareerPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen staff />
    </PortalShell>
  );
}
