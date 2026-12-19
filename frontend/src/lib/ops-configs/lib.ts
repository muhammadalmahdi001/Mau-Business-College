// A36 — library and resources (LIB002–LIB045).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const n = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "number",
  ...extra,
});
const o = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField =>
  t(name, label, { optional: true, ...extra });
const id = (label = "Resource ID") => t("id", label);
const sel = (name: string, label: string, options: string[], optional = false): OpsField => ({
  name,
  label,
  type: "select",
  options,
  optional,
});
const PRI = ["required", "recommended", "further"];
export const libraryStaffOps: OpsConfig = {
  base: "/registry-lib",
  sections: [
    {
      title: "Identifiers, edition, citation",
      code: "LIB012 · LIB013 · LIB015",
      actions: [
        {
          label: "Set edition / publication date",
          method: "POST",
          path: "/resources/:id/edition",
          help: "Dates: 2019, 2019-05 or 2019-05-14.",
          fields: [id(), o("edition", "Edition"), o("publicationDate", "Publication date")],
        },
        {
          label: "Set ISBN / DOI / handle",
          method: "POST",
          path: "/resources/:id/identifiers",
          fields: [id(), o("isbn", "ISBN"), o("doi", "DOI"), o("handle", "Handle")],
        },
        {
          label: "Identifiers and links",
          method: "GET",
          path: "/resources/:id/identifiers",
          fields: [id()],
        },
        {
          label: "Find by identifier",
          method: "GET",
          path: "/identifier-lookup",
          fields: [sel("kind", "Kind", ["isbn", "doi", "handle"]), t("value", "Value")],
        },
        {
          label: "Set citation style",
          method: "POST",
          path: "/citation-style",
          help: "Leave the course blank for the college default.",
          fields: [sel("style", "Style", ["apa", "mla", "harvard"]), o("courseId", "Course ID")],
        },
        { label: "Citation settings", method: "GET", path: "/citation-style" },
        {
          label: "Cite a resource",
          method: "GET",
          path: "/resources/:id/cite",
          fields: [
            id(),
            o("courseId", "Course ID"),
            sel("style", "Style", ["apa", "mla", "harvard"], true),
          ],
        },
      ],
    },
    {
      title: "Health, approval, licences",
      code: "LIB024 · LIB026 · LIB028 · LIB029 · LIB034 · LIB035",
      actions: [
        {
          label: "Check one link now",
          method: "POST",
          path: "/availability/:id/check",
          fields: [id()],
        },
        {
          label: "Check stale links",
          method: "POST",
          path: "/availability/check-all",
          fields: [n("limit", "How many", { optional: true })],
        },
        { label: "Unavailable resources", method: "GET", path: "/availability/report" },
        {
          label: "Give access until a date",
          method: "POST",
          path: "/access-expiry",
          fields: [
            t("resourceId", "Resource ID"),
            t("userId", "User ID"),
            { name: "expiresAt", label: "Ends", type: "datetime" },
            o("reason", "Reason"),
          ],
        },
        {
          label: "Access ending soon",
          method: "GET",
          path: "/access-expiry/soon",
          fields: [n("days", "Within days", { optional: true })],
        },
        { label: "Run expiry now", method: "POST", path: "/access-expiry/sweep" },
        { label: "Broken-resource reports", method: "GET", path: "/broken" },
        {
          label: "Mark a resource fixed",
          method: "POST",
          path: "/resources/:id/resolve-broken",
          fields: [id(), o("note", "Note")],
        },
        {
          label: "Require approval for new resources",
          method: "POST",
          path: "/approval/setting",
          fields: [sel("on", "Required", ["true", "false"])],
        },
        {
          label: "Submit for approval",
          method: "POST",
          path: "/resources/:id/submit",
          fields: [id()],
        },
        {
          label: "Approve or send back",
          method: "POST",
          path: "/resources/:id/decide",
          fields: [
            id(),
            sel("approve", "Decision", ["true", "false"]),
            o("note", "Note (needed to send back)"),
          ],
        },
        {
          label: "Approval queue",
          method: "GET",
          path: "/approval/queue",
          fields: [sel("status", "Status", ["in_review", "draft", "rejected", "approved"], true)],
        },
        {
          label: "Set download policy",
          method: "POST",
          path: "/resources/:id/download-policy",
          fields: [id(), sel("policy", "Policy", ["allowed", "view_only", "staff_only"])],
        },
        { label: "Policy counts", method: "GET", path: "/download-policies" },
        {
          label: "Set licence notice",
          method: "POST",
          path: "/resources/:id/licence",
          fields: [
            id(),
            o("holder", "Licence holder"),
            o("notice", "Notice shown to readers"),
            { name: "expiresAt", label: "Licence ends", type: "datetime", optional: true },
          ],
        },
        {
          label: "Licences ending",
          method: "GET",
          path: "/licences/expiring",
          fields: [n("days", "Within days", { optional: true })],
        },
        { label: "Warn librarians now", method: "POST", path: "/licences/warn" },
      ],
    },
    {
      title: "Accessibility, usefulness, versions",
      code: "LIB030 · LIB031 · LIB038",
      actions: [
        {
          label: "Add accessible alternative",
          method: "POST",
          path: "/resources/:id/alternatives",
          fields: [
            id(),
            sel("kind", "Kind", [
              "transcript",
              "captions",
              "audio",
              "large_print",
              "braille",
              "plain_text",
              "sign_language",
            ]),
            o("url", "Link"),
            o("mediaAssetId", "Uploaded file ID"),
            o("language", "Language"),
            o("note", "Note"),
          ],
        },
        {
          label: "Remove alternative",
          method: "POST",
          path: "/alternatives/:id/remove",
          fields: [id("Alternative ID")],
        },
        {
          label: "Videos without alternatives",
          method: "GET",
          path: "/missing-alternatives",
          fields: [
            sel(
              "type",
              "Type",
              ["video", "ebook", "journal", "oer", "case_study", "government_doc"],
              true,
            ),
          ],
        },
        {
          label: "Usefulness of a resource",
          method: "GET",
          path: "/resources/:id/usefulness",
          fields: [id()],
        },
        { label: "Lowest-rated resources", method: "GET", path: "/low-rated" },
        {
          label: "Version history",
          method: "GET",
          path: "/resources/:id/versions",
          fields: [id()],
        },
        {
          label: "Restore a version",
          method: "POST",
          path: "/resources/:id/versions/restore",
          fields: [id(), n("versionNo", "Version")],
        },
      ],
    },
    {
      title: "Import and export",
      code: "LIB039",
      actions: [
        { label: "CSV template", method: "GET", path: "/import/template" },
        {
          label: "Check a CSV (dry run)",
          method: "POST",
          path: "/import/preview",
          fields: [{ name: "csv", label: "CSV text", type: "textarea" }],
        },
        {
          label: "Import the valid rows",
          method: "POST",
          path: "/import/commit",
          fields: [{ name: "csv", label: "CSV text", type: "textarea" }],
        },
        {
          label: "Export the catalogue",
          method: "GET",
          path: "/export",
          fields: [
            sel(
              "type",
              "Type",
              ["ebook", "journal", "oer", "video", "case_study", "government_doc"],
              true,
            ),
          ],
        },
      ],
    },
    {
      title: "Outside providers",
      code: "LIB002 · LIB003 · LIB005 · LIB008 · LIB027",
      actions: [
        {
          label: "Register a provider",
          method: "POST",
          path: "/providers",
          help: "Kinds: book_metadata (Open Library), opds (e-book feed), video_oembed, licensed_db (proxy address), signon. Secrets are named environment variables, never typed here.",
          fields: [
            sel("kind", "Kind", ["book_metadata", "opds", "video_oembed", "licensed_db", "signon"]),
            t("name", "Name"),
            t("baseUrl", "Address (https)"),
            o("secretEnv", "Secret variable name"),
          ],
        },
        { label: "Providers", method: "GET", path: "/providers", fields: [o("kind", "Kind")] },
        {
          label: "Look up an ISBN",
          method: "GET",
          path: "/providers/isbn",
          fields: [t("isbn", "ISBN")],
        },
        {
          label: "Catalogue from ISBN",
          method: "POST",
          path: "/providers/isbn/catalogue",
          fields: [t("isbn", "ISBN"), o("subject", "Subject")],
        },
        { label: "Browse the e-book feed", method: "GET", path: "/providers/feed" },
        {
          label: "Import feed entries",
          method: "POST",
          path: "/providers/feed/import",
          fields: [{ name: "indexes", label: "Entry numbers", type: "list" } as OpsField],
        },
        {
          label: "Look up a video",
          method: "GET",
          path: "/providers/video",
          fields: [t("url", "Video address")],
        },
        {
          label: "Catalogue a video",
          method: "POST",
          path: "/providers/video/catalogue",
          fields: [t("url", "Video address"), o("subject", "Subject")],
        },
        {
          label: "Launch a licensed database",
          method: "GET",
          path: "/resources/:id/launch",
          fields: [id()],
        },
        {
          label: "Database usage",
          method: "GET",
          path: "/database-usage",
          fields: [n("days", "Days", { optional: true })],
        },
        { label: "Issue a sign-on ticket", method: "POST", path: "/sso/ticket" },
        {
          label: "Verify a ticket",
          method: "POST",
          path: "/sso/verify",
          fields: [t("ticket", "Ticket")],
        },
      ],
    },
  ],
};
export const libraryTrainerOps: OpsConfig = {
  base: "/registry-lib",
  sections: [
    {
      title: "Course reading lists",
      code: "LIB021 · LIB022 · LIB044 · LIB045",
      actions: [
        {
          label: "New reading list",
          method: "POST",
          path: "/course-lists",
          fields: [t("courseId", "Course ID"), t("title", "Title")],
        },
        {
          label: "Lists for a course",
          method: "GET",
          path: "/course-lists",
          fields: [t("courseId", "Course ID")],
        },
        { label: "Open a list", method: "GET", path: "/course-lists/:id", fields: [id("List ID")] },
        {
          label: "Add a resource",
          method: "POST",
          path: "/course-lists/:id/items",
          fields: [
            id("List ID"),
            t("resourceId", "Resource ID"),
            sel("priority", "Priority", PRI, true),
            n("weekNo", "Week", { optional: true }),
            o("note", "Note"),
          ],
        },
        {
          label: "Remove a resource",
          method: "POST",
          path: "/course-lists/:id/items/remove",
          fields: [id("List ID"), t("resourceId", "Resource ID")],
        },
        {
          label: "Publish / unpublish",
          method: "POST",
          path: "/course-lists/:id/publish",
          fields: [id("List ID"), sel("publish", "Publish", ["true", "false"])],
        },
        {
          label: "Recommend one resource",
          method: "POST",
          path: "/recommend-to-course",
          fields: [
            t("courseId", "Course ID"),
            t("resourceId", "Resource ID"),
            t("reason", "Why"),
            sel("priority", "Priority", PRI, true),
            n("weekNo", "Week", { optional: true }),
          ],
        },
        {
          label: "What I recommended",
          method: "GET",
          path: "/my-recommendations-given",
          fields: [o("courseId", "Course ID")],
        },
        {
          label: "Class completion",
          method: "GET",
          path: "/course-lists/:id/completion",
          fields: [id("List ID"), n("week", "Current week", { optional: true })],
        },
        {
          label: "Nudge learners who are behind",
          method: "POST",
          path: "/course-lists/:id/nudge",
          fields: [id("List ID"), n("week", "Current week")],
        },
        {
          label: "Map resource to outcome",
          method: "POST",
          path: "/outcome-map",
          fields: [
            t("resourceId", "Resource ID"),
            t("outcomeId", "Outcome ID"),
            sel("strength", "Strength", ["core", "supporting"], true),
          ],
        },
        {
          label: "Unmap",
          method: "POST",
          path: "/outcome-map/remove",
          fields: [t("resourceId", "Resource ID"), t("outcomeId", "Outcome ID")],
        },
        {
          label: "Outcome coverage for a unit",
          method: "GET",
          path: "/outcome-map/unit/:id",
          fields: [id("Unit ID")],
        },
        {
          label: "Resources for an outcome",
          method: "GET",
          path: "/outcome-map/outcome/:id",
          fields: [id("Outcome ID")],
        },
      ],
    },
  ],
};
export const libraryLearnerOps: OpsConfig = {
  base: "/registry-lib",
  sections: [
    {
      title: "My reading",
      code: "LIB021 · LIB023 · LIB037 · LIB044",
      actions: [
        { label: "My course reading lists", method: "GET", path: "/course-lists/mine" },
        {
          label: "How far through a list am I",
          method: "GET",
          path: "/course-lists/:id/completion/mine",
          fields: [id("List ID")],
        },
        {
          label: "Record progress",
          method: "POST",
          path: "/progress/:id",
          fields: [
            id(),
            n("percent", "Percent", { optional: true }),
            n("page", "Page", { optional: true }),
            n("totalPages", "Total pages", { optional: true }),
            sel("done", "Finished", ["true", "false"], true),
          ],
        },
        { label: "My shelf", method: "GET", path: "/progress" },
        {
          label: "Forget my progress",
          method: "POST",
          path: "/progress/:id/clear",
          fields: [id()],
        },
        {
          label: "Recommended for me",
          method: "GET",
          path: "/recommendations",
          fields: [n("limit", "How many", { optional: true })],
        },
      ],
    },
    {
      title: "Help and alerts",
      code: "LIB026 · LIB028 · LIB031 · LIB035 · LIB040",
      actions: [
        {
          label: "Report a broken resource",
          method: "POST",
          path: "/resources/:id/report-broken",
          fields: [id(), o("detail", "What happened")],
        },
        {
          label: "Alternatives for a resource",
          method: "GET",
          path: "/resources/:id/alternatives",
          fields: [id()],
        },
        { label: "Licence notice", method: "GET", path: "/resources/:id/licence", fields: [id()] },
        {
          label: "Can I download it",
          method: "GET",
          path: "/resources/:id/download-check",
          fields: [id()],
        },
        { label: "When does my access end", method: "GET", path: "/access-expiry/mine" },
        {
          label: "Tell me when it's back / new in a subject",
          method: "POST",
          path: "/subscriptions",
          fields: [
            sel("kind", "Kind", ["available_again", "new_in_subject"]),
            o("resourceId", "Resource ID"),
            o("subject", "Subject"),
          ],
        },
        { label: "My alerts", method: "GET", path: "/subscriptions" },
        {
          label: "Stop an alert",
          method: "POST",
          path: "/subscriptions/:id/remove",
          fields: [id("Alert ID")],
        },
      ],
    },
  ],
};
