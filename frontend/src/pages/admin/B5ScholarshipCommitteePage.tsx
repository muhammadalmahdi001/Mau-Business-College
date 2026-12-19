// B5 — Scholarship committee (admin).
import PortalShell from "../../components/portal/PortalShell";
import ScholarshipCommitteeScreen from "../../components/portal/b5std/ScholarshipCommitteeScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B5ScholarshipCommitteePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ScholarshipCommitteeScreen />
    </PortalShell>
  );
}
