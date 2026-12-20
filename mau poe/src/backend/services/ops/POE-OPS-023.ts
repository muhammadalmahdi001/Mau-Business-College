import { defineService } from "../../core/service";
export default defineService<
  {
    statements: Array<{
      id: string;
      text: string;
      kind: "assumption" | "measured";
      measurementRef?: string;
      measuredOn?: string;
      environment?: string;
    }>;
  },
  { valid: boolean; problems: string[]; assumptions: number; measured: number }
>(
  {
    code: "POE-OPS-023",
    name: "Document capacity assumptions and measured performance",
    roles: ["system_admin", "qa_officer", "institution_admin"],
  },
  ({ statements }) => {
    const p: string[] = [];
    for (const s of statements) {
      if (s.kind === "measured") {
        if (!s.measurementRef || !s.measuredOn || !s.environment)
          p.push(
            `${s.id}: a measured figure needs a measurement reference, date and test environment`,
          );
      } else if (/\b(validated|proven|tested|guaranteed|supports? \d+)/i.test(s.text))
        p.push(`${s.id}: an assumption must not be worded as validated or guaranteed`);
    }
    return {
      valid: !p.length,
      problems: p,
      assumptions: statements.filter((s) => s.kind === "assumption").length,
      measured: statements.filter((s) => s.kind === "measured").length,
    };
  },
);
