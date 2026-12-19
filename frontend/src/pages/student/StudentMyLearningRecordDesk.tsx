// A65 — My learning record (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyLearningRecordDesk } from "../../components/portal/rep65/RepDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyLearningRecordDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyLearningRecordDesk />
    </PortalShell>
  );
}
