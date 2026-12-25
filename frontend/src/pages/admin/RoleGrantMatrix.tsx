import { FormEvent, useEffect, useMemo, useState } from "react";
import { confirmAction } from "../../lib/confirmAction";
import { apiFetch } from "../../lib/api";
import { portalHomeForRole, rolePortal, roleScreenPaths } from "../../lib/role-access";
import { portalNavLinks } from "../../lib/portal-nav-links";
import { featurePagePathsForRole } from "../../lib/feature-visibility";
import { employerLinks } from "../employer/employerLinks";
import { alumniLinks } from "../alumni/alumniLinks";
import { applicantLinks } from "../applicant/applicantLinks";
import { Badge, PortalSection } from "../../components/portal/Primitives";

type UserRow = {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  department: { id: string; name: string } | null;
};
type ApiOperation = { key: string; method: string; resource: string; path: string; summary: string };
type RoleGrant = {
  id: string;
  role: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  reason: string | null;
  grantedBy: { email: string } | null;
  screenPaths: string[];
  apiPermissions: string[];
};
type UserGrants = { primaryRole: string; grants: RoleGrant[] };
type UserOverrides = {
  blockedScreens: string[];
  blockedApiPermissions: string[];
};

function toggleEntry(
  values: string[],
  setValues: (next: string[]) => void,
  value: string,
  checked: boolean,
) {
  setValues(checked ? [...new Set([...values, value])] : values.filter((item) => item !== value));
}

function ScopePicker({
  screens,
  screenPaths,
  setScreenPaths,
  operations,
  apiPermissions,
  setApiPermissions,
}: {
  screens: string[];
  screenPaths: string[];
  setScreenPaths: (next: string[]) => void;
  operations: ApiOperation[];
  apiPermissions: string[];
  setApiPermissions: (next: string[]) => void;
}) {
  const [screenQuery, setScreenQuery] = useState("");
  const [operationQuery, setOperationQuery] = useState("");
  const screenSearch = screenQuery.trim().toLowerCase();
  const matchingScreens = screenSearch
    ? screens.filter((path) =>
        `${screenLabel(path)} ${path}`.toLowerCase().includes(screenSearch),
      )
    : screens;
  const visibleScreens = matchingScreens.slice(0, 100);
  const operationSearch = operationQuery.trim().toLowerCase();
  const matchingOperations = operationSearch
    ? operations.filter((operation) =>
        `${operation.method} ${operation.resource} ${operation.path} ${operation.summary}`
          .toLowerCase()
          .includes(operationSearch),
      )
    : [];
  const visibleOperations = matchingOperations.slice(0, 100);

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <fieldset className="min-w-0">
        <legend className="text-sm font-medium">Screens</legend>
        <input
          type="search"
          aria-label="Search screens"
          value={screenQuery}
          onChange={(event) => setScreenQuery(event.target.value)}
          className="input mt-2 w-full"
          placeholder="Search screens"
        />
        <div className="mt-2 max-h-[65vh] divide-y divide-line overflow-y-auto rounded border border-line">
          {visibleScreens.map((path) => (
            <label key={path} className="flex min-h-12 items-center gap-3 px-3 py-3 text-base">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0"
                checked={screenPaths.includes(path)}
                onChange={(event) =>
                  toggleEntry(screenPaths, setScreenPaths, path, event.target.checked)
                }
              />
              <span className="min-w-0 flex-1">{screenLabel(path)}</span>
              <code className="hidden shrink-0 text-[10px] text-ink/45 xl:block">{path}</code>
            </label>
          ))}
          {visibleScreens.length === 0 && (
            <p className="p-3 text-sm text-ink/55">No screens match this search.</p>
          )}
          {matchingScreens.length > visibleScreens.length && (
            <p className="p-3 text-sm text-ink/55">
              Showing the first 100 screens. Search to narrow the list.
            </p>
          )}
        </div>
        <p className="mt-1 text-xs text-ink/55">{screenPaths.length} screen(s) selected</p>
      </fieldset>

      <fieldset className="min-w-0">
        <legend className="text-sm font-medium">API permissions</legend>
        <p className="mt-1 text-xs text-ink/55">
          Each permission covers one HTTP method and one API route.
        </p>
        <input
          type="search"
          aria-label="Search API permissions"
          value={operationQuery}
          onChange={(event) => setOperationQuery(event.target.value)}
          className="input mt-2 w-full"
          placeholder="Search by method or area"
        />
        <div className="mt-2 max-h-[65vh] divide-y divide-line overflow-y-auto rounded border border-line">
          {visibleOperations.map((operation) => (
            <label key={operation.key} className="flex min-h-12 items-center gap-3 px-3 py-3 text-base">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0"
                checked={apiPermissions.includes(operation.key)}
                onChange={(event) =>
                  toggleEntry(apiPermissions, setApiPermissions, operation.key, event.target.checked)
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block">{operation.method} · {operation.summary || roleLabel(operation.resource)}</span>
                <code className="block break-all text-xs text-ink/45">{operation.path}</code>
              </span>
            </label>
          ))}
          {!operationQuery.trim() && (
            <p className="p-3 text-sm text-ink/55">Search to find individual API operations.</p>
          )}
          {matchingOperations.length > visibleOperations.length && (
            <p className="p-3 text-sm text-ink/55">
              Showing the first 100 results. Refine your search to find a specific route.
            </p>
          )}
          {visibleOperations.length === 0 && (
            operationQuery.trim() ? (
              <p className="p-3 text-sm text-ink/55">No API permissions match this search.</p>
            ) : null
          )}
        </div>
        <p className="mt-1 text-xs text-ink/55">{apiPermissions.length} permission(s) selected</p>
      </fieldset>
    </div>
  );
}

