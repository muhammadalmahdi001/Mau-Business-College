// A65 — My exam day (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyExamDayDesk } from "../../components/portal/exd65/ExdDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyExamDayDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyExamDayDesk />
    </PortalShell>
  );
}
