// A63 — Accessibility for Me (student).
import PortalShell from "../../components/portal/PortalShell";
import { LearnerAccessDesk } from "../../components/portal/acc63/AccessibilityDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentAccessibilityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <LearnerAccessDesk />
    </PortalShell>
  );
}
