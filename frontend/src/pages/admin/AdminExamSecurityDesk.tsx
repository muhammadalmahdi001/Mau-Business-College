// A64 — Exam Security and Incidents (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ExamOfficeDesk } from "../../components/portal/exm64/ExmDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExamSecurityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExamOfficeDesk />
    </PortalShell>
  );
}
