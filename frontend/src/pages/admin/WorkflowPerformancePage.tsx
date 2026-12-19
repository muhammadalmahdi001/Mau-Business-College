// B2 — Approval performance (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowPerformanceScreen from "../../components/portal/b2workflow/WorkflowPerformanceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowPerformancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowPerformanceScreen />
    </PortalShell>
  );
}
