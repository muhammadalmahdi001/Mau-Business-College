// A66 — Joining and leaving checklists (admin).
import PortalShell from "../../components/portal/PortalShell";
import { LifecycleDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminLifecycleDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <LifecycleDesk66 />
    </PortalShell>
  );
}
