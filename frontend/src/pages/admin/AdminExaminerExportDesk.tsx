// A65 — Export for my review (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ExaminerExportDesk } from "../../components/portal/xex65/XexDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExaminerExportDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExaminerExportDesk />
    </PortalShell>
  );
}
