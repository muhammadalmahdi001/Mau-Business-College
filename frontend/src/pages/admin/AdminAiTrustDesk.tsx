// A63 — AI Trust and Safety (admin).
import PortalShell from "../../components/portal/PortalShell";
import { StaffAiDesk } from "../../components/portal/ait63/AiTrustDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAiTrustDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffAiDesk />
    </PortalShell>
  );
}
