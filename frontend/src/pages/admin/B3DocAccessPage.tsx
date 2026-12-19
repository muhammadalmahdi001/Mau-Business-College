// B3 — HR document access (admin).
import PortalShell from "../../components/portal/PortalShell";
import DocAccessScreen from "../../components/portal/b3hr/DocAccessScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3DocAccessPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <DocAccessScreen />
    </PortalShell>
  );
}
