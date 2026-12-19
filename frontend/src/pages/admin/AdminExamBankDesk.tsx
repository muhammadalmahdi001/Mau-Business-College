// A65 — Question bank and exams (admin).
import PortalShell from "../../components/portal/PortalShell";
import { QuestionBankAdminDesk } from "../../components/portal/qbk65/QbkDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExamBankDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QuestionBankAdminDesk />
    </PortalShell>
  );
}
