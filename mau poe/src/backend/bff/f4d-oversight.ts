import { adminDashboard, qualityView, securityView, storageView } from "./f4d/admin";
import {
  capacityPlan,
  coordinatorDashboard,
  exportReport,
  reportsIndex,
  slaReport,
} from "./f4d/coordinator";
import { dispatch, type RouteModule } from "./dash-kit";
import type { NavEntry, Persona } from "./personas";

/** Stream D: programme coordination and system oversight. Role checks live in the loaders. */
export const NAV_F4: Partial<Record<Persona, NavEntry[]>> = {
  coordinator: [
    { id: "dash", route: "/dash", icon: "chart-bars", labelKey: "nav4d.dash", since: "F4" },
    {
      id: "capacity",
      route: "/dash/capacity",
      icon: "layers",
      labelKey: "nav4d.capacity",
      since: "F4",
      after: "assessors",
    },
    {
      id: "sla",
      route: "/dash/sla",
      icon: "clock",
      labelKey: "nav4d.sla",
      since: "F4",
      after: "capacity",
    },
    {
      id: "reports",
      route: "/dash/reports",
      icon: "file",
      labelKey: "nav4d.reports",
      since: "F4",
      after: "sla",
    },
  ],
  admin: [
    { id: "dash", route: "/dash", icon: "chart-bars", labelKey: "nav4d.dash", since: "F4" },
    {
      id: "security",
      route: "/dash/security",
      icon: "shield",
      labelKey: "nav4d.security",
      since: "F4",
      after: "audit",
    },
    {
      id: "storage",
      route: "/dash/storage",
      icon: "file",
      labelKey: "nav4d.storage",
      since: "F4",
      after: "security",
    },
    {
      id: "quality",
      route: "/dash/quality",
      icon: "check-circle",
      labelKey: "nav4d.quality",
      since: "F4",
      after: "storage",
    },
  ],
};

export const routes: RouteModule = (input) =>
  dispatch(input, [
    ["GET", "/dash/coordinator", ({ input: i }) => coordinatorDashboard(i.c)],
    ["GET", "/dash/coordinator/capacity", ({ input: i }) => capacityPlan(i.c)],
    ["GET", "/dash/coordinator/sla", ({ input: i }) => slaReport(i.c)],
    ["GET", "/dash/coordinator/reports", ({ input: i }) => reportsIndex(i.c)],
    [
      "GET",
      "/dash/coordinator/export/:kind",
      ({ params, input: i }) => exportReport(i.c, params.kind),
    ],
    ["GET", "/dash/admin", ({ input: i }) => adminDashboard(i.c)],
    ["GET", "/dash/admin/security", ({ input: i }) => securityView(i.c, i.query)],
    ["GET", "/dash/admin/storage", ({ input: i }) => storageView(i.c)],
    ["GET", "/dash/admin/quality", ({ input: i }) => qualityView(i.c)],
  ]);
