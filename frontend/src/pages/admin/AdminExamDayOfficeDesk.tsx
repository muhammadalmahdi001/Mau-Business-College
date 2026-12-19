// A65 — Exam day (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ExamDayOfficeDesk } from "../../components/portal/exd65/ExdDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExamDayOfficeDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExamDayOfficeDesk />
    </PortalShell>
  );
}
