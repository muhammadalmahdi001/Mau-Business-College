"""B11 proof: DPR-033 retention exceptions (request, approval, expiry) and DPR-049 contract renewal / termination with a second person."""
import sys, os, re; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'b11dpr2')
from b9 import *
from dbq import one, q
D = '/registry-b4-dpr'
def txt(pg): return pg.locator('main').inner_text()
def uid(e): return one(f"select id from \"User\" where email='{e}'")

with sync_playwright() as p:
    s = Sess(p)
    reg = s.ctx('REGISTRAR'); prin = s.ctx('PRINCIPAL'); dep = s.ctx('DEPUTY_PRINCIPAL'); ict = s.ctx('ICT_ADMIN'); qa = s.ctx('QA_OFFICER'); trn = s.ctx('TRAINER'); stu = s.ctx('STUDENT')
    # ------------------------------------------------------------ DPR-033
    r = Row('DPR-033')
    ictid = uid('ict_admin@b4.test')
    q(f"insert into \"RetentionRule\" (id,\"recordClass\",\"retainDays\",action,basis,enabled,\"updatedById\",\"updatedAt\") values ('b11-rr1','failed_logins',30,'delete','B11 proof: failed sign-ins kept 30 days',true,'{ictid}',now())")
    for i in range(3): q(f"insert into \"FailedLoginAttempt\" (id,email,reason,\"attemptedAt\") values ('b11-fl{i}','old{i}@example.com','wrong_password',now()-interval '90 days')")
    assert one("select count(*) from \"FailedLoginAttempt\" where id like 'b11-fl%'") == '3' and one("select count(*) from \"RetentionRule\" where id='b11-rr1'") == '1', 'setup rows missing'
    def job(pg, dry=True):
        st, j = api(pg, 'POST', '/registry-sec37/retention/run', {'dryRun': dry}); return [x for x in j['results'] if x['recordClass'] == 'failed_logins'][0] if st == 200 else {'outcome': f'HTTP {st}', 'count': -1}
    def rows_left(): return int(one("select count(*) from \"FailedLoginAttempt\" where id like 'b11-fl%'"))
    j0 = job(ict); r.check('baseline: retention job would delete the 3 expired sign-in records', j0['outcome'] == 'would delete' and j0['count'] == 3, str(j0))
    visit(reg, '/admin/retention-exceptions', 'b11rx1'); tab(reg, 'Ask for an exception')
    reg.get_by_label('Record class').select_option(value='failed_logins'); reg.get_by_label('Which records or people are covered').fill('All failed sign-ins for the disputed 2026 fee case')
    reg.get_by_label('Why must they be kept').fill('A court case needs the sign-in trail for the disputed account.'); reg.get_by_label('Legal basis').select_option(label='Legal claim or court case')
    reg.get_by_label('Case, request or audit reference').fill('HC/2026/114'); reg.get_by_label('Hold until').fill(iso(60)); reg.get_by_role('button', name='Send for approval').click(); reg.wait_for_timeout(1600)
    r.check('request stored as requested, by the registrar', one("select status||'|'||(select email from \"User\" where id=\"requestedById\") from \"DprRetentionException\" where reference='HC/2026/114'") == 'requested|registrar@b4.test')
    exA = one("select id from \"DprRetentionException\" where reference='HC/2026/114'")
    j = job(ict); r.check('a pending request holds nothing: the job would still delete', j['outcome'] == 'would delete' and j['count'] == 3, str(j))
    base = {'recordClass': 'failed_logins', 'scopeNote': 'Sign-ins for a second matter', 'reason': 'Regulator asked us to preserve the trail.', 'legalBasis': 'regulatory_request', 'reference': 'ODPC/77', 'proposedUntil': (__import__('datetime').datetime.now() + __import__('datetime').timedelta(days=40)).isoformat() + 'Z', 'reviewEveryDays': 60}
    from datetime import datetime, timedelta
    far = (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=1500)).isoformat() + 'Z'; past = (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) - timedelta(days=2)).isoformat() + 'Z'
    for name, patch, want in [('end date in the past refused', {'proposedUntil': past}, 400), ('open-ended or over-long hold refused', {'proposedUntil': far}, 400), ('court or regulator basis without a reference refused', {'reference': ''}, 400),
                              ('unknown record class refused', {'recordClass': 'nonsense'}, 400), ('too-short reason refused', {'reason': 'because'}, 400), ('unknown legal basis refused', {'legalBasis': 'because'}, 400), ('review interval over 180 days refused', {'reviewEveryDays': 400}, 400),
                              ('same scope cannot be requested twice', {'scopeNote': 'All failed sign-ins for the disputed 2026 fee case', 'reference': 'HC/2026/114', 'legalBasis': 'legal_claim'}, 409)]:
        st, _ = api(reg, 'POST', '/registry-b4-dpr/retention-exceptions', {**base, **patch}); r.status(name, st, want)
    st, _ = api(stu, 'POST', '/registry-b4-dpr/retention-exceptions', base); r.status('student cannot request', st, 403)
    st, _ = api(trn, 'GET', '/registry-b4-dpr/retention-exceptions'); r.status('trainer cannot list', st, 403)
    st, _ = api(reg, 'POST', f'/registry-b4-dpr/retention-exceptions/{exA}/decide', {'approve': True, 'note': 'Approved by the requester.'}); r.status('registrar (requester, not a decider) cannot approve', st, 403)
    st, j = api(prin, 'POST', '/registry-b4-dpr/retention-exceptions', {**base, 'scopeNote': 'Principal request: second matter'}); r.status('principal files a second request', st, 201); print('DBG', st, j) if st != 201 else None; exB = j.get('id', 'missing') if isinstance(j, dict) else 'missing'
    st, _ = api(prin, 'POST', f'/registry-b4-dpr/retention-exceptions/{exB}/decide', {'approve': True, 'note': 'Approving my own request.'}); r.check('principal cannot approve a request they raised', st == 403, f'{st}')
    st, _ = api(prin, 'POST', f'/registry-b4-dpr/retention-exceptions/{exA}/decide', {'approve': True, 'note': 'short'}); r.status('decision note under 10 characters refused', st, 400)
    codeA = one(f"select code from \"DprRetentionException\" where id='{exA}'")
    visit(prin, '/admin/retention-exceptions'); prin.get_by_role('button', name=codeA).click(); prin.wait_for_timeout(900)
    prin.get_by_label('Decision note').fill('Court reference checked against the registry; hold approved for 60 days.'); prin.get_by_role('button', name='Approve', exact=True).click(); prin.wait_for_timeout(1600)
    r.check('principal approval stored with approver and note', one(f"select status||'|'||(select email from \"User\" where id=\"decidedById\") from \"DprRetentionException\" where id='{exA}'") == 'approved|principal@b4.test')
    j = job(ict); r.check('retention job now reports the class as held, 0 deletions', j['outcome'] == 'held' and j['count'] == 0, str(j))
    job(ict, False); r.check('a real job run leaves the 3 held records in the database', rows_left() == 3)
    st, _ = api(prin, 'POST', f'/registry-b4-dpr/retention-exceptions/{exA}/decide', {'approve': True, 'note': 'Approving it again.'}); r.status('an approved exception cannot be decided again', st, 409)
    st, _ = api(dep, 'POST', f'/registry-b4-dpr/retention-exceptions/{exB}/decide', {'approve': True, 'note': 'Deputy approves the second matter.'}); r.status('deputy principal approves the principal\'s request', st, 200)
    st, _ = api(reg, 'POST', f'/registry-b4-dpr/retention-exceptions/{exA}/review', {'note': 'Extending without authority.', 'extendUntil': (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=200)).isoformat() + 'Z'}); r.status('registrar cannot extend (principal only)', st, 403)
    # time passes: simulated by moving the end date of A into the past (disclosed)
    q(f"update \"DprRetentionException\" set \"proposedUntil\"=now()-interval '1 day' where id='{exA}'")
    visit(reg, '/admin/retention-exceptions'); ok, miss, t = see(reg, 'Past end date'); reg.get_by_role('button', name='Mark lapsed exceptions as expired').click(); reg.wait_for_timeout(1500)
    r.check('lapsed exception marked expired from the screen', one(f"select status from \"DprRetentionException\" where id='{exA}'") == 'expired')
    j = job(ict); r.check('class still held by the second approved exception', j['outcome'] == 'held', str(j))
    st, _ = api(prin, 'POST', f'/registry-b4-dpr/retention-exceptions/{exA}/decide', {'approve': True, 'note': 'Trying to revive an expired one.'}); r.status('an expired exception cannot be approved', st, 409)
    visit(reg, '/admin/retention-exceptions'); reg.get_by_role('group', name='Filter').get_by_role('button', name='All').click(); reg.wait_for_timeout(800); reg.get_by_role('button', name=re.compile('RX-')).filter(has_text=one(f"select code from \"DprRetentionException\" where id='{exB}'")).first.click(); reg.wait_for_timeout(900)
    reg.get_by_label('What you checked, or why you are ending it').fill('The regulator closed the matter; records can follow normal retention.'); reg.get_by_role('button', name='Release records to normal retention').click(); reg.get_by_role('button', name='Yes, release them').click(); reg.wait_for_timeout(1500)
    r.check('second exception released by a registrar', one(f"select status from \"DprRetentionException\" where id='{exB}'") == 'released')
    j = job(ict); r.check('with no live exception the job would delete the 3 records again', j['outcome'] == 'would delete' and j['count'] == 3, str(j))
    st, jq = api(qa, 'POST', '/registry-b4-dpr/retention-exceptions', {**base, 'scopeNote': 'QA request: audit trail', 'legalBasis': 'audit', 'reference': 'AUD/2026/9'}); exC = jq['id']
    st, _ = api(prin, 'POST', f'/registry-b4-dpr/retention-exceptions/{exC}/decide', {'approve': True, 'note': 'Audit hold approved by the principal.'}); r.status('principal approves the QA request', st, 200)
    j = job(ict); r.check('held again', j['outcome'] == 'held', str(j))
    st, _ = api(reg, 'POST', f'/registry-b4-dpr/retention-exceptions/{exC}/revoke', {'note': 'Registrar tries to revoke.'}); r.status('registrar cannot revoke', st, 403)
    st, _ = api(prin, 'POST', f'/registry-b4-dpr/retention-exceptions/{exC}/revoke', {'note': 'Audit closed early; revoked.'}); r.status('principal revokes', st, 200)
    j = job(ict, False); r.check('after revocation a real job run deletes the 3 records', j['outcome'] == 'deleted' and j['count'] == 3 and rows_left() == 0, f'{j} left={rows_left()}')
    r.check('every step is in the exception history', int(one(f"select count(*) from \"DprRetentionExceptionEvent\" where \"exceptionId\" in ('{exA}','{exB}','{exC}')")) >= 9)

    # ------------------------------------------------------------ DPR-049
    r = Row('DPR-049')
    for i, (nm, days) in enumerate([('B11 Cloud Hosting', 20), ('B11 Mailer', 200), ('B11 Analytics', 15), ('B11 Backup Vendor', 10), ('B11 Payroll Bureau', 25)], 1):
        q(f"insert into \"ProcessorRecord\" (id,name,service,\"dataCategories\",country,\"riskTier\",status,\"dpaExpiresOn\",\"reviewEveryDays\",\"createdById\",\"createdAt\") values ('b11pr{i}','{nm}','B11 service {i}','[\"contact\"]','Kenya','medium','active',now()+interval '{days} days',365,'{ictid}',now())")
    assert one("select count(*) from \"ProcessorRecord\" where id like 'b11pr%'") == '5', 'processor setup missing'
    def items_of(pg, cid):
        st, j = api(pg, 'GET', f'{D}/contract-checks'); return [c for c in j['checks'] if c['id'] == cid][0]['items']
    def mark_all(pg, cid, fail_key=None, skip=0):
        for it in items_of(pg, cid)[skip:]:
            body = {'key': it['key'], 'state': 'fail' if it['key'] == fail_key else 'pass'}
            if it['key'] == fail_key: body['note'] = 'Sub-processor list out of date.'
            st, _ = api(pg, 'POST', f'{D}/contract-checks/{cid}/item', body); assert st == 200, (st, it)
    def open_check(pg, pid, kind):
        st, j = api(pg, 'POST', f'{D}/contract-checks', {'processorId': pid, 'kind': kind}); assert st == 201, (st, j); return j['id']
    visit(ict, '/admin/processor-contract-checks', 'b11cc1'); ok, miss, t = see(ict, 'B11 Cloud Hosting', 'Expires within 30 days'); r.check('desk flags the expiring agreement and lists it as due for renewal', ok, str(miss))
    ict.locator('tr', has_text='B11 Cloud Hosting').get_by_role('button', name='Renewal', exact=True).click(); ict.wait_for_timeout(1500)
    c1 = one("select id from \"DprContractCheck\" where \"processorId\"='b11pr1'"); r.check('renewal check opened from the screen', one(f"select kind||'|'||status from \"DprContractCheck\" where id='{c1}'") == 'renewal|open')
    st, _ = api(ict, 'POST', f'{D}/contract-checks', {'processorId': 'b11pr1', 'kind': 'renewal'}); r.status('a second open renewal for the same processor refused', st, 409)
    st, _ = api(ict, 'POST', f'{D}/contract-checks', {'processorId': 'nope', 'kind': 'renewal'}); r.status('unknown processor refused', st, 404)
    st, _ = api(trn, 'POST', f'{D}/contract-checks', {'processorId': 'b11pr2', 'kind': 'renewal'}); r.status('trainer cannot open a check', st, 403)
    st, _ = api(stu, 'GET', f'{D}/contract-checks'); r.status('student cannot see the board', st, 403)
    st, _ = api(qa, 'POST', f'{D}/contract-checks/{c1}/complete', {'outcome': 'renew', 'newExpiresOn': (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=365)).isoformat() + 'Z'}); r.status('completing with pending items refused', st, 400)
    ict.get_by_role('tab', name='Open checks', exact=True).click(); ict.wait_for_timeout(700); ict.get_by_role('button', name='Work on it').first.click(); ict.wait_for_timeout(900)
    ict.get_by_role('button', name='Pass', exact=True).first.click(); ict.wait_for_timeout(1200)
    r.check('first checklist item passed through the screen and recorded against the user', items_of(ict, c1)[0]['state'] == 'pass')
    st, _ = api(ict, 'POST', f'{D}/contract-checks/{c1}/item', {'key': items_of(ict, c1)[1]['key'], 'state': 'fail'}); r.status('failing an item without a note refused', st, 400)
    mark_all(ict, c1, skip=1)
    st, j = api(ict, 'POST', f'{D}/contract-checks/{c1}/complete', {'outcome': 'renew', 'newExpiresOn': (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=365)).isoformat() + 'Z'}); r.check('the person who opened the check cannot complete it', st == 403, f'{st} {j}')
    st, _ = api(qa, 'POST', f'{D}/contract-checks/{c1}/complete', {'outcome': 'renew', 'newExpiresOn': (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=365 * 4)).isoformat() + 'Z'}); r.status('new expiry more than three years out refused', st, 400)
    st, _ = api(qa, 'POST', f'{D}/contract-checks/{c1}/complete', {'outcome': 'bogus', 'newExpiresOn': (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=365)).isoformat() + 'Z'}); r.status('unknown outcome refused', st, 400)
    visit(qa, '/admin/processor-contract-checks'); qa.get_by_role('tab', name='Open checks', exact=True).click(); qa.wait_for_timeout(700); qa.get_by_role('button', name='Work on it').first.click(); qa.wait_for_timeout(900)
    qa.get_by_label('Outcome').select_option(value='renew'); qa.get_by_label('New agreement expiry').fill(iso(365)); qa.get_by_role('button', name='Complete check').click(); qa.wait_for_timeout(1700)
    r.check('second person completed the renewal; check passed and recorded', one(f"select status||'|'||outcome||'|'||(select email from \"User\" where id=\"completedById\") from \"DprContractCheck\" where id='{c1}'") == 'passed|renew|qa_officer@b4.test')
    r.check('processor register updated with the new expiry date', one("select to_char(\"dpaExpiresOn\"::date,'YYYY-MM-DD') from \"ProcessorRecord\" where id='b11pr1'") == iso(365))
    st, _ = api(qa, 'POST', f'{D}/contract-checks/{c1}/complete', {'outcome': 'renew', 'newExpiresOn': (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=300)).isoformat() + 'Z'}); r.status('a closed check cannot be completed again', st, 409)
    visit(ict, '/admin/processor-contract-checks'); r.check('desk no longer lists the renewed agreement as expiring', 'B11 Cloud Hosting' not in ict.locator('main').inner_text().split('Open checks')[0] or 'Agreement current' in txt(ict))
    # failed mandatory item: plain renewal not allowed, conditions required
    c4 = open_check(reg, 'b11pr4', 'renewal'); items = items_of(reg, c4); mand = [i for i in items if i['mandatory']][0]['key']; mark_all(reg, c4, fail_key=mand)
    ne = (datetime.now(__import__('datetime').timezone.utc).replace(tzinfo=None) + timedelta(days=200)).isoformat() + 'Z'
    st, _ = api(qa, 'POST', f'{D}/contract-checks/{c4}/complete', {'outcome': 'renew', 'newExpiresOn': ne}); r.status('plain renewal refused when a mandatory item failed', st, 400)
    st, _ = api(qa, 'POST', f'{D}/contract-checks/{c4}/complete', {'outcome': 'renew_with_conditions', 'newExpiresOn': ne}); r.status('renewal with conditions needs the conditions written', st, 400)
    st, _ = api(qa, 'POST', f'{D}/contract-checks/{c4}/complete', {'outcome': 'renew_with_conditions', 'conditions': 'Vendor must publish an updated sub-processor list within 30 days.', 'newExpiresOn': ne}); r.status('renewal with conditions accepted from a second person', st, 200)
    r.check('conditions stored on the check', 'sub-processor list' in (one(f"select conditions from \"DprContractCheck\" where id='{c4}'") or ''))
    # termination
    visit(reg, '/admin/processor-contract-checks'); reg.get_by_role('tab', name='All processors', exact=True).click(); reg.wait_for_timeout(800)
    reg.locator('tr', has_text='B11 Mailer').get_by_role('button', name='Termination', exact=True).click(); reg.wait_for_timeout(1500)
    c2 = one("select id from \"DprContractCheck\" where \"processorId\"='b11pr2'"); r.check('termination check opened from the screen', one(f"select kind||'|'||status from \"DprContractCheck\" where id='{c2}'") == 'termination|open')
    mark_all(reg, c2)
    st, _ = api(reg, 'POST', f'{D}/contract-checks/{c2}/complete', {'outcome': 'terminated'}); r.check('opener cannot terminate on their own', st == 403, f'{st}')
    visit(prin, '/admin/processor-contract-checks'); prin.get_by_role('tab', name='Open checks', exact=True).click(); prin.wait_for_timeout(700); prin.get_by_role('button', name='Work on it').first.click(); prin.wait_for_timeout(900)
    prin.get_by_label('Outcome').select_option(index=1); prin.get_by_role('button', name='Complete check').click(); prin.wait_for_timeout(1700)
    r.check('principal completed the termination; processor retired', one("select status from \"ProcessorRecord\" where id='b11pr2'") == 'retired' and one(f"select status||'|'||outcome from \"DprContractCheck\" where id='{c2}'") == 'completed|terminated')
    st, _ = api(reg, 'POST', f'{D}/contract-checks', {'processorId': 'b11pr2', 'kind': 'termination'}); r.status('a retired processor cannot be terminated again', st, 409)
    # waiver
    c3 = open_check(ict, 'b11pr3', 'renewal')
    st, _ = api(ict, 'POST', f'{D}/contract-checks/{c3}/waive', {'reason': 'Waiving because we are busy this week.'}); r.status('ICT admin cannot waive (principal level only)', st, 403)
    st, _ = api(prin, 'POST', f'{D}/contract-checks/{c3}/waive', {'reason': 'too short'}); r.status('waiver reason under 20 characters refused', st, 400)
    visit(prin, '/admin/processor-contract-checks'); prin.get_by_role('tab', name='Open checks', exact=True).click(); prin.wait_for_timeout(700); prin.get_by_role('button', name='Work on it').first.click(); prin.wait_for_timeout(900)
    prin.get_by_label('Waive this check (Principal only; give a reason)').fill('Processor is being replaced next term; renewal not needed.'); prin.get_by_role('button', name='Waive', exact=True).click(); prin.wait_for_timeout(1500)
    r.check('principal waiver recorded with reason; processor expiry unchanged', one(f"select status from \"DprContractCheck\" where id='{c3}'") == 'waived' and one("select to_char(\"dpaExpiresOn\"::date,'YYYY-MM-DD') from \"ProcessorRecord\" where id='b11pr3'") == iso(15))
    c5 = open_check(prin, 'b11pr5', 'renewal'); st, _ = api(prin, 'POST', f'{D}/contract-checks/{c5}/waive', {'reason': 'Principal waiving a check they opened themselves.'}); r.check('a principal cannot waive a check they opened', st == 403, f'{st}')
    st, _ = api(dep, 'POST', f'{D}/contract-checks/{c5}/waive', {'reason': 'Deputy waives: contract covered by the framework agreement.'}); r.status('a different principal-level user can waive it', st, 200)
    visit(prin, '/admin/processor-contract-checks'); prin.get_by_role('tab', name='Closed', exact=True).click(); ok, miss, t = see(prin, 'Waived', 'Terminated', 'Renewed'); r.check('closed tab shows renewed, terminated and waived checks', ok, str(miss))
    r.check('check history written', int(one("select count(*) from \"DprContractCheckEvent\"")) >= 15)
    sys.exit(finish())
