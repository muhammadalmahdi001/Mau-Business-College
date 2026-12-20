import { I } from "../ui/icons";

export interface NavItem {
  to: string;
  label: string;
  icon: (p: any) => JSX.Element;
  perm?: string[];
  feature?: string;
  keywords?: string;
}
export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    title: "Workspace",
    items: [
      { to: "/", label: "Home", icon: I.home, keywords: "dashboard overview start" },
      {
        to: "/assistant",
        label: "Assistant",
        icon: I.chat,
        perm: ["chat.use"],
        keywords: "chat ask question conversation",
      },
      {
        to: "/knowledge",
        label: "Knowledge",
        icon: I.book,
        perm: ["knowledge.read"],
        keywords: "library policies handbook search sources",
      },
      {
        to: "/documents",
        label: "Documents",
        icon: I.doc,
        perm: ["doc.use"],
        keywords: "files upload read summarise translate extract",
      },
      { to: "/office", label: "Records and notices", icon: I.doc, perm: ["ins.manage"], keywords: "records fees programmes calendar faq announcements approve glossary" },
      { to: "/desk", label: "Help desk", icon: I.chat, perm: ["ins.use"], keywords: "registrar library ict support request ticket office fees exams" },
      { to: "/decisions", label: "Decisions", icon: I.chat, perm: ["ins.manage"], keywords: "options compare choose" },
      { to: "/processes", label: "Request types", icon: I.chat, perm: ["ins.manage"], keywords: "workflow approval steps" },
      { to: "/reports", label: "Reports", icon: I.chat, perm: ["intg.read"], keywords: "activity usage portal" },
      { to: "/signing", label: "Signing check", icon: I.chat, perm: ["intg.admin"], keywords: "hmac signature connector" },
      { to: "/role-map", label: "Portal roles", icon: I.chat, perm: ["intg.read"], keywords: "sso mapping" },
      { to: "/role-changes", label: "Role changes", icon: I.chat, perm: ["intg.read"], keywords: "sso sync history blocked" },
      { to: "/imports", label: "Import records", icon: I.chat, perm: ["ins.manage"], keywords: "csv spreadsheet upload bulk" },
      { to: "/cases", label: "Requests", icon: I.chat, perm: ["ins.use"], keywords: "case task application approval process" },
      { to: "/privacy", label: "My privacy", icon: I.shield, keywords: "consent data erase delete prompt history policies agree" },
    ],
  },
  {
    title: "Work",
    items: [
      {
        to: "/learning",
        label: "Learning",
        icon: I.cap,
        perm: ["edu.use"],
        keywords: "courses tutor study practice mastery teaching",
      },
      {
        to: "/research",
        label: "Research",
        icon: I.flask,
        perm: ["res.use"],
        keywords: "projects proposal literature evidence thesis",
      },
      {
        to: "/analysis",
        label: "Data analysis",
        icon: I.chart,
        perm: ["ana.use"],
        keywords: "datasets statistics charts sql dashboards finance",
      },
    ],
  },
  {
    title: "Control room",
    items: [
      { to: "/control", label: "Overview", icon: I.chart, perm: ["adm.use"], keywords: "dashboard usage cost speed problems health audit" },
      { to: "/control/people", label: "People and roles", icon: I.users, perm: ["adm.use"], keywords: "accounts users roles permissions suspend invite" },
      { to: "/control/ai", label: "AI models and quality", icon: I.cpu, perm: ["adm.use"], keywords: "providers models keys prompts evaluation tests" },
      { to: "/control/modules", label: "Modules and features", icon: I.server, perm: ["adm.use"], keywords: "switch on off activate deactivate rollout" },
      { to: "/control/content", label: "Content and reports", icon: I.book, perm: ["adm.use"], keywords: "library documents moderation reports feedback ratings archive" },
      { to: "/control/safeguards", label: "Logs, backups, maintenance", icon: I.alert, perm: ["adm.use"], keywords: "logs backups restore maintenance downtime" },
      { to: "/control/settings", label: "Settings and reports", icon: I.cpu, perm: ["adm.use"], keywords: "configuration export import weekly report" },
      { to: "/control/readiness", label: "Release readiness", icon: I.check, perm: ["adm.use"], keywords: "register features dependencies blockers" },
    ],
  },
  {
    title: "Platform",
    items: [
      { to: "/security", label: "Security and privacy", icon: I.shield, perm: ["sec.officer"], keywords: "alerts incidents access review retention holds consent policies providers erasure" },
      { to: "/agents", label: "Agents", icon: I.cpu, perm: ["agt.use"], keywords: "automation tasks approvals schedules runs workflows" },
      { to: "/connections", label: "Connections", icon: I.link, perm: ["intg.read"], keywords: "portal lms library helpdesk sync outbox webhooks notifications health" },
    ],
  },
  {
    title: "Operations",
    items: [
      { to: "/ops", label: "Operations", icon: I.server, perm: ["ops.read"], keywords: "monitoring performance alerts logs resources" },
      { to: "/ops/servers", label: "Servers and database", icon: I.server, perm: ["ops.read"], keywords: "scaling nodes packages migrations" },
      { to: "/ops/release", label: "Recovery and release", icon: I.flask, perm: ["ops.read"], keywords: "disaster recovery deployment load test go live readiness" },
    ],
  },
  {
    title: "Platform core",
    items: [
      {
        to: "/admin",
        label: "Platform",
        icon: I.server,
        perm: ["platform.read"],
        keywords: "health services jobs configuration audit maintenance",
      },
      {
        to: "/admin/models",
        label: "Models",
        icon: I.cpu,
        perm: ["models.admin"],
        keywords: "providers language models huggingface cost",
      },
      {
        to: "/admin/people",
        label: "People & access",
        icon: I.users,
        perm: ["platform.read"],
        keywords: "users roles tenants",
      },
    ],
  },
];

export const ACCOUNT: NavItem = {
  to: "/account",
  label: "My account",
  icon: I.user,
  keywords: "preferences sessions memory",
};
