// A66 — AI uses, reviews and incidents (admin).
import PortalShell from "../../components/portal/PortalShell";
import { PrivacyRegisterDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPrivacyRegisterDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PrivacyRegisterDesk66 />
    </PortalShell>
  );
}
