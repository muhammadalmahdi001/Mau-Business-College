// A66 — AI and privacy choices (student).
import PortalShell from "../../components/portal/PortalShell";
import { PrivacyRegisterDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentPrivacyRegisterDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PrivacyRegisterDesk66 />
    </PortalShell>
  );
}
