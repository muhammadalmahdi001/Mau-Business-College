import type { Route } from "../router";
import { AdminDashboardPage, QualityPage, SecurityPage, StoragePage } from "./AdminPages";
import { CapacityPage, CoordinatorDashboardPage, ReportsPage, SlaPage } from "./CoordinatorPages";

export const ROUTES: Record<string, Route[]> = {
  coordinator: [
    { pattern: "/dash", render: () => <CoordinatorDashboardPage /> },
    { pattern: "/dash/capacity", render: () => <CapacityPage /> },
    { pattern: "/dash/sla", render: () => <SlaPage /> },
    { pattern: "/dash/reports", render: () => <ReportsPage /> },
  ],
  admin: [
    { pattern: "/dash", render: () => <AdminDashboardPage /> },
    { pattern: "/dash/security", render: () => <SecurityPage /> },
    { pattern: "/dash/storage", render: () => <StoragePage /> },
    { pattern: "/dash/quality", render: () => <QualityPage /> },
  ],
};

export const TITLES: Record<string, string> = {
  "/dash/capacity": "cp.title",
  "/dash/sla": "sla.title",
  "/dash/reports": "rp.title",
  "/dash/security": "sc.title",
  "/dash/storage": "st.title",
  "/dash/quality": "qa.title",
};
