// A66 — Badge studio (admin).
import PortalShell from "../../components/portal/PortalShell";
import { BadgeStudioDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminBadgeStudioDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BadgeStudioDesk66 />
    </PortalShell>
  );
}
