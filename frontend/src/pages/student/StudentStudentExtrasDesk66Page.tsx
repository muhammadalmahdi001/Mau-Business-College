// A66 — Messages and help (student).
import PortalShell from "../../components/portal/PortalShell";
import { StudentExtrasDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentStudentExtrasDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentExtrasDesk66 />
    </PortalShell>
  );
}
