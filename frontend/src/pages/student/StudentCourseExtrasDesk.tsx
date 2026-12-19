// A65 — My course extras (student).
import PortalShell from "../../components/portal/PortalShell";
import { CourseExtrasStudentDesk } from "../../components/portal/lbx65/LbxDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentCourseExtrasDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <CourseExtrasStudentDesk />
    </PortalShell>
  );
}
