import { Button, Checkbox, Select, TextArea, TextField } from "../design";
import { useT } from "../i18n/i18n";
import type { ChecklistItem, SettingKind } from "./models";
import { addChecklistItem, localProblems, moveItem, removeAt, replaceAt } from "./logic";

/** One editor per kind of setting. Each takes the content object and returns a changed copy; none talks to the server. */
export interface FormProps {
  content: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
  disabled?: boolean;
}

const num = (v: string): number | string =>
  v.trim() === "" || Number.isNaN(Number(v)) ? v : Number(v);
const sv = (v: unknown): string => (v === undefined || v === null ? "" : String(v));

/* ------------------------------------------------------------------ sampling */
export function SamplingForm({ content: c, onChange, disabled }: FormProps) {
  const t = useT();
  const set = (k: string, v: unknown) => onChange({ ...c, [k]: v });
  const pct = (k: string, label: string, help: string) => (
    <TextField
      key={k}
      label={label}
      help={help}
      type="number"
      inputMode="numeric"
      width="sm"
      value={sv(c[k])}
      disabled={disabled}
      suffix="%"
      onChange={(v) => set(k, num(v))}
    />
  );
  const probs = localProblems("sampling_rule", c);
  return (
    <div className="f8-form">
      {pct("baseRatePct", t("s8.samp.base"), t("s8.samp.base_help"))}
      {pct("newAssessorBoostPct", t("s8.samp.boost"), t("s8.samp.boost_help"))}
      {pct("maxRatePct", t("s8.samp.max"), t("s8.samp.max_help"))}
      <TextField
        label={t("s8.samp.min")}
        help={t("s8.samp.min_help")}
        type="number"
        inputMode="numeric"
        width="sm"
        value={sv(c.minPerAssessor)}
        disabled={disabled}
        onChange={(v) => set("minPerAssessor", num(v))}
      />
      <Checkbox
        label={t("s8.samp.seed")}
        help={t("s8.samp.seed_help")}
        checked={c.reproducibleSeed !== false}
        disabled={disabled}
        onChange={(v) => set("reproducibleSeed", v)}
      />
      {probs.includes("baseAboveMax") ? (
        <p className="f8-hint" role="status">
          {t("s8.samp.base_above_max")}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ checklist */
const DIMENSIONS = ["authenticity", "validity", "currency", "sufficiency"];
export function ChecklistForm({ content: c, onChange, disabled }: FormProps) {
  const t = useT();
  const items: ChecklistItem[] = c.items ?? [];
  const setItems = (next: ChecklistItem[]) => onChange({ ...c, items: next });
  const dims = DIMENSIONS.map((d) => ({ value: d, label: t(`s8.dim.${d}` as never) }));
  return (
    <div className="f8-form">
      <TextField
        label={t("s8.chk.pass")}
        help={t("s8.chk.pass_help")}
        type="number"
        inputMode="numeric"
        width="sm"
        suffix="%"
        value={sv(c.passMarkPct)}
        disabled={disabled}
        onChange={(v) => onChange({ ...c, passMarkPct: num(v) })}
      />
      <ol className="f8-items" aria-label={t("s8.chk.items")}>
        {items.map((it, i) => (
          <li key={it.id} className="f8-item">
            <div className="f8-item__row">
              <Select
                label={t("s8.chk.dimension")}
                value={it.dimension}
                options={dims}
                width="sm"
                disabled={disabled}
                onChange={(v) => setItems(replaceAt(items, i, { ...it, dimension: v }))}
              />
              <TextField
                label={t("s8.chk.weight")}
                type="number"
                inputMode="numeric"
                width="xs"
                value={sv(it.weight)}
                disabled={disabled}
                onChange={(v) => setItems(replaceAt(items, i, { ...it, weight: num(v) as number }))}
              />
            </div>
            <TextArea
              label={t("s8.chk.question")}
              rows={2}
              maxLength={300}
              value={it.text}
              disabled={disabled}
              onChange={(v: string) => setItems(replaceAt(items, i, { ...it, text: v }))}
            />
            <Checkbox
              label={t("s8.chk.mandatory")}
              help={t("s8.chk.mandatory_help")}
              checked={it.mandatory}
              disabled={disabled}
              onChange={(v) => setItems(replaceAt(items, i, { ...it, mandatory: v }))}
            />
            {!disabled ? (
              <div className="f8-item__actions">
                <Button
                  variant="tertiary"
                  size="S"
                  disabled={i === 0}
                  onClick={() => setItems(moveItem(items, i, i - 1))}
                >
                  {t("s8.move_up")}
                </Button>
                <Button
                  variant="tertiary"
                  size="S"
                  disabled={i === items.length - 1}
                  onClick={() => setItems(moveItem(items, i, i + 1))}
                >
                  {t("s8.move_down")}
                </Button>
                <Button
                  variant="destructive-outline"
                  size="S"
                  onClick={() => setItems(removeAt(items, i))}
                >
                  {t("s8.remove")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {!disabled ? (
        <Button variant="secondary" onClick={() => setItems(addChecklistItem(items))}>
          {t("s8.chk.add")}
        </Button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ accommodations */
const ACC_KINDS = [
  "extra_time",
  "alternative_format",
  "assistive_technology",
  "scribe",
  "rest_breaks",
  "language_support",
];
export function AccommodationForm({ content: c, onChange, disabled }: FormProps) {
  const t = useT();
  const options: any[] = c.options ?? [];
  const setOptions = (next: any[]) => onChange({ ...c, options: next });
  const kinds = ACC_KINDS.map((k) => ({ value: k, label: t(`s8.acc.kind.${k}` as never) }));
  const probs = localProblems("accommodations", c);
  return (
    <div className="f8-form">
      <p className="f8-hint">{t("s8.acc.rule")}</p>
      <ul className="f8-items" role="list">
        {options.map((o, i) => (
          <li key={i} className="f8-item">
            <TextField
              label={t("s8.acc.label")}
              value={sv(o.label)}
              disabled={disabled}
              onChange={(v) => setOptions(replaceAt(options, i, { ...o, label: v }))}
            />
            <div className="f8-item__row">
              <TextField
                label={t("s8.acc.key")}
                width="sm"
                value={sv(o.key)}
                disabled={disabled}
                help={t("s8.acc.key_help")}
                onChange={(v) =>
                  setOptions(
                    replaceAt(options, i, {
                      ...o,
                      key: v.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
                    }),
                  )
                }
              />
              <Select
                label={t("s8.acc.kind")}
                width="md"
                value={o.kind}
                options={kinds}
                disabled={disabled}
                onChange={(v) => setOptions(replaceAt(options, i, { ...o, kind: v }))}
              />
            </div>
            {o.kind === "extra_time" ? (
              <div className="f8-item__row">
                <TextField
                  label={t("s8.acc.default_time")}
                  type="number"
                  width="sm"
                  suffix="%"
                  value={sv(o.defaultExtraTimePct)}
                  disabled={disabled}
                  onChange={(v) =>
                    setOptions(replaceAt(options, i, { ...o, defaultExtraTimePct: num(v) }))
                  }
                />
                <TextField
                  label={t("s8.acc.max_time")}
                  type="number"
                  width="sm"
                  suffix="%"
                  value={sv(o.maxExtraTimePct)}
                  disabled={disabled}
                  onChange={(v) =>
                    setOptions(replaceAt(options, i, { ...o, maxExtraTimePct: num(v) }))
                  }
                />
              </div>
            ) : null}
            <Checkbox
              label={t("s8.acc.needs_approval")}
              checked={o.requiresApproval !== false}
              disabled={disabled}
              onChange={(v) => setOptions(replaceAt(options, i, { ...o, requiresApproval: v }))}
            />
            <Checkbox
              label={t("s8.acc.alters")}
              help={t("s8.acc.alters_help")}
              checked={!!o.alteresStandard}
              disabled={disabled}
              onChange={(v) => setOptions(replaceAt(options, i, { ...o, alteresStandard: v }))}
            />
            {!disabled ? (
              <div className="f8-item__actions">
                <Button
                  variant="destructive-outline"
                  size="S"
                  onClick={() => setOptions(removeAt(options, i))}
                >
                  {t("s8.remove")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {probs.includes("alteresStandard") ? (
        <p className="f8-hint f8-hint--warn" role="status">
          {t("s8.acc.alters_warn")}
        </p>
      ) : null}
      {!disabled ? (
        <Button
          variant="secondary"
          onClick={() =>
            setOptions([
              ...options,
              {
                key: `option-${options.length + 1}`,
                label: "",
                kind: "rest_breaks",
                requiresApproval: true,
                alteresStandard: false,
              },
            ])
          }
        >
          {t("s8.acc.add")}
        </Button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ export template */
const PARTS = [
  "manifest",
  "decisions",
  "feedback",
  "evidence_index",
  "evidence_files",
  "audit_extract",
  "authenticity_statement",
];
const HIDES = ["learner_contact", "assessor_names", "internal_comments"];
export function ExportForm({ content: c, onChange, disabled }: FormProps) {
  const t = useT();
  const include: string[] = c.include ?? [];
  const redact: string[] = c.redact ?? [];
  const toggle = (list: string[], v: string, on: boolean) =>
    on ? [...new Set([...list, v])] : list.filter((x) => x !== v);
  const recipients = [
    "external_verifier",
    "awarding_body",
    "learner",
    "internal_audit",
    "employer",
  ].map((k) => ({ value: k, label: t(`s8.exp.rcp.${k}` as never) }));
  return (
    <div className="f8-form">
      <TextField
        label={t("s8.exp.name")}
        value={sv(c.name)}
        disabled={disabled}
        onChange={(v) => onChange({ ...c, name: v })}
      />
      <Select
        label={t("s8.exp.recipient")}
        value={sv(c.recipientKind)}
        options={recipients}
        disabled={disabled}
        width="md"
        onChange={(v) => onChange({ ...c, recipientKind: v })}
      />
      <Select
        label={t("s8.exp.format")}
        value={sv(c.format)}
        width="sm"
        disabled={disabled}
        options={[
          { value: "zip", label: "ZIP" },
          { value: "json", label: "JSON" },
        ]}
        onChange={(v) => onChange({ ...c, format: v })}
      />
      <fieldset className="f8-fieldset" disabled={disabled}>
        <legend>{t("s8.exp.include")}</legend>
        {PARTS.map((p) => (
          <Checkbox
            key={p}
            label={t(`s8.exp.part.${p}` as never)}
            checked={include.includes(p)}
            disabled={disabled || p === "manifest"}
            onChange={(v) => onChange({ ...c, include: toggle(include, p, v) })}
          />
        ))}
      </fieldset>
      <fieldset className="f8-fieldset" disabled={disabled}>
        <legend>{t("s8.exp.redact")}</legend>
        {HIDES.map((p) => (
          <Checkbox
            key={p}
            label={t(`s8.exp.hide.${p}` as never)}
            checked={redact.includes(p)}
            disabled={disabled}
            onChange={(v) => onChange({ ...c, redact: toggle(redact, p, v) })}
          />
        ))}
      </fieldset>
      <TextField
        label={t("s8.exp.max")}
        type="number"
        width="sm"
        suffix="MB"
        value={sv(c.maxTotalMb)}
        disabled={disabled}
        onChange={(v) => onChange({ ...c, maxTotalMb: num(v) })}
      />
      <TextField
        label={t("s8.exp.watermark")}
        optional
        value={sv(c.watermark)}
        maxLength={120}
        disabled={disabled}
        onChange={(v) => onChange({ ...c, watermark: v || undefined })}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ portfolio template */
const SECTION_KINDS = ["evidence", "reflection", "declaration", "statement", "checklist"];
export function TemplateForm({ content: c, onChange, disabled }: FormProps) {
  const t = useT();
  const sections: any[] = c.sections ?? [];
  const setSections = (next: any[]) => onChange({ ...c, sections: next });
  const kinds = SECTION_KINDS.map((k) => ({ value: k, label: t(`s8.tpl.kind.${k}` as never) }));
  return (
    <div className="f8-form">
      <TextField
        label={t("s8.tpl.name")}
        value={sv(c.name)}
        disabled={disabled}
        onChange={(v) => onChange({ ...c, name: v })}
      />
      <ol className="f8-items" aria-label={t("s8.tpl.sections")}>
        {sections.map((s, i) => (
          <li key={s.id ?? i} className="f8-item">
            <TextField
              label={t("s8.tpl.title")}
              value={sv(s.title)}
              disabled={disabled}
              onChange={(v) => setSections(replaceAt(sections, i, { ...s, title: v }))}
            />
            <div className="f8-item__row">
              <Select
                label={t("s8.tpl.kind")}
                value={s.kind}
                options={kinds}
                width="md"
                disabled={disabled}
                onChange={(v) => setSections(replaceAt(sections, i, { ...s, kind: v }))}
              />
              {s.kind === "evidence" || s.kind === "reflection" ? (
                <TextField
                  label={t("s8.tpl.min")}
                  type="number"
                  width="xs"
                  value={sv(s.minItems)}
                  disabled={disabled}
                  onChange={(v) => setSections(replaceAt(sections, i, { ...s, minItems: num(v) }))}
                />
              ) : null}
              {s.kind === "evidence" || s.kind === "reflection" ? (
                <TextField
                  label={t("s8.tpl.max")}
                  type="number"
                  width="xs"
                  value={sv(s.maxItems)}
                  disabled={disabled}
                  onChange={(v) => setSections(replaceAt(sections, i, { ...s, maxItems: num(v) }))}
                />
              ) : null}
            </div>
            <Checkbox
              label={t("s8.tpl.required")}
              checked={!!s.required}
              disabled={disabled}
              onChange={(v) => setSections(replaceAt(sections, i, { ...s, required: v }))}
            />
            {!disabled ? (
              <div className="f8-item__actions">
                <Button
                  variant="tertiary"
                  size="S"
                  disabled={i === 0}
                  onClick={() => setSections(moveItem(sections, i, i - 1))}
                >
                  {t("s8.move_up")}
                </Button>
                <Button
                  variant="tertiary"
                  size="S"
                  disabled={i === sections.length - 1}
                  onClick={() => setSections(moveItem(sections, i, i + 1))}
                >
                  {t("s8.move_down")}
                </Button>
                <Button
                  variant="destructive-outline"
                  size="S"
                  onClick={() => setSections(removeAt(sections, i))}
                >
                  {t("s8.remove")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {!disabled ? (
        <Button
          variant="secondary"
          onClick={() =>
            setSections([
              ...sections,
              {
                id: `section-${sections.length + 1}`,
                title: "",
                kind: "evidence",
                required: false,
                minItems: 0,
                maxItems: 20,
              },
            ])
          }
        >
          {t("s8.tpl.add")}
        </Button>
      ) : null}
    </div>
  );
}

export const FORMS: Record<SettingKind, (p: FormProps) => any> = {
  sampling_rule: SamplingForm,
  evidence_checklist: ChecklistForm,
  accommodations: AccommodationForm,
  export_template: ExportForm,
  portfolio_template: TemplateForm,
};
