"""B10 proof: registry change control (RGT-012 maker-checker, RGT-030 reconciliation, RGT-031 reason-coded versions)."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'registry')
from b9 import *
from dbq import one, q
B = '/registry-b10-reg'
def txt(pg): return pg.locator('main').inner_text()
def sid(n): return one(f"select id from \"Student\" where \"studentNumber\"='{n}'")

with sync_playwright() as p:
    s = Sess(p)
    reg = s.ctx('REGISTRAR'); prin = s.ctx('PRINCIPAL'); trn = s.ctx('TRAINER'); stu = s.ctx('STUDENT')
    A, Bs = sid('S-B10-011'), sid('S-B10-010')
    # ---------------------------------------------------------------- RGT-012
    r = Row('RGT-012'); visit(reg, '/admin/registry-control', 'rgt1')
    t = reg.get_by_label('Learner', exact=True); t.select_option(value=A)
    reg.get_by_label('Type of change').select_option('deferment')
    send = reg.get_by_role('button', name='Send for approval'); r.check('send disabled until a reason is chosen', send.is_disabled())
    reg.get_by_label('Reason', exact=True).select_option('MEDICAL')
    reg.get_by_label('What is changing').fill('Deferred for one semester on medical grounds.')
    reg.get_by_label('Effective date').fill(iso(1)); send.click(); reg.wait_for_timeout(1500)
    r.check('request saved as pending with the registrar as maker', one(f"select status||'|'||(select email from \"User\" where id=\"requestedById\") from \"B10RecordChangeRequest\" where \"studentId\"='{A}'") == 'pending|registrar@b4.test')
    r.check('learner record NOT changed by the request alone', one(f"select \"academicStatus\" from \"Student\" where id='{A}'") == 'ACTIVE')
    rid = one(f"select id from \"B10RecordChangeRequest\" where \"studentId\"='{A}'")
    st, j = api(reg, 'POST', f'{B}/requests/{rid}/decide', {'approve': True, 'note': 'self'}); r.check('maker cannot approve own request (403)', st == 403 and 'someone else' in str(j), f'{st} {str(j)[:90]}')
    r.check('still pending and unchanged after the self-approval attempt', one(f"select status from \"B10RecordChangeRequest\" where id='{rid}'") == 'pending' and one(f"select \"academicStatus\" from \"Student\" where id='{A}'") == 'ACTIVE')
    st, _ = api(reg, 'POST', f'{B}/requests', {'studentId': A, 'type': 'deferment', 'reasonCode': 'MEDICAL', 'detail': 'again', 'effectiveDate': iso(1)}); r.status('second pending request for the same learner refused', st, 409)
    st, _ = api(trn, 'POST', f'{B}/requests', {'studentId': A, 'type': 'withdrawal', 'reasonCode': 'PERSONAL', 'detail': 'x y z', 'effectiveDate': iso(1)}); r.status('trainer cannot request a record change', st, 403)
    st, _ = api(stu, 'POST', f'{B}/requests/{rid}/decide', {'approve': True, 'note': ''}); r.status('student cannot decide', st, 403)
    st, j = api(reg, 'POST', '/registry/record-changes', {'studentId': A, 'type': 'withdrawal', 'detail': 'sneak', 'effectiveDate': iso(1) + 'T00:00:00.000Z'}); r.check('old one-person route no longer changes records', st == 409 and one(f"select \"academicStatus\" from \"Student\" where id='{A}'") == 'ACTIVE', f'{st} {str(j)[:100]}')
    visit(prin, '/admin/registry-control'); tab(prin, 'Approvals'); ok, miss, t = see(prin, 'Ict Learner Eleven', 'Pending', 'Asked by', 'Medical')
    r.check('principal sees the pending request with maker and reason', ok, str(miss))
    prin.get_by_role('button', name='Reject Ict Learner Eleven').click(); prin.wait_for_timeout(1200)
    r.check('rejection without a note is refused (still pending)', one(f"select status from \"B10RecordChangeRequest\" where id='{rid}'") == 'pending')
    prin.get_by_label('Decision note for Ict Learner Eleven').fill('Approved after sighting the medical letter.')
    prin.get_by_role('button', name='Approve Ict Learner Eleven').click(); prin.wait_for_timeout(1800)
    r.check('approval applies the change: learner now ON_LEAVE', one(f"select \"academicStatus\" from \"Student\" where id='{A}'") == 'ON_LEAVE')
    r.check('request applied, checker is the principal', one(f"select status||'|'||(select email from \"User\" where id=\"decidedById\") from \"B10RecordChangeRequest\" where id='{rid}'") == 'applied|principal@b4.test')
    r.check('academic record change row written with the checker as approver', one(f"select count(*) from \"AcademicRecordChange\" where \"studentId\"='{A}' and type='deferment' and \"approvedById\"=(select id from \"User\" where email='principal@b4.test')") == '1')
    st, _ = api(prin, 'POST', f'{B}/requests/{rid}/decide', {'approve': True, 'note': ''}); r.status('deciding an already-applied request refused', st, 409)
    r.check('audit trail written for approval', int(one("select count(*) from \"AuditLog\" where action='RECORD_CHANGE_DEFERMENT'")) >= 1)
    # reject path
    st, j = api(reg, 'POST', f'{B}/requests', {'studentId': Bs, 'type': 'withdrawal', 'reasonCode': 'FINANCIAL', 'detail': 'Withdrawing for fees', 'effectiveDate': iso(2)}); rid2 = j['id']
    st, _ = api(prin, 'POST', f'{B}/requests/{rid2}/decide', {'approve': False, 'note': 'no'}); r.status('rejecting with a too-short note refused', st, 400)
    st, _ = api(prin, 'POST', f'{B}/requests/{rid2}/decide', {'approve': False, 'note': 'Fees plan agreed instead; do not withdraw.'}); r.status('rejection with note accepted', st, 200)
    r.check('rejected request leaves the learner untouched', one(f"select \"academicStatus\" from \"Student\" where id='{Bs}'") == 'ACTIVE' and one(f"select status from \"B10RecordChangeRequest\" where id='{rid2}'") == 'rejected')

    # ---------------------------------------------------------------- RGT-031
    r = Row('RGT-031')
    st, j = api(reg, 'POST', f'{B}/requests', {'studentId': Bs, 'type': 'deferment', 'reasonCode': 'NOT_A_REASON', 'detail': 'abc', 'effectiveDate': iso(1)}); r.status('reason code not in the catalogue for the type refused', st, 400)
    st, j = api(reg, 'POST', f'{B}/requests', {'studentId': Bs, 'type': 'deferment', 'reasonCode': 'MEDICAL', 'detail': 'abc', 'effectiveDate': 'garbage'}); r.status('bad date refused', st, 400)
    st, j = api(reg, 'POST', f'{B}/requests', {'studentId': A, 'type': 'deferment', 'reasonCode': 'MEDICAL', 'detail': 'abc', 'effectiveDate': iso(1)}); r.status('deferring a learner already on leave refused', st, 409)
    # a correction through the UI
    visit(reg, '/admin/registry-control'); reg.get_by_label('Learner', exact=True).select_option(value=A); reg.get_by_label('Type of change').select_option('correction')
    reg.get_by_label('Reason', exact=True).select_option('LEGAL_NAME_CHANGE'); reg.get_by_label('Detail to correct').select_option('fullName'); reg.get_by_label('Corrected value').fill('Ict Learner Eleven-Mwangi')
    reg.get_by_label('What is changing').fill('Learner presented a deed poll.'); reg.get_by_label('Effective date').fill(iso(0)); reg.get_by_role('button', name='Send for approval').click(); reg.wait_for_timeout(1500)
    rid3 = one(f"select id from \"B10RecordChangeRequest\" where \"studentId\"='{A}' and status='pending'")
    st, _ = api(prin, 'POST', f'{B}/requests/{rid3}/decide', {'approve': True, 'note': 'Deed poll verified.'}); r.status('correction approved', st, 200)
    r.check('name changed on the live record', one(f"select \"fullName\" from \"Student\" where id='{A}'") == 'Ict Learner Eleven-Mwangi')
    vs = q(f"select version, \"reasonCode\" from \"B10RecordVersion\" where \"studentId\"='{A}' order by version")
    r.check('versions 1..3 are consecutive: baseline, deferment reason, correction reason', vs == ['1|BASELINE', '2|MEDICAL', '3|LEGAL_NAME_CHANGE'], str(vs))
    r.check('version 1 snapshot keeps the original name and status ACTIVE', one(f"select snapshot->>'fullName'||'|'||(snapshot->>'academicStatus') from \"B10RecordVersion\" where \"studentId\"='{A}' and version=1") == 'Ict Learner Eleven|ACTIVE')
    r.check('version 3 snapshot has the new name', one(f"select snapshot->>'fullName' from \"B10RecordVersion\" where \"studentId\"='{A}' and version=3") == 'Ict Learner Eleven-Mwangi')
    import subprocess
    for sql, nm in [(f"update \"B10RecordVersion\" set \"reasonCode\"='X' where \"studentId\"='{A}'", 'update'), (f"delete from \"B10RecordVersion\" where \"studentId\"='{A}'", 'delete')]:
        pr = subprocess.run(['su', 'postgres', '-c', f"psql -p 5439 -d mau0 -At -c \"{sql.replace(chr(34), chr(92)+chr(34))}\""], capture_output=True, text=True)
        r.check(f'database refuses to {nm} a version row', 'immutable' in pr.stderr and one(f"select count(*) from \"B10RecordVersion\" where \"studentId\"='{A}'") == '3', pr.stderr[:120])
    visit(prin, '/admin/registry-control'); tab(prin, 'Version history'); prin.get_by_label('Show history for').select_option(value=A); prin.wait_for_timeout(1300); t = txt(prin)
    r.check('history screen lists v1-v3 with reasons, who and what changed', all(x in t for x in ['v1', 'v2', 'v3', 'MEDICAL', 'LEGAL_NAME_CHANGE', 'academicStatus: ACTIVE → ON_LEAVE', 'fullName: Ict Learner Eleven → Ict Learner Eleven-Mwangi']), t[:400])
    st, _ = api(stu, 'GET', f'{B}/versions/{A}'); r.status('student cannot read version history', st, 403)
    st, _ = api(reg, 'GET', f'{B}/versions/nope'); r.status('unknown learner history is 404', st, 404)

    # ---------------------------------------------------------------- RGT-030
    r = Row('RGT-030')
    # build three genuine discrepancies in the data
    C, D = sid('S-B5-001'), sid('S-B5-002')
    q(f"update \"Student\" set \"academicStatus\"='WITHDRAWN' where id='{C}'")  # withdrawn but still enrolled
    q(f"insert into \"AcademicRecordChange\" (id,\"studentId\",type,detail,\"effectiveDate\",\"approvedById\",\"createdAt\") values ('b10-drift-1','{D}','deferment','old paper deferment',now()-interval '30 days',(select id from \"User\" where email='registrar@b4.test'),now())")  # deferment on file, learner ACTIVE
    q(f"update \"Student\" set \"fullName\"='Ict Learner Eleven-Mwanga' where id='{A}'")  # edit outside change control
    q(f"insert into \"Enrollment\" (id,\"studentId\",\"unitId\",semester,status,\"createdAt\") select 'b10-enr-1','{C}',id,'S1','in_progress',now() from \"Unit\" limit 1")
    visit(reg, '/admin/registry-control'); tab(reg, 'Reconciliation'); ok, miss, t = see(reg, 'Open discrepancies', 'Student One', 'Student Two', 'Ict Learner Eleven')
    r.check('screen lists all three kinds of discrepancy', ok and 'Unversioned edit' in t and 'Status drift' in t and 'Inactive with enrolments' in t, t[:500])
    r.check('unversioned edit names the differing field', 'fullName' in t and 'version 3' in t)
    st, j = api(reg, 'GET', f'{B}/reconciliation'); r.check('API open count matches the screen and DB-driven findings', st == 200 and j['open'] >= 3 and j['checked'] >= 10, f"{st} {str(j)[:100]}")
    st, _ = api(trn, 'GET', f'{B}/reconciliation'); r.status('trainer refused', st, 403)
    key = [x['key'] for x in j['rows'] if x['kind'] == 'status_drift'][0]
    st, _ = api(reg, 'POST', f'{B}/reconciliation/resolve', {'key': key, 'resolution': 'accepted_as_is', 'note': 'short'}); r.status('accepting without a real reason refused', st, 400)
    st, _ = api(reg, 'POST', f'{B}/reconciliation/resolve', {'key': key, 'resolution': 'baselined', 'note': ''}); r.status('baselining a non-edit refused', st, 400)
    st, _ = api(reg, 'POST', f'{B}/reconciliation/resolve', {'key': 'nope:nope', 'resolution': 'accepted_as_is', 'note': 'long enough note'}); r.status('unknown discrepancy is 404', st, 404)
    reg.get_by_label('Why this record is right as it is (Student Two, status_drift)').fill('Paper deferment was cancelled; learner stayed enrolled.')
    reg.get_by_role('button', name='Accept as correct: Student Two Status drift').click(); reg.wait_for_timeout(1500)
    r.check('accepting stores who and why in the DB', one("select resolution||'|'||note from \"B10Reconciliation\" where kind='status_drift'") == 'accepted_as_is|Paper deferment was cancelled; learner stayed enrolled.')
    reg.get_by_role('button', name='Save as new version: Ict Learner Eleven-Mwanga').click(); reg.wait_for_timeout(1500)
    r.check('baselining the out-of-process edit adds version 4 with reason RECONCILED', one(f"select \"reasonCode\" from \"B10RecordVersion\" where \"studentId\"='{A}' and version=4") == 'RECONCILED' and one(f"select snapshot->>'fullName' from \"B10RecordVersion\" where \"studentId\"='{A}' and version=4") == 'Ict Learner Eleven-Mwanga')
    st, j2 = api(reg, 'GET', f'{B}/reconciliation'); r.check('open count dropped by two and resolved items stay listed', j2['open'] == j['open'] - 2 and any(x['resolved'] for x in j2['rows']), f"{j['open']} -> {j2['open']}")
    # fix the remaining one through change control (readmission-style: here withdrawn learner is readmitted) and see the finding clear
    st, jj = api(reg, 'POST', f'{B}/requests', {'studentId': C, 'type': 'readmission', 'reasonCode': 'APPEAL_GRANTED', 'detail': 'Appeal granted, learner continues.', 'effectiveDate': iso(0)}); r.status('fix requested through change control', st, [200, 201])
    st, _ = api(prin, 'POST', f'{B}/requests/{jj["id"]}/decide', {'approve': True, 'note': 'Appeal panel minute 4.'}); r.status('fix approved by a second person', st, 200)
    st, j3 = api(reg, 'GET', f'{B}/reconciliation'); r.check('the inactive-with-enrolments finding cleared after the approved fix', not any(x['kind'] == 'inactive_with_enrolments' and not x['resolved'] for x in j3['rows']), str([x['kind'] for x in j3['rows'] if not x['resolved']]))
    for code in ('RGT-012', 'RGT-030', 'RGT-031'): pass
    sys.exit(finish())
