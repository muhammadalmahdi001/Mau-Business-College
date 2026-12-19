// A65 — Examiner activity (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ExaminerTrailDesk } from "../../components/portal/xex65/XexDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExaminerTrailDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExaminerTrailDesk />
    </PortalShell>
  );
}
