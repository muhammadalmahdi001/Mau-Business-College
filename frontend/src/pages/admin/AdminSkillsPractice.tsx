// A64 — Skills Practice (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SkillsAdminDesk } from "../../components/portal/skl64/SklDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSkillsPractice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SkillsAdminDesk />
    </PortalShell>
  );
}
