// A64 — My Competence (student).
import PortalShell from "../../components/portal/PortalShell";
import { CurriculumLearnerDesk } from "../../components/portal/cmp64/CmpDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyCompetence() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <CurriculumLearnerDesk />
    </PortalShell>
  );
}
