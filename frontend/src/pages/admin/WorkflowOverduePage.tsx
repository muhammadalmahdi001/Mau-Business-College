// B2 — Overdue approvals (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowOverdueScreen from "../../components/portal/b2workflow/WorkflowOverdueScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowOverduePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowOverdueScreen />
    </PortalShell>
  );
}
