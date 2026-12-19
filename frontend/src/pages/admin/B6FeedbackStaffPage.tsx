// B6 — Employer feedback on trainees (admin).
import PortalShell from "../../components/portal/PortalShell";
import FeedbackStaffScreen from "../../components/portal/b6emp/FeedbackStaffScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6FeedbackStaffPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <FeedbackStaffScreen />
    </PortalShell>
  );
}
