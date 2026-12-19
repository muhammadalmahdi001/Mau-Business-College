// A61 — the exam office for trainer staff (EXM and EXO, /registry-exams and /registry-exam-ops).
import PortalShell from "../../components/portal/PortalShell";
import ExamOfficeDesk from "../../components/portal/examoffice/ExamOfficeDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerExamOffice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExamOfficeDesk storeKey="trainer" />
    </PortalShell>
  );
}
