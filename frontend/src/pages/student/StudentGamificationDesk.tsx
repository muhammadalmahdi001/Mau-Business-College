// A63 — My Progress and Goals (student).
import PortalShell from "../../components/portal/PortalShell";
import { LearnerGamificationDesk } from "../../components/portal/gam63/GamificationDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentGamificationDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LearnerGamificationDesk />
    </PortalShell>
  );
}
