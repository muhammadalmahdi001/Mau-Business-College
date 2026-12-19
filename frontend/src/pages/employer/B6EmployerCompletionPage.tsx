// B6 — Confirm completion (employer).
import PortalShell from "../../components/portal/PortalShell";
import EmployerCompletionScreen from "../../components/portal/b6emp/EmployerCompletionScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerCompletionPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <EmployerCompletionScreen />
    </PortalShell>
  );
}
