// B2 — Workflow versions (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowVersionsScreen from "../../components/portal/b2workflow/WorkflowVersionsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowVersionsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowVersionsScreen />
    </PortalShell>
  );
}
