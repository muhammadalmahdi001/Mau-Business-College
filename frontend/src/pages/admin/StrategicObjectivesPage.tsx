// B2 — Strategic objectives (admin).
import PortalShell from "../../components/portal/PortalShell";
import StrategicObjectivesScreen from "../../components/portal/b2governance/StrategicObjectivesScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function StrategicObjectivesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StrategicObjectivesScreen />
    </PortalShell>
  );
}
