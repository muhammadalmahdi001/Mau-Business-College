// B10 — B10EmployerDeskPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b10/EmployerDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B10EmployerDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
