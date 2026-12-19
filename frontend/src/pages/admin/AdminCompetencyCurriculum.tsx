// A64 — Competency and Curriculum (admin).
import PortalShell from "../../components/portal/PortalShell";
import { CurriculumOfficeDesk } from "../../components/portal/cmp64/CmpDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminCompetencyCurriculum() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CurriculumOfficeDesk />
    </PortalShell>
  );
}
