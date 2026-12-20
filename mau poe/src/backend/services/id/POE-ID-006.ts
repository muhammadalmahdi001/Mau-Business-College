import { defineService } from "../../core/service";
import { Problems, daysBetween } from "../../core/validate";
export default defineService<
  {
    photo: { mime: string; widthPx: number; heightPx: number; sizeBytes: number; takenOn: string };
    rules: {
      mimes: string[];
      minWidth: number;
      minHeight: number;
      maxBytes: number;
      maxAgeDays: number;
      aspectMin: number;
      aspectMax: number;
    };
    asOf?: string;
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-ID-006",
    name: "Support an approved learner photograph where required",
    roles: ["student", "registrar", "programme_coordinator"],
  },
  ({ photo: f, rules: r, asOf }, ctx) => {
    const p = new Problems();
    const asp = f.widthPx / f.heightPx;
    const age = daysBetween(f.takenOn, asOf ?? ctx.now().toISOString());
    p.check(r.mimes.includes(f.mime), `type ${f.mime} not allowed`);
    p.check(
      f.widthPx >= r.minWidth && f.heightPx >= r.minHeight,
      `minimum size ${r.minWidth}x${r.minHeight}px`,
    );
    p.check(f.sizeBytes <= r.maxBytes, "file too large");
    p.check(asp >= r.aspectMin && asp <= r.aspectMax, "aspect ratio outside permitted range");
    p.check(
      age >= 0 && age <= r.maxAgeDays,
      `photo must be taken within the last ${r.maxAgeDays} days`,
    );
    return { valid: p.ok, problems: p.list };
  },
);
