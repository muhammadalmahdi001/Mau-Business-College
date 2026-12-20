import { useEffect, useState } from "react";
import { Button, Checkbox, Dialog, EmptyState, InlineAlert, useToast } from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import { PageSkeleton } from "../ui";
import type { PickerModel, CriterionRef } from "../models";

/** Lets a learner change which criteria an evidence item counts towards, after it was added. */
export function CriteriaEditor({
  evidenceId,
  current,
  onSaved,
}: {
  evidenceId: string;
  current: CriterionRef[];
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const picker = useResource<PickerModel>(open ? "/criteria" : null);
  const [picked, setPicked] = useState<string[]>(current.map((k) => k.id));
  useEffect(() => {
    if (open) setPicked(current.map((k) => k.id));
  }, [open, current]);
  const save = useAction(async () => {
    const was = current.map((k) => k.id);
    await post(`/evidence/${evidenceId}/criteria`, {
      criterionIds: picked.filter((x) => !was.includes(x)),
      removeIds: was.filter((x) => !picked.includes(x)),
    });
    return true;
  });
  const toggle = (id: string, on: boolean) =>
    setPicked((p) => (on ? Array.from(new Set([...p, id])) : p.filter((x) => x !== id)));
  const done = async () => {
    const ok = await save.run();
    if (ok) {
      setOpen(false);
      toast.toast({ title: t("pf.criteria.saved"), tone: "success" });
      onSaved();
    }
  };
  const units = picker.data?.units ?? [];
  return (
    <>
      <Button variant="secondary" size="S" onClick={() => setOpen(true)}>
        {t("pf.criteria.change")}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("pf.criteria.dialog_title")}
        description={t("pf.criteria.help")}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={done} loading={save.busy}>
              {t("pf.criteria.save")}
            </Button>
          </>
        }
      >
        {picker.error ? (
          <InlineAlert tone="danger" title={picker.error.plain.title}>
            {picker.error.plain.why} {picker.error.plain.next}
          </InlineAlert>
        ) : null}
        {!picker.error && !picker.data ? <PageSkeleton /> : null}
        {picker.data && !units.length ? (
          <EmptyState
            illustration="portfolio"
            title={t("pf.criteria.none_available")}
            description=""
          />
        ) : null}
        {units.map((u) => (
          <fieldset key={u.id} style={{ border: 0, padding: 0, margin: "0 0 12px" }}>
            <legend>
              <strong>
                {u.code} {u.title}
              </strong>
            </legend>
            {u.criteria.map((k) => (
              <Checkbox
                key={k.id}
                label={
                  <>
                    <strong>{k.code}</strong> {k.text}
                  </>
                }
                checked={picked.includes(k.id)}
                onChange={(on) => toggle(k.id, on)}
              />
            ))}
          </fieldset>
        ))}
        {save.error ? (
          <InlineAlert tone="danger" live title={save.error.title}>
            {save.error.why} {save.error.next}
          </InlineAlert>
        ) : null}
      </Dialog>
    </>
  );
}
