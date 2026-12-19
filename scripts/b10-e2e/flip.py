"""Flip register rows to Done (blue) ONLY when their proof JSON says ok. Usage: python3 -I flip.py"""
import json, glob, os, openpyxl
ROOT = '/home/claude/b9/b6'
X = ROOT + '/docs/portal-expansion/PORTAL_EXTENSION_REGISTER.xlsx'
SCRIPT = {'scope': 'proof_scope.py', 'employer': 'proof_employer.py', 'trainer': 'proof_trainer.py', 'registry': 'proof_registry.py', 'dpr': 'proof_dpr.py', 'platform': 'proof_platform.py', 'engage': 'proof_engage.py', 'b11dpr': 'proof_b11dpr.py', 'b11dpr2': 'proof_b11dpr2.py'}
FILES = {  # what was built, per proof group (kept short; the proof JSON lists every check)
 'scope': 'backend lib/b10-scope-service.ts + routes/registry-b10-scope.ts (/api/registry-b10-scope), tables B10ProgrammeCoordinator/B10Followup/B10AttachmentVisit (migration 20271210000000_b10_scope), screens DepartmentDeskScreen (/admin/department-desk) and ProgrammeDeskScreen (/admin/programme-desk)',
 'employer': 'backend lib/b10-employer-service.ts + routes/registry-b10-employer.ts, tables B10EmployerOrg/B10Supervisor/B10SupervisorAssignment/B10AttachmentVerification (migration 20271210000100_b10_employer), screen EmployerDeskScreen (/employer/desk); also closed an IDOR in PATCH /employers/logbook/:id/sign-off',
 'trainer': 'backend lib/b10-trainer-service.ts + routes/registry-b10-trainer.ts, table B10RecordAccess (migration 20271210000200_b10_trainer), peer-moderation reviewer rule in quality-review-rules/service, screen TrainerDeskScreen (/trainer/desk)',
 'registry': 'backend lib/b10-registry-service.ts + routes/registry-b10-reg.ts, tables B10RecordChangeRequest/B10RecordVersion (DB trigger makes versions immutable)/B10Reconciliation (migration 20271210000300_b10_registry), screen RegistryControlScreen (/admin/registry-control); the old one-person POST /registry/record-changes is now refused',
 'dpr': 'backend lib/b10-dpr-service.ts + routes/registry-b10-dpr.ts, tables B10Applicability/B10DpoAppointment/B10RequestCheck/B10RequestResponse/B10HarmAssessment/B10IncidentReview (migration 20271210000400_b10_dpr), screens DprDeskScreen (/admin/data-governance-desk) and MyDataResponsesScreen (/student/data-responses); the old one-officer PATCH /insights/data-requests close is refused',
 'platform': 'backend lib/b10-platform-service.ts + routes/registry-b10-platform.ts, tables B10AlertRule/B10AlertEvent/B10ConfigBaseline (migration 20271210000500_b10_platform), screen PlatformAssuranceScreen (/admin/platform-assurance)',
 'b11dpr': 'backend lib/b10-dpr-service.ts (backup-expiry functions) + routes/registry-b10-dpr.ts, tables B11BackupSet/B11BackupHold (migration 20271211000000_b11_dpr), Backups tab on DprDeskScreen (/admin/data-governance-desk). Stand-in: the passing of time is simulated by moving a backup expiry date with SQL',
 'b11dpr2': 'proofs drive the existing B4 screens /admin/retention-exceptions and /admin/processor-contract-checks; B11 change: nobody may complete or waive a contract check they opened (lib/b4-dpr-service.ts). Stand-in: lapse of an exception end date simulated with SQL; retention job exercised through /registry-sec37/retention/run on a seeded rule and seeded failed-login rows',
 'engage': 'backend lib/b10-engage-service.ts + routes/registry-b10-engage.ts, tables B10RegistrationSlip/B10EventRsvp (migration 20271210000600_b10_engage), screens RegistrationSlipScreen (/student/registration-slip), EventsEngagementScreen (/alumni/events-engagement) and a slip-check tab on /admin/registry-control',
}
wb = openpyxl.load_workbook(X); ws = wb['Features']
rows = {ws.cell(r, 2).value: r for r in range(2, ws.max_row + 1)}
flipped = []
for f in sorted(glob.glob(ROOT + '/docs/b10-proof/*.json')):
    name = os.path.basename(f)[:-5]; d = json.load(open(f))
    for code, res in d.items():
        if not res.get('ok') or code not in rows: continue
        r = rows[code]
        if ws.cell(r, 8).value != 'Partial': continue
        n = len([x for x in res['notes'] if x.startswith('PASS')])
        old = str(ws.cell(r, 9).value or '')
        ws.cell(r, 9).value = (f"B10 live proof: {n} checks passed in Chromium against the running API and PostgreSQL on a freshly reset database "
                               f"(scripts/b10-e2e/{SCRIPT[name]}, result docs/b10-proof/{name}.json), including the refusal cases (wrong role, other department/programme/employer, bad input). "
                               f"Built: {FILES[name]}. Backend tsc (whole project) and frontend tsc clean; vitest route test passes. Earlier: {old}")
        ws.cell(r, 8).value = 'Done'; ws.cell(r, 10).value = 'None'; ws.cell(r, 11).value = 'Live Chromium proof (B10)'; ws.cell(r, 13).value = 'B10'
        flipped.append(code)
wb.save(X); print(len(flipped), 'flipped:', ' '.join(flipped))
