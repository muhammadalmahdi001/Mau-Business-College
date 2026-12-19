// B5 — Scholarships (student).
import PortalShell from "../../components/portal/PortalShell";
import StudentScholarshipsScreen from "../../components/portal/b5std/StudentScholarshipsScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B5StudentScholarshipsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <StudentScholarshipsScreen />
    </PortalShell>
  );
}
