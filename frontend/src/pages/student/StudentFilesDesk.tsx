// A64 — Files and Study Help (student).
import PortalShell from "../../components/portal/PortalShell";
import { FilLearnerDesk } from "../../components/portal/fil64/FilDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentFilesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <FilLearnerDesk />
    </PortalShell>
  );
}
