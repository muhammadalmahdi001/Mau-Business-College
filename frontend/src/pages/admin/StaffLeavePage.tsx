// B2 — My leave (admin).
import PortalShell from "../../components/portal/PortalShell";
import StaffLeaveScreen from "../../components/portal/b2hr/StaffLeaveScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function StaffLeavePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffLeaveScreen />
    </PortalShell>
  );
}
