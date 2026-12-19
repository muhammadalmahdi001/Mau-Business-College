// A36 LIB003 — e-book integration through an OPDS catalogue feed (the standard e-book distribution format). Fetches the configured feed, shows what is new, and imports selected entries as catalogue resources, skipping ISBNs already held. NOT run against a live feed here — no outside network in the sandbox.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { isValidIsbn } from "./library-metadata.js";
import { parseOpds } from "./a36-lib-rules.js";
import { staffOnly, syncMeta, type Actor } from "./library-policy-core.js";
import { getText, markSync, providerOf } from "./library-provider-core.js";
export async function browseFeed(actor: Actor, providerId?: string) {
  staffOnly(actor);
  const p = await providerOf("opds", providerId);
  const key = p.secretEnv ? process.env[p.secretEnv] : undefined;
  const xml = await getText(p.baseUrl, key ? { Authorization: `Bearer ${key}` } : {});
  const entries = parseOpds(xml);
  await markSync(p.id, `${entries.length} entries`);
  const have = new Set(
    (
      await prisma.libraryResourceMeta.findMany({
        where: {
          isbn: { in: entries.map((e) => e.isbn?.replace(/-/g, "")).filter(Boolean) as string[] },
        },
        select: { isbn: true },
      })
    ).map((m) => m.isbn),
  );
  return entries.map((e, i) => ({
    index: i,
    ...e,
    alreadyHeld: !!e.isbn && have.has(e.isbn.replace(/-/g, "")),
  }));
}
export async function importFromFeed(actor: Actor, indexes: number[], providerId?: string) {
  const all = await browseFeed(actor, providerId);
  let created = 0;
  const skipped: { index: number; reason: string }[] = [];
  for (const i of new Set(indexes)) {
    const e = all[i];
    if (!e) {
      skipped.push({ index: i, reason: "No such entry." });
      continue;
    }
    if (e.alreadyHeld) {
      skipped.push({ index: i, reason: "Already in the catalogue." });
      continue;
    }
    const isbn = e.isbn && isValidIsbn(e.isbn) ? e.isbn.replace(/-/g, "") : null;
    const res = await prisma.libraryResource.create({
      data: {
        title: e.title,
        author: e.author,
        type: "ebook",
        licence: "licensed",
        externalUrl: e.url,
        metadata: isbn ? { isbn } : undefined,
      },
    });
    await syncMeta(res, true);
    created++;
  }
  await audit(actor.id, "LIBRARY_FEED_IMPORT", "LibraryProvider", providerId ?? "default", {
    created,
  });
  if (!created && !skipped.length) return fail(400, "Choose at least one entry.");
  return { created, skipped };
}
