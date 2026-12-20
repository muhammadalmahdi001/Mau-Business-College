import { area, bool, json, list, num, op, on, panel, sel, text, date } from "../../kit/dsl";
const REF = (code: string, title: string, blurb: string) =>
  panel(code, "Reflection", title, blurb, [
    sel("op", "Operation", ["check", "save", "get"]),
    text("portfolioId", "Portfolio", { required: true, default: "P1" }),
    text("evidenceId", "Evidence"),
    area("text", "Your reflection", { help: "Used for check and save." }),
  ]);
export const EVIDENCE = [
  REF(
    "POE-REF-001",
    "Explain the context",
    "Where and when the work happened, the setting, the task and who else was there. Vague one-liners are sent back with specific advice.",
  ),
  REF(
    "POE-REF-003",
    "Explain the methods used",
    "The steps, tools and standards you used and why. Needs a sequence or tools and a reason.",
  ),
  REF(
    "POE-REF-005",
    "Lessons learned",
    "What went well, what did not, and what you would do differently.",
  ),
  REF(
    "POE-REF-007",
    "Further development needs",
    "Specific skills to build next, with a concrete way to do it.",
  ),
  panel(
    "POE-EVID-026",
    "Evidence",
    "Check a title and description",
    "Titles and descriptions must say what the evidence shows, not just its file name.",
    [
      text("title", "Title", { required: true }),
      area("description", "Description", { required: true }),
    ],
  ),
  panel(
    "POE-EVID-032",
    "Evidence",
    "Check a collection method",
    "Whether a collection method is allowed for a kind of evidence.",
    [
      text("kind", "Kind", { required: true, default: "photo" }),
      text("method", "Method", { required: true, default: "camera" }),
    ],
  ),
  panel(
    "POE-EVID-036",
    "Evidence",
    "Check alt text and transcripts",
    "Images need alt text; audio and video need a transcript.",
    [
      text("mime", "Type", { required: true, default: "image/png" }),
      text("altText", "Alt text"),
      area("transcript", "Transcript"),
      text("caption", "Caption"),
    ],
  ),
  panel(
    "POE-EVID-037",
    "Evidence",
    "Check a file type and size",
    "Validates against the file policy before any bytes are sent.",
    [
      text("fileName", "File name", { required: true, default: "photo.png" }),
      text("mime", "Type", { required: true, default: "image/png" }),
      num("sizeBytes", "Size (bytes)", { required: true, default: 2_000_000 }),
    ],
  ),
  panel(
    "POE-EVID-045",
    "Evidence",
    "Evidence identifier",
    "The stable identifier for the nth item in a portfolio.",
    [
      text("portfolioId", "Portfolio", { required: true, default: "P1" }),
      num("sequence", "Sequence", { required: true, default: 1, min: 1 }),
    ],
  ),
  panel(
    "POE-EVID-047",
    "Evidence",
    "Tags",
    "Adds and removes tags with a limit, rejecting empty or oversized ones.",
    [
      list("existing", "Existing", { default: "workshop" }),
      list("add", "Add", { default: "safety, timber" }),
      list("remove", "Remove"),
      num("maxTags", "Max tags", { default: 10 }),
    ],
  ),
  panel(
    "POE-QUAL-004",
    "Quality",
    "Authenticity signals",
    "Scores risk signals for an evidence file (metadata mismatch, duplicate hashes, odd timing) for a human to review. Never a decision.",
    [text("evidenceId", "Evidence", { required: true, default: "E1" })],
  ),
  panel(
    "POE-QUAL-009",
    "Quality",
    "Duplicate file check",
    "Looks for the same file hash within the scope you are allowed to see.",
    [
      json("candidate", "Candidate", { evidenceId: "E9", learnerId: "L1", sha256: "a".repeat(64) }),
      json("pool", "Pool", [{ evidenceId: "E1", learnerId: "L1", sha256: "a".repeat(64) }]),
      sel("scope", "Scope", ["portfolio", "learner", "institution"]),
    ],
  ),
  panel(
    "POE-QUAL-013",
    "Quality",
    "Individual or collaborative work",
    "Records whether the work was individual and, if not, who contributed what.",
    [
      text("evidenceId", "Evidence", { required: true, default: "E1" }),
      bool("individual", "Produced individually", { default: true }),
      bool("confirmSoleAuthorship", "I confirm sole authorship", { default: true }),
    ],
  ),
  panel(
    "POE-FOL-008",
    "Folio",
    "Resolve a folio reference",
    "Turns a stable reference into the evidence it points to, or the reverse.",
    [text("ref", "Reference"), text("evidenceId", "Evidence")],
  ),
  panel(
    "POE-CDACC-030",
    "Standards",
    "Check an integration claim",
    "Refuses any claim of a direct integration with an awarding body unless it is an approved, verified one.",
    [
      text("claim", "Claim", {
        required: true,
        default: "Direct submission to the awarding body portal",
      }),
      text("integrationId", "Integration id"),
      list("approvedIntegrations", "Approved integrations"),
    ],
  ),
];
void op;
void on;
void json;
void date;
