// B7 — Equality information (student).
import PortalShell from "../../components/portal/PortalShell";
import StudentEqualityScreen from "../../components/portal/b7qa/StudentEqualityScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B7StudentEqualityPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentEqualityScreen />
    </PortalShell>
  );
}
