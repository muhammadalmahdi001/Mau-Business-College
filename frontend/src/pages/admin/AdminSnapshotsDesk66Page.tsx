// A66 — Assessment snapshots (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SnapshotsDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSnapshotsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SnapshotsDesk66 />
    </PortalShell>
  );
}
