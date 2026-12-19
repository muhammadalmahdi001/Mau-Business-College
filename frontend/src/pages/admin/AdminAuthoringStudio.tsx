// A62 CNT — the lesson authoring studio for administrators and quality staff (/registry-cnt43).
import PortalShell from "../../components/portal/PortalShell";
import AuthoringStudio from "../../components/portal/authoring/AuthoringStudio";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAuthoringStudio() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AuthoringStudio admin={true} storeKey="admin" />
    </PortalShell>
  );
}
