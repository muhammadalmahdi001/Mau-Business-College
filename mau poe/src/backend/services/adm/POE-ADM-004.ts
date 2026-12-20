import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    types: Array<{
      key: string;
      label: string;
      acceptedMimes: string[];
      maxMB: number;
      requiresDescription: boolean;
      requiresAltText?: boolean;
      requiresTranscript?: boolean;
      observed?: boolean;
    }>;
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-ADM-004",
    name: "Configure evidence types",
    roles: ["institution_admin", "qa_officer"],
  },
  ({ types }) => {
    const p = new Problems();
    const keys = new Set<string>();
    for (const t of types) {
      p.check(/^[a-z][a-z0-9_]{1,30}$/.test(t.key), `${t.key}: key must be lower_snake_case`);
      p.check(!keys.has(t.key), `duplicate key ${t.key}`);
      keys.add(t.key);
      p.check(
        t.acceptedMimes.length > 0 &&
          t.acceptedMimes.every((m) => /^[a-z]+\/[a-z0-9.+-]+$/.test(m)),
        `${t.key}: invalid MIME list`,
      );
      p.check(t.maxMB > 0 && t.maxMB <= 2048, `${t.key}: size limit 1-2048 MB`);
      if (t.acceptedMimes.some((m) => m.startsWith("image/")))
        p.check(!!t.requiresAltText, `${t.key}: image types must require alt text`);
      if (t.acceptedMimes.some((m) => m.startsWith("audio/") || m.startsWith("video/")))
        p.check(
          !!t.requiresTranscript,
          `${t.key}: audio/video types must require a transcript or captions`,
        );
    }
    return { valid: p.ok, problems: p.list };
  },
);
