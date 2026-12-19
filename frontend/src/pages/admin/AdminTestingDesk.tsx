// A62 TST — the testing desk for administrators, QA and auditors (/registry-tst45, /registry-tst46).
import PortalShell from "../../components/portal/PortalShell";
import TestingDesk from "../../components/portal/testing/TestingDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminTestingDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <TestingDesk />
    </PortalShell>
  );
}
