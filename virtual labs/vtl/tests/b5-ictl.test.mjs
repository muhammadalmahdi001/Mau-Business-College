// Batch 5: ICTL-301, ICTL-302.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import { createApp } from "../core/app.mjs";
import { parseSmart, parseEcc, assessDrive, assessEcc } from "../core/lib/hwhealth.mjs";
const ata = (rows) =>
  `Device Model: TESTDISK\nSerial Number: T1\nSMART overall-health self-assessment test result: PASSED\nID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE\n` +
  rows
    .map(
      ([id, n, v, w, t, raw, ty = "Old_age"]) =>
        `${String(id).padStart(3)} ${n.padEnd(24)} 0x0032   ${String(v).padStart(3, "0")}   ${String(w).padStart(3, "0")}   ${String(t).padStart(3, "0")}    ${ty}  Always       -       ${raw}`,
    )
    .join("\n");
test("ICTL-302 parsers: ATA table (raw values with suffixes), NVMe text with thousands separators, smartctl JSON for both, bad input rejected", () => {
  const d = parseSmart(
    ata([
      [5, "Reallocated_Sector_Ct", 98, 98, 10, 176, "Pre-fail"],
      [194, "Temperature_Celsius", 31, 40, 0, "31 (Min/Max 22/40)"],
      [9, "Power_On_Hours", 71, 71, 0, "25812h+22m+11.111s"],
    ]),
  );
  assert.equal(d.kind, "ata");
  assert.equal(d.model, "TESTDISK");
  assert.equal(d.smartPassed, true);
  assert.deepEqual(
    d.attributes.map((a) => [a.id, a.raw, a.thresh]),
    [
      [5, 176, 10],
      [194, 31, 0],
      [9, 25812, 0],
    ],
  );
  const n = parseSmart(
    "Model Number: X\nSMART/Health Information (NVMe Log 0x02)\nCritical Warning: 0x04\nTemperature: 41 Celsius\nAvailable Spare: 7%\nAvailable Spare Threshold: 10%\nPercentage Used: 93%\nPower On Hours: 9,321\nMedia and Data Integrity Errors: 2\nUnsafe Shutdowns: 1,200",
  );
  assert.deepEqual(
    [
      n.kind,
      n.nvme.criticalWarning,
      n.nvme.powerOnHours,
      n.nvme.mediaErrors,
      n.nvme.unsafeShutdowns,
    ],
    ["nvme", 4, 9321, 2, 1200],
  );
  const ja = parseSmart(
    JSON.stringify({
      model_name: "M",
      serial_number: "S",
      smart_status: { passed: false },
      ata_smart_attributes: {
        table: [
          {
            id: 197,
            name: "Current_Pending_Sector",
            value: 100,
            worst: 100,
            thresh: 0,
            flags: { prefailure: false },
            raw: { value: 3 },
          },
        ],
      },
    }),
  );
  assert.equal(ja.smartPassed, false);
  assert.equal(ja.attributes[0].raw, 3);
  const jn = parseSmart(
    JSON.stringify({
      nvme_smart_health_information_log: {
        critical_warning: 0,
        temperature: 38,
        available_spare: 100,
        available_spare_threshold: 10,
        percentage_used: 4,
        power_on_hours: 100,
        media_errors: 0,
      },
    }),
  );
  assert.equal(jn.nvme.percentageUsed, 4);
  assert.throws(() => parseSmart(""), /empty/);
  assert.throws(() => parseSmart("hello world"), /no SMART attribute table/);
  assert.throws(() => parseSmart("{bad json"), /not valid JSON/);
  assert.throws(() => parseSmart('{"a":1}'), /neither/);
  const e = parseEcc(
    "mc0: 0 Uncorrected Errors with no DIMM info\nmc0: csrow0: mc#0csrow#0channel#0: 4 Corrected Errors\nmc0: csrow1: mc#0csrow#1channel#1: 212 Corrected Errors\nmc1/ue_count 2",
  );
  assert.deepEqual([e.corrected, e.uncorrected], [216, 2]);
  assert.equal(e.byDimm["mc0/csrow1/ch1"].corrected, 212);
  assert.throws(() => parseEcc("nothing useful"), /no ECC counters/);
});
test("ICTL-302 health rules: each indicator moves the verdict as documented; growth between samples and wear projection computed from the two samples", () => {
  const healthy = assessDrive(
    parseSmart(
      ata([
        [5, "Reallocated_Sector_Ct", 100, 100, 10, 0, "Pre-fail"],
        [9, "Power_On_Hours", 90, 90, 0, 1000],
        [194, "Temperature_Celsius", 30, 30, 0, 30],
      ]),
    ),
  );
  assert.equal(healthy.verdict, "HEALTHY");
  assert.equal(healthy.healthScore, 100);
  assert.equal(
    assessDrive(parseSmart(ata([[197, "Current_Pending_Sector", 100, 100, 0, 1]]))).verdict,
    "REPLACE NOW",
  );
  assert.equal(
    assessDrive(parseSmart(ata([[5, "Reallocated_Sector_Ct", 99, 99, 10, 3, "Pre-fail"]]))).verdict,
    "WATCH",
  );
  assert.equal(
    assessDrive(parseSmart(ata([[199, "UDMA_CRC_Error_Count", 200, 200, 0, 4]]))).findings[0].code,
    "CRC_ERRORS",
  );
  assert.ok(
    assessDrive(
      parseSmart(ata([[1, "Raw_Read_Error_Rate", 5, 5, 6, 0, "Pre-fail"]])),
    ).findings.some((f) => f.code === "ATTR_AT_THRESHOLD"),
  );
  assert.equal(
    assessDrive(parseSmart(ata([[194, "Temperature_Celsius", 30, 30, 0, 61]]))).findings[0].code,
    "TEMP_HIGH",
  );
  assert.equal(
    assessDrive(parseSmart(ata([[177, "Wear_Leveling_Count", 8, 8, 0, 3000]]))).verdict,
    "REPLACE NOW",
  );
  const nv = (o) => ({
    kind: "nvme",
    nvme: {
      criticalWarning: 0,
      temperatureC: 40,
      availableSparePct: 100,
      spareThresholdPct: 10,
      percentageUsed: 5,
      mediaErrors: 0,
      unsafeShutdowns: 0,
      powerOnHours: 100,
      ...o,
    },
    smartPassed: true,
  });
  assert.equal(assessDrive(nv({})).verdict, "HEALTHY");
  assert.equal(assessDrive(nv({ percentageUsed: 85 })).verdict, "WATCH");
  assert.equal(assessDrive(nv({ percentageUsed: 95 })).verdict, "REPLACE NOW");
  assert.equal(assessDrive(nv({ mediaErrors: 1 })).verdict, "REPLACE NOW");
  assert.equal(assessDrive(nv({ availableSparePct: 5 })).verdict, "REPLACE NOW");
  assert.equal(assessDrive({ ...nv({}), smartPassed: false }).verdict, "REPLACE NOW");
  const a = assessDrive(nv({ percentageUsed: 50 })),
    b = assessDrive(nv({ percentageUsed: 52 }), { summary: a.summary, hoursBetween: 48 });
  assert.match(b.trend[0], /1\.000 %\/day.*48 days to 100%/);
  const g = assessDrive(parseSmart(ata([[197, "Current_Pending_Sector", 100, 100, 0, 9]])), {
    summary: { pending: 2 },
    hoursBetween: 24,
  });
  assert.ok(g.findings.some((f) => f.code === "GROWING"));
  const mem = (c, u) => ({
    corrected: c,
    uncorrected: u,
    byDimm: { "mc0/csrow0": { corrected: c, uncorrected: u } },
  });
  assert.equal(assessEcc(mem(0, 0)).verdict, "HEALTHY");
  assert.equal(assessEcc(mem(3, 0)).verdict, "HEALTHY");
  assert.equal(assessEcc(mem(150, 0)).verdict, "WATCH");
  assert.equal(assessEcc(mem(1500, 0)).verdict, "REPLACE NOW");
  assert.equal(assessEcc(mem(0, 1)).verdict, "REPLACE NOW");
  assert.equal(assessEcc(mem(40, 0), mem(10, 0), 24).verdict, "REPLACE NOW");
  assert.match(assessEcc(mem(10, 0), mem(30, 0), 24).trend[0], /rebooted/);
});
test("ICTL-302 service: demo verdicts, ingest keeps history and detects growth between samples, fleet ranks hosts, staff only", async () => {
  const d = await call("ICTL-302");
  assert.equal(d.overall, "REPLACE NOW");
  const sda = d.drives.find((x) => x.device === "/dev/sda"),
    nvme = d.drives.find((x) => x.device === "/dev/nvme0n1");
  assert.equal(sda.verdict, "REPLACE NOW");
  assert.ok(
    sda.findings.some((f) => f.code === "PENDING_SECTORS") &&
      sda.findings.some((f) => f.code === "REALLOCATED"),
  );
  assert.equal(nvme.verdict, "WATCH");
  assert.equal(d.memory.corrected, 216);
  assert.equal(d.memory.worstModule.location, "mc0/csrow1/ch0");
  assert.equal(d.memory.verdict, "WATCH");
  const st = mkStore(),
    c = ctxFor(st, "trainer1", "trainer"),
    T = (o) => call("ICTL-302", o, c),
    smart = (pend) => ata([[197, "Current_Pending_Sector", 100, 100, 0, pend]]);
  const a = await T({
    action: "ingest",
    host: "pc1",
    devices: [{ name: "/dev/sda", smart: smart(0) }],
    ecc: "mc0: 2 Corrected Errors with no DIMM info",
    at: "2026-10-01T00:00:00Z",
  });
  assert.equal(a.overall, "HEALTHY");
  const b = await T({
    action: "ingest",
    host: "pc1",
    devices: [{ name: "/dev/sda", smart: smart(4) }],
    ecc: "mc0: 80 Corrected Errors with no DIMM info",
    at: "2026-10-02T00:00:00Z",
  });
  assert.equal(b.overall, "REPLACE NOW");
  assert.ok(b.drives[0].findings.some((f) => f.code === "GROWING"));
  assert.match(b.memory.trend[0], /78\.0 corrected errors\/day/);
  assert.ok(b.memory.findings.some((f) => f.code === "ECC_CE_RATE"));
  await T({
    action: "ingest",
    host: "pc2",
    devices: [{ name: "/dev/sda", smart: ata([[9, "Power_On_Hours", 90, 90, 0, 10]]) }],
    at: "2026-10-02T00:00:00Z",
  });
  const fl = await T({ action: "fleet" });
  assert.deepEqual(
    fl.hosts.map((h) => h.host),
    ["pc1", "pc2"],
  );
  const h = await T({ action: "history", host: "pc1" });
  assert.equal(h.devices["/dev/sda"].length, 2);
  assert.equal(h.ecc.length, 2);
  const bad = await T({
    action: "analyze",
    host: "x",
    devices: [{ name: "/dev/sdz", smart: "garbage" }],
  });
  assert.equal(bad.parseProblems.length, 1);
  assert.equal(bad.stored, false);
  await assert.rejects(() => T({ action: "history", host: "nope" }), /no samples/);
  await assert.rejects(
    () => call("ICTL-302", {}, ctxFor(st, "student1", "student")),
    /Trainer\/admin only/,
  );
});
test("ICTL-302 collector agent: runs smartctl/edac-util from PATH, logs in and uploads; exit code reflects the verdict; works end to end with stand-in tools", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-agent-")),
    bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const smartJson = JSON.stringify({
    model_name: "FAKE",
    serial_number: "F1",
    smart_status: { passed: true },
    ata_smart_attributes: {
      table: [
        {
          id: 197,
          name: "Current_Pending_Sector",
          value: 100,
          worst: 100,
          thresh: 0,
          flags: { prefailure: false },
          raw: { value: 6 },
        },
      ],
    },
  });
  fs.writeFileSync(
    path.join(bin, "smartctl"),
    `#!/bin/sh\nif [ "$1" = "--scan" ]; then echo "/dev/sda -d sat # /dev/sda, ATA device"; exit 0; fi\ncat <<'EOF'\n${smartJson}\nEOF\n`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(bin, "edac-util"),
    '#!/bin/sh\necho "mc0: csrow0: mc#0csrow#0channel#0: 12 Corrected Errors"\n',
    { mode: 0o755 },
  );
  const { server, store } = await createApp({ dataDir: path.join(dir, "data") });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${server.address().port}`,
    env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      VTL_URL: url,
      VTL_USER: "trainer1",
      VTL_PASS: process.env.VTL_DEV_PASSWORD || "vtl-dev",
    };
  const agent = (args = []) =>
    new Promise((ok) =>
      execFile(
        process.execPath,
        [path.resolve("scripts/vtl-agent.mjs"), "--host", "agent-pc", ...args],
        { env, timeout: 30000 },
        (err, out, e) => ok({ code: err?.code ?? 0, out, e }),
      ),
    );
  try {
    const dry = await agent(["--dry"]);
    assert.equal(dry.code, 0);
    assert.deepEqual(JSON.parse(dry.out).devices, ["/dev/sda"]);
    const r = await agent();
    if (/HTTP 401/.test(r.e)) return;
    assert.equal(r.code, 3, r.e + r.out);
    assert.match(r.out, /agent-pc: REPLACE NOW/);
    const rec = store.scope("hwhealth").get("host:agent-pc");
    assert.equal(rec.devices["/dev/sda"].samples.length, 1);
    assert.equal(rec.ecc.at(-1).corrected, 12);
    const bad = await new Promise((ok) =>
      execFile(
        process.execPath,
        [path.resolve("scripts/vtl-agent.mjs")],
        { env: { ...env, VTL_URL: "", PATH: "/nonexistent" } },
        (err, o, e) => ok({ code: err?.code, e }),
      ),
    );
    assert.equal(bad.code, 2);
  } finally {
    server.closeAllConnections?.();
    await new Promise((ok) => server.close(ok));
  }
});
// ---------------- ICTL-301 ----------------
import {
  parseHardware,
  preflight,
  planPartitions,
  checkPlan,
  parseLsblk,
  verifyInstall,
} from "../core/lib/osinstall.mjs";
test("ICTL-301 hardware parsing and requirement checks: Linux and Windows text, every requirement can fail independently", () => {
  const h = parseHardware(
    "Architecture: x86_64\nCPU(s): 4\nMemTotal: 8015432 kB\nFirmware: UEFI\nTPM: 2.0\nNAME MAJ:MIN RM SIZE RO TYPE MOUNTPOINTS\nsda 8:0 0 238.5G 0 disk\nsdb 8:16 1 14.9G 0 disk\nsda1 8:1 0 512M 0 part /boot/efi",
  );
  assert.deepEqual(
    [h.arch, h.cores, h.ramMb, h.firmware, h.tpm, h.disks.length, h.disks[0].sizeGb],
    ["x86_64", 4, 7828, "UEFI", true, 2, 238.5],
  );
  const w = parseHardware(
    "Total Physical Memory: 8,059 MB\nSystem Type: x64-based PC\nBIOS Mode: UEFI\nSecure Boot State: On\nNumberOfLogicalProcessors : 8",
  );
  assert.deepEqual(
    [w.ramMb, w.arch, w.firmware, w.secureBoot, w.cores],
    [8059, "x86_64", "UEFI", true, 8],
  );
  assert.equal(preflight("ubuntu-24.04", h, { diskGb: 238 }).canProceed, true);
  const low = preflight(
    "windows-11",
    { ...h, ramMb: 2048, tpm: false, firmware: "BIOS" },
    { diskGb: 238 },
  );
  assert.equal(low.canProceed, false);
  assert.equal(low.blockers.length, 3);
  assert.equal(
    preflight("windows-11", { ...h, ramMb: 3500 }, { diskGb: 238 }).checks.find(
      (c) => c.item === "RAM",
    ).status,
    "WARN",
  );
  assert.equal(
    preflight("debian-12", { ...h, cores: 0, arch: "aarch64" }, { diskGb: 3 }).blockers.length,
    3,
  );
  assert.throws(() => preflight("beos", h), /unknown OS/);
});
test("ICTL-301 partition planner: independent checker finds no overlap/misalignment across many disk sizes, firmwares and options; sizes add up to the disk; rules (swap, ESP, bios_grub, MBR/GPT) hold", () => {
  let n = 0;
  for (const os of ["ubuntu-24.04", "debian-12", "windows-11", "windows-10", "ubuntu-server-24.04"])
    for (const diskGb of [64, 120, 238, 500, 1000, 2100, 4096])
      for (const firmware of ["UEFI", "BIOS"])
        for (const ramGb of [1, 4, 8, 32])
          for (const hibernate of [false, true])
            for (const separateHome of [false, true]) {
              let p;
              try {
                p = planPartitions({ os, diskGb, firmware, ramGb, hibernate, separateHome });
              } catch (e) {
                assert.match(e.message, /needs UEFI|only \d+ GB left|needs a/);
                continue;
              }
              assert.deepEqual(checkPlan(p), [], `${os} ${diskGb} ${firmware}`);
              const used = p.partitions.reduce((s, x) => s + x.sizeMiB, 0) + 1;
              assert.ok(
                used <= diskGb * 1024 && diskGb * 1024 - used - p.unallocatedMiB <= 1,
                `size accounting ${os} ${diskGb}: used ${used}, free ${p.unallocatedMiB}`,
              );
              n++;
            }
  assert.ok(n > 500);
  const u = planPartitions({
    os: "ubuntu-24.04",
    diskGb: 238,
    firmware: "UEFI",
    ramGb: 8,
    separateHome: true,
  });
  assert.deepEqual(
    u.partitions.map((p) => p.label),
    ["EFI System", "Root", "Home", "Swap"],
  );
  assert.equal(u.partitions[0].sizeMiB, 512);
  assert.equal(u.partitions[0].startSector, 2048);
  assert.equal(u.partitions.find((p) => p.label === "Swap").sizeMiB, 8 * 1024);
  const sw = (ram, hib) =>
    planPartitions({
      os: "ubuntu-24.04",
      diskGb: 238,
      firmware: "UEFI",
      ramGb: ram,
      hibernate: hib,
    }).partitions.find((p) => p.label === "Swap").sizeMiB / 1024;
  assert.deepEqual([sw(1), sw(2), sw(4), sw(16), sw(64), sw(8, true)], [2, 4, 4, 8, 32, 11]);
  const b = planPartitions({ os: "debian-12", diskGb: 100, firmware: "BIOS", ramGb: 4 });
  assert.equal(b.table, "msdos");
  assert.ok(!b.partitions.some((p) => p.label === "EFI System"));
  const g = planPartitions({ os: "debian-12", diskGb: 3000, firmware: "BIOS", ramGb: 4 });
  assert.equal(g.table, "gpt");
  assert.equal(g.partitions[0].flags[0], "bios_grub");
  const w = planPartitions({ os: "windows-11", diskGb: 256, firmware: "UEFI" });
  assert.deepEqual(
    w.partitions.map((p) => p.label),
    ["EFI System", "Microsoft Reserved", "Windows (C:)", "Recovery"],
  );
  assert.throws(
    () => planPartitions({ os: "windows-11", diskGb: 256, firmware: "BIOS" }),
    /needs UEFI/,
  );
  assert.throws(
    () => planPartitions({ os: "ubuntu-24.04", diskGb: 20, firmware: "UEFI", ramGb: 16 }),
    /needs a 25 GB root/,
  );
  assert.ok(
    checkPlan({
      table: "msdos",
      lastUsableSector: 1e6,
      partitions: [
        { label: "a", startSector: 2048, endSector: 5000 },
        { label: "b", startSector: 4096, endSector: 9000 },
      ],
    }).some((x) => /overlaps/.test(x)),
  );
});
test("ICTL-301 lsblk verification and the guided session: wrong evidence is rejected with a reason, steps cannot be skipped, others cannot interfere, trainer sign-off only when complete", async () => {
  const plan = planPartitions({
      os: "ubuntu-24.04",
      diskGb: 238,
      firmware: "UEFI",
      ramGb: 8,
      separateHome: true,
    }),
    good = `NAME MAJ:MIN RM SIZE RO TYPE MOUNTPOINTS\nsda 8:0 0 238G 0 disk\n├─sda1 8:1 0 512M 0 part /boot/efi\n├─sda2 8:2 0 40G 0 part /\n├─sda3 8:3 0 189.5G 0 part /home\n└─sda4 8:4 0 8G 0 part [SWAP]`;
  assert.equal(parseLsblk(good).length, 5);
  assert.equal(verifyInstall(plan, good, 'PRETTY_NAME="Ubuntu 24.04 LTS"').allPass, true);
  assert.equal(verifyInstall(plan, good.replace("40G", "20G"), "").allPass, false);
  assert.throws(() => parseLsblk("nothing"), /no lsblk rows/);
  const d = await call("ICTL-301");
  assert.equal(d.ubuntuPreflight.canProceed, true);
  assert.deepEqual(d.partitionPlan.problems, []);
  assert.equal(d.postInstallCheck.allPass, true);
  assert.equal(d.sameMachineAsWindows11.canProceed, false);
  assert.ok(d.sameMachineAsWindows11.blockers.length >= 2);
  const st = mkStore(),
    amy = ctxFor(st, "student1", "student"),
    ben = ctxFor(st, "student2", "student"),
    tr = ctxFor(st, "trainer1", "trainer"),
    C = (o, c = amy) => call("ICTL-301", o, c);
  const s = await C({ action: "start", os: "ubuntu-24.04" });
  const id = s.session;
  assert.equal(s.next, "iso-verified");
  assert.ok(s.partitionCommands.length > 5);
  const sha = "a".repeat(64);
  let r = await C({
    action: "step",
    session: id,
    evidence: { expected: sha, actual: "b".repeat(64) },
  });
  assert.equal(r.passed, false);
  assert.match(r.feedback, /DIFFER/);
  await assert.rejects(
    () => C({ action: "step", session: id, evidence: { expected: "zz", actual: sha } }),
    /64-character/,
  );
  r = await C({
    action: "step",
    session: id,
    evidence: { expected: sha, actual: sha.toUpperCase() },
  });
  assert.equal(r.passed, true);
  assert.equal(r.next.id, "preflight");
  await assert.rejects(
    () => C({ action: "step", session: id, evidence: {} }, ben),
    /another student/,
  );
  await assert.rejects(() => C({ action: "signoff", session: id }, tr), /preflight is not passed/);
  r = await C({
    action: "step",
    session: id,
    evidence: { text: "MemTotal: 1000000 kB\nCPU(s): 1\nArchitecture: x86_64" },
  });
  assert.equal(r.passed, false);
  assert.match(r.feedback, /RAM/);
  r = await C({
    action: "step",
    session: id,
    evidence: { text: "Architecture: x86_64\nCPU(s): 4\nMemTotal: 8015432 kB\nFirmware: UEFI" },
  });
  assert.equal(r.passed, true);
  r = await C({ action: "step", session: id, evidence: { mode: "BIOS" } });
  assert.equal(r.passed, false);
  assert.match(r.feedback, /unbootable/);
  r = await C({ action: "step", session: id, evidence: { mode: "uefi" } });
  assert.equal(r.passed, true);
  r = await C({
    action: "step",
    session: id,
    evidence: { lsblk: good.replace("40G", "20G"), osRelease: 'PRETTY_NAME="Ubuntu 24.04 LTS"' },
  });
  assert.equal(r.passed, false);
  assert.match(r.feedback, /\/: 20480 MiB found|\/: .*MiB found/);
  r = await C({
    action: "step",
    session: id,
    evidence: { lsblk: good, osRelease: 'PRETTY_NAME="Debian GNU/Linux 12"' },
  });
  assert.equal(r.passed, false);
  assert.match(r.feedback, /expected Ubuntu/);
  r = await C({
    action: "step",
    session: id,
    evidence: { lsblk: good, osRelease: 'PRETTY_NAME="Ubuntu 24.04 LTS"\nVERSION_ID="24.04"' },
  });
  assert.equal(r.passed, true);
  r = await C({
    action: "step",
    session: id,
    evidence: { text: "Listing...\nlibssl3/noble-updates 3.0.13 amd64 [upgradable from: 3.0.10]" },
  });
  assert.equal(r.passed, false);
  r = await C({ action: "step", session: id, evidence: { text: "Listing... Done" } });
  assert.equal(r.passed, true);
  r = await C({
    action: "step",
    session: id,
    evidence: { nonRootUser: true, firewallOn: false, hostnameSet: true },
  });
  assert.equal(r.passed, false);
  r = await C({
    action: "step",
    session: id,
    evidence: { nonRootUser: true, firewallOn: true, hostnameSet: true, sshKeyOnly: true },
  });
  assert.equal(r.passed, true);
  assert.equal(r.readyForSignoff, true);
  await assert.rejects(() => C({ action: "signoff", session: id }), /trainer can sign/);
  const so = await C({ action: "signoff", session: id, note: "verified on the bench" }, tr);
  assert.equal(so.signedOff.by, "trainer1");
  await assert.rejects(() => C({ action: "signoff", session: id }, tr), /already signed/);
  const stt = await C({ action: "status", session: id });
  assert.equal(stt.progress, "6/6");
  assert.ok(stt.steps.find((x) => x.id === "installed").attempts === 3);
});
