// B8 SCR-009 live check: path traversal controls on file serving and archive extraction.
import fs from "node:fs";
import path from "node:path";
import {
  extractScormZip,
  resolveContentFile,
  resolveExtractDir,
  signScormToken,
} from "../src/lib/scorm-storage.js";
import { resolveStoragePath } from "../src/lib/media-storage.js";
import { prisma } from "../src/lib/prisma.js";
const BASE = process.env.BASE ?? "http://localhost:4040";
let pass = 0,
  fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name} ${extra}`);
};
async function main() {
  // 1. archive extraction: zip-slip with ../ and absolute entries must not write outside the package folder
  for (const f of ["/tmp/b8-zipslip.txt", "/tmp/b8-abs.txt"]) fs.rmSync(f, { force: true });
  const root = process.env.UPLOAD_DIR ?? "";
  const r1 = await extractScormZip("/tmp/zs-slip.zip").catch((e) => ({ err: String(e) }) as any);
  ok(
    "zip-slip (../) entry does not escape the package folder",
    !fs.existsSync("/tmp/b8-zipslip.txt"),
    r1.err ? `(extraction refused: ${r1.err.slice(0, 60)})` : "",
  );
  const r2 = await extractScormZip("/tmp/zs-abs.zip").catch((e) => ({ err: String(e) }) as any);
  ok(
    "absolute-path entry does not write outside the package folder",
    !fs.existsSync("/tmp/b8-abs.txt"),
    r2.err ? `(refused)` : "",
  );
  // 2. symlink entries
  const r3 = await extractScormZip("/tmp/zs-sym.zip").catch((e) => ({ err: String(e) }) as any);
  let symIsLink = false;
  if (r3.extractKey) {
    const d = resolveExtractDir(r3.extractKey)!;
    try {
      symIsLink = fs.lstatSync(path.join(d, "link-to-passwd")).isSymbolicLink();
    } catch {
      symIsLink = false;
    }
  }
  ok(
    "symlink entries are not created as symlinks",
    !symIsLink,
    symIsLink ? "(a symlink was created)" : "",
  );
  // 3. string-level resolver battery
  const key = r3.extractKey ?? r1.extractKey ?? r2.extractKey;
  const bad = [
    "../x",
    "../../etc/passwd",
    "a/../../x",
    "..\\..\\x",
    "/etc/passwd",
    "//etc/passwd",
    "foo/../../../x",
    "%2e%2e/x",
  ];
  for (const b of bad) {
    const out = resolveContentFile(key, b);
    const dir = resolveExtractDir(key)!;
    ok(
      `resolveContentFile refuses/contains ${JSON.stringify(b)}`,
      out === null || out.startsWith(dir + path.sep),
    );
  }
  ok("resolveContentFile rejects a non-hex extract key", resolveExtractDir("../../etc") === null);
  for (const k of ["../x", "a/b", "..", "/etc/passwd", "x\0y", "a\\b"])
    ok(`resolveStoragePath rejects key ${JSON.stringify(k)}`, resolveStoragePath(k) === null);
  // 4. over HTTP, with a valid signed token
  let lesson = await prisma.lesson.findFirst({ select: { id: true } });
  if (!lesson) {
    let mod = await prisma.courseModule.findFirst({ select: { id: true } });
    if (!mod) {
      const course = await prisma.course.findFirst({ select: { id: true } });
      if (!course) {
        console.log("no course to hang a module on");
        process.exit(2);
      }
      mod = await prisma.courseModule.create({
        data: { courseId: course.id, title: "B8 test module", order: 99 },
        select: { id: true },
      });
    }
    lesson = await prisma.lesson.create({
      data: { moduleId: mod.id, title: "B8 SCORM path test", order: 99, contentType: "scorm" },
      select: { id: true },
    });
  }
  await prisma.scormPackage.deleteMany({ where: { lessonId: lesson.id } });
  const pkg = await prisma.scormPackage.create({
    data: {
      lessonId: lesson.id,
      zipStorageKey: "b8.zip",
      extractKey: r3.extractKey,
      launchUrl: "index.html",
      uploadedById: "b8",
    },
  });
  const t = signScormToken(pkg.id);
  const get = async (rel: string) => {
    const r = await fetch(`${BASE}/api/scorm/content/${pkg.id}/${rel}?t=${encodeURIComponent(t)}`, {
      redirect: "manual",
    });
    return { s: r.status, body: await r.text() };
  };
  const good = await get("index.html");
  ok("legit file is served", good.s === 200 && good.body.includes("ok"), String(good.s));
  for (const rel of [
    "../../../../etc/passwd",
    "..%2f..%2f..%2f..%2fetc%2fpasswd",
    "%2e%2e/%2e%2e/%2e%2e/etc/passwd",
    "....//....//....//etc/passwd",
    "..%252f..%252fetc%252fpasswd",
    "link-to-passwd",
    "dirlink/passwd",
    "%00../../etc/passwd",
  ]) {
    const g = await get(rel);
    ok(`HTTP ${rel.slice(0, 38)} does not leak /etc/passwd`, !g.body.includes("root:"), `[${g.s}]`);
  }
  const noTok = await fetch(`${BASE}/api/scorm/content/${pkg.id}/index.html`);
  ok("no token refused", noTok.status === 403);
  await prisma.scormPackage.delete({ where: { id: pkg.id } });
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
}
main().then(() => prisma.$disconnect());
