// B2 — Approval thresholds (admin).
import PortalShell from "../../components/portal/PortalShell";
import ApprovalThresholdsScreen from "../../components/portal/b2workflow/ApprovalThresholdsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function ApprovalThresholdsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ApprovalThresholdsScreen />
    </PortalShell>
  );
}
