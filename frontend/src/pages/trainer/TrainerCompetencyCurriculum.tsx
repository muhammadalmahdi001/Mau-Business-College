// A64 — Competency and Curriculum (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { CurriculumTrainerDesk } from "../../components/portal/cmp64/CmpDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCompetencyCurriculum() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <CurriculumTrainerDesk />
    </PortalShell>
  );
}
