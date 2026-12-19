// A33 cluster 3 — assignment operations (all paths verified against openapi.json by scripts/check-ops-configs.py).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const id = (label: string) => t("id", label);
export const assignmentOps: OpsConfig = {
  base: "/registry-assignments",
  sections: [
    {
      title: "Objectives",
      code: "ASN006",
      actions: [
        {
          label: "Set objectives",
          method: "PUT",
          path: "/assignments/:id/objectives",
          help: 'Example: [{"text":"Explain safe isolation","outcomeCode":"UC1"}]',
          fields: [id("Assignment ID"), t("items", "Objectives (JSON list)", { type: "json" })],
        },
        {
          label: "Show objectives",
          method: "GET",
          path: "/assignments/:id/objectives",
          fields: [id("Assignment ID")],
        },
      ],
    },
    {
      title: "Attachments",
      code: "ASN007",
      actions: [
        {
          label: "Attach a link or uploaded file",
          method: "POST",
          path: "/assignments/:id/attachments",
          fields: [
            id("Assignment ID"),
            { name: "kind", label: "Kind", type: "select", options: ["file", "link"] },
            t("name", "Name"),
            t("ref", "Link or uploaded file ID"),
          ],
        },
        {
          label: "List",
          method: "GET",
          path: "/assignments/:id/attachments",
          fields: [id("Assignment ID")],
        },
        {
          label: "Remove",
          method: "DELETE",
          path: "/attachments/:id",
          fields: [id("Attachment ID")],
        },
      ],
    },
    {
      title: "Audio and video hand-ins",
      code: "ASN014 · ASN015",
      actions: [
        {
          label: "Attach my audio",
          method: "POST",
          path: "/assignments/:id/audio",
          fields: [
            id("Assignment ID"),
            t("mediaAssetId", "Uploaded audio file ID"),
            { name: "durationSeconds", label: "Length (seconds)", type: "number" },
            t("transcript", "Transcript", { optional: true, type: "textarea" }),
          ],
        },
        {
          label: "Attach my video",
          method: "POST",
          path: "/assignments/:id/video",
          fields: [
            id("Assignment ID"),
            t("mediaAssetId", "Uploaded video file ID"),
            { name: "durationSeconds", label: "Length (seconds)", type: "number" },
          ],
        },
        {
          label: "Audio on a submission",
          method: "GET",
          path: "/submissions/:id/audio",
          fields: [id("Submission ID")],
        },
        {
          label: "Video on a submission",
          method: "GET",
          path: "/submissions/:id/video",
          fields: [id("Submission ID")],
        },
      ],
    },
    {
      title: "Late-submission approval",
      code: "ASN022",
      actions: [
        {
          label: "Ask to hand in late (student)",
          method: "POST",
          path: "/assignments/:id/late-request",
          fields: [
            id("Assignment ID"),
            t("reason", "Why it is late", { type: "textarea" }),
            t("evidenceNote", "Evidence note", { optional: true }),
          ],
        },
        {
          label: "Queue",
          method: "GET",
          path: "/late-requests",
          fields: [
            {
              name: "status",
              label: "Status",
              type: "select",
              options: ["pending", "approved", "refused"],
              optional: true,
            },
            {
              name: "tier",
              label: "Tier",
              type: "select",
              options: ["TRAINER", "REGISTRAR"],
              optional: true,
            },
          ],
        },
        {
          label: "Decide",
          method: "POST",
          path: "/late-requests/:id/decide",
          fields: [
            id("Request ID"),
            { name: "approve", label: "Approve", type: "checkbox" },
            t("note", "Note", { optional: true }),
          ],
        },
        { label: "My requests", method: "GET", path: "/late-requests/mine" },
      ],
    },
    {
      title: "Draft saving",
      code: "ASN023",
      actions: [
        {
          label: "Autosave my draft",
          method: "PUT",
          path: "/assignments/:id/draft-copy",
          fields: [
            id("Assignment ID"),
            t("text", "Text"),
            t("fileAssetIds", "File IDs", { type: "list", optional: true }),
            {
              name: "expectedRevision",
              label: "Revision I last saw",
              type: "number",
              optional: true,
            },
          ],
        },
        {
          label: "Load my draft",
          method: "GET",
          path: "/assignments/:id/draft-copy",
          fields: [id("Assignment ID")],
        },
        {
          label: "Discard my draft",
          method: "DELETE",
          path: "/assignments/:id/draft-copy",
          fields: [id("Assignment ID")],
        },
      ],
    },
    {
      title: "Withdrawal",
      code: "ASN028",
      actions: [
        {
          label: "Withdraw my hand-in",
          method: "POST",
          path: "/submissions/:id/withdraw",
          fields: [id("Submission ID"), t("reason", "Why")],
        },
        {
          label: "Withdrawals on an assignment",
          method: "GET",
          path: "/assignments/:id/withdrawals",
          fields: [id("Assignment ID")],
        },
      ],
    },
    {
      title: "Group authorisation",
      code: "ASN032",
      actions: [
        {
          label: "Ask my group to authorise me",
          method: "POST",
          path: "/groups/:id/authorizations",
          fields: [id("Group ID")],
        },
        {
          label: "Status",
          method: "GET",
          path: "/groups/:id/authorizations",
          fields: [id("Group ID")],
        },
        {
          label: "Respond to a request",
          method: "POST",
          path: "/groups/:id/authorizations/respond",
          fields: [
            id("Group ID"),
            t("submitterUserId", "Submitter user ID"),
            { name: "authorize", label: "Authorise", type: "checkbox" },
          ],
        },
        { label: "Waiting for me", method: "GET", path: "/authorizations/pending" },
      ],
    },
    {
      title: "Blind and anonymous marking",
      code: "ASN034 · ASN035",
      actions: [
        {
          label: "Blind marking on/off",
          method: "PUT",
          path: "/assignments/:id/blind",
          fields: [id("Assignment ID"), { name: "blind", label: "Blind", type: "checkbox" }],
        },
        {
          label: "Reveal names",
          method: "POST",
          path: "/assignments/:id/blind/reveal",
          fields: [id("Assignment ID")],
        },
        {
          label: "Anonymous markers on/off",
          method: "PUT",
          path: "/assignments/:id/anonymous-markers",
          fields: [
            id("Assignment ID"),
            { name: "anonymous", label: "Anonymous", type: "checkbox" },
          ],
        },
        {
          label: "Current mode",
          method: "GET",
          path: "/assignments/:id/marking-mode",
          fields: [id("Assignment ID")],
        },
      ],
    },
    {
      title: "Marking guide",
      code: "ASN039",
      actions: [
        {
          label: "Save guide",
          method: "PUT",
          path: "/assignments/:id/guide",
          help: 'Items must add up to the assignment marks. Example: [{"id":"a","text":"Safety","marks":10}]',
          fields: [id("Assignment ID"), t("items", "Guide items (JSON list)", { type: "json" })],
        },
        {
          label: "Mark a submission with the guide",
          method: "POST",
          path: "/submissions/:id/mark-guide",
          help: 'Example: [{"id":"a","marks":8}]',
          fields: [
            id("Submission ID"),
            t("awards", "Marks per item (JSON list)", { type: "json" }),
            t("feedback", "Feedback", { optional: true, type: "textarea" }),
          ],
        },
        {
          label: "Show guide",
          method: "GET",
          path: "/assignments/:id/guide",
          fields: [id("Assignment ID")],
        },
      ],
    },
    {
      title: "Inline, audio and video feedback",
      code: "ASN040 · ASN041 · ASN042",
      actions: [
        {
          label: "Add inline comment",
          method: "POST",
          path: "/submissions/:id/inline-comments",
          fields: [
            id("Submission ID"),
            { name: "start", label: "Start character", type: "number" },
            { name: "end", label: "End character", type: "number" },
            t("comment", "Comment", { type: "textarea" }),
          ],
        },
        {
          label: "Comments",
          method: "GET",
          path: "/submissions/:id/inline-comments",
          fields: [id("Submission ID")],
        },
        {
          label: "Add audio feedback",
          method: "POST",
          path: "/submissions/:id/audio-feedback",
          fields: [
            id("Submission ID"),
            t("mediaAssetId", "Audio file ID"),
            { name: "durationSeconds", label: "Seconds", type: "number" },
          ],
        },
        {
          label: "Add video feedback",
          method: "POST",
          path: "/submissions/:id/video-feedback",
          fields: [
            id("Submission ID"),
            t("mediaAssetId", "Video file ID"),
            { name: "durationSeconds", label: "Seconds", type: "number" },
          ],
        },
      ],
    },
    {
      title: "Allocation and double marking",
      code: "ASN044 · ASN045",
      actions: [
        {
          label: "Allocate hand-ins",
          method: "POST",
          path: "/assignments/:id/allocate",
          fields: [
            id("Assignment ID"),
            t("markers", "Marker user IDs", { type: "list" }),
            { name: "secondMarkPercent", label: "Second-marked %", type: "number" },
          ],
        },
        { label: "My allocations", method: "GET", path: "/allocations/mine" },
        {
          label: "Record a double mark",
          method: "POST",
          path: "/submissions/:id/double-mark",
          fields: [
            id("Submission ID"),
            { name: "markerNumber", label: "Marker number (1-3)", type: "number" },
            { name: "score", label: "Mark", type: "number" },
          ],
        },
        {
          label: "Disagreements awaiting a third marker",
          method: "GET",
          path: "/assignments/:id/disagreements",
          fields: [id("Assignment ID")],
        },
      ],
    },
    {
      title: "Retention",
      code: "ASN055",
      actions: [
        {
          label: "Set a policy",
          method: "PUT",
          path: "/retention",
          fields: [
            t("courseId", "Course ID", { optional: true }),
            t("assignmentId", "Assignment ID", { optional: true }),
            { name: "retainMonths", label: "Keep (months)", type: "number" },
            {
              name: "action",
              label: "Action",
              type: "select",
              options: ["anonymise", "delete_files"],
            },
            { name: "legalHold", label: "Legal hold", type: "checkbox" },
          ],
        },
        { label: "Policies", method: "GET", path: "/retention" },
        {
          label: "Run (tick for dry run)",
          method: "POST",
          path: "/retention/:id/run",
          fields: [id("Policy ID"), { name: "dryRun", label: "Dry run", type: "checkbox" }],
        },
        {
          label: "Past runs",
          method: "GET",
          path: "/retention/:id/runs",
          fields: [id("Policy ID")],
        },
      ],
    },
  ],
};
