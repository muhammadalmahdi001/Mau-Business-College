// A65 — Data ownership (admin).
import PortalShell from "../../components/portal/PortalShell";
import { DataOwnershipDesk } from "../../components/portal/gov65/GovDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminDataOwnershipDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <DataOwnershipDesk />
    </PortalShell>
  );
}
