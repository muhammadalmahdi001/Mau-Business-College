// B7 — ODeL monitoring and TVETS 05 (admin).
import PortalShell from "../../components/portal/PortalShell";
import OdelStandardsDeskScreen from "../../components/portal/b7tvc/OdelStandardsDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7OdelStandardsDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <OdelStandardsDeskScreen />
    </PortalShell>
  );
}
