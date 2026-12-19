// B2 — Leave desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrLeaveDeskScreen from "../../components/portal/b2hr/HrLeaveDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrLeaveDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrLeaveDeskScreen />
    </PortalShell>
  );
}
