// Usage: node tools/set-logo.mjs path/to/logo.png   then: npm run build
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2];
if (!file) throw new Error("give the logo file path");
const type = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
  webp: "image/webp",
}[file.split(".").pop().toLowerCase()];
if (!type) throw new Error("use png, jpg, svg or webp");
const uri = `data:${type};base64,${readFileSync(file).toString("base64")}`;
const root = new URL("../src/frontend/app/", import.meta.url);
writeFileSync(new URL("design/brand-logo.ts", root), `export const LOGO_SRC = "${uri}";\n`);
const html = new URL("index.html", root);
writeFileSync(
  html,
  readFileSync(html, "utf8").replace(
    /<link rel="icon" href="[^"]*">/,
    () => `<link rel="icon" href="${uri}">`,
  ),
);
console.log("logo updated");
