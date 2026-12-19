// A65 — When can I see my answers? (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyReviewRulesDesk } from "../../components/portal/gbd65/GbdDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyReviewRulesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyReviewRulesDesk />
    </PortalShell>
  );
}
