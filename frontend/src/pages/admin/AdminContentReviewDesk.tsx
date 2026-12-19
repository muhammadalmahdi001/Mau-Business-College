// A65 — Content review (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ContentReviewAdminDesk } from "../../components/portal/cnt65/CntDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminContentReviewDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ContentReviewAdminDesk />
    </PortalShell>
  );
}
