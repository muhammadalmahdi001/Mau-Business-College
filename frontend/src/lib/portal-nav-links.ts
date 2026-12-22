import { adminLinks } from "../pages/admin/adminLinks";
import { studentLinks } from "../pages/student/studentLinks";
import { trainerLinks } from "../pages/trainer/trainerLinks";
import { A18_LINKS } from "./a18-links";
import { mergeNavLinks, type NavEntry } from "./nav-links";
import type { NavPortal } from "./nav-groups";

type RolePortal = Exclude<NavPortal, "other">;

const sharedLinks: Record<RolePortal, NavEntry[]> = {
  admin: mergeNavLinks(adminLinks, A18_LINKS),
  trainer: trainerLinks,
  student: studentLinks,
};

export function portalNavLinks(portal: RolePortal, pageLinks: NavEntry[]): NavEntry[] {
  return mergeNavLinks(pageLinks, sharedLinks[portal]);
}
