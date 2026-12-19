// Parsers for smartctl (ATA text, NVMe text, JSON -j) and edac-util / sysfs ECC counters, plus health rules modelled on commonly used drive-failure indicators.
import { VErr } from "../util.mjs";
const num = (s) => {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(String(s));
  return m ? Number(m[0].replace(/,/g, "")) : null;
};
export function parseSmart(input) {
  const t = String(input).trim();
  if (!t) throw new VErr("empty smartctl output");
  if (t.startsWith("{")) {
    let j;
    try {
      j = JSON.parse(t);
    } catch {
      throw new VErr("smartctl JSON is not valid JSON");
    }
    return fromJson(j);
  }
  const d = {
    kind: /NVMe Log|NVMe Version|SMART\/Health Information \(NVMe/i.test(t) ? "nvme" : "ata",
    model: /(?:Device Model|Model Number|Model Family):\s*(.+)/i.exec(t)?.[1]?.trim() ?? null,
    serial: /Serial Number:\s*(\S+)/i.exec(t)?.[1] ?? null,
    smartPassed: /result:\s*PASSED/i.test(t) ? true : /result:\s*FAILED/i.test(t) ? false : null,
    attributes: [],
    nvme: null,
  };
  if (d.kind === "ata") {
    for (const line of t.split(/\r?\n/)) {
      const m =
        /^\s*(\d+)\s+(\S+)\s+(0x[0-9a-fA-F]+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/.exec(
          line,
        );
      if (m)
        d.attributes.push({
          id: +m[1],
          name: m[2],
          value: +m[4],
          worst: +m[5],
          thresh: +m[6],
          type: m[7],
          whenFailed: m[9] === "-" ? null : m[9],
          raw: num(m[10]),
        });
    }
    if (!d.attributes.length)
      throw new VErr("no SMART attribute table found: run `smartctl -A /dev/sdX` (or -a / -j -a)");
  } else {
    const g = (re) => {
      const m = re.exec(t);
      return m ? num(m[1]) : null;
    };
    d.nvme = {
      criticalWarning: (() => {
        const m = /Critical Warning:\s*(0x[0-9a-f]+)/i.exec(t);
        return m ? parseInt(m[1], 16) : null;
      })(),
      temperatureC: g(/Temperature:\s*([\d,]+)/i),
      availableSparePct: g(/Available Spare:\s*([\d,]+)/i),
      spareThresholdPct: g(/Available Spare Threshold:\s*([\d,]+)/i),
      percentageUsed: g(/Percentage Used:\s*([\d,]+)/i),
      powerOnHours: g(/Power On Hours:\s*([\d,]+)/i),
      unsafeShutdowns: g(/Unsafe Shutdowns:\s*([\d,]+)/i),
      mediaErrors: g(/Media and Data Integrity Errors:\s*([\d,]+)/i),
      errorLogEntries: g(/Error Information Log Entries:\s*([\d,]+)/i),
    };
    if (d.nvme.percentageUsed === null && d.nvme.criticalWarning === null)
      throw new VErr("no NVMe health log found: run `smartctl -A /dev/nvme0`");
  }
  return d;
}
function fromJson(j) {
  const d = {
    kind: j.nvme_smart_health_information_log ? "nvme" : "ata",
    model: j.model_name ?? null,
    serial: j.serial_number ?? null,
    smartPassed: j.smart_status?.passed ?? null,
    attributes: [],
    nvme: null,
  };
  if (d.kind === "ata") {
    const tb = j.ata_smart_attributes?.table;
    if (!Array.isArray(tb))
      throw new VErr("JSON has neither ata_smart_attributes nor nvme_smart_health_information_log");
    d.attributes = tb.map((a) => ({
      id: a.id,
      name: a.name,
      value: a.value,
      worst: a.worst,
      thresh: a.thresh,
      type: a.flags?.prefailure ? "Pre-fail" : "Old_age",
      whenFailed: a.when_failed || null,
      raw: a.raw?.value ?? null,
    }));
  } else {
    const n = j.nvme_smart_health_information_log;
    d.nvme = {
      criticalWarning: n.critical_warning ?? null,
      temperatureC: n.temperature ?? j.temperature?.current ?? null,
      availableSparePct: n.available_spare ?? null,
      spareThresholdPct: n.available_spare_threshold ?? null,
      percentageUsed: n.percentage_used ?? null,
      powerOnHours: n.power_on_hours ?? j.power_on_time?.hours ?? null,
      unsafeShutdowns: n.unsafe_shutdowns ?? null,
      mediaErrors: n.media_errors ?? null,
      errorLogEntries: n.num_err_log_entries ?? null,
    };
  }
  return d;
}
export function parseEcc(text) {
  const out = { corrected: 0, uncorrected: 0, byDimm: {} };
  const add = (k, ce, ue) => {
    const o = (out.byDimm[k] ||= { corrected: 0, uncorrected: 0 });
    o.corrected += ce;
    o.uncorrected += ue;
    out.corrected += ce;
    out.uncorrected += ue;
  };
  let any = false;
  for (const line of String(text).split(/\r?\n/)) {
    let m;
    if (
      (m =
        /^(mc\d+):\s*(csrow\d+):\s*\S*?(?:channel#(\d+))?:\s*(\d+)\s+(Corrected|Uncorrected) Errors?/i.exec(
          line,
        ))
    ) {
      any = true;
      const k = `${m[1]}/${m[2]}${m[3] !== undefined ? "/ch" + m[3] : ""}`;
      /^C/i.test(m[5]) ? add(k, +m[4], 0) : add(k, 0, +m[4]);
    } else if ((m = /^(mc\d+):\s*(\d+)\s+(Corrected|Uncorrected) Errors?/i.exec(line))) {
      any = true;
      /^C/i.test(m[3]) ? add(m[1], +m[2], 0) : add(m[1], 0, +m[2]);
    } else if ((m = /^(mc\d+)(?:\/(\w+))?[/ ](ce|ue)_count[:=\s]+(\d+)/i.exec(line))) {
      any = true;
      const k = m[2] ? `${m[1]}/${m[2]}` : m[1];
      m[3].toLowerCase() === "ce" ? add(k, +m[4], 0) : add(k, 0, +m[4]);
    }
  }
  if (!any)
    throw new VErr(
      'no ECC counters recognised: use `edac-util -v` output or lines like "mc0/csrow0/ce_count 12"',
    );
  return out;
}
const sev = { ok: 0, info: 0, warn: 1, critical: 2 };
export function assessDrive(d, prev) {
  const f = [],
    add = (level, code, msg) => f.push({ level, code, message: msg });
  let score = 100;
  if (d.smartPassed === false) {
    add(
      "critical",
      "SMART_FAILED",
      "The drive's own overall SMART self-assessment says FAILED: back up now and replace it",
    );
    score -= 60;
  }
  if (d.kind === "ata") {
    const A = Object.fromEntries(d.attributes.map((a) => [a.id, a])),
      raw = (id) => A[id]?.raw ?? 0;
    for (const a of d.attributes) {
      if (a.thresh > 0 && a.value <= a.thresh && a.type === "Pre-fail") {
        add(
          "critical",
          "ATTR_AT_THRESHOLD",
          `${a.name} normalised value ${a.value} is at or below its threshold ${a.thresh} (failing now)`,
        );
        score -= 40;
      } else if (a.whenFailed && a.whenFailed !== "-") {
        add("warn", "ATTR_FAILED_PAST", `${a.name} failed in the past (${a.whenFailed})`);
        score -= 10;
      }
    }
    if (raw(5) > 0) {
      add(
        raw(5) >= 100 ? "critical" : "warn",
        "REALLOCATED",
        `${raw(5)} reallocated sectors: the drive is remapping bad areas`,
      );
      score -= raw(5) >= 100 ? 30 : 12;
    }
    if (raw(197) > 0) {
      add(
        "critical",
        "PENDING_SECTORS",
        `${raw(197)} sectors waiting to be reallocated (unreadable): high failure predictor`,
      );
      score -= 30;
    }
    if (raw(198) > 0) {
      add(
        "critical",
        "OFFLINE_UNCORRECTABLE",
        `${raw(198)} uncorrectable sectors found by offline scan`,
      );
      score -= 30;
    }
    if (raw(187) > 0) {
      add("critical", "UNCORRECTABLE_ERRORS", `${raw(187)} reported uncorrectable read errors`);
      score -= 25;
    }
    if (raw(188) > 0) {
      add("warn", "COMMAND_TIMEOUT", `${raw(188)} command timeouts: check power and cabling`);
      score -= 8;
    }
    if (raw(199) > 0) {
      add(
        "warn",
        "CRC_ERRORS",
        `${raw(199)} interface CRC errors: usually a bad SATA cable or connector, not the drive`,
      );
      score -= 5;
    }
    const temp = A[194]?.raw ?? A[190]?.raw ?? null;
    if (temp !== null) {
      if (temp >= 60) {
        add("critical", "TEMP_HIGH", `${temp} °C is dangerously hot`);
        score -= 15;
      } else if (temp >= 50) {
        add("warn", "TEMP_WARM", `${temp} °C is warm: improve airflow`);
        score -= 5;
      }
    }
    const wear = A[177] ?? A[233] ?? A[231];
    if (wear && wear.value <= 10) {
      add("critical", "SSD_WEAR", `SSD wear indicator at ${wear.value}% remaining`);
      score -= 25;
    } else if (wear && wear.value <= 25) {
      add("warn", "SSD_WEAR", `SSD wear indicator at ${wear.value}% remaining`);
      score -= 8;
    }
    const poh = raw(9);
    if (poh >= 43800) {
      add(
        "info",
        "AGE",
        `${poh} power-on hours (~${Math.round((poh / 8760) * 10) / 10} years): beyond typical warranty, plan replacement`,
      );
      score -= 3;
    }
    d.summary = {
      reallocated: raw(5),
      pending: raw(197),
      offlineUncorrectable: raw(198),
      reportedUncorrect: raw(187),
      crcErrors: raw(199),
      temperatureC: temp,
      powerOnHours: poh,
    };
  } else {
    const n = d.nvme;
    if (n.criticalWarning) {
      add(
        "critical",
        "NVME_CRITICAL_WARNING",
        `critical warning flags 0x${n.criticalWarning.toString(16)} set (spare low, temperature, reliability degraded, read-only or volatile backup failed)`,
      );
      score -= 50;
    }
    if (
      n.availableSparePct != null &&
      n.spareThresholdPct != null &&
      n.availableSparePct < n.spareThresholdPct
    ) {
      add(
        "critical",
        "SPARE_BELOW_THRESHOLD",
        `available spare ${n.availableSparePct}% is below its ${n.spareThresholdPct}% threshold`,
      );
      score -= 40;
    }
    if (n.percentageUsed >= 100) {
      add("critical", "LIFE_USED", `rated endurance fully used (${n.percentageUsed}%)`);
      score -= 35;
    } else if (n.percentageUsed >= 90) {
      add("critical", "LIFE_USED", `${n.percentageUsed}% of rated endurance used`);
      score -= 25;
    } else if (n.percentageUsed >= 80) {
      add("warn", "LIFE_USED", `${n.percentageUsed}% of rated endurance used`);
      score -= 10;
    }
    if (n.mediaErrors > 0) {
      add("critical", "MEDIA_ERRORS", `${n.mediaErrors} media and data integrity errors`);
      score -= 30;
    }
    if (n.temperatureC >= 70) {
      add("critical", "TEMP_HIGH", `${n.temperatureC} °C is over the throttling range`);
      score -= 15;
    } else if (n.temperatureC >= 60) {
      add("warn", "TEMP_WARM", `${n.temperatureC} °C is warm`);
      score -= 5;
    }
    if (n.unsafeShutdowns > 100) {
      add(
        "info",
        "UNSAFE_SHUTDOWNS",
        `${n.unsafeShutdowns} unsafe shutdowns: check power protection`,
      );
    }
    d.summary = {
      percentageUsed: n.percentageUsed,
      availableSparePct: n.availableSparePct,
      mediaErrors: n.mediaErrors,
      temperatureC: n.temperatureC,
      powerOnHours: n.powerOnHours,
    };
  }
  const trend = [];
  if (prev?.summary) {
    const dh = prev.hoursBetween || null;
    for (const [k, v] of Object.entries(d.summary))
      if (
        [
          "reallocated",
          "pending",
          "offlineUncorrectable",
          "reportedUncorrect",
          "mediaErrors",
          "crcErrors",
        ].includes(k) &&
        v > (prev.summary[k] ?? 0)
      ) {
        trend.push(`${k} rose from ${prev.summary[k] ?? 0} to ${v}`);
        score -= 10;
        add(
          "critical",
          "GROWING",
          `${k} is increasing (${prev.summary[k] ?? 0} → ${v}) — degradation in progress`,
        );
      }
    if (
      prev.summary.percentageUsed != null &&
      d.summary.percentageUsed > prev.summary.percentageUsed &&
      dh
    ) {
      const perDay = ((d.summary.percentageUsed - prev.summary.percentageUsed) / dh) * 24;
      if (perDay > 0)
        trend.push(
          `wear ${perDay.toFixed(3)} %/day → about ${Math.round((100 - d.summary.percentageUsed) / perDay)} days to 100%`,
        );
    }
  }
  score = Math.max(0, Math.min(100, score));
  const worst = Math.max(0, ...f.map((x) => sev[x.level]));
  return {
    model: d.model,
    serial: d.serial,
    kind: d.kind === "nvme" ? "NVMe SSD" : "ATA (SATA)",
    healthScore: score,
    verdict:
      worst === 2 || score < 50 ? "REPLACE NOW" : worst === 1 || score < 85 ? "WATCH" : "HEALTHY",
    findings: f,
    summary: d.summary,
    trend,
  };
}
export function assessEcc(e, prev, hours) {
  const f = [];
  let score = 100;
  if (e.uncorrected > 0) {
    f.push({
      level: "critical",
      code: "ECC_UE",
      message: `${e.uncorrected} uncorrectable memory errors: data may be corrupt; replace the DIMM(s) listed`,
    });
    score -= 70;
  }
  if (e.corrected >= 1000) {
    f.push({
      level: "critical",
      code: "ECC_CE_HIGH",
      message: `${e.corrected} corrected errors: a DIMM is failing even though ECC hides it`,
    });
    score -= 40;
  } else if (e.corrected >= 100) {
    f.push({
      level: "warn",
      code: "ECC_CE",
      message: `${e.corrected} corrected errors: monitor closely`,
    });
    score -= 15;
  } else if (e.corrected > 0)
    f.push({
      level: "info",
      code: "ECC_CE_FEW",
      message: `${e.corrected} corrected error(s): occasional single-bit flips are normal`,
    });
  const trend = [];
  if (prev && hours > 0) {
    const rate = ((e.corrected - prev.corrected) / hours) * 24;
    if (e.corrected < prev.corrected)
      trend.push("counter went down: the machine rebooted since the last sample");
    else if (rate > 10) {
      f.push({
        level: "critical",
        code: "ECC_CE_RATE",
        message: `corrected errors are rising at ${rate.toFixed(1)}/day (more than 10/day is a failing-DIMM pattern)`,
      });
      score -= 25;
      trend.push(`${rate.toFixed(1)} corrected errors/day`);
    } else trend.push(`${rate.toFixed(1)} corrected errors/day`);
  }
  const worstDimm = Object.entries(e.byDimm).sort(
    (a, b) => b[1].uncorrected * 1e6 + b[1].corrected - (a[1].uncorrected * 1e6 + a[1].corrected),
  )[0];
  score = Math.max(0, score);
  const worst = Math.max(0, ...f.map((x) => sev[x.level]));
  return {
    corrected: e.corrected,
    uncorrected: e.uncorrected,
    healthScore: score,
    verdict: worst === 2 ? "REPLACE NOW" : worst === 1 ? "WATCH" : "HEALTHY",
    worstModule:
      worstDimm && (worstDimm[1].corrected || worstDimm[1].uncorrected)
        ? { location: worstDimm[0], ...worstDimm[1] }
        : null,
    byDimm: e.byDimm,
    findings: f,
    trend,
  };
}
