// B4 — Breach notification assessment (admin).
import PortalShell from "../../components/portal/PortalShell";
import NotificationAssessmentScreen from "../../components/portal/b4dpr/NotificationAssessmentScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B4NotificationAssessmentPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <NotificationAssessmentScreen />
    </PortalShell>
  );
}
