// A64 — Phone and Offline (student).
import PortalShell from "../../components/portal/PortalShell";
import { LearnerMobileDesk } from "../../components/portal/mob64/MobileDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMobileDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LearnerMobileDesk />
    </PortalShell>
  );
}
