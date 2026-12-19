// A65 — Give feedback (student).
import PortalShell from "../../components/portal/PortalShell";
import { FeedbackLearnerDesk } from "../../components/portal/fdb65/FdbDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentGiveFeedback() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <FeedbackLearnerDesk />
    </PortalShell>
  );
}
