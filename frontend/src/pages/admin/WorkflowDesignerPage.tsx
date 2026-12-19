// B2 — Workflow designer (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowDesignerScreen from "../../components/portal/b2workflow/WorkflowDesignerScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowDesignerPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowDesignerScreen />
    </PortalShell>
  );
}
