// B3 — Applicant messages (admin).
import PortalShell from "../../components/portal/PortalShell";
import CommsComposerScreen from "../../components/portal/b3applicant/CommsComposerScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3CommsComposerPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CommsComposerScreen />
    </PortalShell>
  );
}
