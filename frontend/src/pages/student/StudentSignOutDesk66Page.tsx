// A66 — Sign out (student).
import PortalShell from "../../components/portal/PortalShell";
import { SignOutDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentSignOutDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <SignOutDesk66 />
    </PortalShell>
  );
}
