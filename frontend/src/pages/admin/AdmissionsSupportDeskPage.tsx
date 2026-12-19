// B2 — Applicant help desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsSupportDeskScreen from "../../components/portal/b2applicant/AdmissionsSupportDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsSupportDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsSupportDeskScreen />
    </PortalShell>
  );
}
