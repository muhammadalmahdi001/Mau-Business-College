// A64 — My Business Lab (student).
import PortalShell from "../../components/portal/PortalShell";
import { LabLearnerDesk } from "../../components/portal/vbl64/VblDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentLabDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LabLearnerDesk />
    </PortalShell>
  );
}
