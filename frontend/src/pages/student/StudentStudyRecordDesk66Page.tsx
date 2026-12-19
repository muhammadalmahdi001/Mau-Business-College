// A66 — My units and study notes (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudyRecordDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentStudyRecordDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudyRecordDesk66 />
    </PortalShell>
  );
}
