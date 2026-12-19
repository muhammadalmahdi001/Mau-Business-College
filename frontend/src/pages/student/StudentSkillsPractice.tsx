// A64 — Skills Practice (student).
import PortalShell from "../../components/portal/PortalShell";
import { SkillsLearnerDesk } from "../../components/portal/skl64/SklDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentSkillsPractice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <SkillsLearnerDesk />
    </PortalShell>
  );
}
