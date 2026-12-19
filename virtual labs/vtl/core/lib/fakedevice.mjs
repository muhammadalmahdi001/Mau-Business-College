// A sandbox router/switch with an IOS-like CLI over real telnet. Used by the default run of IPL-301 and by learners to practise without hardware.
import net from "node:net";
import { parseConfig, render } from "./devconfig.mjs";
const IP = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/,
  okIp = (s) => IP.test(s) && s.split(".").every((x) => +x <= 255);
const TOP = [
  [/^hostname [\w-]{1,30}$/],
  [/^ip route (\S+) (\S+) (\S+)$/, (m) => okIp(m[1]) && okIp(m[2]) && okIp(m[3])],
  [/^ip domain-name [\w.-]+$/],
  [/^ntp server (\S+)$/, (m) => okIp(m[1])],
  [/^logging host (\S+)$/, (m) => okIp(m[1])],
  [/^vlan (\d{1,4})$/, (m) => +m[1] >= 1 && +m[1] <= 4094, "vlan"],
  [/^interface ([A-Za-z]+[\d/.]+)$/, null, "if"],
  [/^router ospf (\d+)$/, null, "ospf"],
  [/^line vty 0 4$/, null, "line"],
  [/^banner motd .+$/],
  [/^service password-encryption$/],
  [/^no service password-encryption$/],
  [/^username \S+ secret \S+$/],
];
const IFC = [
  /^ip address (\S+) (\S+)$/,
  /^description .{1,80}$/,
  /^shutdown$/,
  /^no shutdown$/,
  /^switchport mode (access|trunk)$/,
  /^switchport access vlan \d{1,4}$/,
  /^speed (10|100|1000|auto)$/,
  /^duplex (full|half|auto)$/,
  /^ip ospf \d+ area \d+$/,
];
export class FakeDevice {
  constructor({
    hostname = "R1",
    username = "admin",
    password = "lab123",
    enable = "enable123",
    initial = "",
    banner = "VTL sandbox device",
  } = {}) {
    this.hostname = hostname;
    this.cred = { username, password, enable };
    this.banner = banner;
    this.running = parseConfig(
      initial ||
        `hostname ${hostname}\ninterface GigabitEthernet0/0\n description uplink\n ip address 10.0.0.1 255.255.255.0\n no shutdown\ninterface GigabitEthernet0/1\n shutdown\nip route 0.0.0.0 0.0.0.0 10.0.0.254\n`,
    );
    this.startup = null;
    this.log = [];
    this.server = null;
  }
  get startupSaved() {
    return this.startup !== null;
  }
  listen(port = 0, host = "127.0.0.1") {
    return new Promise((ok) => {
      this.server = net.createServer((s) => this.#session(s));
      this.server.listen(port, host, () => ok(this.server.address().port));
    });
  }
  close() {
    for (const s of this.socks || []) s.destroy();
    return new Promise((ok) => (this.server ? this.server.close(ok) : ok()));
  }
  configText() {
    const r = JSON.parse(JSON.stringify(this.running));
    return `Building configuration...\n\nCurrent configuration : ${render(r).length} bytes\n!\n${render(r)}\n!\nend`;
  }
  #apply(ctx, line) {
    const l = line.trim();
    if (!l) return null;
    if (l === "no shutdown" && ctx.node && ctx.kind === "if") {
      ctx.node.kids = ctx.node.kids.filter((k) => k !== "shutdown");
      if (!ctx.node.kids.includes("no shutdown")) ctx.node.kids.push("no shutdown");
      return null;
    }
    if (l.startsWith("no ")) {
      const target = l.slice(3);
      if (ctx.node) {
        const i = ctx.node.kids.indexOf(target);
        if (i >= 0) {
          ctx.node.kids.splice(i, 1);
          return null;
        }
        if (IFC.some((re) => re.test(target)) || target === "shutdown") {
          if (target === "shutdown") {
            ctx.node.kids = ctx.node.kids.filter((k) => k !== "shutdown");
            if (!ctx.node.kids.includes("no shutdown")) ctx.node.kids.push("no shutdown");
          }
          return null;
        }
        return `% Invalid input detected at '^' marker.`;
      }
      const i = this.running.findIndex((n) => n.line === target);
      if (i >= 0) {
        this.running.splice(i, 1);
        return null;
      }
      return null;
    }
    if (!ctx.node) {
      for (const [re, check, kind] of TOP) {
        const m = re.exec(l);
        if (m && (!check || check(m))) {
          if (kind) {
            let n = this.running.find((x) => x.line === l);
            if (!n) {
              n = { line: l, kids: [] };
              this.running.push(n);
            }
            ctx.node = n;
            ctx.kind = kind;
            return null;
          }
          if (/^hostname /.test(l)) {
            this.hostname = l.split(" ")[1];
          }
          const sameKey = /^(hostname|ip domain-name)/.exec(l);
          this.running = this.running.filter(
            (x) => !(sameKey && x.line.startsWith(sameKey[1] + " ")),
          );
          if (!this.running.some((x) => x.line === l)) this.running.push({ line: l, kids: [] });
          return null;
        }
      }
      return `% Invalid input detected at '^' marker.`;
    }
    const ok =
      ctx.kind === "if"
        ? IFC.some((re) => re.test(l))
        : ctx.kind === "ospf"
          ? /^(network \S+ \S+ area \d+|router-id \S+|passive-interface \S+)$/.test(l)
          : ctx.kind === "vlan"
            ? /^name [\w-]+$/.test(l)
            : ctx.kind === "line"
              ? /^(transport input (ssh|telnet|all)|login local|exec-timeout \d+ \d+)$/.test(l)
              : false;
    if (!ok || (/^ip address (\S+) (\S+)$/.test(l) && !okIp(/^ip address (\S+)/.exec(l)[1])))
      return `% Invalid input detected at '^' marker.`;
    const key = [
      "ip address",
      "description",
      "switchport mode",
      "switchport access vlan",
      "speed",
      "duplex",
      "name",
    ].find((k) => l.startsWith(k + " "));
    if (key) ctx.node.kids = ctx.node.kids.filter((k) => !k.startsWith(key + " "));
    if (l === "shutdown") ctx.node.kids = ctx.node.kids.filter((k) => k !== "no shutdown");
    if (l === "no shutdown") ctx.node.kids = ctx.node.kids.filter((k) => k !== "shutdown");
    if (!ctx.node.kids.includes(l)) ctx.node.kids.push(l);
    return null;
  }
  #session(s) {
    (this.socks ||= new Set()).add(s);
    s.on("close", () => this.socks.delete(s));
    s.on("error", () => {});
    s.write(Buffer.from([255, 253, 1, 255, 251, 3, 255, 253, 31])); // IAC DO ECHO, WILL SGA, DO NAWS: the client must refuse politely
    const st = { stage: "user", mode: ">", cfg: false, ctx: {}, buf: "", user: null, tries: 0 },
      prompt = () =>
        `${this.hostname}${st.cfg ? (st.ctx.node ? "(config-" + (st.ctx.kind === "if" ? "if" : st.ctx.kind) + ")" : "(config)") : ""}${st.mode} `;
    s.write(`\r\n${this.banner}\r\n\r\nUsername: `);
    let last = Buffer.alloc(0);
    s.on("data", (d) => {
      const clean = [];
      for (let i = 0; i < d.length; i++) {
        if (d[i] === 255) {
          i += 2;
          continue;
        }
        clean.push(d[i]);
      }
      st.buf += Buffer.from(clean).toString("utf8");
      let nl;
      while ((nl = st.buf.search(/\r\n|\n|\r\0/)) >= 0) {
        const line = st.buf.slice(0, nl);
        st.buf = st.buf.slice(nl).replace(/^(\r\n|\n|\r\0)/, "");
        this.#line(s, st, line, prompt);
      }
    });
  }
  #line(s, st, line, prompt) {
    const w = (t) => s.write(t.replace(/\n/g, "\r\n"));
    if (st.stage === "user") {
      st.user = line.trim();
      st.stage = "pass";
      return w("Password: ");
    }
    if (st.stage === "pass") {
      if (st.user === this.cred.username && line.trim() === this.cred.password) {
        st.stage = "cli";
        return w(`\n${prompt()}`);
      }
      if (++st.tries >= 2) {
        w("\n% Authentication failed\n");
        return s.end();
      }
      st.stage = "user";
      return w("\n% Authentication failed\n\nUsername: ");
    }
    if (st.stage === "enable") {
      if (line.trim() === this.cred.enable) {
        st.mode = "#";
        st.stage = "cli";
        return w(`\n${prompt()}`);
      }
      st.stage = "cli";
      return w(`\n% Access denied\n\n${prompt()}`);
    }
    const c = line.trim();
    this.log.push(c);
    const reply = (t) => w(`${t ? t + "\n" : ""}${prompt()}`);
    if (!c) return reply("");
    if (st.cfg) {
      if (c === "end") {
        st.cfg = false;
        st.ctx = {};
        return reply("");
      }
      if (c === "exit") {
        if (st.ctx.node) st.ctx = {};
        else st.cfg = false;
        return reply("");
      }
      if (/BADCMD/.test(c)) return reply("% Invalid input detected at '^' marker.");
      return reply(this.#apply(st.ctx, c) || "");
    }
    if (c === "enable") {
      if (st.mode === "#") return reply("");
      st.stage = "enable";
      return w("Password: ");
    }
    if (c === "exit" || c === "logout") {
      w("\n");
      return s.end();
    }
    if (st.mode === ">") return reply("% Invalid input detected at '^' marker.\n");
    if (/^terminal length \d+$/.test(c)) return reply("");
    if (c === "show running-config" || c === "show run") return reply(this.configText());
    if (c === "show version")
      return reply(`VTL sandbox IOS-like, hostname ${this.hostname}, uptime 3 hours`);
    if (c === "configure terminal" || c === "conf t") {
      st.cfg = true;
      return reply("Enter configuration commands, one per line.  End with CNTL/Z.");
    }
    if (c === "write memory" || c === "copy running-config startup-config") {
      this.startup = JSON.parse(JSON.stringify(this.running));
      return reply("Building configuration...\n[OK]");
    }
    if (/^(reload|erase|write erase)/.test(c)) {
      return reply("% Command disabled in the sandbox");
    }
    return reply("% Invalid input detected at '^' marker.");
  }
}
