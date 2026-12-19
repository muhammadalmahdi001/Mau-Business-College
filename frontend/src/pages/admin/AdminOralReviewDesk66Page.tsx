// A66 — Viva and simulation review (admin).
import PortalShell from "../../components/portal/PortalShell";
import { OralReviewDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminOralReviewDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <OralReviewDesk66 />
    </PortalShell>
  );
}
