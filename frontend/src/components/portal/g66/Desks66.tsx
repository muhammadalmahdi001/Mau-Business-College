// A66 — zero-prop entry points for the pages (each page file wraps one of these in PortalShell).
import { BadgeDesk66 } from "./BadgeDesk66";
import { StaffPathDesk66, StudentPathDesk66 } from "./PathDesk66";
import { StudentPeerDesk66, TrainerPeerDesk66 } from "./PeerDesk66";
import { AuditDesk66, EventsDesk66, FinanceOfficeDesk66 } from "./OfficeDesks66";
import {
  IntegrityDesk66,
  OralReviewDesk66,
  SupportQueueDesk66,
  TeachingChecksDesk66,
} from "./CaseDesks66";
import { RplTrackDesk66, StudentExtrasDesk66, StudyRecordDesk66 } from "./StudentDesks66";
import {
  EmbedsDesk66,
  HelpAnswersDesk66,
  LifecycleDesk66,
  PrivacyRegisterDesk66,
} from "./RegistryDesksA66";
import {
  ExportJobsDesk66,
  MigrationDesk66,
  ReportHubDesk66,
  SnapshotsDesk66,
} from "./RegistryDesksB66";

export const BadgeStudioDesk66 = () => <BadgeDesk66 mode="coordinator" />;
export const BadgeAwardDesk66 = () => <BadgeDesk66 mode="trainer" />;
export const EventsPublishDesk66 = () => <EventsDesk66 canPublish />;
export const EventsReadDesk66 = () => <EventsDesk66 canPublish={false} />;
export const ExportJobsAdminDesk66 = () => <ExportJobsDesk66 everyone />;
export const ExportJobsOwnDesk66 = () => <ExportJobsDesk66 everyone={false} />;
export {
  AuditDesk66,
  EmbedsDesk66,
  FinanceOfficeDesk66,
  HelpAnswersDesk66,
  IntegrityDesk66,
  LifecycleDesk66,
  MigrationDesk66,
  OralReviewDesk66,
  PrivacyRegisterDesk66,
  ReportHubDesk66,
  RplTrackDesk66,
  SnapshotsDesk66,
  StaffPathDesk66,
  StudentExtrasDesk66,
  StudentPathDesk66,
  StudentPeerDesk66,
  StudyRecordDesk66,
  SupportQueueDesk66,
  TeachingChecksDesk66,
  TrainerPeerDesk66,
};
export { PlacementMatchesDesk66, SignOutDesk66 } from "./SmallDesks66";
