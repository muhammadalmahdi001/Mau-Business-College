// B2 — My approvals (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowApprovalsScreen from "../../components/portal/b2workflow/WorkflowApprovalsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowApprovalsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowApprovalsScreen />
    </PortalShell>
  );
}
