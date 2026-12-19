"""B12 proof C: SCR-026 (database roles) and the scanner (DOC-003). MODE=superuser shows the warning path; MODE=restricted runs the app as mau_app."""
import sys, os, re, time, json, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'b12c')
from b9 import *
from dbq import one, q
import sinks
MODE = os.environ.get('MODE', 'restricted'); B = '/registry-b12'
def txt(pg): return pg.locator('main').inner_text()
def psql(user, pw, sql):
    p = subprocess.run(['psql', '-h', '127.0.0.1', '-p', '5439', '-U', user, '-d', os.environ.get('DBNAME', 'mau0'), '-At', '-c', sql], env={**os.environ, 'PGPASSWORD': pw}, capture_output=True, text=True)
    return p.returncode, (p.stdout + p.stderr).strip()
clam = sinks.clamd()
with sync_playwright() as p:
    s = Sess(p); ict = s.ctx('ICT_ADMIN'); sup = s.ctx('SUPER_ADMIN'); reg = s.ctx('REGISTRAR')
    r = Row('SCR-026')
    visit(ict, '/admin/identity-controls'); tab(ict, 'Database access'); ict.wait_for_timeout(800)
    st, j = api(ict, 'GET', f'{B}/database-access')
    if MODE == 'superuser':
        r.check('connected as a superuser, the screen and the endpoint say so', j['restricted'] is False and any('superuser' in f for f in j['findings']) and 'Not in place' in txt(ict), str(j)[:200])
    else:
        r.check('the running application is connected as mau_app', j['connectedAs'] == 'mau_app', str(j)[:200])
        r.check('the endpoint reports least privilege in place, with no findings', j['restricted'] is True and j['findings'] == [], str(j))
        ok, miss, t = see(ict, 'mau_app', 'mau_readonly', 'In place'); r.check('the screen shows it', ok, str(miss))
        rc, out = psql('mau_app', 'app-pw', 'create table b12_x(a int)'); r.check('mau_app cannot create tables', rc != 0 and 'permission denied' in out, out)
        rc, out = psql('mau_app', 'app-pw', 'drop table "B12CareerSlot"'); r.check('mau_app cannot drop tables', rc != 0 and 'must be owner' in out, out)
        rc, out = psql('mau_app', 'app-pw', 'truncate "AuditLog"'); r.check('mau_app cannot truncate the audit trail', rc != 0, out)
        rc, out = psql('mau_app', 'app-pw', 'create role evil'); r.check('mau_app cannot create roles', rc != 0, out)
        rc, out = psql('mau_app', 'app-pw', 'select count(*) from "Course"'); r.check('mau_app can read and write data (read check)', rc == 0, out)
        rc, out = psql('mau_readonly', 'ro-pw', 'select count(*) from "Course"'); r.check('mau_readonly can read ordinary tables', rc == 0, out)
        rc, out = psql('mau_readonly', 'ro-pw', 'select count(*) from "User"'); r.check('mau_readonly cannot read sign-in records', rc != 0 and 'permission denied' in out, out)
        rc, out = psql('mau_readonly', 'ro-pw', 'select count(*) from "B12RefreshToken"'); r.check('mau_readonly cannot read refresh tokens', rc != 0, out)
        rc, out = psql('mau_readonly', 'ro-pw', "insert into \"B12CareerSlot\"(id,\"adviserId\",\"startsAt\",minutes,location) values('x','x',now(),10,'x')"); r.check('mau_readonly cannot write', rc != 0 and 'permission denied' in out, out)
        rc, out = psql('mau_app', 'app-pw', 'select rolsuper, rolcreatedb, rolcreaterole from pg_roles where rolname=current_user'); r.check('mau_app is not a superuser and cannot create databases or roles', out == 'f|f|f', out)
        # the application really works end to end under the restricted role
        st, _ = api(sup, 'GET', f'{B}/policy'); r.status('settings read under the restricted role', st, 200)
        st, _ = api(sup, 'PUT', f'{B}/policy', {'maxRows': 9000, 'dropColumns': [], 'requireForAll': False}); r.status('settings written under the restricted role', st, 200)
        st, j = api(reg, 'POST', f'{B}/documents', {'title': 'Role test document', 'kind': 'Licence', 'ownerUserId': one("select id from \"User\" where email='trainer@b4.test'"), 'expiresOn': iso(100)}); r.status('records created under the restricted role', st, 201)
        r.check('a new sign-in works (writes session and audit rows)', s.ctx('STUDENT') is not None)
        api(sup, 'PUT', f'{B}/policy', {'maxRows': 10000, 'dropColumns': [], 'requireForAll': False})
    # DOC-003
    r = Row('DOC-003')
    visit(ict, '/admin/service-assurance'); tab(ict, 'E-mail and scanner'); ok, miss, t = see(ict, 'Connected (ClamAV)'); r.check('with CLAMAV_HOST set the screen shows the scanner as connected', ok, str(miss))
    ict.get_by_role('button', name='Test the scanner').click(); ict.wait_for_timeout(3000)
    r.check('a real clamd catches the standard test file and passes a clean one', 'Scanner works' in txt(ict) and 'Eicar-Test-Signature' in txt(ict), txt(ict)[-250:])
    clam.terminate(); clam.wait(); time.sleep(1)
    ict.get_by_role('button', name='Test the scanner').click(); ict.wait_for_timeout(3000)
    r.check('with the scanner stopped, the test does not pass', 'Scanner works' not in txt(ict), txt(ict)[-200:])
    sys.exit(finish())
