// B6 — Messages (employer).
import PortalShell from "../../components/portal/PortalShell";
import EmployerMessagesScreen from "../../components/portal/b6emp/EmployerMessagesScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerMessagesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <EmployerMessagesScreen />
    </PortalShell>
  );
}
