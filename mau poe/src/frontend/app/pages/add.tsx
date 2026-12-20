import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  DateField,
  EmptyState,
  FileDrop,
  InlineAlert,
  KeyValueList,
  PageHeader,
  ProgressBar,
  Stepper,
  TextArea,
  TextField,
  formatBytes,
  useDesign,
  Icon,
} from "../design";
import { useResource } from "../data";
import { discard, enqueue, retry, snapshot, subscribe, type PendingUpload } from "../offline";
import { useT } from "../i18n/i18n";
import { useLocation, useRouter } from "../router";
import { useSession } from "../session";
import { CriterionChip, GoButton, LoadError, PageSkeleton } from "../ui";
import type { EvidenceDetail, PickerModel } from "../models";

const MAX = 30 * 1024 * 1024;
const ACCEPT = "image/*,video/*,audio/*,application/pdf,.doc,.docx,.xls,.xlsx";

async function tooSmall(f: File): Promise<boolean> {
  if (!f.type.startsWith("image/") || typeof createImageBitmap === "undefined") return false;
  try {
    const b = await createImageBitmap(f);
    const small = Math.min(b.width, b.height) < 480;
    b.close();
    return small;
  } catch {
    return false;
  }
}
const todayIso = () => new Date().toISOString().slice(0, 10);

