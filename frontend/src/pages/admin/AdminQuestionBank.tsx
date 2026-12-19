// A61 — the examination office's question bank desk (QBN, /registry-qbn).
import PortalShell from "../../components/portal/PortalShell";
import QuestionBankDesk from "../../components/portal/qbank/QuestionBankDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminQuestionBank() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <QuestionBankDesk storeKey="admin" />
    </PortalShell>
  );
}
