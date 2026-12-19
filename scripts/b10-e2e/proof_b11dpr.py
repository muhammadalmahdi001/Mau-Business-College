"""B11 proof: DPR-032 backup-expiry coordination, DPR-033 retention exceptions, DPR-049 contract renewal/termination."""
import sys, os, re; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'b11dpr')
from b9 import *
from dbq import one, q
B = '/registry-b10-dpr'
def txt(pg): return pg.locator('main').inner_text()
def uid(e): return one(f"select id from \"User\" where email='{e}'")

with sync_playwright() as p:
    s = Sess(p)
    reg = s.ctx('REGISTRAR'); prin = s.ctx('PRINCIPAL'); ict = s.ctx('ICT_ADMIN'); trn = s.ctx('TRAINER'); stu = s.ctx('STUDENT')
    # ------------------------------------------------------------ DPR-032
    r = Row('DPR-032')
    q(f"insert into \"DataRequest\" (id,\"userId\",type,details,status,\"dueAt\",\"createdAt\",\"completedAt\") values ('b11-er-1','{uid('student@b4.test')}','erasure','B11 erasure one','completed',now(),now(),now()),('b11-er-2','{uid('student2@b4.test')}','erasure','B11 erasure two','completed',now(),now(),now()),('b11-ac-1','{uid('student@b4.test')}','access','B11 access','received',now()+interval '20 days',now(),null)")
    assert one("select count(*) from \"DataRequest\" where id like 'b11-%'") == '3', 'setup rows missing'
    visit(reg, '/admin/data-governance-desk', 'b11bk1'); tab(reg, 'Backups')
    reg.get_by_label('Backup name').fill('Nightly (expired)'); reg.get_by_label('Where it is kept').fill('Office NAS'); reg.get_by_label('Date taken').fill(iso(-40)); reg.get_by_label('Kept for (days)').fill('30')
    reg.get_by_role('button', name='Register backup').click(); reg.wait_for_timeout(1400)
    r.check('backup registered through the screen; expiry computed as taken + retention', one("select to_char(\"expiresAt\"::date,'YYYY-MM-DD') from \"B11BackupSet\" where label='Nightly (expired)'") == iso(-10))
    st, j = api(reg, 'POST', f'{B}/backups', {'label': 'Recent nightly', 'location': 'Cloud bucket', 'takenAt': iso(-3), 'retentionDays': 60}); r.status('registrar registers a recent backup', st, 201)
    st, j2 = api(reg, 'POST', f'{B}/backups', {'label': 'Offsite quarterly', 'location': 'Bank vault tape', 'takenAt': iso(-100), 'retentionDays': 365}); r.status('registrar registers an offsite backup', st, 201)
    recent, quarterly = j['id'], j2['id']; expired = one("select id from \"B11BackupSet\" where label='Nightly (expired)'")
    for name, body, want in [('future-dated backup refused', {'label': 'Future', 'location': '', 'takenAt': iso(5), 'retentionDays': 30}, 400), ('zero retention refused', {'label': 'Zero', 'location': '', 'takenAt': iso(-1), 'retentionDays': 0}, 400),
                             ('retention over 10 years refused', {'label': 'Forever', 'location': '', 'takenAt': iso(-1), 'retentionDays': 9999}, 400), ('unnamed backup refused', {'label': 'x', 'location': '', 'takenAt': iso(-1), 'retentionDays': 30}, 400)]:
        st, _ = api(reg, 'POST', f'{B}/backups', body); r.status(name, st, want)
    st, _ = api(trn, 'POST', f'{B}/backups', {'label': 'Trainer backup', 'location': '', 'takenAt': iso(-1), 'retentionDays': 30}); r.status('trainer cannot register backups', st, 403)
    st, _ = api(stu, 'GET', f'{B}/backups'); r.status('student cannot list backups', st, 403)
    # flag an erasure through the screen
    visit(reg, '/admin/data-governance-desk'); tab(reg, 'Backups')
    ok, miss, t = see(reg, 'Nightly (expired)', 'Recent nightly', 'Offsite quarterly'); r.check('screen lists the three sets with states', ok and 'Expired' in t and 'Active' in t, str(miss))
    reg.get_by_label('What was erased').fill('Learner record for student@b4.test (erasure request b11-er-1)'); reg.get_by_label('Erasure request (optional)').select_option(value='b11-er-1')
    reg.get_by_role('button', name='Flag erasure').click(); reg.wait_for_timeout(1500)
    h1 = one("select id from \"B11BackupHold\" where \"requestId\"='b11-er-1'")
    r.check('erasure flagged and linked to the request', one("select status from \"B11BackupHold\" where \"requestId\"='b11-er-1'") == 'flagged')
    st, j = api(reg, 'GET', f'{B}/backup-holds'); hv = [x for x in j['rows'] if x['id'] == h1][0]
    r.check('flag lists exactly the two live backups holding the data (expired one excluded)', sorted(b['label'] for b in hv['stillInBackups']) == ['Offsite quarterly', 'Recent nightly'], str(hv['stillInBackups']))
    r.check('clears-on date is the latest expiry of the backups holding it (the quarterly set)', str(hv['clearsOn'])[:10] == one(f"select \"expiresAt\"::date from \"B11BackupSet\" where id='{quarterly}'"))
    r.check('screen shows the flag as still in backups', 'Flagged: still in backups' in txt(reg))
    r.check('flagged request no longer offered as an unflagged erasure; the other completed erasure is', [u['id'] for u in j['unflagged']] == ['b11-er-2'], str(j['unflagged']))
    # an older erasure: only the quarterly backup (taken 100 days ago) predates it
    st, j = api(reg, 'POST', f'{B}/backup-holds', {'kind': 'retention_expiry', 'subjectRef': 'Applicant files past their 2-year period', 'erasedAt': iso(-50), 'note': 'expiry job'}); r.status('older expiry flagged', st, 201)
    h2 = one("select id from \"B11BackupHold\" where \"subjectRef\" like 'Applicant files%'")
    r.check('backups taken after the erasure are not counted as holding it', [b['label'] for b in j['stillInBackups']] == ['Offsite quarterly'], str(j['stillInBackups']))
    st, j = api(reg, 'POST', f'{B}/backup-holds', {'kind': 'retention_expiry', 'subjectRef': 'Very old file', 'erasedAt': iso(-200)}); r.check('data erased before any live backup existed is recorded as cleared at once', st == 201 and j['status'] == 'cleared', f'{st} {j}')
    for name, body, want in [('too-short description refused', {'kind': 'erasure', 'subjectRef': 'x'}, 400), ('unknown kind refused', {'kind': 'bogus', 'subjectRef': 'Some learner record'}, 400), ('future erasure date refused', {'kind': 'erasure', 'subjectRef': 'Some learner record', 'erasedAt': iso(4)}, 400),
                             ('unknown request refused', {'kind': 'erasure', 'subjectRef': 'Some learner record', 'requestId': 'nope'}, 404), ('non-erasure request refused', {'kind': 'erasure', 'subjectRef': 'Some learner record', 'requestId': 'b11-ac-1'}, 409), ('same request cannot be flagged twice', {'kind': 'erasure', 'subjectRef': 'Some learner record', 'requestId': 'b11-er-1'}, 409)]:
        st, _ = api(reg, 'POST', f'{B}/backup-holds', body); r.status(name, st, want)
    st, _ = api(trn, 'POST', f'{B}/backup-holds', {'kind': 'erasure', 'subjectRef': 'Some learner record'}); r.status('trainer cannot flag erasures', st, 403)
    # restore check
    st, j = api(reg, 'GET', f'{B}/backups/{quarterly}/restore-check'); r.check('restoring the quarterly backup lists both erasures to re-apply', st == 200 and len(j['reapply']) == 2 and 'Re-apply' in j['instruction'], str(j))
    st, j = api(reg, 'GET', f'{B}/backups/{expired}/restore-check'); r.check('an expired backup needs nothing re-applied', st == 200 and j['reapply'] == [] and j['live'] is False)
    st, _ = api(reg, 'GET', f'{B}/backups/nope/restore-check'); r.status('unknown backup refused', st, 404)
    reg.get_by_role('button', name='Restore check Offsite quarterly').click(); reg.wait_for_timeout(900)
    r.check('restore check opened on screen', 'Restoring this backup would bring back erased data' in txt(reg))
    # destruction needs a second person
    st, _ = api(reg, 'POST', f'{B}/backups/{quarterly}/destroy', {'note': 'Tape shredded at the vault.'}); r.check('the person who registered a backup cannot record its destruction', st == 403, f'{st}')
    visit(ict, '/admin/data-governance-desk'); tab(ict, 'Backups')
    st, _ = api(ict, 'POST', f'{B}/backups/{quarterly}/destroy', {'note': 'short'}); r.status('destruction note too short refused', st, 400)
    ict.get_by_label('Destruction note for Offsite quarterly').fill('Tape shredded at the vault, certificate 7731 filed.'); ict.get_by_role('button', name='Record destruction of Offsite quarterly').click(); ict.wait_for_timeout(1600)
    r.check('destruction recorded by a second person', one(f"select (\"destroyedAt\" is not null)||'|'||(select email from \"User\" where id=\"destroyedById\") from \"B11BackupSet\" where id='{quarterly}'") == 'true|ict_admin@b4.test')
    r.check('the older erasure (held only by the destroyed backup) cleared automatically; the other stays flagged', one(f"select status from \"B11BackupHold\" where id='{h2}'") == 'cleared' and one(f"select status from \"B11BackupHold\" where id='{h1}'") == 'flagged')
    st, _ = api(ict, 'POST', f'{B}/backups/{quarterly}/destroy', {'note': 'Destroyed again somehow.'}); r.status('destroying twice refused', st, 409)
    # time passes: simulated by moving the expiry of the recent backup into the past (disclosed)
    q(f"update \"B11BackupSet\" set \"expiresAt\"=now()-interval '1 day' where id='{recent}'")
    r.check('before reconcile the flag is still stored as flagged', one(f"select status from \"B11BackupHold\" where id='{h1}'") == 'flagged')
    visit(reg, '/admin/data-governance-desk'); tab(reg, 'Backups'); reg.get_by_role('button', name='Reconcile flags').click(); reg.wait_for_timeout(1500)
    r.check('after the last holding backup expired, reconcile cleared the flag', one(f"select status||'|'||(\"clearedAt\" is not null) from \"B11BackupHold\" where id='{h1}'") == 'cleared|true')
    r.check('screen now shows the erasure as cleared', 'Cleared' in txt(reg))
    st, j = api(reg, 'GET', f'{B}/backups'); r.check('no live backup reports flagged erasures any more', all(x['flaggedErasures'] == 0 for x in j), str(j))
    st, j = api(reg, 'POST', f'{B}/backup-holds/reconcile'); r.check('reconcile is idempotent', st == 200 and j['cleared'] == 0)
    r.check('all actions written to the audit log', int(one("select count(*) from \"AuditLog\" where action like 'b11.backup-%'")) >= 6)
    sys.exit(finish())
