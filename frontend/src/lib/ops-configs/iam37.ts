// A37 IAM — staff MFA, observers, invitations, lifecycle, sign-out fan-out, external providers, abuse protection.
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const o = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField =>
  t(name, label, { optional: true, ...extra });
const cb = (name: string, label: string): OpsField => ({ name, label, type: "checkbox" });
const n = (name: string, label: string): OpsField => ({ name, label, type: "number" });
const dt = (name: string, label: string, optional = false): OpsField => ({
  name,
  label,
  type: "datetime",
  optional,
});
const id = (label = "ID") => t("id", label);
const list = (name: string, label: string): OpsField => ({ name, label, type: "list" });
export const iamLifecycleOps: OpsConfig = {
  base: "/registry-iam37",
  sections: [
    {
      title: "Two-step sign-in for course managers and assessors",
      code: "IAM005 · IAM007",
      actions: [
        { label: "Current policy", method: "GET", path: "/staff-mfa" },
        {
          label: "Set the policy",
          method: "POST",
          path: "/staff-mfa",
          help: "People in the chosen groups get a grace period, then must enrol before they can sign in.",
          fields: [
            cb("courseManagers", "Course managers"),
            cb("assessors", "Assessors"),
            n("graceDays", "Grace period (days)"),
          ],
        },
        {
          label: "Course managers and who lacks it",
          method: "GET",
          path: "/staff-mfa/course-managers",
        },
        { label: "Assessors without it", method: "GET", path: "/staff-mfa/assessors" },
      ],
    },
    {
      title: "Invitations",
      code: "IAM010",
      actions: [
        { label: "Invitations I sent", method: "GET", path: "/invitations" },
        {
          label: "Invite someone",
          method: "POST",
          path: "/invitations",
          help: "They get a 7-day, single-use link and choose their own password.",
          fields: [
            t("email", "E-mail"),
            t("role", "Role, e.g. OBSERVER or TRAINER"),
            o("note", "Note"),
          ],
        },
        {
          label: "Withdraw an invitation",
          method: "POST",
          path: "/invitations/:id/revoke",
          fields: [id("Invitation ID")],
        },
      ],
    },
    {
      title: "Observer and guest accounts",
      code: "IAM009",
      actions: [
        {
          label: "Give an observer access",
          method: "POST",
          path: "/observers/grants",
          help: "Scope course: one course outline. Scope student: attendance and enrolment progress of one learner. Max 365 days.",
          fields: [
            t("userId", "Observer account ID"),
            { name: "scope", label: "Scope", type: "select", options: ["course", "student"] },
            o("courseId", "Course ID"),
            o("studentId", "Learner ID"),
            dt("expiresAt", "Access ends"),
          ],
        },
        {
          label: "Withdraw access",
          method: "POST",
          path: "/observers/grants/:id/revoke",
          fields: [id("Grant ID")],
        },
        {
          label: "An observer's grants",
          method: "GET",
          path: "/observers/accounts/:id/grants",
          fields: [id("Observer account ID")],
        },
        { label: "(Observer) my grants", method: "GET", path: "/observer/my-grants" },
        {
          label: "(Observer) open a course",
          method: "GET",
          path: "/observer/course/:id",
          fields: [id("Course ID")],
        },
        {
          label: "(Observer) open a learner",
          method: "GET",
          path: "/observer/student/:id",
          fields: [id("Learner ID")],
        },
      ],
    },
    {
      title: "Joining and leaving",
      code: "IAM044 · IAM017",
      actions: [
        {
          label: "Start onboarding",
          method: "POST",
          path: "/lifecycle/:id/onboard",
          fields: [id("Account ID")],
        },
        {
          label: "Onboarding checklist",
          method: "GET",
          path: "/lifecycle/:id/onboarding",
          fields: [id("Account ID")],
        },
        {
          label: "Start offboarding",
          method: "POST",
          path: "/lifecycle/:id/offboard",
          help: "Ends sessions, archives the account and hands courses and tickets to the successor.",
          fields: [
            id("Account ID"),
            o("successorId", "Successor account ID"),
            o("reason", "Reason"),
          ],
        },
        {
          label: "Offboarding checklist",
          method: "GET",
          path: "/lifecycle/:id/offboarding",
          fields: [id("Account ID")],
        },
        {
          label: "Tick off a task",
          method: "POST",
          path: "/lifecycle/:id/task",
          fields: [
            id("Account ID"),
            { name: "kind", label: "List", type: "select", options: ["onboarding", "offboarding"] },
            t("key", "Task key"),
            cb("skip", "Skip instead of done"),
          ],
        },
        {
          label: "Recently recovered accounts (72-hour watch)",
          method: "GET",
          path: "/recovery-watch",
        },
      ],
    },
    {
      title: "Sign-out of integrated apps, abuse protection, external providers",
      code: "IAM029 · IAM028 · IAM019 · IAM035",
      actions: [
        { label: "Integrated apps", method: "GET", path: "/logout-targets" },
        {
          label: "Add an app",
          method: "POST",
          path: "/logout-targets",
          help: "Name the environment variable holding the shared secret, never the secret.",
          fields: [
            t("name", "Name"),
            t("url", "Sign-out URL (https)"),
            t("secretEnv", "Secret variable name"),
          ],
        },
        {
          label: "Switch an app on or off",
          method: "POST",
          path: "/logout-targets/:id/active",
          fields: [id("App ID"), cb("active", "Active")],
        },
        { label: "Delivery status", method: "GET", path: "/logout-targets/status" },
        {
          label: "Deliver waiting notices now",
          method: "POST",
          path: "/logout-targets/deliver-now",
        },
        {
          label: "Puzzle after repeated failed sign-ins",
          method: "POST",
          path: "/abuse-challenge/switch",
          fields: [cb("on", "Switch on")],
        },
        { label: "External identity providers", method: "GET", path: "/idp" },
        {
          label: "Register a provider",
          method: "POST",
          path: "/idp",
          help: "OpenID Connect. Group map can never grant a privileged role.",
          fields: [
            t("name", "Name"),
            t("issuer", "Issuer URL"),
            t("clientId", "Client ID"),
            t("clientSecretEnv", "Secret variable name"),
            t("authUrl", "Authorisation URL"),
            t("tokenUrl", "Token URL"),
            list("allowedDomains", "Allowed e-mail domains"),
            t("defaultRole", "Default role for new accounts, e.g. OBSERVER"),
            cb("autoProvision", "Create accounts for unknown people"),
          ],
        },
        {
          label: "Check the provider's discovery document",
          method: "POST",
          path: "/idp/:id/discover",
          fields: [id("Provider ID")],
        },
        {
          label: "Switch a provider on or off",
          method: "POST",
          path: "/idp/:id/enabled",
          fields: [id("Provider ID"), cb("enabled", "Enabled")],
        },
        {
          label: "Accounts linked to a user",
          method: "GET",
          path: "/idp/linked/:id",
          fields: [id("User ID")],
        },
        {
          label: "Unlink an external identity",
          method: "POST",
          path: "/idp/links/:id/unlink",
          fields: [id("Link ID")],
        },
      ],
    },
  ],
};
