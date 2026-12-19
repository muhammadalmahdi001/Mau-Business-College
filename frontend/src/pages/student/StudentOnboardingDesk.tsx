// A63 — Getting Started (student).
import PortalShell from "../../components/portal/PortalShell";
import { LearnerOnboardingDesk } from "../../components/portal/onb63/OnboardingDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentOnboardingDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LearnerOnboardingDesk />
    </PortalShell>
  );
}
