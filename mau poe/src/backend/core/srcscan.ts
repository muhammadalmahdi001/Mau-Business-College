import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PoeError } from "./service";
import { listPkgFiles, pkgRoot } from "./pkgfiles";

export interface SrcFile {
  path: string;
  text: string;
}
/** The subsystem's own source files, from the package folder, or from `files` supplied by the caller (a production image ships only dist/ and src/). */
export function sourceFiles(supplied?: SrcFile[], dir = "src/backend", ext = /\.tsx?$/): SrcFile[] {
  if (supplied) return supplied;
  const root = pkgRoot();
  if (!root)
    throw new PoeError(
      "PKG_NOT_FOUND",
      "the source files are not next to the running code; pass them as `files`",
      424,
    );
  return listPkgFiles(dir, ext).map((p) => ({
    path: p,
    text: readFileSync(join(root, p), "utf8"),
  }));
}
export const md = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
export function table(head: string[], rows: string[][]): string {
  return [
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map((r) => `| ${r.map(md).join(" | ")} |`),
  ].join("\n");
}
