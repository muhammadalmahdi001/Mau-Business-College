// A66 — Migration check (admin).
import PortalShell from "../../components/portal/PortalShell";
import { MigrationDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMigrationDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <MigrationDesk66 />
    </PortalShell>
  );
}
