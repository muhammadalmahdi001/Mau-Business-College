// A19 — navigation entries for the screens added in this batch. Spread into A18_LINKS (a18-links.ts), which most admin pages already include.
// PortalShell hides any entry the signed-in role may not open.
export const A19_LINKS = [
  { to: "/admin/access-review", label: "User Access Review" },
  { to: "/admin/content-catalogue", label: "Content Catalogue" }, // A26
  { to: "/admin/support-analytics", label: "Learning Support Analytics" }, // A28
  { to: "/admin/record-exchange", label: "Record Exchange" }, // A29
  { to: "/admin/counsellor-queue", label: "Counselling & Accommodations" }, // A24
  { to: "/admin/live-control", label: "Live Class Control Room" }, // live class cohorts are created here
];
