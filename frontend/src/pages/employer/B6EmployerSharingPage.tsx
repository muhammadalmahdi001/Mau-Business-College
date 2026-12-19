// B6 — Data sharing (employer).
import PortalShell from "../../components/portal/PortalShell";
import EmployerSharingScreen from "../../components/portal/b6pref/EmployerSharingScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerSharingPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <EmployerSharingScreen />
    </PortalShell>
  );
}
