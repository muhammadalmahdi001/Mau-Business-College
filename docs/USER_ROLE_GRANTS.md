# User role grants

Every account keeps its existing primary role. Super Admins can add another built-in role from **Role register and permissions**; additional Super Admin/Observer roles and self-grants are blocked. A grant is persistent when `expiresAt` is null, or temporary when it has a future expiry. Revocation records `revokedAt` instead of deleting the audit history.

When an additional role is needed, the backend rechecks active grants in both the role and department-scope guards. Fine-grained permission checks also include the user's effective roles. The portal fetches `/api/me/access` on route changes and uses those roles to filter navigation and route access. Expiry and revocation are enforced by the backend even if a page remains open.

The role catalog is sourced from the Prisma `Role` enum. Its screen index includes the explicit route matrix in `frontend/src/lib/role-access.ts` and the generated feature pages allowed by `frontend/src/lib/feature-visibility.ts`. Generated admin forms are hidden unless the effective role has an explicit feature allowlist; Super Admin and ICT Admin can access the complete catalog. Student and Trainer feature lists remain portal-specific. Granting another role enables that role's registered screens and corresponding backend-guarded APIs.

Quality & Compliance currently sees 43 of the 49 links in its shared category. The six withheld screens cover general governance, board access/library, restricted reports, financial-control testing and programme resource requests; their APIs have narrower board, executive, auditor or finance guards. An administrator can grant an appropriate additional role when a user needs those responsibilities.

Role grants are stored in `UserRoleGrant` and deployed by the `20271214000000_user_role_grants` migration.