export function AddEvidencePage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const loc = useLocation();
  const { blocker, navigate } = useRouter();
  const { session } = useSession();
  const owner = session!.user.id;
  const fixId = loc.query.get("fix");
  const preCrit = loc.query.get("criterion");
  const picker = useResource<PickerModel>("/criteria");
  const fixing = useResource<EvidenceDetail>(fixId ? `/evidence/${fixId}` : null);
  const [step, setStep] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [small, setSmall] = useState(false);
  const [rejects, setRejects] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [alt, setAlt] = useState("");
  const [contribution, setContribution] = useState("");
  const [reflection, setReflection] = useState("");
  const [date, setDate] = useState(todayIso());
  const [chosen, setChosen] = useState<string[]>(preCrit ? [preCrit] : []);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState<PendingUpload | null>(null);
  const [saving, setSaving] = useState(false);
  const [leave, setLeave] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingUpload[]>(() => snapshot(owner));
  useEffect(
    () =>
      subscribe(() => {
        setPending(snapshot(owner));
      }),
    [owner],
  );
  useEffect(() => {
    if (fixing.data && chosen.length === 0) setChosen(fixing.data.criteria.map((k) => k.id));
  }, [fixing.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void (files[0] ? tooSmall(files[0]) : Promise.resolve(false)).then(setSmall);
    if (files[0] && !title)
      setTitle(
        files[0].name
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ")
          .slice(0, 80),
      );
  }, [files]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !saved && (files.length > 0 || !!title || !!alt);
  useEffect(() => {
    blocker(
      dirty
        ? (href) => {
            setLeave(href);
            return false;
          }
        : null,
    );
    return () => blocker(null);
  }, [dirty, blocker]);
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, [dirty]);

  const steps = [
    { id: "file", label: t("add.step.file") },
    { id: "about", label: t("add.step.about") },
    { id: "criteria", label: t("add.step.criteria") },
    { id: "review", label: t("add.step.review") },
  ];
  const file = files[0];
  const isImage = !!file?.type.startsWith("image/");
  const canNext =
    step === 0
      ? !!file
      : step === 1
        ? title.trim().length >= 3 && (!isImage || alt.trim().length > 3)
        : step === 2
          ? chosen.length > 0
          : true;
  const picked = useMemo(
    () =>
      (picker.data?.units ?? [])
        .flatMap((u) => u.criteria.map((k) => ({ ...k, unit: u })))
        .filter((k) => chosen.includes(k.id)),
    [picker.data, chosen],
  );

  async function submit() {
    if (!file || saving) return;
    setSaving(true);
    const u = await enqueue(owner, file, file.name, {
      title: title.trim(),
      criterionIds: chosen,
      altText: alt.trim() || undefined,
      contribution: contribution.trim() || undefined,
      reflection: reflection.trim() || undefined,
      collectedAt: new Date(date + "T12:00:00+03:00").toISOString(),
      replaces: fixId ?? undefined,
    });
    setSaved(u);
    setSaving(false);
    blocker(null);
  }
  function reset() {
    setSaved(null);
    setFiles([]);
    setTitle("");
    setAlt("");
    setContribution("");
    setReflection("");
    setChosen([]);
    setStep(0);
  }

  if (picker.error) return <LoadError error={picker.error} onRetry={picker.reload} />;
  if (!picker.data || (fixId && fixing.loading)) return <PageSkeleton />;

  if (saved) {
    const live = pending.find((p) => p.id === saved.id);
    const sending = !!live;
    return (
      <div className="poe-page poe-read">
        <EmptyState
          illustration="success"
          title={sending ? t("add.waiting") : t("add.done_title")}
          description={t("add.done_body", { title: saved.meta.title })}
          action={
            <GoButton href="/portfolio" variant="primary">
              {t("add.done_view")}
            </GoButton>
          }
          secondaryAction={
            <Button variant="tertiary" onClick={reset}>
              {t("add.done_another")}
            </Button>
          }
        />
        {live ? (
          <ProgressBar
            value={live.size ? Math.round((live.sentBytes / live.size) * 100) : 0}
            label={t("add.uploading", {
              name: live.name,
              percent: `${live.size ? Math.round((live.sentBytes / live.size) * 100) : 0}%`,
            })}
          />
        ) : null}
        {live?.status === "failed" && live.error ? (
          <InlineAlert tone="danger" title={live.error.title} live>
            {live.error.why} {live.error.next}
          </InlineAlert>
        ) : null}
      </div>
    );
  }

  return (
    <div className="poe-page poe-read">
      <PageHeader
        title={t("add.title")}
        purpose={
          fixing.data ? t("add.fix_purpose", { title: fixing.data.title }) : t("add.purpose")
        }
      />
      <Stepper steps={steps} current={step} onStepClick={setStep} label={t("add.title")} />
      <Card>
        <CardBody>
          {step === 0 ? (
            <div className="poe-stack-v">
              <FileDrop
                label={t("add.file.label")}
                help={t("add.file.help", { size: formatBytes(MAX, locale) })}
                files={files}
                onChange={setFiles}
                accept={ACCEPT}
                maxSizeBytes={MAX}
                multiple={false}
                maxFiles={1}
                capture
                onReject={setRejects}
              />
              {rejects.length ? (
                <InlineAlert tone="warning" live>
                  {rejects.join(" ")}
                </InlineAlert>
              ) : null}
              {small ? <InlineAlert tone="info">{t("add.file.too_small")}</InlineAlert> : null}
            </div>
          ) : step === 1 ? (
            <div className="poe-stack-v">
              <TextField
                label={t("add.about.title")}
                help={t("add.about.title_help")}
                value={title}
                onChange={setTitle}
                required
                maxLength={120}
                error={
                  title.length > 0 && title.trim().length < 3
                    ? t("add.about.title_short")
                    : undefined
                }
              />
              {isImage ? (
                <TextArea
                  label={t("add.about.alt")}
                  help={t("add.about.alt_help")}
                  value={alt}
                  onChange={setAlt}
                  rows={2}
                  required
                  maxLength={300}
                />
              ) : null}
              <TextArea
                label={t("add.about.contribution")}
                help={t("add.about.contribution_help")}
                value={contribution}
                onChange={setContribution}
                rows={3}
                optional
                maxLength={1000}
              />
              <TextArea
                label={t("add.about.reflection")}
                help={t("add.about.reflection_help")}
                value={reflection}
                onChange={setReflection}
                rows={4}
                optional
                maxLength={2000}
              />
              <DateField
                label={t("add.about.date")}
                value={date}
                onChange={setDate}
                max={todayIso()}
              />
            </div>
          ) : step === 2 ? (
            <div className="poe-stack-v">
              <p className="poe-muted">{t("add.criteria.purpose")}</p>
              <TextField
                label={t("add.criteria.search")}
                value={query}
                onChange={setQuery}
                type="search"
              />
              <p aria-live="polite" className="poe-muted">
                {chosen.length
                  ? t("add.criteria.chosen", { count: chosen.length })
                  : t("add.criteria.none")}
              </p>
              {picker.data.units.map((u) => {
                const list = u.criteria.filter(
                  (k) =>
                    !query || `${k.code} ${k.text}`.toLowerCase().includes(query.toLowerCase()),
                );
                if (!list.length) return null;
                return (
                  <fieldset key={u.id} className="poe-critset">
                    <legend>
                      {u.code} {u.title}
                    </legend>
                    {list.map((k) => {
                      const on = chosen.includes(k.id);
                      return (
                        <label key={k.id} className={`poe-crit${on ? " is-on" : ""}`}>
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() =>
                              setChosen(on ? chosen.filter((x) => x !== k.id) : [...chosen, k.id])
                            }
                          />
                          <span className="poe-crit__code">{k.code}</span>
                          <span className="poe-crit__text">{k.text}</span>
                          {k.status === "missing" ? (
                            <span className="poe-crit__flag">{t("add.criteria.needs")}</span>
                          ) : (
                            <CriterionChip status={k.status} />
                          )}
                        </label>
                      );
                    })}
                  </fieldset>
                );
              })}
            </div>
          ) : (
            <div className="poe-stack-v">
              <h2 className="poe-h3">{t("add.review.title")}</h2>
              <KeyValueList
                items={[
                  {
                    label: t("add.review.file"),
                    value: file ? `${file.name} · ${formatBytes(file.size, locale)}` : "",
                  },
                  { label: t("add.review.name"), value: title },
                  {
                    label: t("add.review.criteria"),
                    value: (
                      <ul role="list">
                        {picked.map((k) => (
                          <li key={k.id}>
                            <strong>{k.code}</strong> {k.text}
                          </li>
                        ))}
                      </ul>
                    ),
                  },
                ]}
              />
              {navigator.onLine === false ? (
                <InlineAlert tone="info">{t("add.waiting")}</InlineAlert>
              ) : null}
            </div>
          )}
        </CardBody>
      </Card>
      <div className="poe-actions">
        <Button
          variant="tertiary"
          disabled={step === 0}
          onClick={() => setStep(step - 1)}
          leadingIcon="arrow-left"
        >
          {t("add.back")}
        </Button>
        {step < 3 ? (
          <Button
            variant="primary"
            disabled={!canNext}
            disabledReason={!canNext && step === 2 ? t("add.criteria.none") : undefined}
            onClick={() => setStep(step + 1)}
            trailingIcon="arrow-right"
          >
            {t("add.next")}
          </Button>
        ) : (
          <Button variant="primary" loading={saving} onClick={submit} leadingIcon="cloud-upload">
            {t("add.review.submit")}
          </Button>
        )}
      </div>
      {pending.length ? <PendingList items={pending} owner={owner} /> : null}
      <ConfirmDialog
        open={!!leave}
        onClose={() => setLeave(null)}
        onConfirm={() => {
          const h = leave!;
          setLeave(null);
          blocker(null);
          navigate(h);
        }}
        title={t("add.leave_title")}
        consequence={t("add.leave_body")}
        confirmLabel={t("add.leave_confirm")}
        cancelLabel={t("add.stay")}
        destructive
      />
    </div>
  );
}

function PendingList({ items, owner }: { items: PendingUpload[]; owner: string }) {
  const t = useT();
  return (
    <section aria-labelledby="pend-h" className="poe-stack-v">
      <h2 id="pend-h" className="poe-h3">
        {t("add.pending.title")}
      </h2>
      <p className="poe-muted">{t("add.pending.body")}</p>
      <ul className="poe-stack-v" role="list">
        {items.map((u) => (
          <li key={u.id} className="poe-pending">
            <Icon name="cloud-upload" size={22} />
            <span className="poe-pending__name">{u.meta.title}</span>
            {u.status === "sending" ? (
              <ProgressBar
                value={u.size ? Math.round((u.sentBytes / u.size) * 100) : 0}
                ariaLabel={t("add.pending.sending")}
                showValue
              />
            ) : u.status === "failed" ? (
              <span className="poe-pending__err">{u.error?.why}</span>
            ) : (
              <span className="poe-muted">{t("add.sending_paused")}</span>
            )}
            <Button size="S" variant="secondary" onClick={() => void retry(owner, u.id)}>
              {t("add.pending.retry")}
            </Button>
            <Button size="S" variant="tertiary" onClick={() => void discard(u.id)}>
              {t("add.pending.discard")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
