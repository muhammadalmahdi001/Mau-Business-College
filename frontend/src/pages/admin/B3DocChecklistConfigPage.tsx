// B3 — Document checklist (admin).
import PortalShell from "../../components/portal/PortalShell";
import DocChecklistConfigScreen from "../../components/portal/b3applicant/DocChecklistConfigScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3DocChecklistConfigPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <DocChecklistConfigScreen />
    </PortalShell>
  );
}
