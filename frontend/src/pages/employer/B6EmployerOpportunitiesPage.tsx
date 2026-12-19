// B6 — Post opening for alumni (employer).
import PortalShell from "../../components/portal/PortalShell";
import EmployerOpportunitiesScreen from "../../components/portal/b6emp/EmployerOpportunitiesScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerOpportunitiesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <EmployerOpportunitiesScreen />
    </PortalShell>
  );
}
