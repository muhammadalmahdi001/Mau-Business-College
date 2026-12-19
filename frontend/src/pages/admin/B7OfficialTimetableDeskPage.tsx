// B7 — Official timetable (admin).
import PortalShell from "../../components/portal/PortalShell";
import OfficialTimetableDeskScreen from "../../components/portal/b7tvc/OfficialTimetableDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7OfficialTimetableDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <OfficialTimetableDeskScreen />
    </PortalShell>
  );
}
