// A64 — Assignments and Marking (admin).
import PortalShell from "../../components/portal/PortalShell";
import { StaffAssignmentsDesk } from "../../components/portal/asn64/StaffDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAssignmentsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffAssignmentsDesk />
    </PortalShell>
  );
}
