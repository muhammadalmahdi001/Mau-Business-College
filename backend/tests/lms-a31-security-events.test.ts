import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/security-events-rules.ts";
const at = (m: number) => new Date(Date.UTC(2026, 9, 26, 10, 0) + m * 60_000);
const chrome =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";
const phone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17 Safari/604";
const ok = (m: number, ip: string, ua = chrome) => ({
  kind: "login_success",
  at: at(m),
  ip,
  deviceId: R.deviceId(ua, "u1"),
  deviceLabel: R.deviceLabel(ua),
});

test("IAM024: device labels and ids are stable per browser+OS and never expose the raw user agent", () => {
  assert.equal(R.deviceLabel(chrome), "Chrome on Windows");
  assert.equal(R.deviceLabel(phone), "Safari on iOS");
  assert.equal(R.deviceId(chrome, "u1"), R.deviceId(chrome.replace("120.0", "121.0"), "u1"));
  assert.notEqual(R.deviceId(chrome, "u1"), R.deviceId(chrome, "u2"));
  assert.equal(R.deviceLabel(null), "Unknown browser on Unknown OS");
});
test("IAM025: first ever sign-in is never flagged; new device and network are", () => {
  const cur = { at: at(0), ip: "10.1.2.3", deviceId: R.deviceId(chrome, "u1") };
  assert.deepEqual(R.assessLogin([], cur), []);
  const flags = R.assessLogin([ok(-1000, "10.1.9.9")], {
    at: at(0),
    ip: "197.5.6.7",
    deviceId: R.deviceId(phone, "u1"),
  }).map((f) => f.code);
  assert.deepEqual(flags.sort(), ["new_device", "new_network"]);
  assert.deepEqual(R.assessLogin([ok(-1000, "10.1.9.9")], cur), []);
});
test("IAM025: rapid network change and sign-in after many failures", () => {
  const f = R.assessLogin([ok(-5, "10.1.9.9"), ok(-3000, "197.5.1.1")], {
    at: at(0),
    ip: "197.5.6.7",
    deviceId: R.deviceId(chrome, "u1"),
  });
  assert.deepEqual(
    f.map((x) => x.code),
    ["rapid_network_change"],
  );
  const fails = Array.from({ length: 5 }, (_, i) => ({
    kind: "login_failed",
    at: at(-i - 1),
    ip: "1.1.1.1",
    deviceId: null,
    deviceLabel: null,
  }));
  assert.ok(
    R.assessLogin([ok(-1000, "10.1.9.9"), ...fails], {
      at: at(0),
      ip: "10.1.2.3",
      deviceId: R.deviceId(chrome, "u1"),
    }).some((x) => x.code === "after_failures"),
  );
});
test("IAM024: device list groups sign-ins and masks addresses for display", () => {
  const d = R.deviceList([ok(-10, "10.1.2.3"), ok(-5, "10.1.2.4"), ok(-1, "9.9.9.9", phone)]);
  assert.equal(d.length, 2);
  assert.equal(d[0].label, "Safari on iOS");
  assert.equal(d.find((x) => x.label.startsWith("Chrome"))!.signIns, 2);
  assert.equal(R.maskIp("10.1.2.3"), "10.1.2.x");
  assert.equal(R.networkOf("::ffff:10.1.2.3"), "10.1");
});
test("IAM038: password change history and age", () => {
  const h = [
    { kind: "password_changed", at: at(-100), ip: null, deviceId: null, deviceLabel: null },
    { kind: "password_reset", at: at(-50), ip: null, deviceId: null, deviceLabel: null },
    ok(0, "1.2.3.4"),
  ];
  const p = R.passwordHistory(h);
  assert.equal(p.changes.length, 2);
  assert.equal(p.lastChangedAt!.getTime(), at(-50).getTime());
  assert.equal(R.passwordAgeDays(null, at(0)), null);
  assert.equal(R.passwordAgeDays(new Date(at(0).getTime() - 3 * 86_400_000), at(0)), 3);
});
test("IAM023: who may sign a user out everywhere", () => {
  assert.match(R.canRevoke("REGISTRAR", "a", "b", "STUDENT")!, /administrator/);
  assert.match(R.canRevoke("ICT_ADMIN", "a", "a", "ICT_ADMIN")!, /own account/);
  assert.match(R.canRevoke("ICT_ADMIN", "a", "b", "SUPER_ADMIN")!, /super/);
  assert.equal(R.canRevoke("ICT_ADMIN", "a", "b", "STUDENT"), null);
});
