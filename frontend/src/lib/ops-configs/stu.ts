// A34 — learner tools (STU006,010,011,012,014,015,026,029,030,034,035,038,040,043,045,046,049) and learner-side consultations (TRN038).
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
export const studentToday: OpsConfig = {
  base: "/student-hub",
  sections: [
    {
      title: "Where I am",
      code: "STU006 · STU045 · STU046",
      actions: [
        { label: "Continue where I left off", method: "GET", path: "/resume" },
        {
          label: "Resume a course",
          method: "GET",
          path: "/courses/:id/resume",
          fields: [id("Course ID")],
        },
        { label: "What I still have to do", method: "GET", path: "/outstanding" },
        { label: "Course completion (all courses)", method: "GET", path: "/completion" },
        {
          label: "Completion of one course",
          method: "GET",
          path: "/courses/:id/completion",
          fields: [id("Course ID")],
        },
      ],
    },
    {
      title: "Goals",
      code: "STU010",
      actions: [
        {
          label: "Set a goal",
          method: "POST",
          path: "/goals",
          fields: [
            t("title", "My goal"),
            t("courseId", "Course ID", { optional: true }),
            dt("targetDate", "Target date", true),
          ],
        },
        { label: "My goals", method: "GET", path: "/goals" },
        {
          label: "Update progress",
          method: "PUT",
          path: "/goals/:id/progress",
          fields: [id("Goal ID"), { name: "progress", label: "Progress %", type: "number" }],
        },
        { label: "Drop a goal", method: "POST", path: "/goals/:id/drop", fields: [id("Goal ID")] },
      ],
    },
    {
      title: "Study plan and reminders",
      code: "STU011 · STU015",
      actions: [
        {
          label: "Add study time",
          method: "POST",
          path: "/plan",
          fields: [
            t("title", "What I'll study"),
            sel("kind", "Kind", ["study", "revision", "assignment", "other"], true),
            t("courseId", "Course ID", { optional: true }),
            dt("startsAt", "Starts"),
            dt("endsAt", "Ends"),
          ],
        },
        { label: "My plan", method: "GET", path: "/plan" },
        {
          label: "Suggest study time before my deadlines",
          method: "GET",
          path: "/plan/suggestions",
        },
        { label: "Accept the suggestions", method: "POST", path: "/plan/suggestions/accept" },
        {
          label: "Mark a block done",
          method: "POST",
          path: "/plan/:id/done",
          fields: [id("Block ID")],
        },
        { label: "Remove a block", method: "DELETE", path: "/plan/:id", fields: [id("Block ID")] },
        {
          label: "Set a reminder",
          method: "POST",
          path: "/reminders",
          fields: [
            t("title", "Remind me to…"),
            dt("remindAt", "When"),
            sel("repeat", "Repeat", ["none", "daily", "weekly"], true),
          ],
        },
        { label: "My reminders", method: "GET", path: "/reminders" },
        {
          label: "Cancel a reminder",
          method: "POST",
          path: "/reminders/:id/cancel",
          fields: [id("Reminder ID")],
        },
      ],
    },
    {
      title: "Calendars",
      code: "STU012 · STU014",
      actions: [
        {
          label: "Assignment calendar",
          method: "GET",
          path: "/calendar/assignments",
          fields: [t("days", "Days ahead", { optional: true })],
        },
        {
          label: "Assignment calendar file (.ics)",
          method: "GET",
          path: "/calendar/assignments.ics",
        },
        {
          label: "Live-class calendar",
          method: "GET",
          path: "/calendar/live-classes",
          fields: [t("days", "Days ahead", { optional: true })],
        },
        {
          label: "Live-class calendar file (.ics)",
          method: "GET",
          path: "/calendar/live-classes.ics",
        },
      ],
    },
  ],
};
export const studentLearning: OpsConfig = {
  base: "/student-hub",
  sections: [
    {
      title: "Feedback",
      code: "STU026",
      actions: [
        { label: "Feedback waiting for me", method: "GET", path: "/feedback/waiting" },
        {
          label: "I've read it / I have a question",
          method: "POST",
          path: "/feedback/:id/acknowledge",
          fields: [
            id("Result ID"),
            { name: "understood", label: "I understand it", type: "checkbox" },
            t("question", "What is unclear?", { optional: true }),
          ],
        },
      ],
    },
    {
      title: "Trainers and messages",
      code: "STU029",
      actions: [
        { label: "My trainers and how fast they reply", method: "GET", path: "/trainers" },
        { label: "Messages still waiting for a reply", method: "GET", path: "/messages/waiting" },
      ],
    },
    {
      title: "Study groups",
      code: "STU030",
      actions: [
        {
          label: "Groups in a course",
          method: "GET",
          path: "/courses/:id/groups",
          fields: [id("Course ID")],
        },
        { label: "Leave", method: "POST", path: "/groups/:id/leave", fields: [id("Group ID")] },
        { label: "Group feed", method: "GET", path: "/groups/:id/feed", fields: [id("Group ID")] },
        {
          label: "Close my group",
          method: "POST",
          path: "/groups/:id/close",
          fields: [id("Group ID")],
        },
      ],
    },
    {
      title: "Reflection and self-assessment",
      code: "STU034 · STU035",
      actions: [
        {
          label: "Write a reflection",
          method: "POST",
          path: "/reflections",
          fields: [
            t("prompt", "Prompt"),
            t("body", "My reflection (20+ characters)", { type: "textarea" }),
            t("courseId", "Course ID", { optional: true }),
          ],
        },
        { label: "My reflections and prompts", method: "GET", path: "/reflections" },
        {
          label: "Share an entry with a trainer",
          method: "POST",
          path: "/reflections/:id/share",
          fields: [id("Entry ID"), t("trainerUserId", "Trainer user ID")],
        },
        {
          label: "Rate my confidence on an outcome",
          method: "POST",
          path: "/self-assessment",
          fields: [
            t("courseId", "Course ID"),
            t("outcomeId", "Outcome ID"),
            { name: "rating", label: "1 to 5", type: "number" },
          ],
        },
        {
          label: "Confidence vs my results",
          method: "GET",
          path: "/courses/:id/self-assessment",
          fields: [id("Course ID")],
        },
      ],
    },
    {
      title: "Preferences and language",
      code: "STU038 · STU040",
      actions: [
        { label: "My learning preferences", method: "GET", path: "/preferences" },
        {
          label: "Save preferences",
          method: "PUT",
          path: "/preferences",
          fields: [
            sel("pace", "Pace", ["relaxed", "steady", "intensive"], true),
            sel("format", "Format", ["video", "text", "audio", "mixed"], true),
            {
              name: "studyStartHour",
              label: "Study start hour (5–21)",
              type: "number",
              optional: true,
            } as OpsField,
            {
              name: "dailyGoalMinutes",
              label: "Daily goal (minutes)",
              type: "number",
              optional: true,
            } as OpsField,
            { name: "remindersOn", label: "Reminders on", type: "checkbox" },
          ],
        },
        { label: "My language", method: "GET", path: "/language" },
        {
          label: "Change language",
          method: "PUT",
          path: "/language",
          fields: [sel("language", "Language", ["en", "sw", "fr"])],
        },
      ],
    },
    {
      title: "My certificates",
      code: "STU049",
      actions: [
        { label: "My certificates and requests", method: "GET", path: "/certificates" },
        {
          label: "Open a certificate",
          method: "GET",
          path: "/certificates/:id/document",
          fields: [id("Certificate ID")],
        },
        {
          label: "Make a share link",
          method: "POST",
          path: "/certificates/:id/share",
          fields: [
            id("Certificate ID"),
            { name: "ttlHours", label: "Valid for (hours)", type: "number" },
            { name: "maxViews", label: "Max views", type: "number" },
          ],
        },
      ],
    },
  ],
};
export const studentConsult: OpsConfig = {
  base: "/registry-trn",
  sections: [
    {
      title: "Consultations with my trainers",
      code: "TRN038",
      actions: [
        { label: "Open consultation slots", method: "GET", path: "/consultations/open" },
        {
          label: "Book a slot",
          method: "POST",
          path: "/consultations/slots/:id/book",
          fields: [id("Slot ID"), t("topic", "What I want to discuss")],
        },
        { label: "My bookings", method: "GET", path: "/consultations/bookings/mine" },
        {
          label: "Cancel a booking",
          method: "POST",
          path: "/consultations/bookings/:id/cancel",
          fields: [id("Booking ID")],
        },
      ],
    },
  ],
};
export const studentGroups: OpsConfig = {
  base: "/content",
  sections: [
    {
      title: "Study groups: start, join and post",
      code: "STU030",
      actions: [
        {
          label: "Start a group",
          method: "POST",
          path: "/study-groups",
          fields: [
            t("courseId", "Course ID"),
            t("name", "Group name"),
            t("description", "About", { optional: true }),
            {
              name: "maxMembers",
              label: "Max members (2–12)",
              type: "number",
              optional: true,
            } as OpsField,
          ],
        },
        {
          label: "Join a group",
          method: "POST",
          path: "/study-groups/:id/join",
          fields: [id("Group ID")],
        },
        {
          label: "Post to a group",
          method: "POST",
          path: "/study-groups/:id/posts",
          fields: [
            id("Group ID"),
            t("body", "Message or note", { type: "textarea" }),
            sel("kind", "Kind", ["message", "note"], true),
          ],
        },
      ],
    },
  ],
};
