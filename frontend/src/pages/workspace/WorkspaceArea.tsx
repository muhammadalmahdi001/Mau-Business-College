// The generic "All Features" workspace was removed for every user: it listed raw register codes and every
// feature regardless of role. Old links and bookmarks land on the portal dashboard instead.
import { Navigate } from "react-router-dom";

type Portal = "student" | "trainer" | "admin";
export const workspaceLinks = (_p: Portal): { to: string; label: string }[] => [];

export default function WorkspaceArea({ portal }: { portal: Portal }) {
  return <Navigate to={`/${portal}/dashboard`} replace />;
}
