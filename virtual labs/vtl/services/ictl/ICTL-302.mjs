import { svc, f } from "../../core/define.mjs";
import { need, forbid } from "../../core/util.mjs";
import { parseSmart, parseEcc, assessDrive, assessEcc } from "../../core/lib/hwhealth.mjs";
const SDA = `smartctl 7.4 2023-08-01 r5530 [x86_64-linux-6.8.0] (local build)
=== START OF INFORMATION SECTION ===
Device Model:     ST1000DM010-2EP102
Serial Number:    Z9A1B2C3
=== START OF READ SMART DATA SECTION ===
SMART overall-health self-assessment test result: PASSED
SMART Attributes Data Structure revision number: 10
Vendor Specific SMART Attributes with Thresholds:
ID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE
  1 Raw_Read_Error_Rate     0x000f   100   064   006    Pre-fail  Always       -       78915632
  5 Reallocated_Sector_Ct   0x0033   098   098   010    Pre-fail  Always       -       176
  9 Power_On_Hours          0x0032   071   071   000    Old_age   Always       -       25812
187 Reported_Uncorrect      0x0032   100   100   000    Old_age   Always       -       0
188 Command_Timeout         0x0032   100   100   000    Old_age   Always       -       0
194 Temperature_Celsius     0x0022   031   040   000    Old_age   Always       -       31 (Min/Max 22/40)
197 Current_Pending_Sector  0x0012   100   100   000    Old_age   Always       -       8
198 Offline_Uncorrectable   0x0010   100   100   000    Old_age   Offline      -       0
199 UDMA_CRC_Error_Count    0x003e   200   200   000    Old_age   Always       -       0`;
const NVME = `smartctl 7.4 2023-08-01 r5530 [x86_64-linux-6.8.0] (local build)
Model Number:                       Samsung SSD 970 EVO Plus 500GB
Serial Number:                      S4EVNX0R123456
SMART/Health Information (NVMe Log 0x02)
Critical Warning:                   0x00
Temperature:                        41 Celsius
Available Spare:                    100%
Available Spare Threshold:          10%
Percentage Used:                    86%
Data Units Read:                    12,345,678 [6.32 TB]
Power On Hours:                     9,321
Unsafe Shutdowns:                   31
Media and Data Integrity Errors:    0
Error Information Log Entries:      0`;
const EDAC = `mc0: 0 Uncorrected Errors with no DIMM info
mc0: 0 Corrected Errors with no DIMM info
mc0: csrow0: mc#0csrow#0channel#0: 4 Corrected Errors
mc0: csrow1: mc#0csrow#1channel#0: 212 Corrected Errors`;
const S = (ctx) => ctx.store.scope("hwhealth");
export default svc({
  id: "ICTL-302",
  lab: "ICTL",
  title: "Hardware health: SMART and ECC memory monitoring with trends and a collector agent",
  summary:
    "Reads the output real tools already produce (smartctl ATA text, NVMe text and -j JSON; edac-util / sysfs ECC counters) and turns it into a health verdict: failing-drive indicators (reallocated, pending and offline-uncorrectable sectors, reported uncorrectable errors, CRC errors, temperature, SSD wear, NVMe spare, endurance and media errors), uncorrectable and corrected memory errors per DIMM channel, a 0-100 score and REPLACE NOW / WATCH / HEALTHY verdicts. Each ingested sample is stored per host so growth between samples and days-to-wear-out are reported. scripts/vtl-agent.mjs runs smartctl/edac-util on a machine and posts the readings.",
  actor: "trainer",
  stateful: true,
  untested:
    "no physical machine with disks and ECC memory was available: parsers and rules are verified on sample smartctl/edac-util output written to the tools' documented formats and on a collector agent run against stand-in smartctl/edac-util scripts, not on output from real failing hardware or other smartctl versions.",
  fields: [
    f("action", "text", "demo", "demo | analyze | ingest | history | fleet", [
      "demo",
      "analyze",
      "ingest",
      "history",
      "fleet",
    ]),
    f("host", "text", "lab-pc-07"),
    f("devices", "json", [], '[{name:"/dev/sda", smart:"<smartctl output or JSON>"}]'),
    f("ecc", "area", "", "edac-util -v output or sysfs counters"),
    f("at", "text", "", "ISO sample time (default now)"),
  ],
  run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    const demo = i.action === "demo",
      devices = demo
        ? [
            { name: "/dev/sda", smart: SDA },
            { name: "/dev/nvme0n1", smart: NVME },
          ]
        : i.devices,
      ecc = demo ? EDAC : i.ecc,
      at = i.at ? new Date(i.at) : ctx.now();
    need(!Number.isNaN(+at), "at is not a valid time");
    need(/^[\w.-]{1,60}$/.test(i.host), "host: 1-60 letters, digits, . _ -");
    if (i.action === "fleet") {
      const hosts = S(ctx)
        .keys("host:")
        .map((k) => S(ctx).get(k));
      return {
        hosts: hosts
          .map((h) => ({
            host: h.host,
            lastSample: h.last?.at,
            worst: h.last?.verdict,
            lowestScore: h.last?.score,
            drives: Object.keys(h.devices).length,
          }))
          .sort((a, b) => a.lowestScore - b.lowestScore),
      };
    }
    if (i.action === "history") {
      const h = S(ctx).get(`host:${i.host}`);
      need(h, `no samples stored for ${i.host}`, undefined);
      return {
        host: h.host,
        devices: Object.fromEntries(
          Object.entries(h.devices).map(([k, v]) => [
            k,
            v.samples.map((s) => ({ at: s.at, score: s.score, verdict: s.verdict })),
          ]),
        ),
        ecc: h.ecc.map((e) => ({ at: e.at, corrected: e.corrected, uncorrected: e.uncorrected })),
      };
    }
    need(Array.isArray(devices) && devices.length <= 24, "devices: up to 24");
    need(devices.length || ecc, "give at least one device or ECC text");
    const rec =
        i.action === "ingest"
          ? S(ctx).get(`host:${i.host}`) || { host: i.host, devices: {}, ecc: [] }
          : null,
      drives = [],
      notes = [];
    for (const dv of devices) {
      try {
        const d = parseSmart(dv.smart),
          prevS = rec?.devices[dv.name]?.samples.at(-1),
          prev = prevS
            ? { summary: prevS.summary, hoursBetween: (+at - +new Date(prevS.at)) / 3600000 }
            : null,
          a = assessDrive(d, prev);
        drives.push({ device: dv.name, ...a });
        if (rec) {
          const slot = (rec.devices[dv.name] ||= { samples: [] });
          slot.samples.push({
            at: at.toISOString(),
            score: a.healthScore,
            verdict: a.verdict,
            summary: a.summary,
          });
          if (slot.samples.length > 500) slot.samples.shift();
        }
      } catch (e) {
        notes.push(`${dv.name}: ${e.message}`);
      }
    }
    let memory = null;
    if (ecc) {
      try {
        const e = parseEcc(ecc),
          pe = rec?.ecc.at(-1);
        memory = assessEcc(e, pe, pe ? (+at - +new Date(pe.at)) / 3600000 : 0);
        if (rec) {
          rec.ecc.push({
            at: at.toISOString(),
            corrected: e.corrected,
            uncorrected: e.uncorrected,
          });
          if (rec.ecc.length > 500) rec.ecc.shift();
        }
      } catch (e) {
        notes.push(`ecc: ${e.message}`);
      }
    }
    const verdicts = [...drives.map((d) => d.verdict), memory?.verdict].filter(Boolean),
      overall = verdicts.includes("REPLACE NOW")
        ? "REPLACE NOW"
        : verdicts.includes("WATCH")
          ? "WATCH"
          : "HEALTHY",
      low = Math.min(100, ...drives.map((d) => d.healthScore), memory ? memory.healthScore : 100);
    if (rec) {
      rec.last = { at: at.toISOString(), verdict: overall, score: low };
      S(ctx).put(`host:${i.host}`, rec);
      if (overall !== "HEALTHY") ctx.audit("hw.alert", i.host, { overall, score: low });
    }
    return {
      host: i.host,
      sampleAt: at.toISOString(),
      overall,
      lowestScore: low,
      drives,
      memory,
      parseProblems: notes,
      stored: !!rec,
      note: "SMART and ECC are predictors, not guarantees: a drive can fail with a clean report and run for years with warnings. Back up first, then replace anything marked REPLACE NOW.",
    };
  },
});
