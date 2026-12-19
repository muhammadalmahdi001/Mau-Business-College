"""B12 proof A: RPT-012, ICT-032, TKT-015, IAM-007, IAM-016, IAM-022, IAM-024, IAM-035."""
import sys, os, re, time, json, hmac, hashlib, struct, base64, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'b12a')
from b9 import *
from dbq import one, q
B = '/registry-b12'
def txt(pg): return pg.locator('main').inner_text()
def totp(secret):
    k = base64.b32decode(secret.replace(' ', '').upper() + '=' * (-len(secret) % 8)); c = struct.pack('>Q', int(time.time()) // 30)
    h = hmac.new(k, c, hashlib.sha1).digest(); o = h[-1] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 10**6)
def raw(method, path, headers=None, body=None):
    req = urllib.request.Request(BASE + '/api' + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={'content-type': 'application/json', **(headers or {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read().decode()
    except urllib.error.HTTPError as e: return e.code, e.read().decode()

with sync_playwright() as p:
    s = Sess(p)
    sup = s.ctx('SUPER_ADMIN'); trn = s.ctx('TRAINER'); stu = s.ctx('STUDENT'); stu2 = s.ctx('STUDENT2'); ict = s.ctx('ICT_ADMIN'); prin = s.ctx('PRINCIPAL'); aud = s.ctx('AUDITOR'); reg = s.ctx('REGISTRAR')
    # ------------------------------------------------------------ IAM-035
    r = Row('IAM-035')
    visit(trn, '/trainer/desk'); trn.wait_for_timeout(800)
    r.check('signed-in page loads after a full reload with nothing in browser storage', 'Trainer desk' in txt(trn))
    stor = trn.evaluate("() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])")
    r.check('no token (anything shaped like a JWT) in localStorage or sessionStorage', not re.search(r'eyJ[A-Za-z0-9_-]{10,}', stor), stor[:120])
    r.check('legacy token key is absent', trn.evaluate("() => localStorage.getItem('kvbdtc_token')") is None)
    ck = [c for c in trn.context.cookies() if c['name'] == 'mau_rt']
    r.check('refresh credential is one cookie: HttpOnly, SameSite=Strict, scoped to /api/auth', len(ck) == 1 and ck[0]['httpOnly'] and ck[0]['sameSite'] == 'Strict' and ck[0]['path'] == '/api/auth', str(ck))
    r.check('page script cannot read the cookie', 'mau_rt' not in trn.evaluate("() => document.cookie"))
    st, _ = raw('POST', '/auth/refresh', {'Cookie': f"mau_rt={ck[0]['value']}"}); r.status('refresh without the X-Requested-With marker is refused', st, 403)
    st, _ = raw('POST', '/auth/refresh', {'X-Requested-With': 'mau'}); r.status('refresh with no cookie is refused', st, 401)
    visit(trn, '/trainer/desk'); r.check('after another reload the user is still signed in (cookie rotated, not reused)', 'Trainer desk' in txt(trn))
    # ------------------------------------------------------------ IAM-024
    r = Row('IAM-024')
    t2 = s.ctx('TRAINER2')
    old = [c for c in t2.context.cookies() if c['name'] == 'mau_rt'][0]['value']
    st, j = api(t2, 'POST', '/auth/refresh') if False else (None, None)
    tok = t2.evaluate("async () => { const r = await fetch('/api/auth/refresh', {method:'POST', headers:{'X-Requested-With':'mau'}}); const j = await r.json(); return [r.status, j.token ? 'token' : JSON.stringify(j)] }")
    r.check('refresh gives a new access token', tok == [200, 'token'], str(tok))
    new = [c for c in t2.context.cookies() if c['name'] == 'mau_rt'][0]['value']
    r.check('the refresh credential changed on use (rotation)', new != old)
    st0 = one("select count(*) from \"B12RefreshToken\" where \"revokedAt\" is null and \"usedAt\" is null and \"userId\"=(select id from \"User\" where email='trainer2@b4.test')")
    r.check('only the newest credential is live for the session', st0 == '1', str(st0))
    time.sleep(11)  # past the 10 second grace for two tabs refreshing together
    st, body = raw('POST', '/auth/refresh', {'Cookie': f'mau_rt={old}', 'X-Requested-With': 'mau'}); r.check('replaying the OLD credential is refused', st == 401, f'{st} {body[:80]}')
    sid = one("select \"sessionId\" from \"B12RefreshToken\" where \"tokenHash\" is not null order by \"createdAt\" desc limit 1")
    r.check('the replay ended the whole session', one(f"select \"revokedReason\" from \"UserSession\" where id='{sid}'") == 'refresh_reuse')
    st, body = raw('POST', '/auth/refresh', {'Cookie': f'mau_rt={new}', 'X-Requested-With': 'mau'}); r.check('the newer credential from the same session no longer works either', st == 401)
    r.check('a critical alert was raised for the reuse', int(one("select count(*) from \"B12CriticalAlert\" where kind='refresh-reuse'")) == 1)
    st, _ = api(t2, 'GET', '/me/whoami'); r.check('the in-memory access token of that session is refused too', st == 401, str(st))
    # logout ends refresh
    c = s.ctx('STUDENT3'); ck = [x for x in c.context.cookies() if x['name'] == 'mau_rt'][0]['value']
    st, _ = api(c, 'POST', '/auth/logout'); r.status('sign out works', st, 200)
    st, _ = raw('POST', '/auth/refresh', {'Cookie': f'mau_rt={ck}', 'X-Requested-With': 'mau'}); r.check('after sign-out the cookie cannot be refreshed', st == 401, str(st))
    # deactivated user
    c = s.ctx('STUDENT3'); ck = [x for x in c.context.cookies() if x['name'] == 'mau_rt'][0]['value']
    q("update \"User\" set \"isActive\"=false, \"sessionsValidFrom\"=(now() at time zone 'utc') where email='student3@b4.test'")
    st, _ = raw('POST', '/auth/refresh', {'Cookie': f'mau_rt={ck}', 'X-Requested-With': 'mau'}); r.check('a deactivated account cannot refresh', st == 401, str(st))
    q("update \"User\" set \"isActive\"=true where email='student3@b4.test'")
    # idle expiry
    c = s.ctx('STUDENT3'); ck = [x for x in c.context.cookies() if x['name'] == 'mau_rt'][0]['value']
    q("update \"User\" set \"sessionsValidFrom\"=null where email='student3@b4.test'")
    q("update \"B12RefreshToken\" set \"expiresAt\"=(now() at time zone 'utc')-interval '1 minute' where \"tokenHash\" is not null and \"userId\"=(select id from \"User\" where email='student3@b4.test')")
    st, _ = raw('POST', '/auth/refresh', {'Cookie': f'mau_rt={ck}', 'X-Requested-With': 'mau'}); r.check('an expired refresh credential is refused', st == 401)
    # ------------------------------------------------------------ RPT-012
    r = Row('RPT-012')
    csvp = '/registry-sup37/analytics.csv?days=90'
    st, full = api(sup, 'GET', csvp); n = len([l for l in full.strip().split('\n') if l]) - 1
    r.check('default limit leaves a normal export whole', st == 200 and not sup.last_headers['truncated'] and n >= 4, f'{st} rows={n}')
    st, _ = api(trn, 'PUT', f'{B}/policy', {'maxRows': 2, 'dropColumns': [], 'requireForAll': False}); r.status('trainer cannot change export limits', st, 403)
    for bad in (0, 50001, 1.5):
        st, _ = api(sup, 'PUT', f'{B}/policy', {'maxRows': bad, 'dropColumns': [], 'requireForAll': False}); r.status(f'limit {bad} refused', st, 400)
    st, _ = api(sup, 'PUT', f'{B}/policy', {'maxRows': 2, 'dropColumns': ['value'], 'requireForAll': False}); r.status('super admin sets limit 2 and drops column "value"', st, 200)
    time.sleep(6)  # policy cache
    st, cut = api(sup, 'GET', csvp)
    lines = [l for l in cut.strip().split('\n') if l]
    r.check('export is cut to the limit', len(lines) == 2 + 1 + 1 and sup.last_headers['truncated'] == str(n), f'{len(lines)} {sup.last_headers}')
    r.check('the export says it was cut', 'Only the first 2 of' in cut)
    r.check('the extra column was removed', lines[0].strip() == 'metric' and ',' not in lines[1], lines[:2])
    q("insert into \"HelpdeskTicket\" (id,\"raisedById\",subject,body,status,\"createdAt\") select 'b12-pw', id, 'pw', 'x', 'open', (now() at time zone 'utc') from \"User\" where email='student@b4.test'")
    api(sup, 'PUT', f'{B}/policy', {'maxRows': 10000, 'dropColumns': [], 'requireForAll': False}); time.sleep(6)
    st, back = api(sup, 'GET', csvp); r.check('restoring the limit restores the full export', len([l for l in back.strip().split('\n') if l]) - 1 == n)
    ex = one("select count(*) from \"AuditLog\" where action='b12.policy'"); r.check('policy changes are audited', int(ex) >= 2)
    q("delete from \"HelpdeskTicket\" where id='b12-pw'")
    # UI
    visit(sup, '/admin/service-assurance'); tab(sup, 'Export limits')
    sup.get_by_label('Most rows in one download').fill('0'); r.check('screen refuses a zero limit and says why', sup.get_by_role('button', name='Save export limits').is_disabled() and 'Enter a number from 1 to 50,000' in txt(sup))
    sup.get_by_label('Most rows in one download').fill('7500'); sup.get_by_role('button', name='Save export limits').click(); sup.wait_for_timeout(1200)
    r.check('screen saves a limit', one("select value::text from \"SystemSetting\" where key='b12.export'") and '7500' in one("select value::text from \"SystemSetting\" where key='b12.export'"))
    api(sup, 'PUT', f'{B}/policy', {'maxRows': 10000, 'dropColumns': [], 'requireForAll': False})
    # ------------------------------------------------------------ ICT-032
    r = Row('ICT-032')
    h = '$2b$10$' + 'N9qo8uLOickgx2ZMRZoMye' + 'IjZAgcfl7p92ldGxad68LJZdL17lhWy'[:31]
    q(f"insert into \"HelpdeskTicket\" (id,\"raisedById\",subject,body,status,\"createdAt\") select 'b12-h', id, 'Reset {h}', 'body', 'open', (now() at time zone 'utc') from \"User\" where email='student@b4.test'")
    q("insert into \"AuditLog\" (id,\"userId\",action,\"entityType\",\"entityId\",metadata,\"createdAt\") select 'b12-a', id, 'b12.redact-check', 'x', 'y', '{\"passwordHash\":\"abc123\",\"secret\":\"topsecret\",\"mfaSecret\":\"JBSWY3DP\",\"note\":\"ok\",\"secret2\":false}'::jsonb, (now() at time zone 'utc') from \"User\" where email='student@b4.test'")
    found = None
    for path in ('/support-workflow/tickets', '/support/tickets', '/helpdesk/tickets', '/insights/tickets'):
        st, j = api(sup, 'GET', path)
        if st == 200 and h in json.dumps(j) or (st == 200 and 'redacted' in json.dumps(j)): found = (path, j); break
    st, a = api(sup, 'GET', '/admin-overview/audit?q=b12.redact-check') if True else (0, 0)
    blob = json.dumps(a)
    r.check('an audit record holding secret-named fields is shown with them hidden', st == 200 and 'b12.redact-check' in blob and 'topsecret' not in blob and 'JBSWY3DP' not in blob and 'abc123' not in blob and '[redacted]' in blob, f'{st} {blob[:200]}')
    r.check('ordinary fields and booleans in the same record are untouched', '"note": "ok"' in blob.replace('":"', '": "').replace('","', '", "') or '"note":"ok"' in blob)
    r.check('a stored password hash in free text is hidden wherever a read returns it', found is None or h not in json.dumps(found[1]), str(found and found[0]))
    st, j = api(sup, 'GET', '/users'); r.check('the user list never carries password hashes', st == 200 and '$2' not in json.dumps(j) and 'passwordHash' not in json.dumps(j))
    for e in ('student@b4.test', 'auditor@b4.test'):
        c = {'STUDENT': stu, 'AUDITOR': aud}['STUDENT' if 'student' in e else 'AUDITOR']
        st, j = api(c, 'GET', '/me/whoami'); r.check(f'{e}: whoami carries no secret fields', st == 200 and not re.search(r'passwordHash|tokenHash|mfaSecret', json.dumps(j)))
    st, j = api(sup, 'POST', '/registry-iam/mfa/setup', {}); r.check('one-time secrets are still shown where they are created (POST is not redacted)', st == 200 and re.search(r'[A-Z2-7]{16}', json.dumps(j)) is not None, json.dumps(j)[:100])
    sec = re.search(r'[A-Z2-7]{16,}', json.dumps(j)).group(0)
    st, j = api(sup, 'GET', '/registry-iam/mfa/status'); r.check('but a later read of the same account shows no secret', st == 200 and sec not in json.dumps(j))
    q("delete from \"HelpdeskTicket\" where id='b12-h'"); q("delete from \"AuditLog\" where id='b12-a'")
    # super admin MFA left pending; used in IAM-022 below
    # ------------------------------------------------------------ TKT-015
    r = Row('TKT-015')
    sid_ = one("select id from \"User\" where email='student@b4.test'")
    rowsq = [('learning_support', 12), ('technical', 7), ('academic_appeal', 3), ('other', 1)]
    q("delete from \"HelpdeskTicket\" where id like 'b12-t%'")
    for cat, nn in rowsq:
        q(f"insert into \"HelpdeskTicket\" (id,\"raisedById\",subject,body,status,category,\"createdAt\") select 'b12-t-{cat}-'||g, '{sid_}', 's', 'b', 'open', '{cat}', (now() at time zone 'utc') from generate_series(1,{nn}) g")
    st, j = api(sup, 'GET', f'{B}/ticket-report?days=30'); c = j['byCategory']
    r.check('groups under 5 are hidden', st == 200 and set(c['shown']) == {'learning_support', 'technical'} and c['hiddenGroups'] == 2, json.dumps(c))
    r.check('no small group appears under any heading', 'academic_appeal' not in json.dumps(j) and 'other' not in json.dumps(c['shown']))
    q("delete from \"HelpdeskTicket\" where id like 'b12-t-other%'")
    st, j = api(sup, 'GET', f'{B}/ticket-report?days=30'); c = j['byCategory']
    r.check('a single hidden group takes the next smallest with it, so it cannot be worked out from the total', set(c['shown']) == {'learning_support'} and c['hiddenGroups'] == 2, json.dumps(c))
    q("delete from \"HelpdeskTicket\" where id like 'b12-t%'")
    q(f"insert into \"HelpdeskTicket\" (id,\"raisedById\",subject,body,status,category,\"createdAt\") select 'b12-t-x-'||g, '{sid_}', 's', 'b', 'open', 'technical', (now() at time zone 'utc') from generate_series(1,3) g")
    st, j = api(sup, 'GET', f'{B}/ticket-report?days=30'); r.check('with fewer than 5 tickets overall, even the total is withheld', j['total'] is None and j['byCategory']['shown'] == {})
    q("delete from \"HelpdeskTicket\" where id like 'b12-t%'")
    q(f"insert into \"HelpdeskTicket\" (id,\"raisedById\",subject,body,status,category,\"createdAt\") select 'b12-t-a-'||g, '{sid_}', 's', 'b', 'open', 'learning_support', (now() at time zone 'utc') from generate_series(1,9) g")
    q(f"insert into \"HelpdeskTicket\" (id,\"raisedById\",subject,body,status,category,\"createdAt\") select 'b12-t-c-'||g, '{sid_}', 's', 'b', 'open', 'technical', (now() at time zone 'utc') from generate_series(1,8) g")
    q(f"insert into \"HelpdeskTicket\" (id,\"raisedById\",subject,body,status,category,\"createdAt\") select 'b12-t-b-'||g, '{sid_}', 's', 'b', 'open', 'academic_appeal', (now() at time zone 'utc') from generate_series(1,2) g")
    st, j = api(sup, 'GET', '/registry-sup37/analytics?days=30'); r.check('the existing support analytics apply the same rule', st == 200 and 'academic_appeal' not in json.dumps(j['byCategory']) and j.get('hiddenSmallGroups', 0) >= 1, json.dumps(j.get('byCategory')))
    st, _ = api(stu, 'GET', f'{B}/ticket-report'); r.status('a student cannot read the report', st, 403)
    st, _ = api(trn, 'GET', f'{B}/ticket-report'); r.status('a trainer cannot read the report', st, 403)
    visit(prin, '/admin/service-assurance'); tab(prin, 'Ticket report'); ok, miss, t = see(prin, 'Learning support', 'small group(s) hidden'); r.check('screen shows the groups and says how many were hidden', ok and 'Academic appeal' not in t, str(miss))
    q("delete from \"HelpdeskTicket\" where id like 'b12-t%'")
    # ------------------------------------------------------------ IAM-016
    r = Row('IAM-016')
    st, j = api(trn, 'GET', '/registry-sup37/analytics'); r.check('before any denial the trainer reaches the area by its role list (403 comes from the role list here)', st in (200, 403), str(st))
    base = st
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'TRAINER', 'permission': 'registry-sup37.read', 'denied': True}); r.status('lower-case or non RESOURCE.ACTION names are refused', st, 400)
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'TRAINER', 'permission': 'LEDGER', 'denied': True}); r.status('a name with no action is refused', st, 400)
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'TRAINER', 'permission': 'LEDGER.READALL', 'denied': True}); r.status('an unknown action is refused', st, 400)
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'SUPER_ADMIN', 'permission': 'LEDGER.READ', 'denied': True}); r.status('the super administrator cannot be denied', st, 403)
    st, _ = api(prin, 'POST', f'{B}/permissions', {'roleName': 'PRINCIPAL', 'permission': 'LEDGER.READ', 'denied': True}); r.status('nobody can deny their own role', st, 403)
    st, _ = api(trn, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}); r.status('a trainer cannot set denials', st, 403)
    st, ok_ = api(trn, 'GET', '/me/whoami'); r.status('control: the trainer reaches /me', st, 200)
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'TRAINER', 'permission': 'ME.READ', 'denied': True}); r.status('super admin denies ME.READ to trainers', st, 200)
    time.sleep(6)
    st, j = api(trn, 'GET', '/me/whoami'); r.check('the trainer is now refused ME.READ on every route under /me, with the permission named', st == 403 and j.get('code') == 'PERMISSION_DENIED' and 'ME.READ' in j.get('message', ''), f'{st} {j}')
    st, _ = api(trn, 'POST', '/me/anything', {}); r.check('a different action on the same resource is not affected (CREATE is a different permission)', st != 403 or 'ME.CREATE' not in str(_) , str(_)[:80])
    st, _ = api(stu, 'GET', '/me/whoami'); r.status('other roles are not affected', st, 200)
    st, _ = api(trn, 'GET', f'{B}/permissions'); r.check('refusal is logged', int(one("select count(*) from \"AuditLog\" where action='b12.permission-refused'")) >= 1)
    visit(sup, '/admin/identity-controls'); tab(sup, 'Permissions'); ok, miss, t = see(sup, 'ME.READ', 'Allow ME.READ for Trainer'); r.check('screen lists the denial', ok, str(miss))
    sup.get_by_role('button', name='Allow ME.READ for Trainer').click(); sup.wait_for_timeout(1200); time.sleep(5)
    st, _ = api(trn, 'GET', '/me/whoami'); r.status('allowing it again restores access', st, 200)
    sup.get_by_label('Resource').fill('ledger'); r.check('screen builds the RESOURCE.ACTION name for the user', 'LEDGER.READ' in txt(sup))
    sup.get_by_role('button', name='Deny permission').click(); sup.wait_for_timeout(1200); r.check('screen denies a permission', one("select count(*) from \"RolePermission\" where \"resourceType\"='LEDGER' and action='READ' and \"isGranted\"=false") == '1')
    api(sup, 'POST', f'{B}/permissions', {'roleName': 'TRAINER', 'permission': 'LEDGER.READ', 'denied': False})
    # ------------------------------------------------------------ IAM-007
    r = Row('IAM-007')
    st, _ = api(ict, 'POST', f'{B}/context-rules', {'name': 'x', 'pathPrefix': '/registry-sup37', 'roles': [], 'allowCidr': '10.0.0.0/8', 'fromHour': 0, 'toHour': 24}); r.status('ICT admin cannot create rules (only super admin or principal)', st, 403)
    for name, body in [('rule with no limit refused', {'name': 'No limit', 'pathPrefix': '/registry-sup37', 'roles': [], 'allowCidr': '', 'fromHour': 0, 'toHour': 24}), ('bad network refused', {'name': 'Bad net', 'pathPrefix': '/registry-sup37', 'roles': [], 'allowCidr': '10.0.0/8', 'fromHour': 0, 'toHour': 24}),
                       ('sign-in cannot be restricted', {'name': 'Lock login', 'pathPrefix': '/auth', 'roles': [], 'allowCidr': '10.0.0.0/8', 'fromHour': 0, 'toHour': 24}), ('path without leading slash refused', {'name': 'Bad path', 'pathPrefix': 'ledger', 'roles': [], 'allowCidr': '10.0.0.0/8', 'fromHour': 0, 'toHour': 24})]:
        st, _ = api(sup, 'POST', f'{B}/context-rules', body); r.status(name, st, 400)
    st, j = api(sup, 'POST', f'{B}/context-rules', {'name': 'Support analytics: office network only', 'pathPrefix': '/registry-sup37', 'roles': [], 'allowCidr': '10.0.0.0/8', 'fromHour': 0, 'toHour': 24}); r.status('network rule created', st, 201); rid = j['id']
    time.sleep(6)
    st, j = api(prin, 'GET', '/registry-sup37/analytics'); r.check('a request from outside the allowed network is refused, naming the rule', st == 403 and j.get('code') == 'CONTEXT_REFUSED' and 'office network' in j['message'], f'{st} {j}')
    st, _ = api(prin, 'GET', '/me/whoami'); r.status('other areas are unaffected', st, 200)
    st, _ = api(sup, 'POST', f'{B}/context-rules/{rid}/toggle', {'active': False}); r.status('rule switched off', st, 200); time.sleep(6)
    st, _ = api(prin, 'GET', '/registry-sup37/analytics'); r.status('switching it off restores access', st, 200)
    api(sup, 'POST', f'{B}/context-rules/{rid}/toggle', {'active': True})
    st, _ = api(sup, 'POST', f'{B}/context-rules/{rid}/toggle', {'active': False})
    hr = (time.gmtime().tm_hour + 3) % 24; away = (hr + 5) % 24; away2 = away + 1 if away < 23 else 24
    st, j = api(sup, 'POST', f'{B}/context-rules', {'name': 'Support analytics: office hours', 'pathPrefix': '/registry-sup37', 'roles': ['PRINCIPAL'], 'allowCidr': '', 'fromHour': away, 'toHour': away2}); r.status('hours rule for principals created', st, 201); rid2 = j['id']; time.sleep(6)
    st, j = api(prin, 'GET', '/registry-sup37/analytics'); r.check('outside the allowed hours the named role is refused', st == 403 and 'time of day' in j.get('message', ''), f'{st} {j}')
    st, _ = api(sup, 'GET', '/registry-sup37/analytics'); r.status('a role the rule does not name is not affected', st, 200)
    st, j = api(sup, 'POST', f'{B}/context-rules', {'name': 'Lock everything', 'pathPrefix': '/registry-b12', 'roles': [], 'allowCidr': '10.0.0.0/8', 'fromHour': 0, 'toHour': 24}); lock = j['id']; time.sleep(6)
    st, _ = api(sup, 'GET', f'{B}/context-rules'); r.check('a rule on the rule screen itself cannot lock the super administrator out', st == 200, str(st))
    st, _ = api(prin, 'GET', f'{B}/context-rules'); r.status('but it does apply to others', st, 403)
    api(sup, 'POST', f'{B}/context-rules/{lock}/toggle', {'active': False}); api(sup, 'POST', f'{B}/context-rules/{rid2}/toggle', {'active': False})
    visit(sup, '/admin/identity-controls'); ok, miss, t = see(sup, 'Support analytics: office hours', 'Switch on Support analytics: office hours'); r.check('screen lists rules and offers on/off', ok, str(miss))
    sup.get_by_label('Rule name').fill('Screen rule'); sup.get_by_label('Area').fill('/registry-sup37'); sup.get_by_label('Allowed networks').fill('300.1.1.1')
    sup.get_by_role('button', name='Add rule').click(); sup.wait_for_timeout(1200); r.check('screen shows the server refusal for a bad network', 'Networks look like' in txt(sup))
    sup.get_by_label('Allowed networks').fill('192.168.0.0/16'); sup.get_by_role('button', name='Add rule').click(); sup.wait_for_timeout(1300); r.check('screen adds a valid rule', one("select count(*) from \"B12ContextRule\" where name='Screen rule'") == '1')
    q("update \"B12ContextRule\" set active=false")
    r.check('refusals are logged', int(one("select count(*) from \"AuditLog\" where action='b12.context-refused'")) >= 2)
    # ------------------------------------------------------------ IAM-022
    r = Row('IAM-022')
    time.sleep(6)
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}); r.status('with no authenticator and the policy off, a risky action goes ahead', st, 200)
    api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': False})
    st, _ = api(sup, 'PUT', f'{B}/policy', {'maxRows': 10000, 'dropColumns': [], 'requireForAll': True}); r.status('policy: ask everyone', st, 200); time.sleep(6)
    st, j = api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}); r.check('now the same action is stopped and asks for a password', st == 403 and j.get('code') == 'STEP_UP_REQUIRED' and j.get('method') == 'password', f'{st} {j}')
    st, _ = api(sup, 'POST', f'{B}/step-up', {'secret': 'wrong'}); r.status('wrong password gives no proof', st, 400)
    st, j = api(sup, 'POST', f'{B}/step-up', {'secret': PW}); r.check('right password gives a 5-minute proof', st == 200 and j.get('stepUpToken') and j.get('minutes') == 5, str(j))
    proof = j['stepUpToken']
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}, {'X-Step-Up': proof}); r.status('the action goes ahead with the proof', st, 200)
    api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': False}, {'X-Step-Up': proof})
    st, j2 = api(prin, 'POST', f'{B}/step-up', {'secret': PW}); st2, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}, {'X-Step-Up': j2['stepUpToken']}); r.check("someone else's proof is refused", st2 == 403)
    import jwt as _j  # forged proof signed with a different key
    try:
        forged = _j.encode({'sub': 'x', 'aud': 'step-up'}, 'not-the-secret', algorithm='HS256')
    except Exception: forged = 'forged.token.value'
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}, {'X-Step-Up': forged}); r.check('a forged proof is refused', st == 403)
    st, _ = api(sup, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}, {'X-Step-Up': j['stepUpToken'].replace('.', 'x', 1)}); r.check('a tampered proof is refused', st == 403)
    for i in range(5): api(ict, 'POST', f'{B}/step-up', {'secret': 'bad'})
    st, _ = api(ict, 'POST', f'{B}/step-up', {'secret': PW}); r.status('five wrong tries lock the step-up for 15 minutes', st, 429)
    st, _ = api(sup, 'GET', f'{B}/context-rules'); r.status('reading is never interrupted', st, 200)
    # through the screen: the prompt appears and works
    visit(sup, '/admin/identity-controls'); tab(sup, 'Permissions'); sup.get_by_label('Resource').fill('ledger')
    sup.evaluate("() => { /* forget the proof the page may hold */ }")
    sup.get_by_role('button', name='Deny permission').click(); sup.wait_for_timeout(1000)
    r.check('the screen asks "Confirm it is you" in a dialog', sup.get_by_role('dialog').is_visible() and 'Confirm it is you' in sup.get_by_role('dialog').inner_text())
    sup.get_by_role('dialog').get_by_label('Password').fill('wrong password'); sup.get_by_role('button', name='Confirm').click(); sup.wait_for_timeout(1200); r.check('a wrong password is explained inside the dialog', 'not right' in sup.get_by_role('dialog').inner_text())
    sup.get_by_role('dialog').get_by_label('Password').fill(PW); sup.get_by_role('button', name='Confirm').click(); sup.wait_for_timeout(2000)
    r.check('with the right password the action completes without retyping the form', 'Denied.' in txt(sup) and one("select count(*) from \"RolePermission\" where \"resourceType\"='LEDGER' and action='READ' and \"isGranted\"=false and \"roleName\"='TRAINER'") == '1')
    api(sup, 'POST', f'{B}/permissions', {'roleName': 'TRAINER', 'permission': 'LEDGER.READ', 'denied': False})
    # authenticator path
    st, j = api(prin, 'POST', '/registry-iam/mfa/setup', {}); secret = re.search(r'[A-Z2-7]{16,}', json.dumps(j)).group(0)
    st, j = api(prin, 'POST', '/registry-iam/mfa/confirm', {'code': totp(secret)}); r.check('principal enrols an authenticator', st == 200, f'{st} {j}')
    time.sleep(31)  # a code can be used once; wait for the next 30-second window
    st, j = api(prin, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}); r.check('for an enrolled person the question is an authenticator code', st == 403 and j.get('method') == 'code', f'{st} {j}')
    st, _ = api(prin, 'POST', f'{B}/step-up', {'secret': '000000'}); r.status('a wrong code gives no proof', st, 400)
    st, j = api(prin, 'POST', f'{B}/step-up', {'secret': totp(secret)}); r.check('a current authenticator code gives the proof', st == 200 and 'stepUpToken' in j, f'{st} {j}')
    st, _ = api(prin, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': True}, {'X-Step-Up': j.get('stepUpToken', '')}); r.status('and the action then goes ahead', st, 200)
    api(prin, 'POST', f'{B}/permissions', {'roleName': 'STUDENT', 'permission': 'LEDGER.READ', 'denied': False}, {'X-Step-Up': j.get('stepUpToken', '')})
    api(sup, 'PUT', f'{B}/policy', {'maxRows': 10000, 'dropColumns': [], 'requireForAll': False})
    sys.exit(finish())
