// OS-installation helpers: hardware parsing, requirement checks, partition planning (GPT/MBR, UEFI/BIOS, 1 MiB alignment), plan validation, lsblk verification.
import { VErr } from "../util.mjs";
export const OS = {
  "ubuntu-24.04": {
    label: "Ubuntu Desktop 24.04 LTS",
    family: "linux",
    minRamMb: 4096,
    minDiskGb: 25,
    minCores: 2,
    arch: ["x86_64"],
    uefi: "either",
    tpm: false,
    rootGbMin: 25,
    rootGbRec: 40,
    esp: true,
    isoUrlNote: "ubuntu.com/download/desktop (checksums in SHA256SUMS)",
  },
  "ubuntu-server-24.04": {
    label: "Ubuntu Server 24.04 LTS",
    family: "linux",
    minRamMb: 1024,
    minDiskGb: 5,
    minCores: 1,
    arch: ["x86_64"],
    uefi: "either",
    tpm: false,
    rootGbMin: 5,
    rootGbRec: 20,
    esp: true,
  },
  "debian-12": {
    label: "Debian 12 (bookworm)",
    family: "linux",
    minRamMb: 1024,
    minDiskGb: 10,
    minCores: 1,
    arch: ["x86_64"],
    uefi: "either",
    tpm: false,
    rootGbMin: 10,
    rootGbRec: 30,
    esp: true,
  },
  "windows-11": {
    label: "Windows 11",
    family: "windows",
    minRamMb: 4096,
    minDiskGb: 64,
    minCores: 2,
    arch: ["x86_64"],
    uefi: "required",
    tpm: true,
    secureBoot: true,
  },
  "windows-10": {
    label: "Windows 10",
    family: "windows",
    minRamMb: 2048,
    minDiskGb: 32,
    minCores: 1,
    arch: ["x86_64"],
    uefi: "either",
    tpm: false,
  },
};
const UNIT = { K: 1 / 1024, M: 1, G: 1024, T: 1024 * 1024 },
  mb = (s) => {
    const m = /([\d.,]+)\s*([KMGT])?B?/i.exec(String(s).replace(/,/g, ""));
    return m ? Number(m[1]) * (UNIT[(m[2] || "M").toUpperCase()] || 1) : null;
  };
