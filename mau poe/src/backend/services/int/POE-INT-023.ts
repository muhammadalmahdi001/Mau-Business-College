import { conflict, defineService, ensure, needRt } from "../../core/service";
import { findLink, putLink, linkKey, type SourceLink } from "../../runtime/integration";
/**
 * Source identifier registry: remembers which external system's id corresponds to which local record, so later syncs update rather than duplicate. `link` refuses to attach one source id to two local records (and one local record
 * to two source ids for the same source and entity) unless `relink` is given with a reason, which is audited. `resolve` looks up either direction.
 */
type In =
  | {
      op: "link";
      source: string;
      entity: string;
      sourceId: string;
      localId: string;
      relink?: { reason: string };
    }
  | { op: "resolve"; source: string; entity: string; sourceId?: string; localId?: string };
export default defineService<In, any>(
  {
    code: "POE-INT-023",
    name: "Register source identifiers",
    roles: ["system_admin", "institution_admin", "registrar"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const byLocal = (source: string, entity: string, localId: string) =>
      rt.store
        .list<SourceLink>(
          "integration.links",
          (l) => l.source === source && l.entity === entity && l.localId === localId,
        )
        .map((x) => x.doc);
    if (i.op === "resolve") {
      ensure(!!(i.sourceId || i.localId), "give sourceId or localId");
      return i.sourceId
        ? { link: findLink(rt, i.source, i.entity, i.sourceId) }
        : { links: byLocal(i.source, i.entity, i.localId!) };
    }
    ensure(!!i.sourceId && !!i.localId, "sourceId and localId are required");
    const bySrc = findLink(rt, i.source, i.entity, i.sourceId);
    const others = byLocal(i.source, i.entity, i.localId).filter((l) => l.sourceId !== i.sourceId);
    const clash = (!!bySrc && bySrc.localId !== i.localId) || others.length > 0;
    if (clash && !i.relink)
      throw conflict(
        "this source id or local record is already linked to something else; pass relink with a reason to replace it",
      );
    if (clash)
      ensure(i.relink!.reason.trim().length >= 10, "relink needs a reason (10+ characters)");
    const now = ctx.now().toISOString();
    if (clash)
      for (const o of others)
        rt.store.delete("integration.links", linkKey(o.source, o.entity, o.sourceId));
    putLink(rt, {
      source: i.source,
      entity: i.entity,
      sourceId: i.sourceId,
      localId: i.localId,
      firstSeenAt: bySrc?.firstSeenAt ?? now,
      lastSeenAt: now,
      sourceVersion: bySrc?.sourceVersion,
      sourceHash: bySrc?.sourceHash,
    });
    if (clash)
      rt.audit({
        actor: ctx.actor.id,
        action: "integration.relink",
        entity: i.entity,
        entityId: i.localId,
        data: { source: i.source, sourceId: i.sourceId, reason: i.relink!.reason },
      });
    return { linked: true, relinked: clash };
  },
);
