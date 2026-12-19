// A65 — Feedback and quality (admin).
import PortalShell from "../../components/portal/PortalShell";
import { FeedbackQualityDesk } from "../../components/portal/fdb65/FdbDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminFeedbackQualityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <FeedbackQualityDesk />
    </PortalShell>
  );
}
