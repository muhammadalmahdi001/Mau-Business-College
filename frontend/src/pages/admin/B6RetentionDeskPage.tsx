// B6 — Attachment and counselling retention (admin).
import PortalShell from "../../components/portal/PortalShell";
import RetentionDeskScreen from "../../components/portal/b6ret/RetentionDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6RetentionDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RetentionDeskScreen />
    </PortalShell>
  );
}
