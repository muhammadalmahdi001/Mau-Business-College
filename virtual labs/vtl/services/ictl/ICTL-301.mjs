import { svc, f } from "../../core/define.mjs";
import { need, forbid, sha } from "../../core/util.mjs";
import {
  OS,
  parseHardware,
  preflight,
  planPartitions,
  checkPlan,
  verifyInstall,
} from "../../core/lib/osinstall.mjs";
const HW = `Architecture:                    x86_64
CPU(s):                          4
Model name:                      Intel(R) Core(TM) i5-8250U CPU @ 1.60GHz
MemTotal:       8015432 kB
Firmware: UEFI
TPM: 2.0
Secure Boot: enabled
NAME   MAJ:MIN RM   SIZE RO TYPE MOUNTPOINTS
sda      8:0    0 238.5G  0 disk
sdb      8:16   1  14.9G  0 disk`;
const LSBLK_AFTER = `NAME   MAJ:MIN RM   SIZE RO TYPE MOUNTPOINTS
sda      8:0    0   238G  0 disk
├─sda1   8:1    0   512M  0 part /boot/efi
├─sda2   8:2    0    40G  0 part /
├─sda3   8:3    0 189.5G  0 part /home
└─sda4   8:4    0     8G  0 part [SWAP]`;
const OSREL = 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"';
const STEPS = {
  linux: ["iso-verified", "preflight", "firmware", "installed", "updated", "secured"],
  windows: ["iso-verified", "preflight", "firmware", "installed", "updated", "secured"],
};
const HELP = {
  "iso-verified":
    "Run `sha256sum <iso>` (Linux/macOS) or `certutil -hashfile <iso> SHA256` (Windows) and paste both the vendor-published checksum (expected) and yours (actual).",
  preflight:
    'Paste the hardware text: lscpu, /proc/meminfo, lsblk (Linux) or systeminfo (Windows) plus lines "Firmware: UEFI|BIOS", "TPM: 2.0|none".',
  firmware:
    "State the firmware mode you booted the installer in (UEFI or BIOS) - it must match the plan.",
  installed:
    "After the first boot paste lsblk and the contents of /etc/os-release (Windows: winver text in osRelease, lsblk not needed).",
  updated:
    "Paste the output of `apt list --upgradable` (or `dnf check-update`, Windows Update history) after updating.",
  secured:
    'Confirm: {"nonRootUser":true,"sshKeyOnly":true|false,"firewallOn":true,"hostnameSet":true}.',
};
const hex64 = /^[0-9a-f]{64}$/i;
const validate = (stepId, ev, s) => {
  switch (stepId) {
    case "iso-verified": {
      need(
        hex64.test(ev.expected || "") && hex64.test(ev.actual || ""),
        "expected and actual must each be a 64-character SHA-256 hex string",
      );
      return String(ev.expected).toLowerCase() === String(ev.actual).toLowerCase()
        ? { ok: true, note: "checksums match: the image is intact and not tampered with" }
        : { ok: false, note: "checksums DIFFER: re-download the image (do not install from it)" };
    }
    case "preflight": {
      const h = parseHardware(ev.text || ""),
        p = preflight(s.os, h, { diskGb: s.plan.diskGb });
      s.hardware = h;
      return {
        ok: p.canProceed && !p.unknown.includes("RAM"),
        note: p.canProceed
          ? `all requirements met${p.unknown.length ? ` (not stated: ${p.unknown.join(", ")})` : ""}`
          : `blocked: ${p.blockers.join("; ")}`,
        detail: p.checks,
      };
    }
    case "firmware": {
      const fw = String(ev.mode || "").toUpperCase();
      need(["UEFI", "BIOS"].includes(fw), "mode must be UEFI or BIOS");
      return fw === s.plan.firmware
        ? { ok: true, note: `booted in ${fw}, matching the plan` }
        : {
            ok: false,
            note: `plan was made for ${s.plan.firmware} but you booted in ${fw}: installing like this makes the system unbootable. Change the boot mode and restart`,
          };
    }
    case "installed": {
      if (OS[s.os].family === "windows")
        return {
          ok: /Windows\s*1[01]/i.test(ev.osRelease || ""),
          note: /Windows\s*1[01]/i.test(ev.osRelease || "")
            ? "Windows version confirmed"
            : 'osRelease must contain the winver text (e.g. "Windows 11")',
        };
      const v = verifyInstall(s.plan.layout, ev.lsblk || "", ev.osRelease || ""),
        name = v.osRelease?.name || "";
      const wantName = OS[s.os].label.split(" ")[0];
      const nameOk = new RegExp(wantName, "i").test(name);
      return {
        ok: v.allPass && nameOk,
        note:
          v.allPass && nameOk
            ? `${name}; every planned partition found at its mount point`
            : [
                ...v.partitions
                  .filter((p) => p.status === "FAIL")
                  .map((p) => `${p.mount}: ${p.detail}`),
                nameOk ? null : `os-release says "${name || "nothing"}", expected ${wantName}`,
              ]
                .filter(Boolean)
                .join("; "),
        detail: v,
      };
    }
    case "updated": {
      const lines = String(ev.text || "")
        .split(/\r?\n/)
        .filter(
          (l) =>
            /\/\S+\s+\S+.*\[upgradable/i.test(l) ||
            (/^\S+\.\S+\s+\S+\s+\S+/.test(l) && /update/i.test(ev.text)),
        );
      return {
        ok: lines.length === 0 && String(ev.text || "").length > 0,
        note: lines.length ? `${lines.length} package(s) still upgradable` : "no pending updates",
      };
    }
    case "secured": {
      const p = ev;
      const miss = ["nonRootUser", "firewallOn", "hostnameSet"].filter((k) => p[k] !== true);
      return {
        ok: !miss.length,
        note: miss.length
          ? `not done: ${miss.join(", ")}`
          : `baseline hardening confirmed${p.sshKeyOnly ? " (SSH key-only login)" : ""}`,
      };
    }
  }
};
const S = (ctx) => ctx.store.scope("osinstall");
export default svc({
  id: "ICTL-301",
  lab: "ICTL",
  title:
    "Guided OS installation: preflight, partition plan, evidence-gated steps and trainer sign-off",
  summary:
    "Walks a learner through installing Ubuntu, Debian or Windows on a real machine without letting them skip the checks that cause failed installs. It parses the machine's own lscpu / meminfo / lsblk / systeminfo text and checks it against the OS requirements (RAM, cores, architecture, disk, UEFI, TPM 2.0, Secure Boot); it computes a valid partition layout for the disk and firmware (GPT/MBR, ESP or BIOS-boot, 1 MiB alignment, swap sized from RAM and hibernation, separate /home option) with verified non-overlap and ready-to-run parted commands; and it runs a step machine that only advances when the evidence pasted for each step is valid (ISO checksum match, hardware passes, boot mode matches the plan, installed partitions and os-release match the plan, no pending updates, baseline hardening) before a trainer signs the installation off.",
  stateful: true,
  untested:
    "no physical machine was available to install on: hardware parsing and partition arithmetic are verified on sample lscpu/meminfo/lsblk/systeminfo text and by an independent overlap/alignment checker, and the step machine on scripted evidence; actual installer behaviour on real hardware (drivers, firmware quirks) is not covered.",
  fields: [
    f("action", "text", "demo", "demo | preflight | plan | start | step | status | signoff", [
      "demo",
      "preflight",
      "plan",
      "start",
      "step",
      "status",
      "signoff",
    ]),
    f("os", "text", "ubuntu-24.04", Object.keys(OS).join(" | "), Object.keys(OS)),
    f("hardware", "area", HW, "lscpu / meminfo / lsblk / systeminfo text"),
    f("diskGb", "number", 238),
    f("firmware", "text", "UEFI", "UEFI | BIOS", ["UEFI", "BIOS"]),
    f("ramGb", "number", 8),
    f("hibernate", "text", "no", "", ["no", "yes"]),
    f("separateHome", "text", "yes", "", ["yes", "no"]),
    f("session", "text", ""),
    f("student", "text", ""),
    f("evidence", "json", {}, "step: evidence for the current step"),
    f("note", "text", "", "signoff note"),
  ],
  run(i, ctx) {
    const planOf = () => {
      const l = planPartitions({
          os: i.os,
          diskGb: i.diskGb,
          firmware: i.firmware,
          ramGb: i.ramGb,
          hibernate: i.hibernate === "yes",
          separateHome: i.separateHome === "yes",
        }),
        bad = checkPlan(l);
      need(!bad.length, `internal error: invalid plan: ${bad[0]}`);
      return l;
    };
    if (i.action === "preflight")
      return preflight(i.os, parseHardware(i.hardware), { diskGb: i.diskGb });
    if (i.action === "plan") {
      const l = planOf();
      return {
        ...l,
        checkedIndependently: "no overlaps, all 1 MiB aligned, inside the usable area",
      };
    }
    const now = ctx.now().toISOString(),
      staff = ["trainer", "admin"].includes(ctx.user.role);
    if (i.action === "start") {
      const layout = planOf(),
        id = `os-${ctx.user.id}-${
          S(ctx)
            .keys("sess:")
            .filter((k) => k.includes(`-${ctx.user.id}-`)).length + 1
        }`;
      const s = {
        id,
        student: ctx.user.id,
        os: i.os,
        plan: { diskGb: i.diskGb, firmware: i.firmware, layout },
        steps: STEPS[OS[i.os].family].map((x) => ({ id: x, status: "PENDING" })),
        startedAt: now,
        signedOff: null,
      };
      S(ctx).put(`sess:${id}`, s);
      ctx.audit("osinstall.start", id, { os: i.os });
      return {
        session: id,
        os: OS[i.os].label,
        next: s.steps[0].id,
        instructions: HELP[s.steps[0].id],
        partitionCommands: layout.commands,
      };
    }
    if (["step", "status", "signoff"].includes(i.action)) {
      const id = i.session;
      need(id, "session id required");
      const s = S(ctx).get(`sess:${id}`);
      need(s, `no such session ${id}`, undefined);
      forbid(staff || s.student === ctx.user.id, "This installation belongs to another student");
      const cur = s.steps.find((x) => x.status !== "PASSED");
      if (i.action === "status")
        return {
          session: s.id,
          student: s.student,
          os: OS[s.os].label,
          progress: `${s.steps.filter((x) => x.status === "PASSED").length}/${s.steps.length}`,
          steps: s.steps.map((x) => ({
            id: x.id,
            status: x.status,
            attempts: x.attempts || 0,
            feedback: x.feedback || null,
          })),
          next: cur ? { id: cur.id, instructions: HELP[cur.id] } : null,
          signedOff: s.signedOff,
        };
      if (i.action === "signoff") {
        forbid(staff, "Only a trainer can sign an installation off");
        need(!cur, `${cur?.id} is not passed yet`);
        need(!s.signedOff, "already signed off");
        s.signedOff = {
          by: ctx.user.id,
          at: now,
          note: i.note.slice(0, 300),
          fingerprint: sha(JSON.stringify(s.steps.map((x) => [x.id, x.at]))).slice(0, 16),
        };
        S(ctx).put(`sess:${id}`, s);
        ctx.audit("osinstall.signoff", id, { by: ctx.user.id });
        return { session: id, signedOff: s.signedOff };
      }
      need(cur, "all steps are already passed: ask a trainer to sign off");
      forbid(s.student === ctx.user.id, "Only the student doing the installation submits evidence");
      const r = validate(cur.id, i.evidence, s);
      cur.attempts = (cur.attempts || 0) + 1;
      cur.feedback = r.note;
      cur.status = r.ok ? "PASSED" : "FAILED";
      if (r.ok) {
        cur.at = now;
        cur.evidenceHash = sha(JSON.stringify(i.evidence)).slice(0, 12);
      }
      S(ctx).put(`sess:${id}`, s);
      const nxt = s.steps.find((x) => x.status !== "PASSED");
      return {
        step: cur.id,
        passed: r.ok,
        feedback: r.note,
        detail: r.detail ?? null,
        next: nxt ? { id: nxt.id, instructions: HELP[nxt.id] } : null,
        readyForSignoff: !nxt,
      };
    }
    // demo: whole flow on sample text
    const h = parseHardware(HW),
      pf = preflight("ubuntu-24.04", h, { diskGb: 238 }),
      layout = planPartitions({
        os: "ubuntu-24.04",
        diskGb: 238,
        firmware: "UEFI",
        ramGb: 8,
        separateHome: true,
      }),
      problems = checkPlan(layout),
      ver = verifyInstall(layout, LSBLK_AFTER, OSREL),
      win = preflight(
        "windows-11",
        parseHardware(
          HW.replace("TPM: 2.0", "TPM: none").replace(
            "MemTotal:       8015432 kB",
            "MemTotal: 3000000 kB",
          ),
        ),
        { diskGb: 238 },
      );
    return {
      hardwareParsed: h,
      ubuntuPreflight: pf,
      partitionPlan: {
        table: layout.table,
        partitions: layout.partitions.map((p) => ({
          label: p.label,
          mount: p.mount,
          sizeMiB: p.sizeMiB,
          startSector: p.startSector,
          fs: p.fs,
          flags: p.flags,
        })),
        commands: layout.commands,
        problems,
      },
      postInstallCheck: ver,
      sameMachineAsWindows11: { canProceed: win.canProceed, blockers: win.blockers },
      sessionFlow: STEPS.linux,
      note: "Use action start to create a real tracked session on your own machine, then submit evidence step by step.",
    };
  },
});
