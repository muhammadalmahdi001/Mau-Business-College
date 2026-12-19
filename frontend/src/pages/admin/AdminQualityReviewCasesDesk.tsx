// A65 — Quality reviews (admin).
import PortalShell from "../../components/portal/PortalShell";
import { QualityReviewDesk } from "../../components/portal/qrv65/QrvDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminQualityReviewCasesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QualityReviewDesk />
    </PortalShell>
  );
}
