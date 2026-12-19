// A65 — Question quality (admin).
import PortalShell from "../../components/portal/PortalShell";
import { QuestionQualityDesk } from "../../components/portal/qbn65/QbnDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminQuestionQualityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QuestionQualityDesk />
    </PortalShell>
  );
}
