// A64 — My Coursework (student).
import PortalShell from "../../components/portal/PortalShell";
import { LearnerCourseworkDesk } from "../../components/portal/asn64/LearnerDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentCourseworkDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LearnerCourseworkDesk />
    </PortalShell>
  );
}
