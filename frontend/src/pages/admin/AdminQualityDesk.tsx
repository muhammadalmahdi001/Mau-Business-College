// A61 — the quality desk for admin staff (QA, /registry-qa).
import PortalShell from "../../components/portal/PortalShell";
import QualityDesk from "../../components/portal/qa/QualityDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminQualityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QualityDesk storeKey="admin" manage={true} />
    </PortalShell>
  );
}
