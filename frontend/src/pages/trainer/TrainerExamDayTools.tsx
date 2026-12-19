// A64 — Exam Day Tools (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { ExamTrainerDesk } from "../../components/portal/exm64/ExmDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerExamDayTools() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <ExamTrainerDesk />
    </PortalShell>
  );
}
