// A65 — Competencies (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AdminCompetencyAdminDesk } from "../../components/portal/cmy65/CmyDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminCompetencyCatalogueDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdminCompetencyAdminDesk />
    </PortalShell>
  );
}
