import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export interface Q {
  text?: string;
  status?: string[];
  tags?: string[];
  unitCriterionIds?: string[];
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}
export default defineService<
  { evidence: Evidence[]; q: Q },
  { items: Evidence[]; total: number; page: number; pages: number }
>(
  {
    code: "POE-EVID-048",
    name: "Support evidence search and filtering",
    roles: "any",
    covers: ["POE-OPS-004"],
  },
  ({ evidence, q }) => {
    const t = q.text?.trim().toLowerCase();
    let r = evidence.filter(
      (e) =>
        (!t || e.title.toLowerCase().includes(t) || e.tags.some((x) => x.includes(t))) &&
        (!q.status?.length || q.status.includes(e.status)) &&
        (!q.tags?.length || q.tags.every((x) => e.tags.includes(x))) &&
        (!q.unitCriterionIds?.length ||
          e.criterionIds.some((c) => q.unitCriterionIds!.includes(c))) &&
        (!q.from || e.collectedAt >= q.from) &&
        (!q.to || e.collectedAt <= q.to),
    );
    r = r.sort((a, b) => b.collectedAt.localeCompare(a.collectedAt) || a.id.localeCompare(b.id));
    const size = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
    const pages = Math.max(1, Math.ceil(r.length / size));
    const page = Math.min(Math.max(q.page ?? 1, 1), pages);
    return { items: r.slice((page - 1) * size, page * size), total: r.length, page, pages };
  },
);
