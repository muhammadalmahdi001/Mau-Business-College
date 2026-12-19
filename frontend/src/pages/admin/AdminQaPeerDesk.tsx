// A64 — Peer Review and Changes (admin).
import PortalShell from "../../components/portal/PortalShell";
import { QaOfficeDesk } from "../../components/portal/qa64/QaDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminQaPeerDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QaOfficeDesk />
    </PortalShell>
  );
}
