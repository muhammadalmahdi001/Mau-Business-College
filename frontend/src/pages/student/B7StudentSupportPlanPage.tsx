// B7 — My support plan (student).
import PortalShell from "../../components/portal/PortalShell";
import StudentSupportPlanScreen from "../../components/portal/b7cnl/StudentSupportPlanScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B7StudentSupportPlanPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentSupportPlanScreen />
    </PortalShell>
  );
}
