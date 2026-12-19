// A37 SUP — staff side of the support desk: routing, FAQ and guide authoring, escalated chats, duplicates, privacy, appointments, retention, analytics, feedback follow-up.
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
const dt = (name: string, label: string): OpsField => ({ name, label, type: "datetime" });
const id = (label = "ID") => t("id", label);
const list = (name: string, label: string): OpsField => ({ name, label, type: "list" });
export const supportDeskOps: OpsConfig = {
  base: "/registry-sup37",
  sections: [
    {
      title: "Routing and analytics",
      code: "SUP005 · SUP035",
      actions: [
        { label: "Routing rules", method: "GET", path: "/routing" },
        {
          label: "Save a routing rule",
          method: "POST",
          path: "/routing",
          help: "Category * matches all. Keywords narrow it. Team role gets the ticket, least loaded first.",
          fields: [
            o("id", "Rule ID (to edit)"),
            t("category", "Category, e.g. technical or *"),
            list("keywords", "Keywords"),
            t("teamRole", "Team role, e.g. COUNSELLOR"),
            o("assigneeUserId", "Named person (optional)"),
            cb("priorityBoost", "Raise priority"),
            n("order", "Order (low first)"),
          ],
        },
        { label: "Remove a rule", method: "DELETE", path: "/routing/:id", fields: [id("Rule ID")] },
        {
          label: "Where would this ticket go?",
          method: "POST",
          path: "/routing/preview",
          fields: [t("category", "Category"), t("subject", "Subject"), t("body", "Details")],
        },
        { label: "Support analytics", method: "GET", path: "/analytics" },
        { label: "Support analytics (CSV)", method: "GET", path: "/analytics.csv" },
      ],
    },
    {
      title: "Tickets: history, files, duplicates, privacy",
      code: "SUP008 · SUP009 · SUP028 · SUP029",
      actions: [
        {
          label: "Conversation history",
          method: "GET",
          path: "/tickets/:id/history",
          fields: [id("Ticket ID")],
        },
        {
          label: "Plain-text transcript",
          method: "GET",
          path: "/tickets/:id/transcript",
          fields: [id("Ticket ID")],
        },
        {
          label: "Files on a ticket",
          method: "GET",
          path: "/tickets/:id/attachments",
          fields: [id("Ticket ID")],
        },
        {
          label: "Attach an uploaded file",
          method: "POST",
          path: "/tickets/:id/attachments",
          fields: [id("Ticket ID"), t("assetId", "Uploaded file ID")],
        },
        { label: "Probable duplicates", method: "GET", path: "/duplicates" },
        {
          label: "Merge or dismiss a duplicate",
          method: "POST",
          path: "/duplicates/:id/decide",
          fields: [id("Suggestion ID"), cb("merge", "Merge into the older ticket")],
        },
        {
          label: "Ticket privacy",
          method: "GET",
          path: "/tickets/:id/privacy",
          fields: [id("Ticket ID")],
        },
        {
          label: "Make confidential or share",
          method: "POST",
          path: "/tickets/:id/privacy",
          fields: [
            id("Ticket ID"),
            cb("confidential", "Confidential"),
            list("allowedUserIds", "Also share with (user IDs)"),
            t("reason", "Reason"),
          ],
        },
        { label: "Attachment retention", method: "GET", path: "/attachment-retention" },
        {
          label: "Set retention",
          method: "POST",
          path: "/attachment-retention",
          fields: [
            n("normalDays", "Keep after close (days)"),
            n("confidentialDays", "Confidential (days)"),
          ],
        },
        {
          label: "Run the clean-up (dry run by default)",
          method: "POST",
          path: "/attachment-retention/sweep",
          fields: [cb("dryRun", "Dry run only")],
        },
      ],
    },
    {
      title: "FAQ and guided troubleshooting",
      code: "SUP023 · SUP024",
      actions: [
        { label: "All FAQs", method: "GET", path: "/faq/manage" },
        { label: "What learners keep asking", method: "GET", path: "/faq/candidates" },
        {
          label: "Write or edit an FAQ",
          method: "POST",
          path: "/faq",
          fields: [
            o("id", "FAQ ID (to edit)"),
            t("question", "Question"),
            t("answer", "Answer"),
            {
              name: "category",
              label: "Category",
              type: "select",
              options: [
                "general",
                "technical",
                "academic",
                "finance",
                "exams",
                "library",
                "enrolment",
              ],
            },
            cb("pinned", "Pin"),
            cb("published", "Publish"),
          ],
        },
        { label: "Remove an FAQ", method: "DELETE", path: "/faq/:id", fields: [id("FAQ ID")] },
        { label: "All guides", method: "GET", path: "/guides/manage" },
        { label: "Guide results", method: "GET", path: "/guides/stats" },
        {
          label: "Save a guide",
          method: "POST",
          path: "/guides",
          help: 'Steps: [{"id":"a","type":"question","text":"Can you sign in?","options":[{"label":"Yes","next":"b"},{"label":"No","next":"c"}]},{"id":"b","type":"answer","text":"..."},{"id":"c","type":"escalate","text":"..."}]',
          fields: [
            t("slug", "Slug"),
            t("title", "Title"),
            t("startId", "First step id"),
            { name: "nodes", label: "Steps", type: "json" },
            cb("published", "Publish"),
          ],
        },
      ],
    },
    {
      title: "Chat hand-overs, appointments, feedback",
      code: "SUP016 · SUP025 · SUP026 · SUP031",
      actions: [
        { label: "Chats handed to staff", method: "GET", path: "/chat-queue" },
        { label: "Appointment requests for me", method: "GET", path: "/appointments/queue" },
        {
          label: "Offer or confirm a time",
          method: "POST",
          path: "/appointments/:id/offer",
          fields: [
            id("Request ID"),
            dt("startsAt", "Starts"),
            dt("endsAt", "Ends"),
            t("location", "Where"),
            cb("confirmNow", "Confirm now"),
          ],
        },
        {
          label: "Decline",
          method: "POST",
          path: "/appointments/:id/decline",
          fields: [id("Request ID"), t("note", "Reason and where else to go")],
        },
        {
          label: "Mark completed or no-show",
          method: "POST",
          path: "/appointments/:id/conclude",
          fields: [
            id("Request ID"),
            {
              name: "outcome",
              label: "Outcome",
              type: "select",
              options: ["completed", "no_show"],
            },
          ],
        },
        { label: "Feedback summary", method: "GET", path: "/feedback/summary" },
        { label: "Low ratings to follow up", method: "GET", path: "/feedback/follow-ups" },
        {
          label: "Mark followed up",
          method: "POST",
          path: "/feedback/:id/followed-up",
          fields: [id("Feedback ID")],
        },
      ],
    },
  ],
};
