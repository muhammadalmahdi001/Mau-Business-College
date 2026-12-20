import { useEffect } from "react";
import {
  Button,
  Card,
  CardBody,
  EmptyState,
  Icon,
  PageHeader,
  formatDateTime,
  useDesign,
} from "../design";
import { useT } from "../i18n/i18n";
import { noticeText } from "../shell";
import { useSession } from "../session";
import { RouteLink } from "../ui";

export function NoticesPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const { notices, unread, markRead, refreshNotices } = useSession();
  useEffect(() => {
    void refreshNotices();
  }, [refreshNotices]);
  return (
    <div className="poe-page poe-read">
      <PageHeader
        title={t("notices.title")}
        purpose={t("notices.purpose")}
        secondaryActions={
          unread ? (
            <Button variant="secondary" onClick={() => void markRead()}>
              {t("notices.mark_all")}
            </Button>
          ) : undefined
        }
      />
      {notices.length ? (
        <Card>
          <CardBody>
            <ul className="poe-notices" role="list">
              {notices.map((n) => (
                <li key={n.id} className={n.unread ? "is-unread" : ""}>
                  <RouteLink href={n.route} onClick={() => void markRead([n.id])}>
                    <Icon name={n.kind.startsWith("feedback") ? "feedback" : "bell"} size={20} />
                    <span>{noticeText(t, n)}</span>
                    <span className="poe-muted">{formatDateTime(n.at, locale, timeZone)}</span>
                  </RouteLink>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : (
        <EmptyState illustration="portfolio" title={t("notices.empty")} />
      )}
    </div>
  );
}
