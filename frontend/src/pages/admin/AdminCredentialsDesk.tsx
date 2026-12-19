// A65 — Credentials and documents (admin).
import PortalShell from "../../components/portal/PortalShell";
import { CredentialsDesk } from "../../components/portal/cdk65/CdkDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminCredentialsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CredentialsDesk />
    </PortalShell>
  );
}
