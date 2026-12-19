// A65 — My documents (student).
import PortalShell from "../../components/portal/PortalShell";
import { MyDocumentsDesk } from "../../components/portal/cdk65/CdkDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyDocumentsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <MyDocumentsDesk />
    </PortalShell>
  );
}
