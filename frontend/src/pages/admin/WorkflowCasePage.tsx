// B2 — Request cases (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowCaseScreen from "../../components/portal/b2workflow/WorkflowCaseScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowCasePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowCaseScreen />
    </PortalShell>
  );
}
