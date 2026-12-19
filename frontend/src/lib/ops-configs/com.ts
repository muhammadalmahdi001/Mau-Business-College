// A35 — communications (COM002–COM035). Staff console + learner preferences.
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const id = (label: string) => t("id", label);
const sel = (name: string, label: string, options: string[], optional = false): OpsField =>
  ({ name, label, type: "select", options, optional }) as OpsField;
const dt = (name: string, label: string, optional = false): OpsField =>
  ({ name, label, type: "datetime", optional }) as OpsField;
const num = (name: string, label: string, optional = false): OpsField =>
  ({ name, label, type: "number", optional }) as OpsField;
const j = (name: string, label: string, ex: string, optional = false): OpsField =>
  ({ name, label, type: "json", hint: ex, optional }) as OpsField;
const AUD = j(
  "audience",
  "Who (JSON)",
  `{"kind":"course","courseId":"…"} or {"kind":"roles","roles":["STUDENT"]}`,
);
const CH = j("channels", "Channels (JSON)", `["in_app","email"]`, true);
const MSG = [
  t("title", "Title"),
  t("body", "Message", { type: "textarea" }),
  sel("priority", "Priority", ["normal", "urgent"], true),
];
const CHANNEL = sel("channel", "Channel", ["email", "sms", "push"]);
export const communicationsStaffOps: OpsConfig = {
  base: "/registry-com",
  sections: [
    {
      title: "Channels: email, SMS, push",
      code: "COM002 · COM003 · COM004",
      actions: [
        { label: "Email set-up status", method: "GET", path: "/email/status" },
        {
          label: "Send a test email",
          method: "POST",
          path: "/email/test",
          fields: [t("to", "Send to")],
        },
        {
          label: "Email one person",
          method: "POST",
          path: "/users/:id/email",
          fields: [id("User ID"), ...MSG],
        },
        { label: "SMS set-up status", method: "GET", path: "/sms/status" },
        {
          label: "Preview an SMS",
          method: "GET",
          path: "/sms/preview",
          fields: [t("text", "Text"), t("phone", "Phone")],
        },
        {
          label: "SMS one person",
          method: "POST",
          path: "/users/:id/sms",
          fields: [id("User ID"), ...MSG],
        },
        {
          label: "Send a test SMS",
          method: "POST",
          path: "/sms/test",
          fields: [t("phone", "Phone")],
        },
        { label: "Push status", method: "GET", path: "/push/status" },
        {
          label: "Push one person",
          method: "POST",
          path: "/users/:id/push",
          fields: [id("User ID"), ...MSG],
        },
      ],
    },
    {
      title: "Templates",
      code: "COM022",
      actions: [
        {
          label: "Templates",
          method: "GET",
          path: "/templates",
          fields: [t("key", "Key", { optional: true })],
        },
        {
          label: "Save a template variant",
          method: "POST",
          path: "/templates",
          fields: [
            t("key", "Key (e.g. exam.reminder)"),
            sel("language", "Language", ["en", "sw", "fr"]),
            sel("channel", "Channel", ["in_app", "email", "sms", "push"]),
            t("subject", "Subject (email)", { optional: true }),
            t("body", "Body with {placeholders}", { type: "textarea" }),
            j("placeholders", "Placeholders (JSON)", `["title","when"]`),
          ],
        },
        {
          label: "Preview",
          method: "POST",
          path: "/templates/preview",
          fields: [
            t("key", "Key"),
            sel("language", "Language", ["en", "sw", "fr"]),
            sel("channel", "Channel", ["in_app", "email", "sms", "push"]),
            j("vars", "Values (JSON)", `{"title":"Maths","when":"at 9"}`),
          ],
        },
        {
          label: "Switch a variant on/off",
          method: "PUT",
          path: "/templates/:id/active",
          fields: [
            id("Variant ID"),
            { name: "active", label: "Active", type: "checkbox" } as OpsField,
          ],
        },
        {
          label: "Delete a variant",
          method: "DELETE",
          path: "/templates/:id",
          fields: [id("Variant ID")],
        },
        {
          label: "Send from a template",
          method: "POST",
          path: "/users/:id/from-template",
          fields: [
            id("User ID"),
            t("key", "Key"),
            j("vars", "Values (JSON)", `{"title":"Maths"}`),
            CH,
          ],
        },
      ],
    },
    {
      title: "Delivery, retries, duplicates",
      code: "COM023 · COM024 · COM025",
      actions: [
        {
          label: "Delivery report",
          method: "GET",
          path: "/deliveries/report",
          fields: [
            sel(
              "status",
              "Status",
              ["queued", "deferred", "sent", "failed", "dead", "bounced", "suppressed"],
              true,
            ),
            sel("channel", "Channel", ["in_app", "email", "sms", "push"], true),
          ],
        },
        {
          label: "One delivery",
          method: "GET",
          path: "/deliveries/:id",
          fields: [id("Delivery ID")],
        },
        { label: "Failed for good", method: "GET", path: "/deliveries-dead" },
        {
          label: "Retry one",
          method: "POST",
          path: "/deliveries/:id/retry",
          fields: [id("Delivery ID")],
        },
        { label: "Run retries now", method: "POST", path: "/deliveries/sweep" },
        {
          label: "Duplicate report",
          method: "GET",
          path: "/dedupe/report",
          fields: [num("days", "Days", true)],
        },
        {
          label: "Would this be a duplicate",
          method: "GET",
          path: "/dedupe/check",
          fields: [
            t("userId", "User ID", { optional: true }),
            CHANNEL,
            t("category", "Category", { optional: true }),
            t("title", "Title"),
            t("body", "Body"),
          ],
        },
      ],
    },
    {
      title: "Bounces",
      code: "COM031",
      actions: [
        {
          label: "Record a bounce",
          method: "POST",
          path: "/bounces",
          fields: [
            sel("channel", "Channel", ["email", "sms"]),
            t("address", "Address"),
            t("reason", "Reason"),
          ],
        },
        { label: "Suppressed addresses", method: "GET", path: "/suppressions" },
        {
          label: "Lift a suppression",
          method: "POST",
          path: "/suppressions/lift",
          fields: [sel("channel", "Channel", ["email", "sms"]), t("address", "Address")],
        },
      ],
    },
    {
      title: "Group, bulk and scheduled messages",
      code: "COM009 · COM010 · COM034",
      actions: [
        { label: "Audiences I may message", method: "GET", path: "/audiences" },
        {
          label: "Send a group message",
          method: "POST",
          path: "/group-messages",
          fields: [AUD, ...MSG, CH],
        },
        { label: "Requests waiting for approval", method: "GET", path: "/bulk/pending" },
        { label: "My requests", method: "GET", path: "/bulk/mine" },
        {
          label: "Approve or reject",
          method: "POST",
          path: "/bulk/:id/decide",
          fields: [
            id("Request ID"),
            sel("outcome", "Decision", ["approved", "rejected"]),
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Cancel my request",
          method: "POST",
          path: "/bulk/:id/cancel",
          fields: [id("Request ID")],
        },
        {
          label: "Schedule a message",
          method: "POST",
          path: "/scheduled",
          fields: [AUD, ...MSG, CH, dt("runAt", "Send at")],
        },
        {
          label: "Scheduled messages",
          method: "GET",
          path: "/scheduled",
          fields: [sel("status", "Status", ["pending", "sent", "cancelled", "failed"], true)],
        },
        {
          label: "Cancel a scheduled message",
          method: "POST",
          path: "/scheduled/:id/cancel",
          fields: [id("Scheduled ID")],
        },
        { label: "Send due ones now", method: "POST", path: "/scheduled/sweep" },
      ],
    },
    {
      title: "Event alerts",
      code: "COM012 · COM014 · COM015 · COM016 · COM017 · COM018 · COM019",
      actions: [
        {
          label: "Remind those who haven't sat an exam",
          method: "POST",
          path: "/assessments/:id/remind",
          fields: [id("Assessment ID")],
        },
        { label: "Send live-class reminders now", method: "POST", path: "/live-reminders/sweep" },
        {
          label: "Tell learners feedback is available",
          method: "POST",
          path: "/assessments/:id/feedback-available",
          fields: [id("Assessment ID"), t("title", "Assessment title")],
        },
        {
          label: "Release scheduled feedback alerts",
          method: "POST",
          path: "/feedback-release/sweep",
        },
        {
          label: "Tell a learner their assignment grade is out",
          method: "POST",
          path: "/submissions/:id/grade-alert",
          fields: [id("Submission ID")],
        },
        {
          label: "Tell learners a lesson changed",
          method: "POST",
          path: "/lessons/:id/update-alert",
          fields: [id("Lesson ID"), sel("kind", "What happened", ["published", "changed"])],
        },
      ],
    },
    {
      title: "Urgent announcements and escalation",
      code: "COM028 · COM032",
      actions: [
        {
          label: "Should this be urgent?",
          method: "GET",
          path: "/announcements/classify",
          fields: [t("title", "Title"), t("body", "Body")],
        },
        {
          label: "Post an urgent announcement",
          method: "POST",
          path: "/courses/:id/urgent-announcement",
          fields: [
            id("Course ID"),
            t("title", "Title"),
            t("content", "Message", { type: "textarea" }),
          ],
        },
        {
          label: "Mark an announcement urgent / normal",
          method: "PUT",
          path: "/announcements/:id/importance",
          fields: [id("Announcement ID"), sel("importance", "Importance", ["normal", "urgent"])],
        },
        {
          label: "Urgent announcements of a course",
          method: "GET",
          path: "/courses/:id/urgent",
          fields: [id("Course ID")],
        },
        { label: "Escalate unread urgent notices now", method: "POST", path: "/escalations/sweep" },
        { label: "Escalations so far", method: "GET", path: "/escalations" },
      ],
    },
    {
      title: "Consent on behalf, quiet check, audit",
      code: "COM029 · COM030 · COM035",
      actions: [
        {
          label: "Record consent given on paper",
          method: "POST",
          path: "/users/:id/consent",
          fields: [
            id("User ID"),
            CHANNEL,
            t("category", "Category (* = all)", { optional: true }),
            { name: "granted", label: "Consent given", type: "checkbox" } as OpsField,
          ],
        },
        {
          label: "Would a message now be held?",
          method: "GET",
          path: "/users/:id/quiet-check",
          fields: [id("User ID"), dt("at", "At", true)],
        },
        {
          label: "Communication audit log",
          method: "GET",
          path: "/audit",
          fields: [
            t("action", "Action (e.g. BULK, CONSENT)", { optional: true }),
            t("entityType", "Entity type", { optional: true }),
            num("limit", "How many", true),
          ],
        },
        {
          label: "Download audit as CSV",
          method: "GET",
          path: "/audit/export",
          fields: [t("action", "Action filter", { optional: true })],
        },
        {
          label: "One person's communication history",
          method: "GET",
          path: "/users/:id/history",
          fields: [id("User ID")],
        },
      ],
    },
  ],
};
export const communicationsLearnerOps: OpsConfig = {
  base: "/registry-com",
  sections: [
    {
      title: "My consent and quiet hours",
      code: "COM029 · COM035",
      actions: [
        { label: "My consent and preferences", method: "GET", path: "/consent" },
        {
          label: "Allow or stop a channel",
          method: "POST",
          path: "/consent",
          fields: [
            CHANNEL,
            t("category", "Category (* = everything)", { optional: true }),
            { name: "granted", label: "Allow", type: "checkbox" } as OpsField,
          ],
        },
        {
          label: "Mute categories",
          method: "PUT",
          path: "/muted-categories",
          fields: [j("muted", "Categories to mute (JSON)", `["announcement"]`)],
        },
        { label: "My quiet hours", method: "GET", path: "/quiet-hours" },
        {
          label: "Set quiet hours",
          method: "PUT",
          path: "/quiet-hours",
          fields: [
            { name: "enabled", label: "On", type: "checkbox" } as OpsField,
            num("startHour", "From hour (0–23)"),
            num("endHour", "Until hour (0–23)"),
            num("utcOffsetMinutes", "Time zone offset in minutes (Kenya = 180)"),
          ],
        },
        { label: "Back to defaults", method: "DELETE", path: "/quiet-hours" },
        { label: "Messages being held for quiet hours", method: "GET", path: "/held" },
      ],
    },
    {
      title: "Where my messages went",
      code: "COM023 · COM031",
      actions: [
        { label: "My recent messages", method: "GET", path: "/deliveries/mine" },
        { label: "Is my email/phone working?", method: "GET", path: "/address-health" },
        {
          label: "My communication history",
          method: "GET",
          path: "/users/:id/history",
          fields: [id("My user ID")],
        },
      ],
    },
    {
      title: "Push on this device",
      code: "COM004",
      actions: [
        { label: "Push status", method: "GET", path: "/push/status" },
        { label: "My devices", method: "GET", path: "/push/devices" },
        {
          label: "Register this device",
          method: "POST",
          path: "/push/subscribe",
          fields: [t("endpoint", "Endpoint"), t("p256dh", "p256dh key"), t("authKey", "Auth key")],
        },
        {
          label: "Remove a device",
          method: "POST",
          path: "/push/unsubscribe",
          fields: [t("endpoint", "Endpoint")],
        },
      ],
    },
    {
      title: "Exams coming up",
      code: "COM012",
      actions: [{ label: "My upcoming exams", method: "GET", path: "/exams/upcoming" }],
    },
  ],
};
