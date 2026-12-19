// A65 — Certificate office (admin).
import PortalShell from "../../components/portal/PortalShell";
import { CertificateOfficeDesk } from "../../components/portal/crr65/CrrDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminCertificateOfficeDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CertificateOfficeDesk />
    </PortalShell>
  );
}
