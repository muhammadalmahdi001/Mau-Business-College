// A64 — Grades and Results Office (admin).
import PortalShell from "../../components/portal/PortalShell";
import { GradingOfficeDesk } from "../../components/portal/grd64/GrdDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminGradingOffice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <GradingOfficeDesk />
    </PortalShell>
  );
}
