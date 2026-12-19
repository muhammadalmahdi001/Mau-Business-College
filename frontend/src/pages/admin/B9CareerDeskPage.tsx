// B9 — B9CareerDeskPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b9/CareerDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B9CareerDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
