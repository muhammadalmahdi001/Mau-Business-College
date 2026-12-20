import { Button, EmptyState } from "../design";
import { useT } from "../i18n/i18n";
import { useNavigate } from "../router";

/** A task screen the person's role does not have (or one that does not exist). The hub lists the ones they do have. */
export function UnavailableScreen() {
  const t = useT();
  const go = useNavigate();
  return (
    <div className="poe-page poe-f5">
      <EmptyState
        illustration="tools"
        title={t("f5.screen.missing_title")}
        description={t("f5.screen.missing_why")}
        action={
          <Button variant="primary" onClick={() => go("/work")}>
            {t("f5.hub.title")}
          </Button>
        }
      />
    </div>
  );
}
