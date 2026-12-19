// B7 — Counselling casework (admin).
import PortalShell from "../../components/portal/PortalShell";
import CounsellingCaseworkDeskScreen from "../../components/portal/b7cnl/CounsellingCaseworkDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7CounsellingCaseworkDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CounsellingCaseworkDeskScreen />
    </PortalShell>
  );
}
