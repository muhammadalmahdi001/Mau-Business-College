// A61 — the exam office for admin staff (EXM and EXO, /registry-exams and /registry-exam-ops).
import PortalShell from "../../components/portal/PortalShell";
import ExamOfficeDesk from "../../components/portal/examoffice/ExamOfficeDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExamOffice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExamOfficeDesk storeKey="admin" />
    </PortalShell>
  );
}
