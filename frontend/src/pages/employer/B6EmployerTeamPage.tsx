// B6 — Team (employer).
import PortalShell from "../../components/portal/PortalShell";
import EmployerTeamScreen from "../../components/portal/b6emp/EmployerTeamScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerTeamPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <EmployerTeamScreen />
    </PortalShell>
  );
}
