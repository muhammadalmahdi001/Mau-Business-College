import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, VErr } from "../../core/util.mjs";
import { CliSession } from "../../core/lib/telnet.mjs";
import { FakeDevice } from "../../core/lib/fakedevice.mjs";
import { parseConfig, diffConfig, lint, isLabAddress, render } from "../../core/lib/devconfig.mjs";
const DESIRED = `hostname R1-lab
ip domain-name vtl.lab
ntp server 10.0.0.10
interface GigabitEthernet0/0
 description uplink to core
 ip address 10.0.0.1 255.255.255.0
 no shutdown
interface GigabitEthernet0/1
 description lab LAN
 ip address 192.168.10.1 255.255.255.0
 no shutdown
vlan 20
 name students
router ospf 1
 network 192.168.10.0 0.0.0.255 area 0
ip route 0.0.0.0 0.0.0.0 10.0.0.254`;
async function open(h, port, i) {
  const s = await CliSession.connect({ host: h, port, timeoutMs: 4000 });
  try {
    await s.login({ username: i.username, password: i.password, enable: i.enable });
    await s.run("terminal length 0");
    return s;
  } catch (e) {
    s.close();
    throw e;
  }
}
const readRunning = async (s) => {
  const r = await s.run("show running-config", 8000);
  need(!r.error, `show running-config failed: ${r.error}`);
  return { text: r.output, nodes: parseConfig(r.output) };
};
async function applyCommands(s, cmds) {
  const applied = [];
  let r = await s.run("configure terminal");
  if (r.error) return { applied, failed: { command: "configure terminal", error: r.error } };
  for (const c of cmds) {
    r = await s.run(c);
    if (r.error) {
      await s.run("end");
      return { applied, failed: { command: c.trim(), error: r.error } };
    }
    applied.push(c.trim());
  }
  await s.run("end");
  return { applied, failed: null };
}
export default svc({
  id: "IPL-301",
  lab: "IPLAB",
  title: "Device configuration management over telnet: plan, push, verify, rollback",
  summary:
    "Connects to a router or switch CLI over a real TCP/telnet session (login, enable, prompt synchronisation, paging, error detection), reads the running configuration, diffs it against the learner's desired configuration at section level, lints for dangerous commands, pushes only the missing lines, re-reads the device to verify nothing is left over, keeps a backup for rollback and can save to startup. Only lab address ranges are allowed; pushes need trainer/admin and explicit confirmation. With no host given it runs the whole cycle against a built-in sandbox device on loopback.",
  actor: "trainer",
  stateful: true,
  untested:
    "no physical router or switch was available: the telnet client and every step are exercised against the built-in sandbox device over real TCP sockets, not against real IOS/Junos hardware (real devices differ in prompts, paging and error text; SSH is not implemented because it needs a crypto stack outside the zero-dependency build).",
  fields: [
    f("action", "text", "cycle", "cycle (sandbox demo) | plan | push | rollback | audit", [
      "cycle",
      "plan",
      "push",
      "rollback",
      "audit",
    ]),
    f("host", "text", "", "empty = built-in sandbox device"),
    f("port", "number", 23),
    f("username", "text", "admin"),
    f("password", "text", "lab123"),
    f("enable", "text", "enable123"),
    f("desired", "area", DESIRED),
    f("removeExtra", "text", "no", "also remove lines not in the desired config", ["no", "yes"]),
    f("confirm", "text", "no", "required for a real device push", ["no", "yes"]),
    f("allowDangerous", "text", "no", "allow commands flagged dangerous", ["no", "yes"]),
    f("saveStartup", "text", "no", "write memory after a verified push", ["no", "yes"]),
    f("autoRollback", "text", "yes", "undo automatically if a command is rejected", ["yes", "no"]),
  ],
  async run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    const desired = parseConfig(i.desired);
    need(
      desired.length > 0 && i.desired.length <= 20000,
      "desired configuration is empty or too long",
    );
    const sandbox = !i.host;
    need(
      !(i.action === "cycle" && !sandbox),
      "cycle is a sandbox demonstration: leave host empty, or use plan / push / rollback on a real device",
    );
    if (!sandbox) {
      need(
        isLabAddress(i.host),
        `host ${i.host} is outside the allowed lab ranges (loopback, 10/8, 172.16/12, 192.168/16, 169.254/16)`,
      );
      need(i.port >= 1 && i.port <= 65535, "bad port");
    }
    let dev = null,
      host = i.host,
      port = i.port,
      creds = { username: i.username, password: i.password, enable: i.enable };
    if (sandbox) {
      dev = new FakeDevice({ hostname: "R1" });
      port = await dev.listen(0);
      host = "127.0.0.1";
      creds = { username: "admin", password: "lab123", enable: "enable123" };
    }
    const S = ctx.store.scope("devcfg");
    let s;
    try {
      s = await open(host, port, creds);
      const before = await readRunning(s),
        plan = diffConfig(before.nodes, desired, { removeExtra: i.removeExtra === "yes" }),
        warnings = lint(plan.commands),
        target = `${host}:${port}`;
      const planOut = {
        target,
        commands: plan.commands,
        additions: plan.additions,
        replacements: plan.replacements,
        removals: plan.removals,
        dangerous: warnings,
      };
      if (i.action === "plan")
        return {
          ...planOut,
          upToDate: plan.commands.length === 0,
          note: "Nothing was changed on the device.",
        };
      if (i.action === "audit") {
        const drift = diffConfig(before.nodes, desired, { removeExtra: true });
        return {
          target,
          compliant: drift.commands.length === 0,
          missingOrDifferent: diffConfig(before.nodes, desired).commands,
          extraLines: drift.commands.filter((c) => /^\s*no /.test(c)),
          note: "Read-only comparison of the device with the desired configuration.",
        };
      }
      if (i.action === "rollback") {
        const ids = S.keys(`backup:${target}:`).sort();
        need(ids.length, `no backup stored for ${target}`);
        const b = S.get(ids.at(-1)),
          rb = diffConfig(before.nodes, parseConfig(b.text), { removeExtra: true });
        const r = await applyCommands(s, rb.commands),
          after = await readRunning(s),
          resid = diffConfig(after.nodes, parseConfig(b.text), { removeExtra: true }).commands;
        ctx.audit("device.rollback", target, { backup: ids.at(-1), commands: r.applied.length });
        return {
          target,
          restoredFrom: ids.at(-1),
          commandsApplied: r.applied.length,
          failed: r.failed,
          restored: resid.length === 0,
        };
      }
      forbid(sandbox || i.confirm === "yes", "Pushing to a real device needs confirm = yes");
      if (warnings.length)
        need(
          i.allowDangerous === "yes",
          `dangerous command blocked: "${warnings[0].command}" ${warnings[0].why}; set allowDangerous=yes if you really mean it`,
        );
      const bid = `backup:${target}:${String(S.keys(`backup:${target}:`).length + 1).padStart(4, "0")}`;
      S.put(bid, { text: before.text, at: ctx.now().toISOString(), by: ctx.user.id });
      const t0 = Date.now(),
        r = await applyCommands(s, plan.commands);
      let rolledBack = null;
      if (r.failed && i.autoRollback === "yes") {
        const cur = await readRunning(s),
          rb = diffConfig(cur.nodes, before.nodes, { removeExtra: true }),
          r2 = await applyCommands(s, rb.commands),
          chk = await readRunning(s);
        rolledBack = {
          commands: r2.applied.length,
          restored:
            diffConfig(chk.nodes, before.nodes, { removeExtra: true }).commands.length === 0,
        };
      }
      const after = await readRunning(s),
        residual = r.failed
          ? null
          : diffConfig(after.nodes, desired, { removeExtra: i.removeExtra === "yes" }).commands;
      let saved = false;
      if (!r.failed && residual.length === 0 && i.saveStartup === "yes") {
        const w = await s.run("write memory");
        saved = !w.error;
      }
      ctx.audit("device.push", target, {
        applied: r.applied.length,
        failed: !!r.failed,
        verified: residual?.length === 0,
      });
      const out = {
        ...planOut,
        backupId: bid,
        commandsApplied: r.applied.length,
        failed: r.failed,
        rolledBack,
        verified: residual ? residual.length === 0 : false,
        residualDiff: residual,
        savedToStartup: saved,
        durationMs: Date.now() - t0,
        sessionTranscript: s.transcript.slice(-12),
      };
      if (sandbox && i.action === "cycle") {
        const rb = diffConfig(after.nodes, before.nodes, { removeExtra: true }),
          r3 = await applyCommands(s, rb.commands),
          fin = await readRunning(s);
        out.rollbackDemo = {
          commands: r3.applied.length,
          restoredToBackup:
            diffConfig(fin.nodes, before.nodes, { removeExtra: true }).commands.length === 0 &&
            diffConfig(before.nodes, fin.nodes, { removeExtra: true }).commands.length === 0,
        };
      }
      return out;
    } finally {
      s?.close();
      await dev?.close();
    }
  },
});
