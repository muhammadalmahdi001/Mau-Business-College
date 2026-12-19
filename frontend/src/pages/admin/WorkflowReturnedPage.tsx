// B2 — Sent back to me (admin).
import PortalShell from "../../components/portal/PortalShell";
import WorkflowReturnedScreen from "../../components/portal/b2workflow/WorkflowReturnedScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function WorkflowReturnedPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WorkflowReturnedScreen />
    </PortalShell>
  );
}
