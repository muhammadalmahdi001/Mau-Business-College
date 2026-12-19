// A36 LIB002 — digital-book integration. Looks an ISBN up at a configured book-metadata provider (Open Library's books API by default) and returns title, author, publisher, date and pages ready to catalogue; can create the resource in one step. NOT run against the live provider here — the sandbox has no outside network.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { isValidIsbn } from "./library-metadata.js";
import { openLibraryUrl, parseOpenLibrary } from "./a36-lib-rules.js";
import { assertIdentifiersFree, staffOnly, syncMeta, type Actor } from "./library-policy-core.js";
import { getText, markSync, providerOf } from "./library-provider-core.js";
export async function lookupIsbn(actor: Actor, isbn: string, providerId?: string) {
  staffOnly(actor);
  if (!isValidIsbn(isbn)) return fail(400, "That ISBN's check digit doesn't add up.");
  const p = await providerOf("book_metadata", providerId);
  const url = p.baseUrl.includes("openlibrary.org")
    ? openLibraryUrl(isbn)
    : `${p.baseUrl.replace(/\/+$/, "")}?isbn=${encodeURIComponent(isbn)}`;
  const key = p.secretEnv ? process.env[p.secretEnv] : undefined;
  const text = await getText(url, key ? { Authorization: `Bearer ${key}` } : {});
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    await markSync(p.id, "bad JSON");
    return fail(502, "The provider's answer wasn't understood.");
  }
  const found = parseOpenLibrary(json, isbn);
  await markSync(p.id, found ? "ok" : "not found");
  return found ? { ...found, found: true as const, isbn } : { found: false as const };
}
export async function catalogueFromIsbn(actor: Actor, isbn: string, subject?: string) {
  const r = await lookupIsbn(actor, isbn);
  if (!r.found) return fail(404, "The provider has no record of that ISBN.");
  await assertIdentifiersFree({ isbn });
  const md: Record<string, string> = { isbn: isbn.replace(/[\s-]/g, "") };
  if (r.publisher) md.publisher = r.publisher;
  const yr = /\d{4}/.exec(r.publicationDate ?? "")?.[0];
  if (yr) md.year = yr;
  const res = await prisma.libraryResource.create({
    data: {
      title: r.title,
      author: r.author,
      type: "ebook",
      subject: subject ?? null,
      licence: "licensed",
      metadata: md,
    },
  });
  await syncMeta(res, true);
  return res;
}
