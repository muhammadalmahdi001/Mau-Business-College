// A65 — Learner support (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SupportTeamDesk } from "../../components/portal/wel65/WelDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminLearnerSupportDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SupportTeamDesk />
    </PortalShell>
  );
}