export function parseHardware(text) {
  const t = String(text),
    h = {
      ramMb: null,
      cores: null,
      arch: null,
      cpu: null,
      firmware: null,
      disks: [],
      tpm: null,
      secureBoot: null,
    };
  let m;
  if ((m = /MemTotal:\s*(\d+)\s*kB/i.exec(t))) h.ramMb = Math.round(+m[1] / 1024);
  else if ((m = /Total Physical Memory:\s*([\d,]+)\s*MB/i.exec(t)))
    h.ramMb = +m[1].replace(/,/g, "");
  else if ((m = /^\s*RAM[:=]\s*([\d.]+)\s*(GB|MB)/im.exec(t)))
    h.ramMb = Math.round(+m[1] * (/GB/i.test(m[2]) ? 1024 : 1));
  if ((m = /^CPU\(s\):\s*(\d+)/m.exec(t))) h.cores = +m[1];
  else if (
    (m = /NumberOfLogicalProcessors\D+(\d+)/i.exec(t)) ||
    (m = /^\s*Cores[:=]\s*(\d+)/im.exec(t))
  )
    h.cores = +m[1];
  if ((m = /^Architecture:\s*(\S+)/m.exec(t))) h.arch = m[1];
  else if (/x64-based PC/i.test(t)) h.arch = "x86_64";
  if ((m = /^Model name:\s*(.+)$/m.exec(t))) h.cpu = m[1].trim();
  if (/BIOS Mode:\s*UEFI|^Firmware[:=]\s*UEFI|\/sys\/firmware\/efi exists/im.test(t))
    h.firmware = "UEFI";
  else if (/BIOS Mode:\s*(Legacy|BIOS)|^Firmware[:=]\s*(BIOS|Legacy)/im.test(t))
    h.firmware = "BIOS";
  if (/^TPM[:=]\s*(2\.0|yes|present)|TPM 2\.0|SpecVersion\W+2\.0/im.test(t)) h.tpm = true;
  else if (/^TPM[:=]\s*(no|none|absent)/im.test(t)) h.tpm = false;
  if (/Secure Boot State:\s*On|SecureBoot enabled|^Secure ?Boot[:=]\s*(on|yes|enabled)/im.test(t))
    h.secureBoot = true;
  else if (
    /Secure Boot State:\s*Off|SecureBoot disabled|^Secure ?Boot[:=]\s*(off|no|disabled)/im.test(t)
  )
    h.secureBoot = false;
  for (const line of t.split(/\r?\n/)) {
    const d =
      /^([a-z]+\d*[a-z]*\d*)\s+(?:\d+:\d+\s+)?(?:\d\s+)?(\d+(?:\.\d+)?[KMGT]?)\s+(?:\d\s+)?disk\b/.exec(
        line.trim(),
      );
    if (d) {
      const sz = /[KMGT]$/.test(d[2]) ? mb(d[2]) : +d[2] / 1048576;
      h.disks.push({ name: d[1], sizeGb: Math.round((sz / 1024) * 10) / 10 });
    } else {
      const w = /^Disk\s+(\d+)\s*:\s*([\d.]+)\s*GB/i.exec(line.trim());
      if (w) h.disks.push({ name: "disk" + w[1], sizeGb: +w[2] });
    }
  }
  return h;
}
export function preflight(osid, h, { diskGb } = {}) {
  const o = OS[osid];
  if (!o) throw new VErr(`unknown OS "${osid}" (${Object.keys(OS).join(", ")})`);
  const c = [],
    add = (item, status, detail) => c.push({ item, status, detail }),
    disk = diskGb ?? Math.max(0, ...h.disks.map((d) => d.sizeGb));
  h.ramMb == null
    ? add("RAM", "UNKNOWN", "no memory figure in the pasted text")
    : add(
        "RAM",
        h.ramMb >= o.minRamMb ? "PASS" : h.ramMb >= o.minRamMb * 0.75 ? "WARN" : "FAIL",
        `${h.ramMb} MB present, ${o.minRamMb} MB required`,
      );
  h.cores == null
    ? add("CPU cores", "UNKNOWN", "not found")
    : add(
        "CPU cores",
        h.cores >= o.minCores ? "PASS" : "FAIL",
        `${h.cores} present, ${o.minCores} required`,
      );
  h.arch == null
    ? add("Architecture", "UNKNOWN", "not found")
    : add(
        "Architecture",
        o.arch.includes(h.arch) ? "PASS" : "FAIL",
        `${h.arch} (needs ${o.arch.join("/")})`,
      );
  disk
    ? add(
        "Disk space",
        disk >= o.minDiskGb ? "PASS" : "FAIL",
        `${disk} GB largest disk, ${o.minDiskGb} GB required`,
      )
    : add("Disk space", "UNKNOWN", "no disk found in lsblk/diskpart text");
  if (o.uefi === "required")
    add(
      "UEFI firmware",
      h.firmware === "UEFI" ? "PASS" : h.firmware ? "FAIL" : "UNKNOWN",
      h.firmware ? `machine boots in ${h.firmware} mode` : "firmware mode not stated",
    );
  else
    add(
      "Firmware mode",
      h.firmware ? "PASS" : "UNKNOWN",
      `${h.firmware || "unknown"}: the partition plan differs for UEFI and BIOS`,
    );
  if (o.tpm)
    add(
      "TPM 2.0",
      h.tpm === true ? "PASS" : h.tpm === false ? "FAIL" : "UNKNOWN",
      h.tpm === null ? "TPM state not stated" : h.tpm ? "present" : "absent",
    );
  if (o.secureBoot)
    add(
      "Secure Boot capable",
      h.secureBoot === false ? "WARN" : h.secureBoot ? "PASS" : "UNKNOWN",
      "must be capable; enable in firmware setup",
    );
  return {
    os: o.label,
    checks: c,
    blockers: c.filter((x) => x.status === "FAIL").map((x) => `${x.item}: ${x.detail}`),
    unknown: c.filter((x) => x.status === "UNKNOWN").map((x) => x.item),
    canProceed: !c.some((x) => x.status === "FAIL"),
  };
}
const MIB = 2048,
  SEC = 512; // sectors per MiB