function screensForRole(role: string): string[] {
  const portal = rolePortal(role);
  const screens = portal === "admin" ? roleScreenPaths(role) : [];
  if (portal === "student" || portal === "trainer") {
    screens.push(...portalNavLinks(portal, []).map(({ to }) => to));
  }
  if (portal === "employer") screens.push(...employerLinks.map(({ to }) => to));
  if (portal === "alumni") screens.push(...alumniLinks.map(({ to }) => to));
  if (portal === "applicant") screens.push(...applicantLinks.map(({ to }) => to));
  const home = portalHomeForRole(role);
  if (home !== "/login") screens.push(home);
  if (portal === "admin" || portal === "student" || portal === "trainer") {
    screens.push(...featurePagePathsForRole(portal, role));
  }
  return [...new Set(screens)].sort();
}

function roleLabel(role: string): string {
  return role.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function screenLabel(path: string): string {
  return path
    .replace(/^\/(admin|student|trainer|employer|alumni|applicant|observer)\//, "")
    .split("/")
    .map((part) => part.replace(/-/g, " "))
    .join(" / ");
}

function isActiveGrant(grant: RoleGrant, now = Date.now()): boolean {
  return !grant.revokedAt && (!grant.expiresAt || new Date(grant.expiresAt).getTime() > now);
}

export default function RoleGrantMatrix() {
  const [roles, setRoles] = useState<string[] | null>(null);
  const [operations, setOperations] = useState<ApiOperation[]>([]);
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedRole, setSelectedRole] = useState("");
  const [roleQuery, setRoleQuery] = useState("");
  const [userQuery, setUserQuery] = useState("");
  const [grants, setGrants] = useState<UserGrants | null>(null);
  const [grantMode, setGrantMode] = useState<"persistent" | "temporary">("persistent");
  const [expiresAt, setExpiresAt] = useState("");
  const [reason, setReason] = useState("");
  const [screenPaths, setScreenPaths] = useState<string[]>([]);
  const [apiPermissions, setApiPermissions] = useState<string[]>([]);
  const [editingGrantId, setEditingGrantId] = useState<string | null>(null);
  const [editScreenPaths, setEditScreenPaths] = useState<string[]>([]);
  const [editApiPermissions, setEditApiPermissions] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<UserOverrides | null>(null);
  const [blockedScreens, setBlockedScreens] = useState<string[]>([]);
  const [blockedApiPermissions, setBlockedApiPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<string[]>("/role-permissions/catalog"),
      apiFetch<ApiOperation[]>("/role-permissions/operations"),
    ])
      .then(([roleList, apiOperations]) => {
        if (cancelled) return;
        setRoles(roleList);
        setOperations(apiOperations);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load access catalogs.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const query = userQuery.trim();
      const path = `/users/role-grant-targets${query ? `?q=${encodeURIComponent(query)}` : ""}`;
      apiFetch<UserRow[]>(path)
        .then((result) => {
          if (cancelled) return;
          setUsers((current) => {
            const selected = current?.find(({ id }) => id === selectedUserId);
            if (selected && !result.some(({ id }) => id === selected.id)) {
              return [...result, selected].sort((a, b) => a.email.localeCompare(b.email));
            }
            return result;
          });
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : "Could not search user accounts.");
          }
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedUserId, userQuery]);

  useEffect(() => {
    if (!selectedUserId) {
      setGrants(null);
      setOverrides(null);
      return;
    }
    let cancelled = false;
    setGrants(null);
    setOverrides(null);
    Promise.all([
      apiFetch<UserGrants>(`/users/${selectedUserId}/role-grants`),
      apiFetch<UserOverrides & { user: UserRow }>(`/users/${selectedUserId}/access-overrides`),
    ])
      .then(([grantData, overrideData]) => {
        if (cancelled) return;
        setGrants(grantData);
        setOverrides({
          blockedScreens: overrideData.blockedScreens,
          blockedApiPermissions: overrideData.blockedApiPermissions,
        });
        setBlockedScreens(overrideData.blockedScreens);
        setBlockedApiPermissions(overrideData.blockedApiPermissions);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load this user's access.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedUserId]);

  const visibleRoles = useMemo(
    () =>
      (roles ?? []).filter((role) => {
        const query = roleQuery.trim().toLowerCase();
        return (
          !query ||
          role.toLowerCase().includes(query) ||
          screensForRole(role).some((path) => path.toLowerCase().includes(query))
        );
      }),
    [roleQuery, roles],
  );
  const visibleUsers = useMemo(
    () =>
      (users ?? []).filter(
        (user) =>
          user.id === selectedUserId ||
          `${user.email} ${user.role}`.toLowerCase().includes(userQuery.trim().toLowerCase()),
      ),
    [selectedUserId, userQuery, users],
  );
  const selectedUser = users?.find(({ id }) => id === selectedUserId);
  const primaryRole = grants?.primaryRole ?? selectedUser?.role ?? "";
  const selectedRoleScreens = selectedRole ? screensForRole(selectedRole) : [];
  const primaryScreens = [...new Set([...screensForRole(primaryRole), ...blockedScreens])];
  const restrictionsChanged =
    overrides !== null &&
    (blockedScreens.length !== overrides.blockedScreens.length ||
      blockedScreens.some((path) => !overrides.blockedScreens.includes(path)) ||
      blockedApiPermissions.length !== overrides.blockedApiPermissions.length ||
      blockedApiPermissions.some((key) => !overrides.blockedApiPermissions.includes(key)));
  const assignableRoles = (roles ?? []).filter(
    (role) => role !== "SUPER_ADMIN" && role !== "OBSERVER",
  );
  const expiryDate = expiresAt ? new Date(expiresAt) : null;
  const expiryIsValid = grantMode === "persistent" || (!!expiryDate && expiryDate.getTime() > Date.now());
  const duplicateGrant = grants?.grants.some(
    (grant) => grant.role === selectedRole && isActiveGrant(grant),
  );
  const saveDisabled =
    !selectedUserId ||
    !grants ||
    !selectedRole ||
    selectedRole === (grants?.primaryRole ?? selectedUser?.role) ||
    !screenPaths.length ||
    !apiPermissions.length ||
    !expiryIsValid ||
    !!duplicateGrant ||
    saving;

  async function saveGrant(event: FormEvent) {
    event.preventDefault();
    if (saveDisabled || !selectedUserId || !selectedRole) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await apiFetch(`/users/${selectedUserId}/role-grants`, {
        method: "POST",
        body: JSON.stringify({
          role: selectedRole,
          screenPaths,
          apiPermissions,
          expiresAt: grantMode === "temporary" && expiryDate ? expiryDate.toISOString() : null,
          reason: reason.trim() || undefined,
        }),
      });
      setNotice(`${roleLabel(selectedRole)} access granted to ${selectedUser?.email}.`);
      setReason("");
      setScreenPaths([]);
      setApiPermissions([]);
      const data = await apiFetch<UserGrants>(`/users/${selectedUserId}/role-grants`);
      setGrants(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not grant this role.");
    } finally {
      setSaving(false);
    }
  }

  async function saveGrantScopes(grant: RoleGrant) {
    if (!selectedUserId || !editScreenPaths.length || !editApiPermissions.length) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await apiFetch(`/users/${selectedUserId}/role-grants/${grant.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          screenPaths: editScreenPaths,
          apiPermissions: editApiPermissions,
        }),
      });
      setGrants(await apiFetch<UserGrants>(`/users/${selectedUserId}/role-grants`));
      setEditingGrantId(null);
      setNotice(`${roleLabel(grant.role)} screen and API access updated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role access.");
    } finally {
      setSaving(false);
    }
  }

  async function savePrimaryRestrictions() {
    if (!selectedUserId || !overrides) return;
    const addsRestrictions =
      blockedScreens.some((path) => !overrides.blockedScreens.includes(path)) ||
      blockedApiPermissions.some((key) => !overrides.blockedApiPermissions.includes(key));
    if (
      addsRestrictions &&
      !(await confirmAction(
        "Apply these access restrictions? The user may immediately lose access to selected screens or actions.",
      ))
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await apiFetch(`/users/${selectedUserId}/access-overrides`, {
        method: "PUT",
        body: JSON.stringify({ blockedScreens, blockedApiPermissions }),
      });
      setOverrides({ blockedScreens, blockedApiPermissions });
      setNotice("Primary-role restrictions saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save access restrictions.");
    } finally {
      setSaving(false);
    }
  }

  async function revokeGrant(grant: RoleGrant) {
    if (!selectedUserId || !(await confirmAction(`Revoke ${roleLabel(grant.role)} access now?`))) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/users/${selectedUserId}/role-grants/${grant.id}`, { method: "DELETE" });
      const data = await apiFetch<UserGrants>(`/users/${selectedUserId}/role-grants`);
      setGrants(data);
      setNotice(`${roleLabel(grant.role)} access revoked.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke this role.");
    }
  }

  if (loading) return <p role="status" className="text-sm text-ink/60">Loading the role register…</p>;

  return (
    <div className="mt-8 space-y-6">
      <PortalSection title="Role register and screen matrix">
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="role-register-search">
              Search roles or screens
            </label>
            <input
              id="role-register-search"
              type="search"
              value={roleQuery}
              onChange={(event) => setRoleQuery(event.target.value)}
              className="input w-full"
              placeholder="Search a role or screen"
            />
            <ul className="mt-3 max-h-[70vh] divide-y divide-line overflow-y-auto border border-line">
              {visibleRoles.map((role) => (
                <li key={role}>
                  <button
                    type="button"
                    disabled={role === "SUPER_ADMIN" || role === "OBSERVER"}
                    onClick={() => {
                      if (role !== selectedRole) {
                        setSelectedRole(role);
                        setScreenPaths([]);
                        setApiPermissions([]);
                      }
                    }}
                    aria-pressed={selectedRole === role}
                    className={`flex min-h-11 w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-navy/[0.04] disabled:cursor-not-allowed disabled:opacity-50 ${
                      selectedRole === role ? "bg-navy/[0.08] font-semibold" : ""
                    }`}
                  >
                    <span>{roleLabel(role)}</span>
                    <span className="text-xs text-ink/55">
                      {screensForRole(role).length} screens
                      {role === "SUPER_ADMIN" || role === "OBSERVER" ? " · primary only" : ""}
                    </span>
                  </button>
                </li>
              ))}
              {visibleRoles.length === 0 && (
                <li className="p-3 text-sm text-ink/55">No matching roles or screens.</li>
              )}
            </ul>
          </div>

          <div>
            <h3 className="font-display text-lg">
              {selectedRole ? `${roleLabel(selectedRole)} screens` : "Select a role"}
            </h3>
            <p className="mt-1 text-sm text-ink/60">
              This register lists the routes the selected role is allowed to open.
            </p>
            {selectedRoleScreens.length > 0 ? (
              <ul className="mt-3 max-h-[70vh] divide-y divide-line overflow-y-auto border border-line">
                {selectedRoleScreens.map((path) => (
                  <li key={path} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span>{screenLabel(path)}</span>
                    <code className="shrink-0 text-xs text-ink/45">{path}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink/55">No routed screens are registered for this role.</p>
            )}
          </div>
        </div>
      </PortalSection>

      <PortalSection title="Assign additional access">
        <div className="space-y-6">
          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="role-user-search">
              Find a user
            </label>
            <input
              id="role-user-search"
              type="search"
              value={userQuery}
              onChange={(event) => setUserQuery(event.target.value)}
              className="input w-full"
              placeholder="Search by email or current role"
            />
            <label className="mb-2 mt-3 block text-sm font-medium" htmlFor="role-user-select">
              User account
            </label>
            <select
              id="role-user-select"
              value={selectedUserId}
              onChange={(event) => setSelectedUserId(event.target.value)}
              className="input w-full"
            >
              <option value="">Choose a user</option>
              {visibleUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.email} · {roleLabel(user.role)}
                  {user.department ? ` · ${user.department.name}` : ""}
                  {user.isActive ? "" : " · inactive"}
                </option>
              ))}
            </select>
            {selectedUser && (
              <p className="mt-2 text-sm text-ink/60">
                Department: <strong>{selectedUser.department?.name ?? "Not assigned"}</strong>
                {" · "}
                Primary role: <strong>{roleLabel(grants?.primaryRole ?? selectedUser.role)}</strong>
              </p>
            )}
          </div>

          <form onSubmit={saveGrant} className="space-y-3">
            <label className="block text-sm font-medium" htmlFor="grant-role">
              Role from register
            </label>
            <select
              id="grant-role"
              value={selectedRole}
              onChange={(event) => {
                setSelectedRole(event.target.value);
                setScreenPaths([]);
                setApiPermissions([]);
              }}
              className="input w-full"
            >
              <option value="">Choose a role</option>
              {assignableRoles.map((role) => (
                <option key={role} value={role}>
                  {roleLabel(role)}
                </option>
              ))}
            </select>
            {selectedRole && (
              <ScopePicker
                screens={selectedRoleScreens}
                screenPaths={screenPaths}
                setScreenPaths={setScreenPaths}
                operations={operations}
                apiPermissions={apiPermissions}
                setApiPermissions={setApiPermissions}
              />
            )}

            <fieldset>
              <legend className="mb-2 text-sm font-medium">Access duration</legend>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    name="grant-duration"
                    checked={grantMode === "persistent"}
                    onChange={() => setGrantMode("persistent")}
                  />
                  Persistent
                </label>
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    name="grant-duration"
                    checked={grantMode === "temporary"}
                    onChange={() => setGrantMode("temporary")}
                  />
                  Temporary
                </label>
              </div>
            </fieldset>
            {grantMode === "temporary" && (
              <label className="block text-sm font-medium" htmlFor="grant-expiry">
                Access ends
                <input
                  id="grant-expiry"
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(event) => setExpiresAt(event.target.value)}
                  className="input mt-1 w-full"
                  required
                />
              </label>
            )}
            <label className="block text-sm font-medium" htmlFor="grant-reason">
              Reason (optional)
              <input
                id="grant-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={300}
                className="input mt-1 w-full"
                placeholder="Why is this access needed?"
              />
            </label>
            <button type="submit" disabled={saveDisabled} className="btn-primary disabled:opacity-50">
              {saving ? "Saving…" : "Grant selected access"}
            </button>
            {saveDisabled && (
              <p className="text-sm text-ink/60">
                Choose a user, an additional role, at least one screen and API permission,
                and a valid access duration. A role already active or the primary role cannot be
                assigned again.
              </p>
            )}
          </form>
        </div>
      </PortalSection>

      <PortalSection title={selectedUser ? `Assigned roles · ${selectedUser.email}` : "Assigned roles"}>
        {!selectedUserId && <p className="text-sm text-ink/55">Choose a user to review access.</p>}
        {selectedUserId && !grants && <p role="status" className="text-sm text-ink/55">Loading assigned roles…</p>}
        {grants?.grants.length === 0 && (
          <p className="text-sm text-ink/55">No additional roles are assigned.</p>
        )}
        {grants && grants.grants.length > 0 && (
          <ul className="divide-y divide-line">
            {grants.grants.map((grant) => {
              const active = isActiveGrant(grant);
              return (
                <li key={grant.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm">{roleLabel(grant.role)}</strong>
                      <Badge tone={active ? "ok" : "neutral"}>
                        {active ? "Active" : grant.revokedAt ? "Revoked" : "Expired"}
                      </Badge>
                      <span className="text-xs text-ink/55">
                        {grant.expiresAt ? `Ends ${new Date(grant.expiresAt).toLocaleString()}` : "Persistent"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-ink/55">
                      Granted {new Date(grant.createdAt).toLocaleString()}
                      {grant.grantedBy?.email ? ` by ${grant.grantedBy.email}` : ""}
                      {grant.reason ? ` · ${grant.reason}` : ""}
                    </p>
                  </div>
                  {active && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingGrantId(editingGrantId === grant.id ? null : grant.id);
                          setEditScreenPaths(grant.screenPaths);
                          setEditApiPermissions(grant.apiPermissions);
                        }}
                        className="min-h-11 px-3 text-sm font-medium text-navy hover:underline"
                      >
                        {editingGrantId === grant.id ? "Cancel edit" : "Edit access"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void revokeGrant(grant)}
                        className="min-h-11 px-3 text-sm font-medium text-red-700 hover:underline"
                      >
                        Revoke access
                      </button>
                    </div>
                  )}
                  {active && editingGrantId === grant.id && (
                    <div className="w-full space-y-3">
                      <ScopePicker
                        screens={screensForRole(grant.role)}
                        screenPaths={editScreenPaths}
                        setScreenPaths={setEditScreenPaths}
                        operations={operations}
                        apiPermissions={editApiPermissions}
                        setApiPermissions={setEditApiPermissions}
                      />
                      <button
                        type="button"
                        disabled={saving || !editScreenPaths.length || !editApiPermissions.length}
                        onClick={() => void saveGrantScopes(grant)}
                        className="btn-secondary disabled:opacity-50"
                      >
                        {saving ? "Saving…" : "Save selected access"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PortalSection>

      <PortalSection
        title={selectedUser ? `Limit primary-role access · ${selectedUser.email}` : "Limit primary-role access"}
      >
        {!selectedUserId && (
          <p className="text-sm text-ink/55">Choose a user to review and limit their primary role.</p>
        )}
        {selectedUserId && !overrides && (
          <p role="status" className="text-sm text-ink/55">Loading primary-role restrictions…</p>
        )}
        {selectedUserId && overrides && (
          <div className="space-y-4">
            <p className="text-sm text-ink/60">
              Checked screens and API permissions are blocked for the user, including access from
              their primary role. Their role remains unchanged.
            </p>
            <ScopePicker
              screens={primaryScreens}
              screenPaths={blockedScreens}
              setScreenPaths={setBlockedScreens}
              operations={operations}
              apiPermissions={blockedApiPermissions}
              setApiPermissions={setBlockedApiPermissions}
            />
            <button
              type="button"
              onClick={() => void savePrimaryRestrictions()}
              disabled={saving || !restrictionsChanged}
              className="btn-primary disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save primary-role restrictions"}
            </button>
            {!restrictionsChanged && (
              <p className="text-sm text-ink/55">There are no unsaved access restrictions.</p>
            )}
          </div>
        )}
      </PortalSection>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    </div>
  );
}
