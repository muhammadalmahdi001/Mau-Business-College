"""Local stand-ins: SMTP sink (aiosmtpd), Africa's Talking-style SMS gateway, clamd with a one-signature database."""
import threading, http.server, json, subprocess, os, time, urllib.parse
from aiosmtpd.controller import Controller
MAIL, SMS = [], []
class H:
    async def handle_DATA(self, server, session, envelope):
        import email; raw = envelope.content.decode('utf8', 'replace'); m = email.message_from_string(raw); parts = [p.get_payload(decode=True).decode('utf8', 'replace') for p in m.walk() if p.get_content_maintype() == 'text']; MAIL.append({'to': envelope.rcpt_tos, 'data': raw + '\n' + '\n'.join(parts)}); return '250 OK'
def smtp(port=8025):
    c = Controller(H(), hostname='127.0.0.1', port=port); c.start(); return c
class G(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b = self.rfile.read(int(self.headers.get('content-length', 0))).decode(); SMS.append({k: v[0] for k, v in urllib.parse.parse_qs(b).items()})
        out = json.dumps({'SMSMessageData': {'Recipients': [{'statusCode': 101, 'status': 'Success'}]}}).encode()
        self.send_response(201); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(out))); self.end_headers(); self.wfile.write(out)
    def log_message(self, *a): pass
def sms(port=8026):
    s = http.server.ThreadingHTTPServer(('127.0.0.1', port), G); threading.Thread(target=s.serve_forever, daemon=True).start(); return s
def clamd(port=3310):
    d = '/tmp/clamdb'; os.makedirs(d, exist_ok=True)
    open(d + '/eicar.hdb', 'w').write('44d88612fea8a8f36de82e1278abb02f:68:Eicar-Test-Signature\n')  # MD5:size:name of the EICAR test file
    open('/tmp/clamd.conf', 'w').write(f'DatabaseDirectory {d}\nTCPSocket {port}\nTCPAddr 127.0.0.1\nForeground yes\nLogFile /tmp/clamd.log\nUser root\nAllowSupplementaryGroups yes\n')
    p = subprocess.Popen(['clamd', '-c', '/tmp/clamd.conf'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(90):
        time.sleep(1)
        try:
            import socket; s = socket.create_connection(('127.0.0.1', port), 1); s.send(b'zPING\0'); r = s.recv(10); s.close()
            if b'PONG' in r: return p
        except Exception: pass
    raise SystemExit('clamd did not start: ' + open('/tmp/clamd.log').read()[-300:])
