// A40 UX — lets a service audit the React source when it is deployed beside the API (repository checkouts, CI, the Docker build stage). In a production image without the frontend source `available()` is false and audits say so instead of guessing.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const root = () =>
  process.env.FRONTEND_SRC ?? new URL("../../../frontend/src", import.meta.url).pathname;
export const available = () => existsSync(join(root(), "App.tsx"));
export const read = (rel: string): string | null => {
  try {
    return readFileSync(join(root(), rel), "utf8");
  } catch {
    return null;
  }
};
export function walk(sub = "", exts = [".tsx", ".ts"]): string[] {
  const out: string[] = [],
    base = join(root(), sub);
  const go = (d: string) => {
    let names: string[] = [];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      const p = join(d, n);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (n !== "node_modules") go(p);
      } else if (exts.some((e) => n.endsWith(e))) out.push(p.slice(root().length + 1));
    }
  };
  go(base);
  return out;
}
export const STAFF = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "PRINCIPAL",
  "AUDITOR",
  "PROGRAMME_COORDINATOR",
];
