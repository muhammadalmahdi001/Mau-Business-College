import { hmac, VErr } from "./util.mjs";
// Standalone dev identity. In the integrated deployment the main portal owns identity/SSO and
// issues tokens of the same shape (see docs/API_AND_DATA_MODEL.md). Passwords here are dev-only.
const PW = process.env.VTL_DEV_PASSWORD || "vtl-dev";
export const USERS = {
  student1: { id: "student1", name: "Student One", role: "student" },
  student2: { id: "student2", name: "Student Two", role: "student" },
  trainer1: { id: "trainer1", name: "Trainer One", role: "trainer" },
  admin1: { id: "admin1", name: "Admin One", role: "admin" },
};
export const SECRET = process.env.VTL_SECRET || "dev-secret-change-me";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
export const login = (username, password) => {
  const u = USERS[username];
  if (!u || password !== PW) throw new VErr("Invalid credentials", undefined, 401);
  return { token: issue(u), user: u };
};
export const issue = (u, ttlSec = 8 * 3600) => {
  const p = b64({ ...u, exp: Math.floor(Date.now() / 1000) + ttlSec });
  return `${p}.${hmac(SECRET, p)}`;
};
export const verify = (tok) => {
  const [p, sig] = String(tok || "").split(".");
  if (!p || sig !== hmac(SECRET, p)) throw new VErr("Invalid or missing token", undefined, 401);
  const u = JSON.parse(Buffer.from(p, "base64url"));
  if (u.exp < Date.now() / 1000) throw new VErr("Token expired", undefined, 401);
  return { id: u.id, name: u.name, role: u.role };
};
export const canUse = (role, actor) =>
  role === "admin" ||
  (actor === "student" ? true : actor === "trainer" ? role === "trainer" : role === "admin");
