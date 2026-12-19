// B6 — Surveys (student).
import PortalShell from "../../components/portal/PortalShell";
import SurveyTaker from "../../components/portal/b6srv/SurveyTaker";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B6StudentSurveysPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <SurveyTaker />
    </PortalShell>
  );
}
