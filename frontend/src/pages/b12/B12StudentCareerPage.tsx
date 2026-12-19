// B12 — B12StudentCareerPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b12/CareerAppointmentsScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "../student/studentLinks";

export default function B12StudentCareerPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <Screen staff={false} />
    </PortalShell>
  );
}
