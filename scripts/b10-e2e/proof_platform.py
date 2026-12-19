"""B10 proof: platform assurance (ROOT-015/016/020/021, RPT-010)."""
import sys, os, re; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'platform')
from b9 import *
from dbq import one, q
B = '/registry-b10-platform'
def txt(pg): return pg.locator('main').inner_text()
def uid(e): return one(f"select id from \"User\" where email='{e}'")

with sync_playwright() as p:
    s = Sess(p)
    ict = s.ctx('ICT_ADMIN'); prin = s.ctx('PRINCIPAL'); trn = s.ctx('TRAINER'); stu = s.ctx('STUDENT')
    REG, PR, ICT, U1 = uid('registrar@b4.test'), uid('principal@b4.test'), uid('ict_admin@b4.test'), uid('student@b4.test')
    # ---------------------------------------------------------------- ROOT-015
    r = Row('ROOT-015')
    q(f"insert into \"DataRequest\" (id,\"userId\",type,details,status,\"dueAt\",\"createdAt\") values ('b10-late','{U1}','access','late one','received',now()-interval '3 days',now()-interval '30 days')")
    q(f"insert into \"SecurityIncident\" (id,ref,title,description,category,severity,status,\"reportedById\",\"detectedAt\",\"affectsPersonalData\",\"notifyRegulatorBy\",\"createdAt\") values ('b10-pi','INC-PLT-1','B10 lost laptop','x','data_loss','high','contained','{REG}',now()-interval '5 days',true,now()-interval '2 days',now())")
    visit(ict, '/admin/platform-assurance', 'plat1'); ok, miss, t = see(ict, 'Controls in order', 'Data protection officer appointed', 'Data subject requests answered on time')
    st, j = api(ict, 'GET', f'{B}/controls'); c = {x['key']: x for x in j['controls']}
    r.check('API lists the eight controls with a score', st == 200 and len(j['controls']) == 8 and isinstance(j['score'], int), str(st))
    r.check('late request, unassessed incident and missed regulator deadline show as failing', c['dsar']['status'] == 'fail' and c['harm']['status'] == 'fail' and c['regulator']['status'] == 'fail' and c['registration']['status'] == 'fail' and c['dpo']['status'] == 'warn', str({k: v['status'] for k, v in c.items()}))
    r.check('screen shows the same readings', ok and '1 overdue' in t and 'Failing' in t and 'Needs attention' in t, t[:300])
    score0 = j['score']
    # repair each in the data and watch the monitor follow
    q("update \"DataRequest\" set status='completed' where id='b10-late'")
    q(f"insert into \"B10HarmAssessment\" (id,\"incidentId\",likelihood,severity,subjects,\"dataKinds\",mitigations,score,outcome,\"assessedById\") values ('b10-h','b10-pi',2,2,3,'{{identity}}','done',4,'internal_only','{ICT}')")
    q(f"update \"SecurityIncident\" set \"regulatorNotifiedAt\"=now() where id='b10-pi'")
    q(f"insert into \"B10Applicability\" (id,kind,answers,outcome,rationale,status,\"assessedById\",\"approvedById\",\"approvedAt\",\"reviewDue\") values ('b10-a','registration','{{}}','required','r','approved','{REG}','{PR}',now(),now()+interval '300 days')")
    q(f"insert into \"B10DpoAppointment\" (id,\"userId\",\"appointedById\",\"startDate\") values ('b10-d','{REG}','{PR}',now())")
    visit(ict, '/admin/platform-assurance'); st, j = api(ict, 'GET', f'{B}/controls'); c = {x['key']: x for x in j['controls']}; t = txt(ict)
    r.check('after repairs those controls are in order and the score rises', all(c[k]['status'] == 'ok' for k in ('dsar', 'harm', 'regulator', 'registration', 'dpo')) and j['score'] > score0, f"{score0} -> {j['score']}")
    q("update \"B10Applicability\" set \"reviewDue\"=now()-interval '1 day' where id='b10-a'"); st, j = api(ict, 'GET', f'{B}/controls'); r.check('an approved assessment past its review date fails the control', {x['key']: x for x in j['controls']}['registration']['status'] == 'fail')
    st, _ = api(stu, 'GET', f'{B}/controls'); r.status('student refused', st, 403)
    st, _ = api(trn, 'GET', f'{B}/controls'); r.status('trainer refused', st, 403)

    # ---------------------------------------------------------------- ROOT-016
    r = Row('ROOT-016')
    def perm(i, role, res, act, g): q(f"insert into \"RolePermission\" (id,\"roleName\",\"resourceType\",action,\"isGranted\",\"updatedAt\") values ('{i}','{role}','{res}','{act}',{g},now())")
    for i, (ro, rs, a, g) in enumerate([('B10_CLERK', 'FINANCE', 'READ', 'true'), ('B10_CLERK', 'FINANCE', 'WRITE', 'true'), ('B10_CLERK', 'FINANCE', 'APPROVE', 'true'),
                                        ('B10_EDITOR', 'COURSE', 'WRITE', 'true'), ('B10_EDITOR', 'COURSE', 'READ', 'false'),
                                        ('B10_BOSS', 'ADMIN', 'ADMIN', 'true'), ('B10_BOSS', 'ADMIN', 'READ', 'true'), ('B10_BOSS', 'ADMIN', 'DELETE', 'false'),
                                        ('B10_CLEAN', 'COURSE', 'READ', 'true'), ('B10_CLEAN', 'COURSE', 'WRITE', 'true')]): perm(f'b10-p{i}', ro, rs, a, g)
    for i, (perm_, exp) in enumerate([('grade', 'null'), ('moderate', 'null')]): q(f"insert into \"AccessGrant\" (id,\"userId\",\"scopeType\",\"scopeId\",permission,status,\"grantedById\",\"expiresAt\") values ('b10-g{i}','{U1}','assessment','asm-1','{perm_}','active','{PR}',{exp})")
    q(f"insert into \"AccessGrant\" (id,\"userId\",\"scopeType\",\"scopeId\",permission,status,\"grantedById\",\"expiresAt\") values ('b10-g9','{ICT}','unit','u-1','view','active','{PR}',now()-interval '5 days')")
    visit(prin, '/admin/platform-assurance'); tab(prin, 'Permission conflicts'); ok, miss, t = see(prin, 'Conflicts found', 'B10_CLERK on FINANCE', 'B10_EDITOR on COURSE', 'B10_BOSS on ADMIN')
    r.check('screen lists separation-of-duties, no-read and contradictory-admin conflicts', ok and 'Segregation' in t and 'READ is explicitly denied' in t and 'contradict' in t, str(miss) + t[:300])
    st, j = api(prin, 'GET', f'{B}/conflicts'); subj = [x['subject'] for x in j['rows']]
    r.check('a clean role is not flagged', not any('B10_CLEAN' in x for x in subj), str(subj))
    r.check('same person holding grade and moderate on one assessment is flagged by email', any(x['kind'] == 'segregation' and x['subject'] == 'student@b4.test' for x in j['rows']))
    r.check('an expired grant that is still active is flagged', any(x['kind'] == 'expired_grant' for x in j['rows']))
    r.check('severity: SoD is high, no-read is medium', {x['kind']: x['severity'] for x in j['rows'] if x['kind'] in ('segregation', 'no_read')}.get('no_read') == 'medium' and any(x['severity'] == 'high' for x in j['rows']))
    q("update \"RolePermission\" set \"isGranted\"=false where id='b10-p2'"); st, j2 = api(prin, 'GET', f'{B}/conflicts'); r.check('removing the approve right clears that conflict', not any(x['subject'] == 'B10_CLERK on FINANCE' for x in j2['rows']) and len(j2['rows']) == len(j['rows']) - 1)
    st, _ = api(trn, 'GET', f'{B}/conflicts'); r.status('trainer refused', st, 403)

    # ---------------------------------------------------------------- ROOT-020
    r = Row('ROOT-020')
    visit(ict, '/admin/platform-assurance'); tab(ict, 'Privileged-action alerts')
    ict.get_by_label('Rule name').fill('DPO appointments'); ict.get_by_label('Watch actions that start with').fill('b10.dpo'); ict.get_by_label('Principal').check() if ict.get_by_label('Principal', exact=True).count() else None
    ict.get_by_role('button', name='Add rule').click(); ict.wait_for_timeout(1400)
    r.check('rule stored with prefix and roles', one("select \"actionPrefix\"||'|'||array_to_string(\"notifyRoles\",',') from \"B10AlertRule\" where name='DPO appointments'").startswith('b10.dpo|'))
    st, _ = api(ict, 'POST', f'{B}/alert-rules', {'name': 'x', 'actionPrefix': 'b10.dpo', 'notifyRoles': ['PRINCIPAL']}); r.status('too-short name refused', st, 400)
    st, _ = api(ict, 'POST', f'{B}/alert-rules', {'name': 'Bad roles', 'actionPrefix': 'b10.dpo', 'notifyRoles': ['NO_SUCH_ROLE']}); r.status('role nobody holds refused', st, 400)
    st, _ = api(trn, 'POST', f'{B}/alert-rules', {'name': 'Trainer rule', 'actionPrefix': 'b10.dpo', 'notifyRoles': ['PRINCIPAL']}); r.status('trainer cannot add a rule', st, 403)
    q(f"insert into \"AuditLog\" (id,\"userId\",action,\"entityType\",\"entityId\",\"createdAt\") values ('b10-al1','{PR}','b10.dpo-appoint','User','{REG}',now())")
    q(f"insert into \"AuditLog\" (id,\"userId\",action,\"entityType\",\"entityId\",\"createdAt\") values ('b10-al2','{REG}','unrelated.action','User','{REG}',now())")
    n0 = int(one("select count(*) from \"Notification\" where title like 'Privileged action:%'"))
    ict.get_by_role('button', name='Check recent activity now').click(); ict.wait_for_timeout(1800)
    r.check('matching audit entry raised exactly one alert; unrelated one did not', one("select count(*) from \"B10AlertEvent\"") == '1' and one("select action from \"B10AlertEvent\"") == 'b10.dpo-appoint')
    r.check('people in the chosen roles were notified', int(one("select count(*) from \"Notification\" where title='Privileged action: b10.dpo-appoint'")) > n0)
    r.check('the person who did the action was not told about their own action', one(f"select count(*) from \"Notification\" where title='Privileged action: b10.dpo-appoint' and \"userId\"='{PR}'") == '0')
    ok, miss, t = see(ict, 'Alerts raised', 'b10.dpo-appoint', 'principal@b4.test'); r.check('alert history shows rule, action and actor', ok, str(miss))
    st, j = api(ict, 'POST', f'{B}/alert-rules/sweep'); r.check('running the check again creates no duplicates', j['newAlerts'] == 0 and one("select count(*) from \"B10AlertEvent\"") == '1', str(j))
    rid = one("select id from \"B10AlertRule\" where name='DPO appointments'")
    ict.get_by_role('button', name='Switch off DPO appointments').click(); ict.wait_for_timeout(1200)
    q(f"insert into \"AuditLog\" (id,\"userId\",action,\"entityType\",\"entityId\",\"createdAt\") values ('b10-al3','{PR}','b10.dpo-appoint','User','{ICT}',now())")
    st, j = api(ict, 'POST', f'{B}/alert-rules/sweep'); r.check('a switched-off rule raises nothing', j['newAlerts'] == 0 and one(f"select active from \"B10AlertRule\" where id='{rid}'") == 'f', str(j))
    api(ict, 'POST', f'{B}/alert-rules/{rid}/toggle', {'active': True}); st, j = api(ict, 'POST', f'{B}/alert-rules/sweep'); r.check('switched back on it catches up on the missed action', j['newAlerts'] == 1, str(j))
    st, _ = api(trn, 'POST', f'{B}/alert-rules/sweep'); r.status('trainer cannot run the check', st, 403)

    # ---------------------------------------------------------------- ROOT-021
    r = Row('ROOT-021')
    q("insert into \"SystemSetting\" (key,value,\"updatedAt\") values ('b10.mail','{\"host\":\"smtp.secret-host.example\",\"pass\":\"hunter2\"}',now()),('b10.retention','{\"days\":30}',now())")
    q(f"insert into \"FeatureFlag\" (id,key,description,enabled,percent,roles,\"userIds\",\"updatedById\") values ('b10-f1','b10.beta','beta',false,0,'[]','[]','{PR}')")
    st, j = api(ict, 'GET', f'{B}/drift'); r.check('with no baseline drift cannot be measured and the screen says so', j['baseline'] is None and j['drift'] == [])
    visit(ict, '/admin/platform-assurance'); tab(ict, 'Configuration drift'); ok, miss, t = see(ict, 'No approved baseline yet'); r.check('screen tells the officer to create a baseline', ok)
    st, _ = api(ict, 'POST', f'{B}/drift/baseline', {'note': 'no'}); r.status('baseline without a reason refused', st, 400)
    ict.get_by_label('Why this is the right baseline').fill('Reviewed after the December release.'); ict.get_by_role('button', name='Capture current settings as baseline').click(); ict.wait_for_timeout(1500)
    bid = one("select id from \"B10ConfigBaseline\" where status='pending'"); r.check('baseline captured as pending', bool(bid))
    st, _ = api(ict, 'POST', f'{B}/drift/baseline/{bid}/approve'); r.check('the person who captured it cannot approve it', st == 403, f'{st}')
    visit(prin, '/admin/platform-assurance'); tab(prin, 'Configuration drift'); prin.get_by_role('button', name='Approve baseline').click(); prin.wait_for_timeout(1500)
    r.check('principal approval stored', one(f"select status||'|'||(select email from \"User\" where id=\"approvedById\") from \"B10ConfigBaseline\" where id='{bid}'") == 'approved|principal@b4.test')
    st, j = api(ict, 'GET', f'{B}/drift'); r.check('no drift right after approval', j['baseline'] is not None and j['drift'] == [], str(j['drift']))
    q("update \"SystemSetting\" set value='{\"days\":3}' where key='b10.retention'"); q("insert into \"SystemSetting\" (key,value,\"updatedAt\") values ('b10.new','{\"a\":1}',now())"); q("delete from \"FeatureFlag\" where id='b10-f1'"); q("insert into \"RolePermission\" (id,\"roleName\",\"resourceType\",action,\"isGranted\",\"updatedAt\") values ('b10-pz','B10_NEW','COURSE','READ',true,now())")
    st, j = api(ict, 'GET', f'{B}/drift'); d = {x['key']: x['change'] for x in j['drift']}
    r.check('changed, added and removed settings are all reported', d.get('setting:b10.retention') == 'changed' and d.get('setting:b10.new') == 'added' and d.get('flag:b10.beta') == 'removed' and d.get('permission:B10_NEW:COURSE:READ') == 'added', str(d))
    r.check('untouched settings are not reported', 'setting:b10.mail' not in d)
    r.check('secret values never appear in the response', 'hunter2' not in str(j) and 'secret-host' not in str(j))
    visit(ict, '/admin/platform-assurance'); tab(ict, 'Configuration drift'); ok, miss, t = see(ict, 'setting:b10.retention', 'Changed', 'flag:b10.beta', 'Removed'); r.check('screen lists the drift', ok, str(miss))
    r.check('screen never shows the secret', 'hunter2' not in t)
    st, _ = api(trn, 'GET', f'{B}/drift'); r.status('trainer refused', st, 403)

    # ---------------------------------------------------------------- RPT-010
    r = Row('RPT-010')
    q("update \"AttendanceRecord\" set \"createdAt\"=now()-interval '10 days'")
    st, j = api(ict, 'GET', f'{B}/freshness'); f = {x['key']: x for x in j['rows']}
    nrows = {k: int(one(f"select count(*) from \"{t}\"")) for k, t in [('attendance', 'AttendanceRecord'), ('payments', 'Payment'), ('audit', 'AuditLog')]}
    r.check('every dataset reports newest record, age and a limit', st == 200 and len(j['rows']) == 6 and all('staleAfterHours' in x for x in j['rows']))
    r.check('attendance older than its 48-hour limit is stale (counts match the DB)', nrows['attendance'] > 0 and f['attendance']['status'] == 'stale' and f['attendance']['count'] == nrows['attendance'] and f['attendance']['ageHours'] >= 230, str(f['attendance']))
    r.check('audit log with activity today is fresh', f['audit']['status'] == 'fresh')
    q("update \"AttendanceRecord\" set \"createdAt\"=now()-interval '1 hour' where id=(select id from \"AttendanceRecord\" limit 1)"); st, j = api(ict, 'GET', f'{B}/freshness'); r.check('one new record makes the dataset fresh again', {x['key']: x for x in j['rows']}['attendance']['status'] == 'fresh')
    emp = [x for x in j['rows'] if x['count'] == 0]; r.check('an empty dataset is shown as no data, not as fresh', all(x['status'] == 'empty' and x['latest'] is None for x in emp))
    q("update \"AttendanceRecord\" set \"createdAt\"=now()-interval '10 days'")
    visit(ict, '/admin/platform-assurance'); tab(ict, 'Data freshness'); ok, miss, t = see(ict, 'Attendance records', 'Stale', 'Fresh', 'Stale after'); r.check('screen shows the indicator per dataset', ok, str(miss))
    r.check('screen shows age in days for old data', re.search(r'\b(9|10) days', t) is not None, t[:300])
    visit(prin, '/admin/platform-assurance'); tab(prin, 'Data freshness'); r.check('principal sees the same screen', 'Attendance records' in txt(prin))
    st, _ = api(stu, 'GET', f'{B}/freshness'); r.status('student refused', st, 403)
    sys.exit(finish())
