// A64 — Live Class Help (student).
import PortalShell from "../../components/portal/PortalShell";
import { LiveLearnerDesk } from "../../components/portal/liv64/LivDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentLiveClassHelp() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LiveLearnerDesk />
    </PortalShell>
  );
}
