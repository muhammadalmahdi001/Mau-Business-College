// A64 — Appeals and Grade Questions (student).
import PortalShell from "../../components/portal/PortalShell";
import { AppealsLearnerDesk } from "../../components/portal/apl64/AplDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentAppealsHelp() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <AppealsLearnerDesk />
    </PortalShell>
  );
}
