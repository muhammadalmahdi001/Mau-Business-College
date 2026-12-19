import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
const IFRE = /^(gi|fa|eth|se|lo)\S+$/i;
export default svc({
  id: "IPL-020",
  lab: "IPLAB",
  title: "Router/switch console emulator",
  summary:
    "Stateful CLI emulator (user/privileged/config/interface modes). Executes IOS-style commands, rejects invalid input realistically and returns the running-config and routing state.",
  fields: [
    f(
      "commands",
      "area",
      "enable\nconfigure terminal\nhostname EDGE1\ninterface Gi0/0\nip address 192.168.1.1 255.255.255.0\nno shutdown\nexit\ninterface Gi0/1\nip address 10.0.0.1 255.255.255.252\nexit\nip route 0.0.0.0 0.0.0.0 10.0.0.2\nend\nshow ip interface brief\nshow ip route\nip adress 1.1.1.1",
    ),
    f("state", "json", null, "previous state (optional)"),
  ],
  run(i) {
    const st = i.state || { host: "Router", mode: "user", cur: null, ifs: {}, routes: [] };
    const out = [];
    const prompt = () =>
      `${st.host}${st.mode === "user" ? ">" : st.mode === "priv" ? "#" : st.mode === "config" ? "(config)#" : "(config-if)#"}`;
    for (const raw of String(i.commands)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const line = { cmd: `${prompt()} ${raw}`, out: "" };
      out.push(line);
      const a = raw.split(/\s+/),
        c = a[0].toLowerCase(),
        bad = (why) => (line.out = `% Invalid input detected${why ? " (" + why + ")" : ""}`);
      try {
        if (c === "enable") {
          if (st.mode === "user") st.mode = "priv";
          else bad();
        } else if ((c === "configure" || c === "conf") && /^t/.test(a[1] || "")) {
          if (st.mode === "priv") st.mode = "config";
          else bad("requires privileged mode");
        } else if (c === "end") {
          if (st.mode !== "user") {
            st.mode = "priv";
            st.cur = null;
          }
        } else if (c === "exit") {
          if (st.mode === "config-if") {
            st.mode = "config";
            st.cur = null;
          } else if (st.mode === "config") st.mode = "priv";
          else if (st.mode === "priv") st.mode = "user";
        } else if (c === "hostname") {
          if (st.mode === "config" && a[1]) st.host = a[1];
          else bad(st.mode === "config" ? "missing name" : "config mode only");
        } else if (c === "interface") {
          if (st.mode !== "config" && st.mode !== "config-if") bad("config mode only");
          else if (!IFRE.test(a[1] || "")) bad("unknown interface");
          else {
            st.cur = a[1];
            st.ifs[a[1]] ||= { ip: null, shut: true, desc: "" };
            st.mode = "config-if";
          }
        } else if (c === "ip" && a[1] === "address") {
          if (st.mode !== "config-if") bad("interface mode only");
          else {
            const ip = ip2n(a[2]),
              len = maskLen(a[3]);
            st.ifs[st.cur].ip = `${a[2]}/${len}`;
            if (
              len < 31 &&
              (ip === (ip & maskOf(len)) >>> 0 || ip === ((ip & maskOf(len)) | ~maskOf(len)) >>> 0)
            ) {
              line.out = "% Bad mask/address: network or broadcast address";
              st.ifs[st.cur].ip = null;
            }
          }
        } else if ((c === "no" && a[1] === "shutdown") || c === "shutdown") {
          if (st.mode !== "config-if") bad("interface mode only");
          else {
            st.ifs[st.cur].shut = c === "shutdown";
            line.out = `%LINK-5-CHANGED: Interface ${st.cur}, changed state to ${c === "shutdown" ? "administratively down" : "up"}`;
          }
        } else if (c === "description") {
          if (st.mode !== "config-if") bad();
          else st.ifs[st.cur].desc = a.slice(1).join(" ");
        } else if (c === "ip" && a[1] === "route") {
          if (st.mode !== "config") bad("config mode only");
          else {
            const net = `${a[2]}/${maskLen(a[3])}`,
              nh = a[4];
            ip2n(nh);
            const reach = Object.values(st.ifs).some(
              (x) => x.ip && !x.shut && inNet(ip2n(nh), parseCidr(x.ip)),
            );
            st.routes.push({ net, nh });
            if (!reach)
              line.out =
                "% Warning: next hop not reachable via an up interface (route installed but inactive)";
          }
        } else if (c === "show") {
          if (st.mode === "user") bad("privileged mode required");
          else if (a.slice(1).join(" ") === "ip interface brief")
            line.out =
              "Interface        IP-Address        Status      Protocol\n" +
              Object.entries(st.ifs)
                .map(
                  ([n, x]) =>
                    `${n.padEnd(16)} ${(x.ip ? x.ip.split("/")[0] : "unassigned").padEnd(17)} ${x.shut ? "admin down" : "up"}${x.shut ? "  " : "        "}${x.shut || !x.ip ? "down" : "up"}`,
                )
                .join("\n");
          else if (a.slice(1).join(" ") === "ip route")
            line.out =
              [
                ...Object.values(st.ifs)
                  .filter((x) => x.ip && !x.shut)
                  .map((x) => `C    ${cidrStr(parseCidr(x.ip))} is directly connected`),
                ...st.routes.map((r) => `S    ${r.net} via ${r.nh}`),
              ].join("\n") || "No routes";
          else if (a[1] === "running-config")
            line.out =
              `hostname ${st.host}\n` +
              Object.entries(st.ifs)
                .map(
                  ([n, x]) =>
                    `interface ${n}\n${x.desc ? ` description ${x.desc}\n` : ""} ip address ${x.ip ? x.ip.split("/")[0] + " " + n2ip(maskOf(+x.ip.split("/")[1])) : "unassigned"}\n ${x.shut ? "shutdown" : "no shutdown"}`,
                )
                .join("\n") +
              "\n" +
              st.routes
                .map(
                  (r) =>
                    `ip route ${r.net.split("/")[0]} ${n2ip(maskOf(+r.net.split("/")[1]))} ${r.nh}`,
                )
                .join("\n");
          else bad();
        } else bad();
      } catch (e) {
        line.out = `% ${e.message}`;
      }
    }
    return {
      transcript: out,
      prompt: prompt(),
      state: st,
      errors: out.filter((l) => l.out.startsWith("%") && !l.out.startsWith("%LINK")).length,
    };
  },
});
