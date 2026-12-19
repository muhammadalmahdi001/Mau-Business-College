// B6 — Placement completion review (admin).
import PortalShell from "../../components/portal/PortalShell";
import CompletionReviewScreen from "../../components/portal/b6emp/CompletionReviewScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6CompletionReviewPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CompletionReviewScreen />
    </PortalShell>
  );
}
