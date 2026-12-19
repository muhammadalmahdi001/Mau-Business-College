// A40 UX011 — status words with an icon and a plain meaning, kept in step with backend a40-ux-rules STATUS_VOCAB (a test compares the keys). Never rely on colour alone.
export type Tone = "good" | "warn" | "bad" | "info" | "neutral";
export const STATUS: Record<string, { label: string; icon: string; tone: Tone; meaning: string }> =
  {
    submitted: {
      label: "Submitted",
      icon: "✔",
      tone: "good",
      meaning: "Handed in and waiting to be marked.",
    },
    graded: {
      label: "Graded",
      icon: "★",
      tone: "good",
      meaning: "Marked: the result is available.",
    },
    pending: { label: "Pending", icon: "⏳", tone: "warn", meaning: "Waiting for someone to act." },
    overdue: { label: "Overdue", icon: "⚠", tone: "bad", meaning: "The due date has passed." },
    draft: { label: "Draft", icon: "✎", tone: "neutral", meaning: "Not yet sent." },
    open: { label: "Open", icon: "●", tone: "info", meaning: "In progress or accepting input." },
    closed: {
      label: "Closed",
      icon: "■",
      tone: "neutral",
      meaning: "No longer accepting changes.",
    },
    approved: { label: "Approved", icon: "✔", tone: "good", meaning: "Accepted." },
    rejected: { label: "Rejected", icon: "✖", tone: "bad", meaning: "Not accepted." },
    decided: { label: "Decided", icon: "⚖", tone: "info", meaning: "A decision has been made." },
    under_review: { label: "Under review", icon: "🔍", tone: "warn", meaning: "Being looked at." },
    active: { label: "Active", icon: "●", tone: "good", meaning: "Currently running." },
    failed: { label: "Failed", icon: "✖", tone: "bad", meaning: "It did not work." },
    scheduled: {
      label: "Scheduled",
      icon: "📅",
      tone: "info",
      meaning: "Planned for a later time.",
    },
    resolved: { label: "Resolved", icon: "✔", tone: "good", meaning: "The issue is closed." },
    escalated: {
      label: "Escalated",
      icon: "▲",
      tone: "bad",
      meaning: "Passed to a more senior person.",
    },
  };
export const statusInfo = (s: string) =>
  STATUS[s.toLowerCase().replace(/[\s-]+/g, "_")] ?? {
    label: s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
    icon: "•",
    tone: "neutral" as Tone,
    meaning: "",
  };
