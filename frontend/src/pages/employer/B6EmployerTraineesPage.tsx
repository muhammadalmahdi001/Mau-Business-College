// B6 — Trainees (employer).
import PortalShell from "../../components/portal/PortalShell";
import EmployerTraineesScreen from "../../components/portal/b6emp/EmployerTraineesScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerTraineesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <EmployerTraineesScreen />
    </PortalShell>
  );
}
