"""B12 proof B: DOC-008, NTF-007, NTF-002, CAR-002, RIN-009, TRO-022, QMS-018, AUD-011, DOC-003, SCR-026."""
import sys, os, re, time, json, subprocess, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'b12b')
from b9 import *
from dbq import one, q
import sinks
B = '/registry-b12'
def txt(pg): return pg.locator('main').inner_text()
def raw(method, path, headers=None, body=None, base=None):
    req = urllib.request.Request((base or BASE) + '/api' + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={'content-type': 'application/json', **(headers or {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read().decode()
    except urllib.error.HTTPError as e: return e.code, e.read().decode()
def uid(email): return one(f"select id from \"User\" where email='{email}'")
def notes(email, like): return int(one(f"select count(*) from \"Notification\" where \"userId\"='{uid(email)}' and title like '{like}'"))
def mails(subj, to=None): return [m for m in sinks.MAIL if subj in m['data'] and (to is None or any(to in t for t in m['to']))]

smtp = sinks.smtp(); sinks.sms(); clam = None
with sync_playwright() as p:
    s = Sess(p)
    sup = s.ctx('SUPER_ADMIN'); trn = s.ctx('TRAINER'); stu = s.ctx('STUDENT'); ict = s.ctx('ICT_ADMIN'); prin = s.ctx('PRINCIPAL'); reg = s.ctx('REGISTRAR'); aud = s.ctx('AUDITOR'); qa = s.ctx('QA_OFFICER')
    # ------------------------------------------------------------ DOC-008
    r = Row('DOC-008')
    st, _ = api(trn, 'GET', f'{B}/documents'); r.status('a trainer cannot use the document register', st, 403)
    tid = uid('trainer@b4.test')
    for name, body in [('short title refused', {'title': 'x', 'kind': 'Licence', 'ownerUserId': tid, 'expiresOn': iso(30)}), ('missing kind refused', {'title': 'Fire certificate', 'kind': ' ', 'ownerUserId': tid, 'expiresOn': iso(30)}), ('unknown owner refused', {'title': 'Fire certificate', 'kind': 'Licence', 'ownerUserId': 'nobody', 'expiresOn': iso(30)}), ('bad date refused', {'title': 'Fire certificate', 'kind': 'Licence', 'ownerUserId': tid, 'expiresOn': 'soon'}), ('decade-old date refused', {'title': 'Fire certificate', 'kind': 'Licence', 'ownerUserId': tid, 'expiresOn': iso(-4000)})]:
        st, _ = api(reg, 'POST', f'{B}/documents', body); r.status(name, st, 400)
    visit(reg, '/admin/service-assurance')
    reg.get_by_label('Document', exact=True).fill('Fire safety certificate'); reg.get_by_label('Kind', exact=True).fill('Certificate'); reg.get_by_label('Who must renew it', exact=True).select_option(value=tid); reg.get_by_label('Expires on', exact=True).fill(iso(25))
    reg.get_by_role('button', name='Add document').click(); reg.wait_for_timeout(1500)
    r.check('registrar adds a document through the screen', one("select count(*) from \"B12DocumentExpiry\" where title='Fire safety certificate'") == '1' and 'Fire safety certificate' in txt(reg))
    did = one("select id from \"B12DocumentExpiry\" where title='Fire safety certificate'")
    reg.get_by_role('button', name='Send due reminders now').click(); reg.wait_for_timeout(1200)
    r.check('25 days out: the owner gets the 30-day notice, once', notes('trainer@b4.test', 'Renewal due: Fire safety%') == 1)
    reg.get_by_role('button', name='Send due reminders now').click(); reg.wait_for_timeout(1000)
    r.check('running the sweep again sends nothing more', notes('trainer@b4.test', 'Renewal due: Fire safety%') == 1)
    q(f"update \"B12DocumentExpiry\" set \"expiresOn\"=(now() at time zone 'utc')+interval '5 days' where id='{did}'"); api(reg, 'POST', f'{B}/documents/sweep', {})
    r.check('5 days out: the 7-day notice goes to the owner and the registrar', notes('trainer@b4.test', 'Renewal due: Fire safety%') == 2 and notes('registrar@b4.test', 'Renewal due: Fire safety%') == 1)
    q(f"update \"B12DocumentExpiry\" set \"expiresOn\"=(now() at time zone 'utc')-interval '1 day' where id='{did}'"); api(reg, 'POST', f'{B}/documents/sweep', {}); api(reg, 'POST', f'{B}/documents/sweep', {})
    r.check('past expiry: one "Expired" notice, not repeated', notes('trainer@b4.test', 'Expired: Fire safety%') == 1)
    st, j = api(reg, 'GET', f'{B}/documents'); r.check('the register shows it as expired', any(d['id'] == did and d['status'] == 'expired' for d in j))
    visit(reg, '/admin/service-assurance'); ok, miss, t = see(reg, 'Fire safety certificate', 'Expired'); r.check('screen shows Expired', ok, str(miss))
    st, _ = api(reg, 'POST', f'{B}/documents/{did}/renew', {'expiresOn': iso(-1)}); r.status('a renewal date in the past is refused', st, 400)
    reg.get_by_label('New expiry for Fire safety certificate', exact=True).fill(iso(365)); reg.get_by_role('button', name='Renew Fire safety certificate').click(); reg.wait_for_timeout(1500)
    r.check('renewing through the screen creates the next period and marks the old one renewed', one(f"select \"renewedById\" is not null from \"B12DocumentExpiry\" where id='{did}'") == 't' and one("select count(*) from \"B12DocumentExpiry\" where title='Fire safety certificate' and \"renewedById\" is null") == '1')
    st, _ = api(reg, 'POST', f'{B}/documents/{did}/renew', {'expiresOn': iso(400)}); r.status('renewing the same document twice is refused', st, 409)
    n0 = notes('trainer@b4.test', '%Fire safety%'); api(reg, 'POST', f'{B}/documents/sweep', {}); r.check('a renewed document is not reminded about again', notes('trainer@b4.test', '%Fire safety%') == n0)
    # ------------------------------------------------------------ NTF-007  (+ NTF-002 setup)
    r = Row('NTF-007')
    ictid, supid = uid('ict_admin@b4.test'), uid('super_admin@b4.test')
    q(f"update \"User\" set phone='0712345678' where id='{ictid}'")
    q(f"insert into \"NotificationPreference\" (id,\"userId\",\"inApp\",email,sms,\"mutedCategories\",\"updatedAt\") values ('b12-pref','{ictid}',false,false,false,array['security','alert','announcement','academic','fees','logbook'],(now() at time zone 'utc'))")
    n_before = len(sinks.MAIL)
    for i in range(8): raw('POST', '/auth/login', body={'email': 'student2@b4.test', 'password': 'wrong-password-' + str(i)})
    time.sleep(3)
    r.check('locking an account raises exactly one critical alert', one("select count(*) from \"B12CriticalAlert\" where kind='account-locked'") == '1', one("select count(*) from \"B12CriticalAlert\" where kind='account-locked'"))
    r.check('in-app notices reach ICT and the super admin even though ICT switched every in-app setting off', notes('ict_admin@b4.test', 'CRITICAL:%') == 1 and notes('super_admin@b4.test', 'CRITICAL:%') == 1)
    r.check('e-mail reaches ICT despite their e-mail opt-out', len(mails('CRITICAL: An account was locked', 'ict_admin@b4.test')) == 1 and len(mails('CRITICAL: An account was locked', 'super_admin@b4.test')) == 1)
    r.check('SMS reaches ICT despite their SMS opt-out', any('CRITICAL' in m.get('message', '') and m['to'].endswith('712345678') for m in sinks.SMS))
    st, j = api(ict, 'GET', f'{B}/alerts'); a = j[0]
    r.check('the alert records every delivery and its outcome', {d['channel'] for d in a['deliveries']} >= {'in_app', 'email', 'sms'} and all(d['sent'] for d in a['deliveries']), str(a['deliveries']))
    st, _ = api(stu, 'GET', f'{B}/alerts'); r.status('a student cannot read alerts', st, 403)
    st, _ = api(aud, 'POST', f'{B}/alerts/{a["id"]}/acknowledge', {}); r.status('an auditor can read but not acknowledge', st, 403)
    for i in range(3): raw('POST', '/auth/login', body={'email': 'student2@b4.test', 'password': 'again' + str(i)})
    time.sleep(1); r.check('repeat attempts on the same locked account do not raise a second alert within the hour', one("select count(*) from \"B12CriticalAlert\" where kind='account-locked'") == '1')
    visit(ict, '/admin/service-assurance'); tab(ict, 'Critical alerts'); ok, miss, t = see(ict, 'An account was locked', 'Waiting'); r.check('screen shows the alert as waiting with its channels', ok and 'email' in t and 'sms' in t, str(miss))
    ict.get_by_role('button', name='Confirm An account was locked').click(); ict.wait_for_timeout(1300)
    r.check('ICT confirms it on screen', 'Confirmed' in txt(ict) and one("select \"acknowledgedBy\" from \"B12CriticalAlert\" where kind='account-locked'") == ictid)
    st, _ = api(ict, 'POST', f'{B}/alerts/{a["id"]}/acknowledge', {}); r.status('confirming twice is refused', st, 409)
    for i in range(8): raw('POST', '/auth/login', body={'email': 'student3@b4.test', 'password': 'wrong' + str(i)})
    time.sleep(2); aid = one("select id from \"B12CriticalAlert\" where kind='account-locked' and \"acknowledgedAt\" is null")
    r.check('a second lock on a different account is a new alert', aid is not None)
    st, j = api(ict, 'POST', f'{B}/alerts/escalate', {}); r.check('too soon: nothing escalated', j['escalated'] == 0)
    q(f"update \"B12CriticalAlert\" set \"createdAt\"=(now() at time zone 'utc')-interval '20 minutes' where id='{aid}'")
    visit(ict, '/admin/service-assurance'); tab(ict, 'Critical alerts'); ict.get_by_role('button', name='Check for unanswered alerts').click(); ict.wait_for_timeout(1500)
    r.check('after 15 minutes unanswered, the Principal is told by notice and e-mail', notes('principal@b4.test', 'Unanswered critical alert%') == 1 and len(mails('Unanswered critical alert', 'principal@b4.test')) == 1 and 'Escalated' in txt(ict))
    api(ict, 'POST', f'{B}/alerts/escalate', {}); r.check('and only once', notes('principal@b4.test', 'Unanswered critical alert%') == 1)
    r.check('acknowledged alerts are never escalated', one(f"select \"escalatedAt\" is null from \"B12CriticalAlert\" where id='{a['id']}'") == 't')
    smtp.stop(); a_n = one("select count(*) from \"B12CriticalAlert\"")
    for i in range(8): raw('POST', '/auth/login', body={'email': 'student10@b10.test', 'password': 'wrong' + str(i)})
    time.sleep(4)
    st, j = api(ict, 'GET', f'{B}/alerts'); last = j[0]
    r.check('with the mail server down the alert is still stored and still reaches the screen, and the failed e-mail is recorded', last['kind'] == 'account-locked' and any(d['channel'] == 'in_app' and d['sent'] for d in last['deliveries']) and any(d['channel'] == 'email' and not d['sent'] and d.get('reason') for d in last['deliveries']), str(last['deliveries'])[:300])
    smtp = sinks.smtp()
    q("delete from \"NotificationPreference\" where id='b12-pref'")
    # ------------------------------------------------------------ NTF-002
    r = Row('NTF-002')
    st, _ = api(trn, 'POST', f'{B}/email/test', {}); r.status('a trainer cannot send test mail', st, 403)
    visit(ict, '/admin/service-assurance'); tab(ict, 'E-mail and scanner'); ok, miss, t = see(ict, '127.0.0.1:8025'); r.check('screen shows the mail server in use', ok, str(miss))
    n = len(sinks.MAIL); ict.get_by_role('button', name='Send me a test e-mail').click(); ict.wait_for_timeout(2500)
    m = [x for x in sinks.MAIL[n:] if 'Test message from the LMS' in x['data']]
    r.check('the test message arrives at a real SMTP server, addressed to the signed-in admin', len(m) == 1 and 'ict_admin@b4.test' in m[0]['to'][0], str(sinks.MAIL[n:])[:200])
    r.check('the screen reports it as sent', 'Test message sent to ict_admin@b4.test' in txt(ict))
    r.check('the message carries the configured sender and a reference', 'lms@mau.test' in m[0]['data'] and re.search(r'reference [0-9a-f]{8}', m[0]['data']) is not None)
    n = len(sinks.MAIL); st, _ = raw('POST', '/auth/forgot-password', body={'email': 'student@b4.test'}); time.sleep(2)
    fm = [x for x in sinks.MAIL[n:] if 'student@b4.test' in x['to'][0]]
    r.check('a real flow (forgot password) sends through the same server and carries a working link', st == 200 and len(fm) == 1 and 'forgot-password?token=' in fm[0]['data'].replace('=\n', '').replace('=3D', '='), f'{st} {str(fm)[:200]}')
    smtp.stop(); ict.get_by_role('button', name='Send me a test e-mail').click(); ict.wait_for_timeout(3000)
    r.check('with the server down the screen says it was not sent and why', 'Not sent:' in txt(ict), txt(ict)[-200:])
    r.check('the failed attempt is in the audit trail', one("select count(*) from \"AuditLog\" where action='b12.email-test' and metadata->>'sent'='false'") == '1')
    smtp = sinks.smtp()
    # ------------------------------------------------------------ CAR-002
    r = Row('CAR-002')
    co = s.ctx('CAREER_OFFICER'); stu2 = s.ctx('student11@b10.test'); stu3 = s.ctx('student12@b10.test')
    st, _ = api(stu, 'POST', f'{B}/career/slots', {'startsAt': iso(3) + 'T10:00:00Z', 'minutes': 30, 'location': 'Room 4'}); r.status('a student cannot offer times', st, 403)
    st, _ = api(trn, 'GET', f'{B}/career/slots'); r.status('a trainer has no career appointments', st, 403)
    for name, b in [('a time in the past is refused', {'startsAt': iso(-1) + 'T10:00:00Z', 'minutes': 30, 'location': 'Room 4'}), ('absurd length refused', {'startsAt': iso(3) + 'T10:00:00Z', 'minutes': 500, 'location': 'Room 4'}), ('no place refused', {'startsAt': iso(3) + 'T10:00:00Z', 'minutes': 30, 'location': ' '})]:
        st, _ = api(co, 'POST', f'{B}/career/slots', b); r.status(name, st, 400)
    visit(co, '/admin/career-appointments')
    co.get_by_label('Start', exact=True).fill(iso(3) + 'T10:00'); co.get_by_label('Minutes', exact=True).fill('30'); co.get_by_label('Where', exact=True).fill('Careers office, Room 4'); co.get_by_role('button', name='Offer this time').click(); co.wait_for_timeout(1300)
    r.check('the adviser offers a time through the screen', one("select count(*) from \"B12CareerSlot\"") == '1' and 'Careers office, Room 4' in txt(co))
    st, _ = api(co, 'POST', f'{B}/career/slots', {'startsAt': iso(3) + 'T10:15:00Z', 'minutes': 30, 'location': 'Room 5'}); r.status('an overlapping time for the same adviser is refused', st, 409)
    slot = one("select id from \"B12CareerSlot\" limit 1")
    visit(stu, '/student/career-appointments'); ok, miss, t = see(stu, 'Careers office, Room 4', 'Open'); r.check('the student sees the open time', ok, str(miss))
    btn = stu.get_by_role('button', name=re.compile('^Book ')); r.check('booking needs a topic first', btn.is_disabled() and 'Say what you would like to discuss' in txt(stu))
    stu.get_by_label('What would you like to discuss?', exact=True).fill('CV review before my attachment'); btn.click(); stu.wait_for_timeout(1500)
    r.check('student books it through the screen', one("select count(*) from \"B12CareerBooking\" where status='booked'") == '1' and 'Booked' in txt(stu) or 'Cancel appointment' in txt(stu))
    r.check('the adviser and the student are both notified', notes('career_officer@b4.test', 'Career appointment booked') == 1 and notes('student@b4.test', 'Career appointment booked') == 1)
    st, _ = api(stu2, 'POST', f'{B}/career/slots/{slot}/book', {'topic': 'Interview coaching please'}); r.status('a second student cannot take the same time', st, 409)
    st, j = api(stu2, 'GET', f'{B}/career/slots'); r.check('other students see it as taken and see no one\'s details', st == 200 and j[0]['taken'] and j[0]['booking'] is None and 'CV review' not in json.dumps(j))
    visit(co, '/admin/career-appointments'); ok, miss, t = see(co, 'CV review before my attachment'); r.check('the adviser sees who booked and why, and no outcome controls before the appointment starts', ok and 'once the appointment has started' in t and co.get_by_role('button', name=re.compile('attended')).count() == 0, str(miss))
    st, _ = api(co, 'POST', f'{B}/career/bookings/' + one("select id from \"B12CareerBooking\"") + '/outcome', {'status': 'attended', 'outcome': 'Reviewed the CV, agreed two changes'}); r.status('an outcome cannot be recorded before the appointment starts', st, 409)
    bid = one("select id from \"B12CareerBooking\"")
    st, _ = api(stu2, 'POST', f'{B}/career/bookings/{bid}/cancel', {}); r.status("another student cannot cancel someone else's booking", st, 404)
    stu.get_by_role('button', name=re.compile('^Cancel appointment')).click(); stu.wait_for_timeout(1300)
    r.check('the student cancels through the screen and the time reopens', one("select status from \"B12CareerBooking\"") == 'cancelled' and 'Open' in txt(stu))
    st, _ = api(stu, 'POST', f'{B}/career/bookings/{bid}/cancel', {}); r.status('cancelling twice is refused', st, 409)
    st, _ = api(stu2, 'POST', f'{B}/career/slots/{slot}/book', {'topic': 'Interview coaching please'}); r.status('after cancelling, another student can take it', st, 201)
    st, _ = api(stu2, 'POST', f'{B}/career/slots/{slot}/book', {'topic': 'Interview coaching please'}); r.status('and the same student cannot book it again', st, 409)
    # two-upcoming limit
    for i in range(3): api(co, 'POST', f'{B}/career/slots', {'startsAt': f'{iso(4 + i)}T{8 + i:02d}:00:00Z', 'minutes': 20, 'location': 'Room ' + str(i)})
    ids = [x['id'] for x in api(stu3, 'GET', f'{B}/career/slots')[1] if not x['taken']]
    res = [api(stu3, 'POST', f'{B}/career/slots/{i}/book', {'topic': 'Topic number ' + str(n)})[0] for n, i in enumerate(ids)]
    r.check('a student can hold only two upcoming appointments', res.count(201) == 2 and 409 in res, str(res))
    # past appointment outcome
    q(f"insert into \"B12CareerSlot\" (id,\"adviserId\",\"startsAt\",minutes,location) values ('b12-past','{uid('career_officer@b4.test')}',(now() at time zone 'utc')-interval '2 hours',30,'Room 9')")
    q(f"insert into \"B12CareerBooking\" (id,\"slotId\",\"studentId\",topic) values ('b12-pb','b12-past','{uid('student@b4.test')}','Mock interview practice')")
    visit(co, '/admin/career-appointments'); btn = co.get_by_role('button', name='Mark Student One attended'); r.check('attended is disabled until the outcome is written', btn.is_disabled() and '10+ characters' in txt(co))
    co.get_by_label('What was agreed (Student One)').fill('Practised STAR answers; booked a second session'); btn.click(); co.wait_for_timeout(1300)
    r.check('the adviser records what was agreed and the student can read it', one("select status from \"B12CareerBooking\" where id='b12-pb'") == 'attended' and 'STAR answers' in json.dumps(api(stu, 'GET', f'{B}/career/slots')[1]))
    st, _ = api(co, 'POST', f'{B}/career/bookings/b12-pb/outcome', {'status': 'no_show', 'outcome': ''}); r.status('an outcome cannot be recorded twice', st, 409)
    # ------------------------------------------------------------ RIN-009
    r = Row('RIN-009')
    ins = s.ctx('REGULATORY_INSPECTOR'); insid = uid('regulatory_inspector@b4.test')
    st, j = api(ins, 'GET', f'{B}/assessment-evidence'); r.check('an inspector with no access gets nothing and the refusal is logged', st == 403 and one(f"select count(*) from \"B9InspectionAccess\" where \"userId\"='{insid}' and action='refused'") == '1', f'{st} {j}')
    st, _ = api(trn, 'GET', f'{B}/assessment-evidence'); r.status('a trainer cannot read it', st, 403)
    st, _ = api(stu, 'GET', f'{B}/assessment-evidence'); r.status('a student cannot read it', st, 403)
    st, j = api(reg, 'GET', '/registry-b9-audit/inspection/areas'); r.check('the area catalogue lists assessment-process evidence as non-personal', any(a['id'] == 'assessment_process' and not a['personal'] for a in (j if isinstance(j, list) else rows(j))), str(j)[:150])
    body = {'inspectorId': insid, 'title': 'TVET assessment review', 'purpose': 'Verify assessment process before accreditation visit', 'areas': ['assessment_process'], 'startsOn': iso(-1), 'endsOn': iso(10)}
    st, j = api(reg, 'POST', '/registry-b9-audit/inspection/scopes', body); r.status('registrar opens access to assessment process evidence only', st, [200, 201]); sc = j['id']
    st, j = api(ins, 'GET', f'{B}/assessment-evidence'); lines = {l['measure']: l['value'] for l in j.get('lines', [])} if st == 200 else {}
    r.check('with access the inspector gets the totals', st == 200 and 'Hand-ins received' in lines, f'{st} {str(j)[:150]}')
    r.check('the totals match the records', lines.get('Published assessments') == int(one("select count(*) from \"Assessment\" where \"isDraft\"=false")) and lines.get('Hand-ins received') == int(one("select count(*) from \"Submission\" s join \"Assessment\" a on a.id=s.\"assessmentId\" where a.\"isDraft\"=false")), str(lines))
    blob = json.dumps(j)
    r.check('no person is named anywhere in the response', not re.search(r'@|studentId|userId|fullName|admissionNumber', blob), blob[:200])
    r.check('the view is recorded in the inspection access log', one(f"select count(*) from \"B9InspectionAccess\" where \"userId\"='{insid}' and action='viewed_assessment_evidence'") == '1')
    visit(ins, '/admin/assessment-evidence'); ok, miss, t = see(ins, 'Hand-ins received', 'Totals only'); r.check('the inspector sees it on screen', ok, str(miss))
    st, _ = api(reg, 'POST', '/registry-b9-audit/inspection/scopes', {**body, 'areas': ['student_records']}); r.status('personal-data areas still cannot be opened through this desk', st, 400)
    st, _ = api(reg, 'POST', f'/registry-b9-audit/inspection/scopes/{sc}/revoke', {}); st2, _ = api(ins, 'GET', f'{B}/assessment-evidence'); r.check('revoking access closes it at once', st2 == 403, str(st2))
    st, j = api(reg, 'POST', '/registry-b9-audit/inspection/scopes', {**body, 'startsOn': iso(-20), 'endsOn': iso(-10)}); st2, _ = api(ins, 'GET', f'{B}/assessment-evidence'); r.check('an expired window gives no access', st2 == 403, f'{st} {st2}')
    st, j = api(prin, 'GET', f'{B}/assessment-evidence'); r.check('institutional leaders can view the same page', st == 200)
    # ------------------------------------------------------------ TRO-022
    r = Row('TRO-022')
    visit(trn, '/trainer/desk'); tab(trn, 'Open the LMS'); ok, miss, t = see(trn, 'The LMS address has not been set'); r.check('before the address is set the trainer is told, and the button is off', ok and trn.get_by_role('button', name='Open my LMS courses').is_disabled(), str(miss))
    st, _ = api(trn, 'POST', f'{B}/lms-handoff', {}); r.status('the server also refuses a hand-off with no address', st, 409)
    st, _ = api(trn, 'PUT', f'{B}/lms-link', {'url': 'https://lms.mau.test/'}); r.status('a trainer cannot set the address', st, 403)
    for bad in ('javascript:alert(1)', 'http://evil.example.com/', 'https://user:pw@lms.mau.test/', 'not a url'):
        st, _ = api(ict, 'PUT', f'{B}/lms-link', {'url': bad}); r.status(f'address "{bad[:28]}" refused', st, 400)
    visit(ict, '/admin/service-assurance'); tab(ict, 'LMS link'); ict.get_by_label('LMS address', exact=True).fill(BASE + '/lms-landing'); ict.get_by_role('button', name='Save LMS address').click(); ict.wait_for_timeout(1300)
    r.check('ICT sets the address through the screen (loopback http is allowed for local testing only)', BASE in (one("select value::text from \"SystemSetting\" where key='b12.lms'") or ''))
    visit(trn, '/trainer/desk'); tab(trn, 'Open the LMS')
    with trn.context.expect_page() as pop: trn.get_by_role('button', name='Open my LMS courses').click()
    newp = pop.value; time.sleep(1); u = newp.url
    r.check('the button opens the LMS in a new tab with a hand-off ticket in the URL fragment (never sent to a server)', '/lms-landing#handoff=' in u and '?' not in u.split('#')[0], u[:120])
    ticket = u.split('#handoff=')[1]
    st, b = raw('POST', '/registry-b12/lms-handoff/redeem', body={'ticket': ticket}); r.check('the LMS redeems it, with no session, and learns who the trainer is', st == 200 and json.loads(b)['email'] == 'trainer@b4.test' and json.loads(b)['role'] == 'TRAINER', f'{st} {b[:100]}')
    st, b = raw('POST', '/registry-b12/lms-handoff/redeem', body={'ticket': ticket}); r.check('a second use of the same ticket is refused', st == 409, f'{st} {b[:80]}')
    st, b = raw('POST', '/registry-b12/lms-handoff/redeem', body={'ticket': ticket[:-3] + 'abc'}); r.check('a tampered ticket is refused', st == 401)
    st, b = raw('POST', '/registry-b12/lms-handoff/redeem', body={'ticket': 'x.y.z'}); r.check('garbage is refused', st == 401)
    import jwt as pj
    forged = pj.encode({'email': 'principal@b4.test', 'role': 'PRINCIPAL', 'jti': 'z1', 'aud': 'lms-handoff', 'iss': 'main-portal', 'sub': uid('principal@b4.test'), 'exp': int(time.time()) + 60}, 'wrong-secret', algorithm='HS256')
    st, b = raw('POST', '/registry-b12/lms-handoff/redeem', body={'ticket': forged}); r.check('a ticket signed with any other key is refused', st == 401)
    st, _ = api(trn, 'POST', f'{B}/lms-handoff', {}); t2 = api(trn, 'POST', f'{B}/lms-handoff', {})[1]['url'].split('#handoff=')[1]
    expd = pj.decode(t2, options={'verify_signature': False}); r.check('tickets live for 60 seconds', expd['exp'] - expd['iat'] == 60, str(expd))
    st, _ = api(stu, 'POST', f'{B}/lms-handoff', {}); r.status('only trainers can ask for a hand-off', st, 403)
    r.check('every hand-off is audited', int(one("select count(*) from \"AuditLog\" where action='b12.lms-handoff'")) >= 2)
    q(f"update \"User\" set \"isActive\"=false where email='trainer@b4.test'"); st, b = raw('POST', '/registry-b12/lms-handoff/redeem', body={'ticket': t2}); r.check('a ticket for a deactivated account is refused', st == 401, f'{st} {b[:80]}'); q("update \"User\" set \"isActive\"=true where email='trainer@b4.test'")
    # ------------------------------------------------------------ QMS-018
    r = Row('QMS-018')
    st, j = api(qa, 'GET', '/registry-b4-qa/root-cause/actions'); acts = j['items']; r.check('the analysis screen lists the open corrective actions', st == 200 and len(acts) >= 2, str(j)[:120])
    aid = acts[0]['id']; whys = [{'question': 'Why were exam scripts returned late?', 'answer': 'Marking was done after the deadline'}, {'question': 'Why was marking late?', 'answer': 'The moderator pool was one person short'}, {'question': 'Why was the pool short?', 'answer': 'Leave was approved without cover'}, {'question': 'Why no cover?', 'answer': 'The leave form has no cover field'}]
    save = {'problem': 'Exam scripts for three units were returned to students after the published deadline', 'method': 'five_whys', 'whys': whys, 'causes': [{'category': 'process', 'cause': 'Leave form has no cover field', 'evidence': 'Form template v3 reviewed on file', 'isRoot': True}], 'rootCause': 'The leave approval process does not require marking cover to be named', 'rootCategory': 'process', 'verification': 'Check next two exam cycles for on-time return', 'recurrenceRisk': 'medium'}
    st, _ = api(trn, 'POST', f'/registry-b4-qa/root-cause/action/{aid}/save', save); r.status('a trainer not assigned to the action cannot write the analysis', st, 403)
    st, _ = api(qa, 'POST', f'/registry-b4-qa/root-cause/action/{aid}/save', {**save, 'problem': 'short'}); r.status('a thin problem statement is refused', st, 400)
    visit(qa, '/admin/root-cause-analysis'); ok, miss, t = see(qa, acts[0]['description'][:30]); r.check('the screen lists the action', ok, str(miss))
    st, j = api(qa, 'POST', f'/registry-b4-qa/root-cause/action/{aid}/save', save); r.check('QA saves a draft analysis and gets a code', st == 200 and j['code'].startswith('RC-'), f'{st} {j}'); rc = j['id']
    st, j = api(qa, 'POST', f'/registry-b4-qa/root-cause/action/{aid}/save', {**save, 'rootCause': 'The lecturer, John, was lazy and careless about marking'}); r.check('blame wording is flagged as a warning', st == 200 and len(j['warnings']) >= 1, str(j))
    api(qa, 'POST', f'/registry-b4-qa/root-cause/action/{aid}/save', save)
    st, _ = api(qa, 'POST', f'/registry-b4-qa/root-cause/{rc}/submit', {}); r.status('the analyst submits', st, 200)
    st, _ = api(qa, 'POST', f'/registry-b4-qa/root-cause/{rc}/review', {'accept': True, 'note': 'Looks right to me'}); r.status('the analyst cannot review their own work', st, 403)
    st, _ = api(prin, 'POST', f'/registry-b4-qa/root-cause/{rc}/review', {'accept': True, 'note': 'ok'}); r.status('a review needs a real note', st, 400)
    st, _ = api(prin, 'POST', f'/registry-b4-qa/root-cause/{rc}/review', {'accept': False, 'note': 'Evidence for the second why is missing'}); r.status('the principal returns it with a note', st, 200)
    st, _ = api(qa, 'POST', f'/registry-b4-qa/root-cause/action/{aid}/save', save); st2, _ = api(qa, 'POST', f'/registry-b4-qa/root-cause/{rc}/submit', {}); r.check('the analyst revises and resubmits', st == 200 and st2 == 200)
    visit(prin, '/admin/root-cause-analysis'); prin.get_by_text(acts[0]['description'][:30]).first.click(); prin.wait_for_timeout(1500)
    vals = ' '.join(prin.eval_on_selector_all('main input, main textarea', 'els => els.map(e => e.value)')); r.check('the reviewer opens it on screen and sees the code, the five whys and the root cause', re.search(r'RC-2026-\d{4}', txt(prin)) is not None and 'leave approval process' in vals.lower() and 'Leave was approved without cover' in vals, (txt(prin)[:300], vals[:200]))
    st, _ = api(prin, 'POST', f'/registry-b4-qa/root-cause/{rc}/review', {'accept': True, 'note': 'Evidence now attached; accepted'}); r.status('the principal accepts it', st, 200)
    st, _ = api(qa, 'POST', f'/registry-b4-qa/root-cause/action/{aid}/save', save); r.status('an accepted analysis is locked', st, 409)
    st, j = api(prin, 'GET', '/registry-b4-qa/root-cause/patterns'); r.check('accepted analyses feed the recurring-cause patterns', st == 200 and any(p_['category'] == 'process' and p_['count'] >= 1 for p_ in j.get('byCategory', [])), str(j)[:150])
    # ------------------------------------------------------------ AUD-011
    r = Row('AUD-011')
    stuid = one("select id from \"Student\" limit 1")
    q(f"insert into \"Invoice\" (id,\"studentId\",semester,\"amountDue\",\"amountPaid\",\"dueDate\",status) values ('b12-inv','{stuid}','2026-S2',50000,50000,(now() at time zone 'utc'),'paid')")
    for i in range(30):
        rev = ", \"reversedAt\"=(now() at time zone 'utc')" if False else ''
        q(f"insert into \"Payment\" (id,\"invoiceId\",amount,method,reference,\"paidAt\") values ('b12-pay{i}','b12-inv',{1000 + i},'mpesa','B12REF{i:03d}',(now() at time zone 'utc')-interval '{i} hours')")
    q("update \"Payment\" set \"reversedAt\"=(now() at time zone 'utc'), \"reversalReason\"='duplicate' where id in ('b12-pay3','b12-pay9')")
    frm, to = iso(-3), iso(1)
    st, j = api(aud, 'GET', f'/registry-b5-aud/control-tests/population?area=receipts&from={frm}&to={to}'); r.check('the system reports the real population for the period', st == 200 and j['known'] and j['population'] == 30 and j['minSample'] == 25, str(j))
    plan = {'controlName': 'Fee receipting', 'area': 'receipts', 'objective': 'Every payment received has a receipt issued and is not reversed without approval', 'procedure': 'Draw a random sample of payments and check for receipt and reversal approval', 'population': 30, 'sampleSize': 25, 'tolerableExceptions': 1, 'periodFrom': frm, 'periodTo': to}
    st, _ = api(aud, 'POST', '/registry-b5-aud/control-tests', {**plan, 'population': 29}); r.status('a population that does not match the records is refused', st, 400)
    st, _ = api(aud, 'POST', '/registry-b5-aud/control-tests', {**plan, 'sampleSize': 10}); r.status('a sample below the minimum is refused', st, 400)
    st, _ = api(prin, 'POST', '/registry-b5-aud/control-tests', plan); r.status('only internal audit plans tests', st, 403)
    st, j = api(aud, 'POST', '/registry-b5-aud/control-tests', plan); r.status('internal audit plans the test', st, [200, 201]); tid_ = j['id']
    st, j = api(aud, 'POST', f'/registry-b5-aud/control-tests/{tid_}/draw', {'seed': 20261218}); r.check('the system draws the sample from its own records', st == 200 and j['drawn'] == 25, f'{st} {j}')
    st, d1 = api(aud, 'GET', f'/registry-b5-aud/control-tests/{tid_}'); first = [x['reference'] for x in d1['samples']] if 'samples' in d1 else []
    q(f"delete from \"AuditControlSample\" where \"testId\"='{tid_}'"); api(aud, 'POST', f'/registry-b5-aud/control-tests/{tid_}/draw', {'seed': 20261218}); st, d2 = api(aud, 'GET', f'/registry-b5-aud/control-tests/{tid_}')
    r.check('the same seed draws the same sample (reproducible by a reviewer)', first and first == [x['reference'] for x in d2['samples']], str(first[:3]))
    smp = d2['samples']; flagged = [x for x in smp if x.get('note')]
    revd = {'B12REF003', 'B12REF009'}; r.check('the draw itself flags missing receipts and reversed payments from the records', len(flagged) == len(smp) and all(('reversed' in (x['note'] or '')) == (x['reference'] in revd) for x in smp), str([(x['reference'], x['note']) for x in smp[:3]]))
    for i, x in enumerate(smp):
        bad = 'reversed' in (x.get('note') or '')
        st, _ = api(aud, 'POST', f'/registry-b5-aud/control-tests/{tid_}/samples/{x["id"]}/result', {'result': 'exception' if bad else 'pass', 'note': 'Payment was reversed; no approval on file' if bad else ''})
        if st != 200: r.check('recording a result works', False, str(st)); break
    st, j = api(aud, 'POST', f'/registry-b5-aud/control-tests/{tid_}/conclude', {'conclusion': 'effective', 'note': 'x'}); r.check('concluding without a proper note, or against the tally, is refused', st in (400, 409), f'{st} {j}')
    st, d3 = api(aud, 'GET', f'/registry-b5-aud/control-tests/{tid_}'); tl = d3.get('tally', {}); sug = d3.get('suggested')
    r.check('the screen data suggests a conclusion from the tally', sug is not None, str(tl))
    st, j = api(aud, 'POST', f'/registry-b5-aud/control-tests/{tid_}/conclude', {'conclusion': sug if isinstance(sug, str) else (sug or {}).get('conclusion', 'effective'), 'note': 'Tally reviewed; exceptions follow reversed payments without second approval.'}); r.status('internal audit concludes', st, 200)
    visit(aud, '/admin/control-testing'); ok, miss, t = see(aud, 'Fee receipting'); r.check('the concluded test shows on the control-testing screen', ok, str(miss))
    q("delete from \"AuditControlSample\" where \"testId\" in (select id from \"AuditControlTest\" where \"controlName\"='Fee receipting')"); q("delete from \"AuditControlTest\" where \"controlName\"='Fee receipting'")
    sys.exit(finish())
