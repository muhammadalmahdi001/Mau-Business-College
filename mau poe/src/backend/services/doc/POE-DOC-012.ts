import { defineService, ensure, needRt, invalid } from "../../core/service";
import { C3 } from "../../runtime/collections";

export interface SourceDoc {
  id: string;
  title: string;
  publisher: string;
  edition: string;
  url: string;
  retrievedOn: string;
  effectiveOn?: string;
  supersededBy?: string | null;
  citedBy: string[];
  recordedBy: string;
  recordedAt: string;
}
type In =
  | {
      op: "record";
      id: string;
      title: string;
      publisher: string;
      edition: string;
      url: string;
      retrievedOn: string;
      effectiveOn?: string;
      citedBy?: string[];
    }
  | { op: "supersede"; id: string; supersededBy: string }
  | { op: "review"; maxAgeDays?: number; knownCitations?: string[] }
  | { op: "list" };
const DAY = 86400_000;
/**
 * Official sources and the edition applied. Nothing is looked up or assumed: a human records which publication and edition was read and
 * when. `review` flags sources whose reading is older than the allowed age, sources that were superseded but are still cited, sources
 * recorded without a link or an edition, and citations that point at no recorded source.
 */
export default defineService<In, Record<string, unknown>>(
  {
    code: "POE-DOC-012",
    name: "Record official sources and editions",
    roles: ["qa_officer", "programme_coordinator", "institution_admin", "system_admin", "auditor"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const all = () => rt.store.list<SourceDoc>(C3.sources).map((v) => v.doc);
    if (i.op === "list") return { sources: all().sort((a, b) => a.id.localeCompare(b.id)) };
    if (i.op === "record") {
      ensure(
        ctx.actor.roles.some((r) =>
          ["qa_officer", "programme_coordinator", "institution_admin", "system_admin"].includes(r),
        ),
        "only a QA officer, coordinator or administrator may record a source",
      );
      for (const f of ["id", "title", "publisher", "edition", "url", "retrievedOn"] as const)
        ensure(String(i[f] ?? "").trim() !== "", `'${f}' is required`);
      if (!/^https?:\/\//i.test(i.url)) throw invalid("the source link must be an http(s) address");
      const rd = Date.parse(i.retrievedOn);
      ensure(Number.isFinite(rd), "retrievedOn is not a date");
      ensure(rd <= ctx.now().getTime() + DAY, "retrievedOn is in the future");
      const prev = rt.store.get<SourceDoc>(C3.sources, i.id);
      const doc: SourceDoc = {
        id: i.id,
        title: i.title.trim(),
        publisher: i.publisher.trim(),
        edition: i.edition.trim(),
        url: i.url.trim(),
        retrievedOn: i.retrievedOn,
        effectiveOn: i.effectiveOn,
        supersededBy: prev?.supersededBy ?? null,
        citedBy: [...new Set([...(prev?.citedBy ?? []), ...(i.citedBy ?? [])])].sort(),
        recordedBy: ctx.actor.id,
        recordedAt: ctx.now().toISOString(),
      };
      rt.store.put(C3.sources, i.id, doc);
      rt.audit({
        actor: ctx.actor.id,
        action: "source.recorded",
        entity: "source",
        entityId: i.id,
        detail: { edition: doc.edition },
      } as never);
      return { recorded: doc };
    }
    if (i.op === "supersede") {
      ensure(i.id !== i.supersededBy, "a source cannot supersede itself");
      const a = rt.store.get<SourceDoc>(C3.sources, i.id);
      const b = rt.store.get<SourceDoc>(C3.sources, i.supersededBy);
      ensure(!!a, `no source ${i.id}`);
      ensure(!!b, `the replacement ${i.supersededBy} must be recorded first`);
      ensure(!b!.supersededBy, "the replacement is itself superseded");
      rt.store.put(C3.sources, i.id, { ...a!, supersededBy: i.supersededBy });
      rt.audit({
        actor: ctx.actor.id,
        action: "source.superseded",
        entity: "source",
        entityId: i.id,
        detail: { by: i.supersededBy },
      } as never);
      return { superseded: i.id, by: i.supersededBy };
    }
    const max = i.maxAgeDays ?? 365;
    const now = ctx.now().getTime();
    const problems: Array<{ id: string; problem: string }> = [];
    const docs = all();
    for (const s of docs) {
      const age = Math.floor((now - Date.parse(s.retrievedOn)) / DAY);
      if (age > max)
        problems.push({
          id: s.id,
          problem: `read ${age} days ago (limit ${max}); check for a newer edition`,
        });
      if (s.supersededBy && s.citedBy.length)
        problems.push({
          id: s.id,
          problem: `superseded by ${s.supersededBy} but still cited by ${s.citedBy.join(", ")}`,
        });
      if (!s.edition.trim() || !s.url.trim())
        problems.push({ id: s.id, problem: "edition or link missing" });
    }
    const ids = new Set(docs.map((d) => d.id));
    for (const c of i.knownCitations ?? [])
      if (!ids.has(c)) problems.push({ id: c, problem: "cited but no source is recorded" });
    return { checked: docs.length, ok: problems.length === 0, problems };
  },
);
