// B3 — Correct my staff record (admin).
import PortalShell from "../../components/portal/PortalShell";
import RecordCorrectionScreen from "../../components/portal/b3hr/RecordCorrectionScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3RecordCorrectionPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RecordCorrectionScreen />
    </PortalShell>
  );
}
