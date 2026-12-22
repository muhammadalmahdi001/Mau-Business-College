ALTER TABLE "User"
    ADD COLUMN "departmentId" TEXT;

ALTER TABLE "UserRoleGrant"
    ADD COLUMN "screenPaths" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "apiPermissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TYPE "UserAccessScope" AS ENUM ('SCREEN', 'API_OPERATION', 'PERMISSION');

CREATE TABLE "UserAccessOverride" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scope" "UserAccessScope" NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "isAllowed" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserAccessOverride_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DepartmentRole" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DepartmentRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserAccessOverride_userId_scope_scopeKey_key"
    ON "UserAccessOverride"("userId", "scope", "scopeKey");
CREATE INDEX "UserAccessOverride_userId_scope_isAllowed_idx"
    ON "UserAccessOverride"("userId", "scope", "isAllowed");
CREATE UNIQUE INDEX "DepartmentRole_departmentId_role_key"
    ON "DepartmentRole"("departmentId", "role");
CREATE INDEX "DepartmentRole_role_idx" ON "DepartmentRole"("role");

ALTER TABLE "User"
    ADD CONSTRAINT "User_departmentId_fkey"
    FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "UserAccessOverride"
    ADD CONSTRAINT "UserAccessOverride_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserAccessOverride"
    ADD CONSTRAINT "UserAccessOverride_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DepartmentRole"
    ADD CONSTRAINT "DepartmentRole_departmentId_fkey"
    FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Department" ("id", "name", "createdAt") VALUES
    ('dept-admissions-registry', 'Admissions & Registry', CURRENT_TIMESTAMP),
    ('dept-finance-assets', 'Finance & Assets', CURRENT_TIMESTAMP),
    ('dept-examinations-assessment', 'Examinations & Assessment', CURRENT_TIMESTAMP),
    ('dept-quality-compliance', 'Quality & Compliance', CURRENT_TIMESTAMP),
    ('dept-information-technology', 'Information Technology', CURRENT_TIMESTAMP),
    ('dept-human-resources', 'Human Resources', CURRENT_TIMESTAMP),
    ('dept-academic-training', 'Academic & Training', CURRENT_TIMESTAMP),
    ('dept-student-support', 'Student Support', CURRENT_TIMESTAMP),
    ('dept-careers-attachment', 'Careers & Attachment', CURRENT_TIMESTAMP),
    ('dept-executive-leadership', 'Executive Leadership', CURRENT_TIMESTAMP),
    ('dept-governance-audit', 'Governance & Audit', CURRENT_TIMESTAMP),
    ('dept-library-services', 'Library Services', CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "DepartmentRole" ("id", "departmentId", "role")
SELECT 'dept-role-' || lower(replace(v.department_name, ' ', '-')) || '-' || lower(v.role_name),
       d."id", v.role_name::"Role"
FROM (VALUES
    ('Admissions & Registry', 'REGISTRAR'),
    ('Admissions & Registry', 'ADMISSIONS_OFFICER'),
    ('Finance & Assets', 'FINANCE_OFFICER'),
    ('Finance & Assets', 'ACCOUNTANT'),
    ('Examinations & Assessment', 'EXAMINATION_OFFICER'),
    ('Examinations & Assessment', 'EXTERNAL_EXAMINER'),
    ('Quality & Compliance', 'QA_OFFICER'),
    ('Quality & Compliance', 'AUDITOR'),
    ('Quality & Compliance', 'REGULATORY_INSPECTOR'),
    ('Information Technology', 'ICT_ADMIN'),
    ('Human Resources', 'HR_OFFICER'),
    ('Academic & Training', 'TRAINER'),
    ('Academic & Training', 'PROGRAMME_COORDINATOR'),
    ('Student Support', 'COUNSELLOR'),
    ('Careers & Attachment', 'CAREER_OFFICER'),
    ('Careers & Attachment', 'ATTACHMENT_OFFICER'),
    ('Executive Leadership', 'PRINCIPAL'),
    ('Executive Leadership', 'DEPUTY_PRINCIPAL'),
    ('Executive Leadership', 'SUPER_ADMIN'),
    ('Executive Leadership', 'DEPARTMENT_HEAD'),
    ('Governance & Audit', 'BOARD_MEMBER'),
    ('Governance & Audit', 'DEPARTMENT_HEAD'),
    ('Library Services', 'LIBRARIAN'),
    ('Admissions & Registry', 'DEPARTMENT_HEAD'),
    ('Finance & Assets', 'DEPARTMENT_HEAD'),
    ('Examinations & Assessment', 'DEPARTMENT_HEAD'),
    ('Quality & Compliance', 'DEPARTMENT_HEAD'),
    ('Information Technology', 'DEPARTMENT_HEAD'),
    ('Human Resources', 'DEPARTMENT_HEAD'),
    ('Academic & Training', 'DEPARTMENT_HEAD'),
    ('Student Support', 'DEPARTMENT_HEAD'),
    ('Careers & Attachment', 'DEPARTMENT_HEAD'),
    ('Library Services', 'DEPARTMENT_HEAD')
) AS v(department_name, role_name)
JOIN "Department" d ON d."name" = v.department_name
ON CONFLICT ("departmentId", "role") DO NOTHING;

UPDATE "User" u
SET "departmentId" = d."id"
FROM "Department" d
WHERE u."departmentId" IS NULL
  AND d."name" = CASE u."role"::text
    WHEN 'REGISTRAR' THEN 'Admissions & Registry'
    WHEN 'ADMISSIONS_OFFICER' THEN 'Admissions & Registry'
    WHEN 'FINANCE_OFFICER' THEN 'Finance & Assets'
    WHEN 'ACCOUNTANT' THEN 'Finance & Assets'
    WHEN 'EXAMINATION_OFFICER' THEN 'Examinations & Assessment'
    WHEN 'EXTERNAL_EXAMINER' THEN 'Examinations & Assessment'
    WHEN 'QA_OFFICER' THEN 'Quality & Compliance'
    WHEN 'AUDITOR' THEN 'Quality & Compliance'
    WHEN 'REGULATORY_INSPECTOR' THEN 'Quality & Compliance'
    WHEN 'ICT_ADMIN' THEN 'Information Technology'
    WHEN 'HR_OFFICER' THEN 'Human Resources'
    WHEN 'TRAINER' THEN 'Academic & Training'
    WHEN 'PROGRAMME_COORDINATOR' THEN 'Academic & Training'
    WHEN 'COUNSELLOR' THEN 'Student Support'
    WHEN 'CAREER_OFFICER' THEN 'Careers & Attachment'
    WHEN 'ATTACHMENT_OFFICER' THEN 'Careers & Attachment'
    WHEN 'PRINCIPAL' THEN 'Executive Leadership'
    WHEN 'DEPUTY_PRINCIPAL' THEN 'Executive Leadership'
    WHEN 'SUPER_ADMIN' THEN 'Executive Leadership'
    WHEN 'BOARD_MEMBER' THEN 'Governance & Audit'
    WHEN 'LIBRARIAN' THEN 'Library Services'
    WHEN 'DEPARTMENT_HEAD' THEN 'Academic & Training'
    ELSE NULL
  END;

UPDATE "StaffProfile" s
SET "department" = d."name"
FROM "User" u
JOIN "Department" d ON d."id" = u."departmentId"
WHERE s."userId" = u."id" AND s."department" IS NULL;

UPDATE "Trainer" t
SET "department" = d."name"
FROM "User" u
JOIN "Department" d ON d."id" = u."departmentId"
WHERE t."userId" = u."id" AND t."department" IS NULL;
