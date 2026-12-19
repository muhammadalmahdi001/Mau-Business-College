// B7 — Attachment assurance (admin).
import PortalShell from "../../components/portal/PortalShell";
import AttachmentAssuranceDeskScreen from "../../components/portal/b7att/AttachmentAssuranceDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7AttachmentAssuranceDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AttachmentAssuranceDeskScreen />
    </PortalShell>
  );
}
