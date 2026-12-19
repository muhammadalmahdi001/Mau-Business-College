// A65 — Proctored exams (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ProctoringStaffDesk } from "../../components/portal/int65/IntDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminProctoringDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ProctoringStaffDesk />
    </PortalShell>
  );
}
