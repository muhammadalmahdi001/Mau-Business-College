// A64 — Enrolment Operations Desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import { EnrolmentOfficeDesk } from "../../components/portal/enr64/EnrDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminEnrolmentDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <EnrolmentOfficeDesk />
    </PortalShell>
  );
}
