// A63 — Accessibility Tools (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { StaffAccessibilityDesk } from "../../components/portal/acc63/AccessibilityDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAccessibilityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffAccessibilityDesk />
    </PortalShell>
  );
}
