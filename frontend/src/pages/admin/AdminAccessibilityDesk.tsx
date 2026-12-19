// A63 — Accessibility and Inclusion (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AdminAccessDeskBody } from "../../components/portal/acc63/AccessibilityDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAccessibilityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdminAccessDeskBody />
    </PortalShell>
  );
}
