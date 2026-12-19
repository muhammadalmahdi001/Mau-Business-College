// A66 — Answers and guides (student).
import PortalShell from "../../components/portal/PortalShell";
import { HelpAnswersDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentHelpAnswersDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <HelpAnswersDesk66 />
    </PortalShell>
  );
}
