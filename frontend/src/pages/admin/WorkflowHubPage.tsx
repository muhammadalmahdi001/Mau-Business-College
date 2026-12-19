// B2 — Workflow desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowHubScreen from "../../components/portal/b2workflow/WorkflowHubScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowHubPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowHubScreen />
    </PortalShell>
  );
}
