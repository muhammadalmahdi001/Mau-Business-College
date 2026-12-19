// B4: tiny HTTP test kit shared by scripts/b4-flows-*.ts. Logs in once per role and records pass/fail.
import { PASSWORD } from "./b4-seed.js";
export const BASE = process.env.BASE ?? "http://localhost:4040";
const tokens = new Map<string, string>();
export async function as(role: string): Promise<string> {
  const email = role.includes("@")
    ? role
    : role === "APPLICANT"
      ? "applicant@b4.test"
      : `${role.toLowerCase()}@b4.test`;
  const hit = tokens.get(email);
  if (hit) return hit;
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const j: any = await r.json();
  if (!j.token) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(j).slice(0, 160)}`);
  tokens.set(email, j.token);
  return j.token;
}
export type Res = { status: number; body: any };
export async function call(
  role: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Res> {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${await as(role)}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let j: any = t;
  try {
    j = JSON.parse(t);
  } catch {
    /* csv or text */
  }
  return { status: r.status, body: j };
}
export const results: { name: string; ok: boolean; detail: string }[] = [];
/** Record a check. `want` is a status (number), a list of statuses, or a predicate over the response. */
export async function check(
  name: string,
  role: string,
  method: string,
  path: string,
  body: unknown,
  want: number | number[] | ((r: Res) => boolean) = 200,
): Promise<Res> {
  let res: Res;
  try {
    res = await call(role, method, path, body);
  } catch (e) {
    results.push({ name, ok: false, detail: String(e) });
    return { status: 0, body: null };
  }
  const ok =
    typeof want === "function"
      ? want(res)
      : (Array.isArray(want) ? want : [want]).includes(res.status);
  results.push({
    name,
    ok,
    detail: ok ? String(res.status) : `${res.status} ${JSON.stringify(res.body).slice(0, 220)}`,
  });
  return res;
}
export function report() {
  const bad = results.filter((r) => !r.ok);
  for (const r of results)
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : "  -> " + r.detail}`);
  console.log(`\n${results.length - bad.length}/${results.length} passed`);
  return bad.length;
}
