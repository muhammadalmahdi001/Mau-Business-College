// B3 — Policy approvals (admin).
import PortalShell from "../../components/portal/PortalShell";
import PolicyApprovalsScreen from "../../components/portal/b3workflow/PolicyApprovalsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3PolicyApprovalsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PolicyApprovalsScreen />
    </PortalShell>
  );
}
