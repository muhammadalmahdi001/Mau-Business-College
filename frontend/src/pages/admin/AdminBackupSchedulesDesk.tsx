// A65 — Backup schedules (admin).
import PortalShell from "../../components/portal/PortalShell";
import { BackupSchedulesDesk } from "../../components/portal/bkp65/BkpDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminBackupSchedulesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BackupSchedulesDesk />
    </PortalShell>
  );
}