export function planPartitions({
  os: osid,
  diskGb,
  firmware,
  ramGb,
  hibernate = false,
  separateHome = false,
  rootGb,
}) {
  const o = OS[osid];
  if (!o) throw new VErr("unknown OS");
  if (!(diskGb >= 8 && diskGb <= 16384)) throw new VErr("diskGb must be 8-16384");
  if (!["UEFI", "BIOS"].includes(firmware)) throw new VErr("firmware must be UEFI or BIOS");
  if (o.uefi === "required" && firmware !== "UEFI")
    throw new VErr(`${o.label} needs UEFI firmware`);
  const total = Math.floor((diskGb * 1024 * MIB) / 1) /* sectors */,
    table = firmware === "UEFI" || diskGb > 2047 ? "gpt" : "msdos",
    lastUsable = table === "gpt" ? total - 34 : total - 1,
    parts = [];
  let cur = MIB; // start at 1 MiB
  const add = (label, mbSize, fs, flags, mount) => {
    const sec = Math.round(mbSize) * MIB;
    parts.push({ label, startSector: cur, sizeMiB: Math.round(mbSize), fs, flags, mount });
    cur += sec;
  };
  if (o.family === "windows") {
    add("EFI System", firmware === "UEFI" ? 260 : 100, "fat32", ["esp"], "/boot/efi");
    add("Microsoft Reserved", 16, null, ["msftres"], null);
    const recov = 1024;
    const winMb = Math.floor((lastUsable - cur + 1) / MIB) - recov;
    add("Windows (C:)", winMb, "ntfs", ["msftdata"], "C:");
    add("Recovery", recov, "ntfs", ["hidden", "diag"], null);
  } else {
    if (table === "gpt" && firmware === "BIOS") add("BIOS boot", 1, null, ["bios_grub"], null);
    if (firmware === "UEFI") add("EFI System", 512, "fat32", ["esp"], "/boot/efi");
    const rg = ramGb ?? 4,
      swapGb = hibernate
        ? Math.ceil(rg + Math.sqrt(rg))
        : rg <= 2
          ? rg * 2
          : rg <= 8
            ? rg
            : Math.max(4, Math.ceil(rg / 2));
    const usableMb = Math.floor((lastUsable - cur + 1) / MIB),
      swapMb = swapGb * 1024;
    let root = rootGb
      ? rootGb * 1024
      : separateHome
        ? Math.max(o.rootGbRec * 1024, 0)
        : usableMb - swapMb;
    if (separateHome) root = Math.min(root, usableMb - swapMb - 5 * 1024);
    if (root < o.rootGbMin * 1024)
      throw new VErr(
        `only ${Math.round(usableMb / 1024)} GB left after boot partitions and ${swapGb} GB swap: ${o.label} needs a ${o.rootGbMin} GB root`,
      );
    add("Root", root, "ext4", table === "msdos" ? ["boot"] : [], "/");
    if (separateHome) add("Home", usableMb - swapMb - root, "ext4", [], "/home");
    add("Swap", swapMb, "linux-swap", ["swap"], "[SWAP]");
    if (swapGb < 1) throw new VErr("swap too small");
  }
  const fixed = parts.map((p) => ({ ...p, endSector: p.startSector + p.sizeMiB * MIB - 1 }));
  const last = fixed.at(-1);
  if (last.endSector > lastUsable)
    throw new VErr("partitions do not fit on the disk: reduce root size");
  const script = [
    `parted -s /dev/DISK mklabel ${table}`,
    ...fixed.map((p, k) =>
      `parted -s /dev/DISK mkpart "${p.label}" ${p.fs || ""} ${p.startSector}s ${p.endSector}s`.replace(
        "  ",
        " ",
      ),
    ),
    ...fixed.flatMap((p, k) => p.flags.map((fl) => `parted -s /dev/DISK set ${k + 1} ${fl} on`)),
  ];
  return {
    table,
    firmware,
    diskSectors: total,
    lastUsableSector: lastUsable,
    partitions: fixed,
    unallocatedMiB: Math.floor((lastUsable - last.endSector) / MIB),
    commands: script,
    notes: [
      table === "gpt"
        ? "GPT keeps a backup table in the last 33 sectors"
        : "MBR limits: 4 primary partitions and 2 TiB",
      "All partitions start on 1 MiB boundaries (aligned for 4K-sector and SSD media)",
      "Replace DISK with the device name (check with lsblk twice before running: parted -s is destructive)",
    ],
  };
}
export function checkPlan(plan) {
  const p = plan.partitions,
    bad = [];
  p.forEach((x, k) => {
    if (x.startSector % MIB) bad.push(`${x.label} is not 1 MiB aligned`);
    if (x.endSector < x.startSector) bad.push(`${x.label} has negative size`);
    if (x.endSector > plan.lastUsableSector)
      bad.push(`${x.label} runs past the last usable sector`);
    if (k && x.startSector <= p[k - 1].endSector) bad.push(`${x.label} overlaps ${p[k - 1].label}`);
  });
  if (plan.table === "msdos" && p.length > 4)
    bad.push("more than 4 primary partitions on an MBR disk");
  return bad;
}
export function parseLsblk(text) {
  const rows = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/[├└│─\s]*(?=[a-z])/i, (s) => "").trim(),
      m =
        /^([\w.-]+)\s+\d+:\d+\s+\d\s+([\d.,]+[KMGT]?)\s+\d\s+(disk|part|lvm|crypt|rom|loop)(?:\s+(\S.*))?$/.exec(
          line,
        );
    if (m)
      rows.push({
        name: m[1],
        sizeMb: /[KMGT]$/.test(m[2]) ? mb(m[2]) : +m[2] / 1048576,
        type: m[3],
        mount: m[4]?.trim() || null,
      });
  }
  if (!rows.length)
    throw new VErr("no lsblk rows found: paste the output of `lsblk` (default columns)");
  return rows;
}
export function verifyInstall(plan, lsblk, osRelease) {
  const parts = parseLsblk(lsblk).filter((r) => r.type === "part"),
    res = [];
  for (const p of plan.partitions) {
    if (!p.mount) continue;
    const hit = parts.find((r) => r.mount === p.mount);
    if (!hit) {
      res.push({ mount: p.mount, status: "FAIL", detail: "not mounted/found" });
      continue;
    }
    const dev = Math.abs(hit.sizeMb - p.sizeMiB) / p.sizeMiB;
    res.push({
      mount: p.mount,
      status: dev <= 0.06 ? "PASS" : "FAIL",
      detail: `${Math.round(hit.sizeMb)} MiB found, ${p.sizeMiB} MiB planned (${(dev * 100).toFixed(1)}% off)`,
    });
  }
  const rel = osRelease
    ? Object.fromEntries(
        osRelease
          .split(/\r?\n/)
          .map((l) => /^(\w+)="?([^"]*)"?$/.exec(l))
          .filter(Boolean)
          .map((m) => [m[1], m[2]]),
      )
    : null;
  return {
    partitions: res,
    osRelease: rel ? { name: rel.PRETTY_NAME || rel.NAME, version: rel.VERSION_ID } : null,
    allPass: res.every((r) => r.status === "PASS"),
  };
}
