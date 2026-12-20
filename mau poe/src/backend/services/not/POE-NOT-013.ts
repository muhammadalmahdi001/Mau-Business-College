import { defineService, ensure } from "../../core/service";

export interface SmsOutput {
  encoding: "GSM-7" | "UCS-2";
  units: number;
  segments: number;
  perSegment: number;
  remainingInLastSegment: number;
  withinLimit: boolean;
  normalised: string;
}

const BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
const EXT = new Set("^{}\\[~]|€");
const SMART: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  "\u00a0": " ",
};

/** Computes how an SMS will be sent: smart punctuation is normalised to keep GSM-7 where possible, extended characters cost two units, and segment counts follow 160/153 (GSM-7) or 70/67 (UCS-2). */
export default defineService<
  { message: string; maxSegments: number; normaliseSmartPunctuation?: boolean },
  SmsOutput
>(
  {
    code: "POE-NOT-013",
    name: "Support SMS through an approved configured provider",
    roles: ["system_admin", "programme_coordinator", "qa_officer"],
  },
  ({ message, maxSegments, normaliseSmartPunctuation = true }) => {
    ensure(message.length > 0, "the message is empty");
    ensure(maxSegments >= 1 && maxSegments <= 10, "maxSegments must be 1 to 10");
    const text = normaliseSmartPunctuation
      ? [...message].map((c) => SMART[c] ?? c).join("")
      : message;
    const chars = [...text];
    const gsm = chars.every((c) => BASIC.has(c) || EXT.has(c));
    const units = gsm ? chars.reduce((a, c) => a + (EXT.has(c) ? 2 : 1), 0) : text.length;
    const single = gsm ? 160 : 70,
      multi = gsm ? 153 : 67;
    const segments = units <= single ? 1 : Math.ceil(units / multi);
    const perSegment = segments === 1 ? single : multi;
    return {
      encoding: gsm ? "GSM-7" : "UCS-2",
      units,
      segments,
      perSegment,
      remainingInLastSegment: segments * perSegment - units,
      withinLimit: segments <= maxSegments,
      normalised: text,
    };
  },
);
