// A66 — Learning path viewer (admin).
import PortalShell from "../../components/portal/PortalShell";
import { StaffPathDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPathViewerDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffPathDesk66 />
    </PortalShell>
  );
}
