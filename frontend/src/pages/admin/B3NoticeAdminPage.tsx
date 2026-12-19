// B3 — Applicant privacy notice (admin).
import PortalShell from "../../components/portal/PortalShell";
import NoticeAdminScreen from "../../components/portal/b3applicant/NoticeAdminScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3NoticeAdminPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <NoticeAdminScreen />
    </PortalShell>
  );
}
