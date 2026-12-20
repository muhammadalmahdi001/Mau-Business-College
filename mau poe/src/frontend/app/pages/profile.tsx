import {
  Button,
  Card,
  CardBody,
  CardHeader,
  KeyValueList,
  PageHeader,
  RadioGroup,
  formatDate,
  useDesign,
  applyTheme,
  useTheme,
} from "../design";
import { useResource } from "../data";
import { useI18n, useT } from "../i18n/i18n";
import { useSession } from "../session";
import { LoadError, PageSkeleton } from "../ui";
import type { ProfileModel } from "../models";

export function ProfilePage() {
  const t = useT();
  const { lang, setLang } = useI18n();
  const { locale, timeZone } = useDesign();
  const { session, signOut } = useSession();
  const { theme, setTheme } = useTheme();
  const r = useResource<ProfileModel>("/profile");
  if (r.error) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const p = r.data;
  const dash = t("profile.not_set");
  const sup = session!.support;
  return (
    <div className="poe-page poe-read">
      <PageHeader title={t("profile.title")} purpose={t("profile.purpose")} />
      <Card>
        <CardHeader title={t("profile.you")} level={2} />
        <CardBody>
          <KeyValueList
            columns={2}
            items={[
              { label: t("profile.name"), value: p.name },
              { label: t("profile.registration"), value: p.registrationNo ?? dash },
              {
                label: t("profile.programme"),
                value: p.programme?.name ?? p.programme?.id ?? dash,
              },
              { label: t("profile.email"), value: p.email ?? dash },
              { label: t("profile.phone"), value: p.phone ?? dash },
              { label: t("profile.assessor"), value: p.assessor ?? dash },
              { label: t("profile.trainer"), value: p.trainer ?? dash },
              {
                label: t("profile.target"),
                value: p.portfolio?.targetDate
                  ? formatDate(p.portfolio.targetDate, locale, timeZone)
                  : dash,
              },
            ]}
          />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("profile.display")} level={2} />
        <CardBody className="poe-stack-v">
          <RadioGroup
            legend={t("profile.language")}
            value={lang}
            onChange={(v) => setLang(v as "en" | "sw")}
            orientation="horizontal"
            options={[
              { value: "en", label: t("profile.language_en") },
              { value: "sw", label: t("profile.language_sw") },
            ]}
          />
          <RadioGroup
            legend={t("profile.theme")}
            value={theme}
            onChange={(v) => {
              applyTheme(v as any);
              setTheme(v as any);
            }}
            orientation="horizontal"
            options={[
              { value: "system", label: t("profile.theme_system") },
              { value: "light", label: t("profile.theme_light") },
              { value: "dark", label: t("profile.theme_dark") },
            ]}
          />
          <p className="poe-muted">{t("profile.motion")}</p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("profile.help")} level={2} />
        <CardBody className="poe-stack-v">
          <p>{t("profile.help_body")}</p>
          {sup.email || sup.phone ? (
            <p>
              {sup.email ? (
                <a className="poe-textlink" href={`mailto:${sup.email}`}>
                  {t("profile.help_email")}: {sup.email}
                </a>
              ) : null}
              {sup.email && sup.phone ? " · " : ""}
              {sup.phone ? (
                <a className="poe-textlink" href={`tel:${sup.phone}`}>
                  {t("profile.help_phone")}: {sup.phone}
                </a>
              ) : null}
            </p>
          ) : (
            <p className="poe-muted">{t("profile.help_none")}</p>
          )}
          <p className="poe-muted">{t("profile.privacy")}</p>
          <h3 className="poe-h4">{t("profile.shortcuts")}</h3>
          <ul role="list" className="poe-muted">
            <li>
              <kbd>/</kbd> {t("profile.shortcut_search")}
            </li>
            <li>{t("profile.shortcut_go")}</li>
          </ul>
          <div>
            <Button variant="secondary" leadingIcon="logout" onClick={signOut}>
              {t("profile.sign_out")}
            </Button>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
