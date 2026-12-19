// A34 — calendar tools (CAL001,004,006,008,010,011,012,013,015,016,020,025). Used in the Study hub, and in the Trainers/Admin console.
import type { OpsConfig, OpsField, OpsSection } from "../../components/portal/OpsConsole";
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
const main: OpsSection[] = [
  {
    title: "My calendar",
    code: "CAL001 · CAL016",
    actions: [
      {
        label: "My calendar (times in my zone)",
        method: "GET",
        path: "/calendar",
        fields: [t("days", "Days ahead", { optional: true })],
      },
      { label: "My time zone", method: "GET", path: "/preferences" },
      {
        label: "Change my time zone",
        method: "PUT",
        path: "/preferences",
        fields: [
          t("timezone", "e.g. Africa/Nairobi, Europe/London", { optional: true }),
          {
            name: "weekStartsOn",
            label: "Week starts (0 Sun, 1 Mon, 6 Sat)",
            type: "number",
            optional: true,
          } as OpsField,
        ],
      },
    ],
  },
  {
    title: "Deadlines and live classes",
    code: "CAL004 · CAL006 · CAL008",
    actions: [
      { label: "Quiz deadlines", method: "GET", path: "/quiz-deadlines" },
      {
        label: "Live classes (join state)",
        method: "GET",
        path: "/live-classes",
        fields: [t("days", "Days ahead", { optional: true })],
      },
    ],
  },
  {
    title: "My own events",
    code: "CAL011 · CAL012 · CAL013",
    actions: [
      {
        label: "Add an event",
        method: "POST",
        path: "/events",
        fields: [
          t("title", "Title"),
          dt("startsAt", "Starts"),
          dt("endsAt", "Ends"),
          sel("recurrence", "Repeats", ["none", "daily", "weekly", "monthly"], true),
          { name: "interval", label: "Every (1–12)", type: "number", optional: true } as OpsField,
          dt("until", "Until", true),
          {
            name: "count",
            label: "Or this many times",
            type: "number",
            optional: true,
          } as OpsField,
          {
            name: "attendeeUserIds",
            label: "Invite (user IDs)",
            type: "list",
            optional: true,
          } as OpsField,
          t("location", "Where", { optional: true }),
        ],
      },
      { label: "My events", method: "GET", path: "/events" },
      {
        label: "Cancel an event or one occurrence",
        method: "POST",
        path: "/events/:id/cancel",
        fields: [
          id("Event ID"),
          dt("occurrenceStart", "Only this occurrence (leave blank for all)", true),
          t("reason", "Reason", { optional: true }),
        ],
      },
      {
        label: "Reschedule an event or one occurrence",
        method: "POST",
        path: "/events/:id/reschedule",
        fields: [
          id("Event ID"),
          dt("occurrenceStart", "Only this occurrence", true),
          dt("newStartsAt", "New start"),
          dt("newEndsAt", "New end"),
        ],
      },
      { label: "Cancellation history", method: "GET", path: "/events/cancellations" },
    ],
  },
  {
    title: "Subscribe and share",
    code: "CAL015 · CAL025",
    actions: [
      {
        label: "Make a subscription link",
        method: "POST",
        path: "/feeds",
        fields: [
          t("label", "Label", { optional: true }),
          sel("scope", "What it shows", ["all", "deadlines", "classes"], true),
        ],
      },
      { label: "My subscription links", method: "GET", path: "/feeds" },
      {
        label: "Revoke a link",
        method: "POST",
        path: "/feeds/:id/revoke",
        fields: [id("Link ID")],
      },
      {
        label: "Share my calendar",
        method: "POST",
        path: "/sharing",
        fields: [
          t("viewerUserId", "Share with (user ID)"),
          sel("level", "Level", ["busy", "full"]),
          dt("expiresAt", "Until", true),
        ],
      },
      { label: "Who I share with / who shares with me", method: "GET", path: "/sharing" },
      {
        label: "Stop sharing",
        method: "POST",
        path: "/sharing/:id/revoke",
        fields: [id("Share ID")],
      },
      {
        label: "View a shared calendar",
        method: "GET",
        path: "/people/:id/calendar",
        fields: [id("Owner user ID")],
      },
    ],
  },
];
export const calendarOps: OpsConfig = { base: "/registry-cal", sections: main };
export const calendarAdminOps: OpsConfig = {
  base: "/registry-cal",
  sections: [
    ...main.slice(0, 1),
    {
      title: "Master timetable",
      code: "CAL020 · CAL010",
      actions: [
        {
          label: "Master timetable and clashes",
          method: "GET",
          path: "/master-timetable",
          fields: [
            t("programmeId", "Programme ID", { optional: true }),
            t("trainerUserId", "Trainer user ID", { optional: true }),
          ],
        },
        {
          label: "Teaching hours per trainer",
          method: "GET",
          path: "/master-timetable/trainer-load",
        },
        {
          label: "Send assessment reminders now",
          method: "POST",
          path: "/assessment-reminders/sweep",
        },
      ],
    },
    ...main.slice(2),
  ],
};
