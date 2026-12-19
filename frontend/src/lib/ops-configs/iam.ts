// A36 — identity and access (IAM013–IAM045, SEC052).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const o = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField =>
  t(name, label, { optional: true, ...extra });
const n = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "number",
  ...extra,
});
const cb = (name: string, label: string): OpsField => ({ name, label, type: "checkbox" });
const uid = (label = "User ID") => t("id", label);
const DELEGABLE = "unlock_account, reset_password, activate_account, view_login_history";
export const iamAdminOps: OpsConfig = {
  base: "/registry-iam",
  sections: [
    {
      title: "Verification and two-step sign-in",
      code: "IAM013 · IAM018 · SEC052",
      actions: [
        {
          label: "Require verified e-mail to sign in",
          method: "POST",
          path: "/email/required",
          fields: [cb("on", "Required")],
        },
        { label: "How many are unverified", method: "GET", path: "/email/unverified" },
        { label: "Admin two-step enforcement", method: "GET", path: "/mfa/enforcement" },
        {
          label: "Set enforcement",
          method: "POST",
          path: "/mfa/enforcement",
          help: "After the grace period, administrator accounts are asked to set up two-step sign-in at their next sign-in.",
          fields: [cb("enforced", "Enforce"), n("graceDays", "Grace period (days, 0–90)")],
        },
        { label: "Administrators without two-step", method: "GET", path: "/mfa/missing" },
        { label: "Remind them", method: "POST", path: "/mfa/remind" },
      ],
    },
    {
      title: "Sessions and sign-in policy",
      code: "IAM021 · IAM022 · IAM037",
      actions: [
        { label: "Session limit", method: "GET", path: "/sessions/limit" },
        {
          label: "Set the session limit",
          method: "POST",
          path: "/sessions/limit",
          fields: [n("maxSessions", "Devices allowed (1–20)")],
        },
        { label: "Who is near the limit", method: "GET", path: "/sessions/usage" },
        {
          label: "End all of someone's sessions",
          method: "POST",
          path: "/sessions/admin-end/:id",
          fields: [uid()],
        },
        { label: "Password policy", method: "GET", path: "/password-policy" },
        {
          label: "Change the password policy",
          method: "POST",
          path: "/password-policy",
          help: "Minimum length 8–64, character classes 2–4, maximum age in days (0 = never).",
          fields: [
            n("minLength", "Minimum length", { optional: true }),
            n("minClasses", "Character classes", { optional: true }),
            n("maxAgeDays", "Maximum age (days)", { optional: true }),
            n("blockReuse", "Block reuse", { optional: true }),
          ],
        },
        { label: "Back to defaults", method: "POST", path: "/password-policy/reset" },
      ],
    },
    {
      title: "Temporary accounts and archive",
      code: "IAM031 · IAM036",
      actions: [
        { label: "Temporary accounts", method: "GET", path: "/temp-accounts" },
        {
          label: "Make an account temporary",
          method: "POST",
          path: "/temp-accounts",
          fields: [
            t("userId", "User ID"),
            { name: "expiresAt", label: "Ends", type: "datetime" },
            t("reason", "Reason"),
          ],
        },
        {
          label: "Extend",
          method: "POST",
          path: "/temp-accounts/:id/extend",
          fields: [uid(), { name: "expiresAt", label: "New end", type: "datetime" }],
        },
        {
          label: "Make permanent",
          method: "POST",
          path: "/temp-accounts/:id/permanent",
          fields: [uid()],
        },
        { label: "Archived accounts", method: "GET", path: "/archive" },
        {
          label: "Archive an account",
          method: "POST",
          path: "/archive/:id",
          fields: [uid(), t("reason", "Reason")],
        },
        {
          label: "Restore an account",
          method: "POST",
          path: "/archive/:id/restore",
          fields: [uid()],
        },
      ],
    },
    {
      title: "Duplicates",
      code: "IAM032",
      actions: [
        { label: "Scan for duplicates", method: "GET", path: "/duplicates" },
        {
          label: "Check a new person",
          method: "POST",
          path: "/duplicates/check",
          fields: [t("email", "E-mail"), o("phone", "Phone"), o("name", "Full name")],
        },
        {
          label: "Confirm a pair",
          method: "POST",
          path: "/duplicates/confirm",
          fields: [t("a", "First user ID"), t("b", "Second user ID")],
        },
        {
          label: "Dismiss a pair",
          method: "POST",
          path: "/duplicates/dismiss",
          fields: [t("a", "First user ID"), t("b", "Second user ID")],
        },
      ],
    },
    {
      title: "Delegation and recovery",
      code: "IAM041 · IAM042",
      actions: [
        { label: "My delegations", method: "GET", path: "/delegations" },
        {
          label: "Delegate account actions",
          method: "POST",
          path: "/delegations",
          help: `Actions: ${DELEGABLE}.`,
          fields: [
            t("delegateId", "Delegate's user ID"),
            { name: "actions", label: "Actions", type: "list" },
            { name: "expiresAt", label: "Ends", type: "datetime" },
            o("reason", "Reason"),
          ],
        },
        {
          label: "Revoke a delegation",
          method: "POST",
          path: "/delegations/:id/revoke",
          fields: [uid("Delegation ID")],
        },
        {
          label: "Do a delegated action",
          method: "POST",
          path: "/delegations/act",
          fields: [t("action", "Action"), t("targetId", "Account's user ID")],
        },
        {
          label: "Open a recovery",
          method: "POST",
          path: "/recovery",
          help: 'Checks, all true: {"id_document_seen":true,"student_or_staff_number_matches":true,"security_question_or_callback":true,"request_not_from_third_party":true}',
          fields: [
            t("targetUserId", "User ID"),
            { name: "checks", label: "Identity checks", type: "json" },
            t("reason", "Why e-mail recovery isn't possible"),
          ],
        },
        { label: "Recoveries waiting", method: "GET", path: "/recovery" },
        {
          label: "Approve (second person) and complete",
          method: "POST",
          path: "/recovery/:id/approve",
          fields: [uid("Request ID")],
        },
        {
          label: "Reject",
          method: "POST",
          path: "/recovery/:id/reject",
          fields: [uid("Request ID")],
        },
      ],
    },
  ],
};
export const iamSelfOps: OpsConfig = {
  base: "/registry-iam",
  sections: [
    {
      title: "Verify my details",
      code: "IAM013 · IAM014",
      actions: [
        { label: "E-mail status", method: "GET", path: "/email/status" },
        { label: "Send me a verification link", method: "POST", path: "/email/request" },
        { label: "Phone status", method: "GET", path: "/phone/status" },
        { label: "Text me a code", method: "POST", path: "/phone/request" },
        {
          label: "Enter the code",
          method: "POST",
          path: "/phone/confirm",
          fields: [t("code", "6-digit code")],
        },
      ],
    },
    {
      title: "Two-step sign-in",
      code: "IAM018",
      actions: [
        { label: "Status", method: "GET", path: "/mfa/status" },
        {
          label: "Start set-up",
          method: "POST",
          path: "/mfa/setup",
          help: "Add the secret to an authenticator app, then confirm with a code.",
        },
        {
          label: "Confirm with a code",
          method: "POST",
          path: "/mfa/confirm",
          fields: [t("code", "6-digit code")],
        },
        {
          label: "New recovery codes",
          method: "POST",
          path: "/mfa/recovery-codes",
          fields: [t("code", "Current code")],
        },
        {
          label: "Turn off",
          method: "POST",
          path: "/mfa/disable",
          fields: [t("code", "Current or recovery code")],
        },
      ],
    },
    {
      title: "My sessions and sign-in notices",
      code: "IAM022 · IAM039",
      actions: [
        { label: "Where I'm signed in", method: "GET", path: "/sessions/mine" },
        {
          label: "End one session",
          method: "POST",
          path: "/sessions/:id/end",
          fields: [uid("Session ID")],
        },
        { label: "Sign out everywhere else", method: "POST", path: "/sessions/end-others" },
        { label: "My sign-in notices", method: "GET", path: "/login-notices" },
        {
          label: "Change notices",
          method: "POST",
          path: "/login-notices",
          fields: [
            cb("onNewDevice", "New device or network"),
            cb("onEveryLogin", "Every sign-in"),
            cb("onFailedAttempts", "Failed attempts"),
          ],
        },
        { label: "Send a test notice", method: "POST", path: "/login-notices/test" },
      ],
    },
    {
      title: "Who can see my profile",
      code: "IAM045",
      actions: [
        { label: "My visibility", method: "GET", path: "/visibility" },
        {
          label: "Change visibility",
          method: "POST",
          path: "/visibility",
          help: "Level: everyone, my_courses, staff or private.",
          fields: [
            o("level", "Level"),
            cb("showEmail", "Show e-mail"),
            cb("showPhone", "Show phone"),
            cb("showPhoto", "Show photo"),
            cb("showLastSeen", "Show last seen"),
          ],
        },
        {
          label: "See a profile as others do",
          method: "GET",
          path: "/profile/:id",
          fields: [uid()],
        },
      ],
    },
  ],
};
