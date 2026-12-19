// B2 — Delegations (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowDelegationsScreen from "../../components/portal/b2workflow/WorkflowDelegationsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowDelegationsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowDelegationsScreen />
    </PortalShell>
  );
}
