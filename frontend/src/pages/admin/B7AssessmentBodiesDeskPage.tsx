// B7 — Candidates and assessors (admin).
import PortalShell from "../../components/portal/PortalShell";
import AssessmentBodiesDeskScreen from "../../components/portal/b7tvc/AssessmentBodiesDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7AssessmentBodiesDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AssessmentBodiesDeskScreen />
    </PortalShell>
  );
}
