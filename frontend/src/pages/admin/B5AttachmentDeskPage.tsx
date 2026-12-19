// B5 — Attachment desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import AttachmentDeskScreen from "../../components/portal/b5att/AttachmentDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B5AttachmentDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AttachmentDeskScreen />
    </PortalShell>
  );
}
