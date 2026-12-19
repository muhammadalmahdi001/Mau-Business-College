// Network-device configuration model: parse an IOS-style running-config into a tree, diff desired vs running, lint dangerous commands.
export const parseConfig = (text) => {
  const roots = [];
  let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (
      !raw.trim() ||
      /^\s*!/.test(raw) ||
      /^(Building configuration|Current configuration|Using \d+ out of|end\s*$|version\s)/i.test(
        raw.trim(),
      )
    )
      continue;
    if (/^\s/.test(raw)) {
      if (cur) cur.kids.push(raw.trim());
    } else {
      cur = { line: raw.trim(), kids: [] };
      roots.push(cur);
    }
  }
  return roots;
};
export const SINGLETON = [
  /^hostname /,
  /^ip address /,
  /^description /,
  /^speed /,
  /^duplex /,
  /^switchport mode /,
  /^switchport access vlan /,
  /^ip default-gateway /,
  /^banner motd /,
  /^ip domain-name /,
  /^name /,
];
const keyOf = (l) => SINGLETON.find((re) => re.test(l))?.source;
const neg = (l) => (l.startsWith("no ") ? l.slice(3) : `no ${l}`);
// Returns { commands:[...lines to type in config mode], additions, removals, replacements }
export function diffConfig(running, desired, { removeExtra = false } = {}) {
  const cmds = [],
    st = { additions: 0, removals: 0, replacements: 0 },
    rmap = new Map(running.map((n) => [n.line, n]));
  const rootKey = (l) => (keyOf(l) ? l : null);
  for (const d of desired) {
    const r = rmap.get(d.line);
    if (!r) {
      const sameKey = running.find(
        (x) => keyOf(d.line) && keyOf(x.line) === keyOf(d.line) && x.line !== d.line,
      );
      if (sameKey) st.replacements++;
      else st.additions++;
      cmds.push(d.line, ...d.kids.map((k) => ` ${k}`));
      if (d.kids.length) cmds.push("exit");
      st.additions += sameKey ? 0 : d.kids.length;
      continue;
    }
    const body = [];
    const have = new Set(r.kids);
    for (const k of d.kids)
      if (!have.has(k)) {
        const clash = r.kids.find((x) => keyOf(k) && keyOf(x) === keyOf(k));
        body.push(` ${k}`);
        clash ? st.replacements++ : st.additions++;
      }
    if (removeExtra)
      for (const k of r.kids)
        if (!d.kids.includes(k) && !d.kids.some((x) => keyOf(x) && keyOf(x) === keyOf(k))) {
          body.push(` ${neg(k)}`);
          st.removals++;
        }
    if (body.length) cmds.push(d.line, ...body, "exit");
  }
  if (removeExtra)
    for (const r of running)
      if (
        !desired.some((d) => d.line === r.line) &&
        !(rootKey(r.line) && desired.some((d) => keyOf(d.line) === keyOf(r.line)))
      ) {
        cmds.push(neg(r.line));
        st.removals++;
      }
  return { commands: cmds, ...st };
}
const DANGER = [
  [/^(erase|write erase)\b/i, "erases the saved configuration"],
  [/^reload\b/i, "reboots the device"],
  [/^(delete|format)\b/i, "deletes files or formats storage"],
  [/^crypto key zeroize/i, "destroys SSH keys"],
  [
    /^no (username|enable secret|enable password)/i,
    "removes a credential: you may lock yourself out",
  ],
  [/^boot system/i, "changes the boot image"],
  [/^no ip routing/i, "disables routing"],
  [/^no (aaa|line vty|transport input)/i, "may remove remote access"],
  [/^copy .* (startup|nvram)/i, "overwrites the startup configuration"],
  [/^(no )?interface (vlan1|mgmt|management)/i, "touches the management interface"],
];
export const lint = (cmds) =>
  cmds
    .map((c, k) => ({ c: c.trim(), k }))
    .filter((x) => x.c)
    .flatMap(({ c, k }) =>
      DANGER.filter(([re]) => re.test(c)).map(([, why]) => ({ index: k, command: c, why })),
    );
export const render = (nodes) =>
  nodes.map((n) => [n.line, ...n.kids.map((k) => ` ${k}`)].join("\n")).join("\n!\n");
export const isLabAddress = (h) => {
  if (h === "localhost") return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (!m) return false;
  const [a, b] = [+m[1], +m[2]];
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
};
