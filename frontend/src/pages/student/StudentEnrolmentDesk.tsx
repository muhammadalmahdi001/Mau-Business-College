// A64 — My Enrolment (student).
import PortalShell from "../../components/portal/PortalShell";
import { EnrolmentLearnerDesk } from "../../components/portal/enr64/EnrDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentEnrolmentDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <EnrolmentLearnerDesk />
    </PortalShell>
  );
}
