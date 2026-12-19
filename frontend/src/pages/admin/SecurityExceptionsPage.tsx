// B2 — Security exceptions (admin).
import PortalShell from "../../components/portal/PortalShell";
import SecurityExceptionsScreen from "../../components/portal/b2governance/SecurityExceptionsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function SecurityExceptionsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SecurityExceptionsScreen />
    </PortalShell>
  );
}
