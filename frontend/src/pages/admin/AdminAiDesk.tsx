// A62 AI — the AI content and review desk for admins (/registry-ai46).
import PortalShell from "../../components/portal/PortalShell";
import AiDesk from "../../components/portal/ai62/AiDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAiDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AiDesk />
    </PortalShell>
  );
}
