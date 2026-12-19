// The platform home signs people in and leaves the lab's token in this tab's session storage (the same key the shell uses).
const VTL = "vtl-token",
  VBL = "vbl.token",
  SESSION = "mau.session";
const read = (k) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const drop = (k) => {
  try {
    sessionStorage.removeItem(k);
  } catch {
    /* storage blocked */
  }
};
export const getToken = () => read(VTL);
export function me() {
  const t = getToken();
  if (!t) return null;
  try {
    const p = JSON.parse(atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")));
    if (p.exp && p.exp * 1000 < Date.now()) return null;
    return { id: p.id, role: p.role, exp: p.exp };
  } catch {
    return null;
  }
}
export const isStaff = (u) => !!u && (u.role === "trainer" || u.role === "admin");
export function endSession() {
  drop(VTL);
}
export async function signOut() {
  const vbl = read(VBL),
    hd = {};
  if (vbl) hd.Authorization = `Bearer ${vbl}`;
  if (getToken()) hd["X-VTL-Token"] = getToken();
  try {
    if (vbl) await fetch("/api/v1/integration/auth/logout", { method: "POST", headers: hd });
  } catch {
    /* offline: still leave */
  }
  drop(VTL);
  drop(VBL);
  drop(SESSION);
  location.assign("/platform/");
}
