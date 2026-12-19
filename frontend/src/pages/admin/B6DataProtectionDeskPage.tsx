// B6 — Data protection desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import DataProtectionDeskScreen from "../../components/portal/b6dpr/DataProtectionDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6DataProtectionDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <DataProtectionDeskScreen />
    </PortalShell>
  );
}
