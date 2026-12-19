// B6 — Feedback on trainees (employer).
import PortalShell from "../../components/portal/PortalShell";
import EmployerFeedbackScreen from "../../components/portal/b6emp/EmployerFeedbackScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerFeedbackPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <EmployerFeedbackScreen />
    </PortalShell>
  );
}
