import { A19_LINKS } from "./a19-links";
// A18 — navigation entries for the quality, examiner, enrolment and compliance-mapping screens.
// PortalShell hides any entry the signed-in role may not open, so every page can include the whole list.
export const A18_LINKS = [
  { to: "/admin/quality-reviews", label: "Quality Reviews" },
  { to: "/admin/compliance-mapping", label: "Compliance Mapping & Gaps" },
  { to: "/admin/examiners", label: "External Examiners" },
  { to: "/admin/enrolment-requests", label: "Enrolment Requests" },
  ...A19_LINKS, // A19
];
