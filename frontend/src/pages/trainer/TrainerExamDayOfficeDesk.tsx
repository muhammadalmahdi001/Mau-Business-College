// A65 — Exam day (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { ExamDayOfficeDesk } from "../../components/portal/exd65/ExdDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerExamDayOfficeDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <ExamDayOfficeDesk />
    </PortalShell>
  );
}
