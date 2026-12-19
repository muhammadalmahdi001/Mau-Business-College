// A33 cluster 5 — question bank operations (paths checked against openapi.json).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const id = (label: string) => t("id", label);
const checks = (items: string[]): string =>
  `Example: {${items.map((i) => `"${i}":true`).join(",")}}`;
export const qbnOps: OpsConfig = {
  base: "/registry-qbn",
  sections: [
    {
      title: "Reuse and exposure",
      code: "QBN014 · QBN016",
      actions: [
        {
          label: "Where a question was used",
          method: "GET",
          path: "/questions/:id/reuse",
          fields: [id("Question ID")],
        },
        {
          label: "Most reused in a unit",
          method: "GET",
          path: "/units/:id/most-reused",
          fields: [id("Unit ID")],
        },
        {
          label: "Exposure of a question",
          method: "GET",
          path: "/questions/:id/exposure",
          fields: [id("Question ID")],
        },
        {
          label: "Over-exposed in a unit",
          method: "GET",
          path: "/units/:id/overexposed",
          fields: [id("Unit ID")],
        },
      ],
    },
    {
      title: "Item analysis",
      code: "QBN019 · QBN020",
      actions: [
        {
          label: "Discrimination of a question",
          method: "GET",
          path: "/questions/:id/item-analysis",
          fields: [id("Question ID")],
        },
        {
          label: "Weak items in a unit",
          method: "GET",
          path: "/units/:id/weak-items",
          fields: [id("Unit ID")],
        },
        {
          label: "Distractor analysis",
          method: "GET",
          path: "/questions/:id/distractors",
          fields: [id("Question ID")],
        },
      ],
    },
    {
      title: "Duplicates",
      code: "QBN015",
      actions: [
        {
          label: "Find similar to a prompt",
          method: "POST",
          path: "/units/:id/similar",
          fields: [id("Unit ID"), t("prompt", "Prompt", { type: "textarea" })],
        },
        {
          label: "Duplicate pairs in a unit",
          method: "GET",
          path: "/units/:id/duplicates",
          fields: [id("Unit ID")],
        },
      ],
    },
    {
      title: "Reviewers",
      code: "QBN010",
      actions: [
        {
          label: "Assign a reviewer",
          method: "POST",
          path: "/questions/:id/reviewers",
          fields: [
            id("Question ID"),
            t("reviewerId", "Reviewer user ID"),
            { name: "dueAt", label: "Due", type: "datetime", optional: true },
          ],
        },
        {
          label: "Reviewers on a question",
          method: "GET",
          path: "/questions/:id/reviewers",
          fields: [id("Question ID")],
        },
        { label: "My review queue", method: "GET", path: "/reviews/mine" },
        {
          label: "Decide a review",
          method: "POST",
          path: "/reviews/:id/decide",
          fields: [
            id("Assignment ID"),
            {
              name: "outcome",
              label: "Outcome",
              type: "select",
              options: ["approved", "changes_requested", "declined"],
            },
            t("note", "Note", { optional: true }),
          ],
        },
      ],
    },
    {
      title: "Fairness and accessibility reviews",
      code: "QBN021 · QBN022",
      actions: [
        {
          label: "Fairness review",
          method: "POST",
          path: "/questions/:id/fairness-review",
          help: checks([
            "no_cultural_bias",
            "no_gender_stereotype",
            "no_regional_assumption",
            "no_unneeded_idiom",
            "fair_to_all_candidates",
          ]),
          fields: [
            id("Question ID"),
            t("checklist", "Checklist (JSON)", { type: "json" }),
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Latest fairness review",
          method: "GET",
          path: "/questions/:id/fairness-review",
          fields: [id("Question ID")],
        },
        {
          label: "Fairness concerns in a unit",
          method: "GET",
          path: "/units/:id/fairness-concerns",
          fields: [id("Unit ID")],
        },
        {
          label: "Accessibility review",
          method: "POST",
          path: "/questions/:id/accessibility-review",
          help: checks([
            "plain_language",
            "no_colour_only_cues",
            "alt_text_for_media",
            "readable_by_screen_reader",
            "time_allowance_reasonable",
          ]),
          fields: [
            id("Question ID"),
            t("checklist", "Checklist (JSON)", { type: "json" }),
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Latest accessibility review",
          method: "GET",
          path: "/questions/:id/accessibility-review",
          fields: [id("Question ID")],
        },
        {
          label: "Accessibility concerns in a unit",
          method: "GET",
          path: "/units/:id/accessibility-concerns",
          fields: [id("Unit ID")],
        },
      ],
    },
    {
      title: "Import, bulk create and export",
      code: "QBN025 · QBN026 · QBN027",
      actions: [
        { label: "Column guide", method: "GET", path: "/import/guide" },
        {
          label: "Check a CSV (nothing saved)",
          method: "POST",
          path: "/import/validate",
          fields: [t("csv", "Paste CSV", { type: "textarea" })],
        },
        {
          label: "Create questions from CSV",
          method: "POST",
          path: "/units/:id/bulk-create",
          fields: [id("Unit ID"), t("csv", "Paste CSV", { type: "textarea" })],
        },
        { label: "Export formats", method: "GET", path: "/export/formats" },
      ],
    },
    {
      title: "Bulk editing",
      code: "QBN028",
      actions: [
        {
          label: "Change many questions",
          method: "POST",
          path: "/units/:id/bulk-edit",
          fields: [
            id("Unit ID"),
            t("ids", "Question IDs", { type: "list" }),
            {
              name: "difficulty",
              label: "Difficulty",
              type: "select",
              options: ["easy", "medium", "hard"],
              optional: true,
            },
            t("topic", "Topic", { optional: true }),
            { name: "marks", label: "Marks", type: "number", optional: true },
            t("addTags", "Add tags", { type: "list", optional: true }),
            t("removeTags", "Remove tags", { type: "list", optional: true }),
          ],
        },
      ],
    },
    {
      title: "Bank access",
      code: "QBN030",
      actions: [
        {
          label: "Who has access",
          method: "GET",
          path: "/units/:id/access",
          fields: [id("Unit ID")],
        },
        {
          label: "Grant access",
          method: "POST",
          path: "/units/:id/access",
          fields: [
            id("Unit ID"),
            t("userId", "User ID"),
            {
              name: "level",
              label: "Level",
              type: "select",
              options: ["view", "author", "review"],
            },
          ],
        },
        { label: "Revoke", method: "POST", path: "/access/:id/revoke", fields: [id("Grant ID")] },
      ],
    },
    {
      title: "Coverage validation",
      code: "QBN035",
      actions: [
        {
          label: "Check a paper covers the outcomes",
          method: "GET",
          path: "/assessments/:id/coverage",
          fields: [
            id("Assessment ID"),
            {
              name: "minShare",
              label: "Minimum share per outcome (%)",
              type: "number",
              optional: true,
            },
          ],
        },
      ],
    },
  ],
};
