import { EmptyState, PageHeader } from "../design";
import { useT } from "../i18n/i18n";
import { useSession } from "../session";
import { GoButton } from "../ui";

/** Staff roles sign in today and see their own workspace shell; their tools arrive in the next release. */
export function OtherHomePage() {
  const t = useT();
  const { session } = useSession();
  return (
    <div className="poe-page poe-read">
      <PageHeader
        title={t("other.title", { name: session!.user.name })}
        purpose={t("other.purpose")}
        display
      />
      <EmptyState
        illustration="tools"
        title={t("other.body")}
        description={t("other.contact")}
        action={
          <GoButton href="/profile" variant="secondary">
            {t("nav.profile")}
          </GoButton>
        }
      />
    </div>
  );
}
