// B3 — Duplicate applicants (admin).
import PortalShell from "../../components/portal/PortalShell";
import DuplicatesScreen from "../../components/portal/b3applicant/DuplicatesScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3DuplicatesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <DuplicatesScreen />
    </PortalShell>
  );
}
