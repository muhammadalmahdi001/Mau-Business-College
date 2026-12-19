// A63 — My AI Helpers (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyAiDesk } from "../../components/portal/ait63/AiTrustDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentAiTrustDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyAiDesk />
    </PortalShell>
  );
}
