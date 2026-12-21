// Sidebar entries nobody should see, whatever their role: testing tools, duplicates of the header's Sign out,
// links to pages that do not exist, and the removed "All Features" workspace.
const HIDDEN = new Set([
  "workspace",
  "acceptance-testing",
  "sign-out-desk",
  "quality-reviews", // /trainer/quality-reviews has no page
]);
export const isHiddenNav = (to: string): boolean => {
  const parts = to.split("/").filter(Boolean);
  if (parts[0] === "admin") return parts[1] === "workspace";
  return HIDDEN.has(parts[1] ?? "");
};
