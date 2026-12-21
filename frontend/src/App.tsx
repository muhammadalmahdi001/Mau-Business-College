import { lazy, Suspense } from "react";
import PlatformChrome from "./components/PlatformChrome"; // A38 LMS034/039
import { Routes, Route } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary";
import { LoadingState } from "./components/portal/StateViews";
import Nav from "./components/Nav";
import Footer from "./components/Footer";
import RequireToken from "./components/RequireToken";
import RequirePortalAccess from "./components/RequirePortalAccess";
import Home from "./pages/Home";
const About = lazy(() => import("./pages/About"));
const Programmes = lazy(() => import("./pages/Programmes"));
const ProgrammeDetail = lazy(() => import("./pages/ProgrammeDetail"));
const Admissions = lazy(() => import("./pages/Admissions"));
const Accreditation = lazy(() => import("./pages/Accreditation"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Faqs = lazy(() => import("./pages/Faqs"));
const Complaints = lazy(() => import("./pages/Complaints"));
const Rpl = lazy(() => import("./pages/Rpl"));
import Login from "./pages/Login";
const AccountSecurity = lazy(() => import("./pages/AccountSecurity")); // A31 IAM024/038
const ChangePassword = lazy(() => import("./pages/ChangePassword"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword")); // Batch 67 — KFX-004
const SsoCallback = lazy(() => import("./pages/SsoCallback")); // A37 IAM019
const AcceptInvitation = lazy(() => import("./pages/AcceptInvitation")); // A37 IAM010
import NotFound from "./pages/NotFound";

const StudentDashboard = lazy(() => import("./pages/student/StudentDashboard"));
const StudentCourses = lazy(() => import("./pages/student/StudentCourses"));
const AiTutor = lazy(() => import("./pages/student/AiTutor"));
const StudentGrades = lazy(() => import("./pages/student/StudentGrades"));
const TranscriptView = lazy(() => import("./pages/TranscriptView"));
const StudentFees = lazy(() => import("./pages/student/StudentFees"));
const StudentAttachment = lazy(() => import("./pages/student/StudentAttachment"));
const StudentSupport = lazy(() => import("./pages/student/StudentSupport"));
const StudentHelpCentre = lazy(() => import("./pages/student/StudentHelpCentre")); // A37 SUP
const StudentLabs = lazy(() => import("./pages/student/StudentLabs")); // A37 SIM
const ObserverHome = lazy(() => import("./pages/observer/ObserverHome")); // A37 IAM009
const StudentLibrary = lazy(() => import("./pages/student/StudentLibrary"));
const StudentWellbeing = lazy(() => import("./pages/student/StudentWellbeing"));
const StudentEvents = lazy(() => import("./pages/student/StudentEvents"));
const StudentCareer = lazy(() => import("./pages/student/StudentCareer"));
const StudentSimulation = lazy(() => import("./pages/student/StudentSimulation"));
const StudentViva = lazy(() => import("./pages/student/StudentViva"));
const StudentVirtualLab = lazy(() => import("./pages/student/StudentVirtualLab"));
const StudentTechnologyLabs = lazy(() => import("./pages/student/StudentTechnologyLabs"));
const StudentPassport = lazy(() => import("./pages/student/StudentPassport"));
const RoleDashboardPage = lazy(() => import("./pages/shared/RoleDashboardPage")); // A40 DASH
const StudentAppeals = lazy(() => import("./pages/student/StudentAppeals"));
const StudentProfile = lazy(() => import("./pages/student/StudentProfile"));
const StudentGraduation = lazy(() => import("./pages/student/StudentGraduation"));
const StudentIdCard = lazy(() => import("./pages/student/StudentIdCard"));
const CounsellorQueue = lazy(() => import("./pages/admin/CounsellorQueue"));
const StudentLearningHistory = lazy(() => import("./pages/student/StudentLearningHistory"));
const StudentAchievements = lazy(() => import("./pages/student/StudentAchievements"));
const StudentAttendance = lazy(() => import("./pages/student/StudentAttendance"));
const StudentTimetable = lazy(() => import("./pages/student/StudentTimetable"));
const StudentForums = lazy(() => import("./pages/student/StudentForums"));
const StudentLearning = lazy(() => import("./pages/student/StudentLearning"));
const TrainerAssignments = lazy(() => import("./pages/trainer/TrainerAssignments"));
const TrainerLmsTools = lazy(() => import("./pages/trainer/TrainerLmsTools"));
const StudentStudyDesk = lazy(() => import("./pages/student/StudentStudyDesk"));
const StudentIntegrityAppeals = lazy(() => import("./pages/student/StudentIntegrityAppeals")); // A52
const StudentSupportWellbeing = lazy(() => import("./pages/student/StudentSupportWellbeing")); // A52
const StudentSubmissionHelp = lazy(() => import("./pages/student/StudentSubmissionHelp")); // A52
const StudentCertificates = lazy(() => import("./pages/student/StudentCertificates")); // A52
const StudentAssignments = lazy(() => import("./pages/student/StudentAssignments"));
const StudentPeerReview = lazy(() => import("./pages/student/StudentPeerReview")); // A10
const StudentRoadmap = lazy(() => import("./pages/student/StudentRoadmap"));
const StudentJobMatches = lazy(() => import("./pages/student/StudentJobMatches"));
const StudentExams = lazy(() => import("./pages/student/StudentExams"));
const StudentHub = lazy(() => import("./pages/student/StudentHub")); // A34
const StudentAlerts = lazy(() => import("./pages/student/StudentAlerts"));
const StudentNotebook = lazy(() => import("./pages/student/StudentNotebook"));
const StudentPortfolio = lazy(() => import("./pages/student/StudentPortfolio"));
const StudentAiAdvisor = lazy(() => import("./pages/student/StudentAiAdvisor"));
const StudentLetters = lazy(() => import("./pages/student/StudentLetters"));
const StudentReceipts = lazy(() => import("./pages/student/StudentReceipts"));
const StudentResearch = lazy(() => import("./pages/student/StudentResearch"));
const StudentMessages = lazy(() => import("./pages/student/StudentMessages"));
const StudentAccessibility = lazy(() => import("./pages/student/StudentAccessibility"));
const StudentMyPaths = lazy(() => import("./pages/student/StudentMyPaths")); // A42 PATH
const StudentPractice = lazy(() => import("./pages/student/StudentPractice")); // A42 SKL
const AdminAccessibilityOps = lazy(() => import("./pages/admin/AdminAccessibilityOps")); // A42 ACC
const AdminA42Console = lazy(() => import("./pages/admin/AdminA42Console")); // A42 staff console
const AdminA43Console = lazy(() => import("./pages/admin/AdminA43Console")); // A43 content/live/mobile console
const LiveWhiteboardPage = lazy(() => import("./pages/LiveWhiteboardPage")); // A44 LIVE015
const AdminA44Console = lazy(() => import("./pages/admin/AdminA44Console")); // A44 collaboration/dev/extension/mobile console
const AdminA45Console = lazy(() => import("./pages/admin/AdminA45Console")); // A45 AI/integrity/integration/test console
const FeaturePage = lazy(() => import("./pages/features/FeaturePage")); // A48 designed feature pages
const WorkspaceArea = lazy(() => import("./pages/workspace/WorkspaceArea")); // A47 every feature without a hand-built page
const AdminA46Console = lazy(() => import("./pages/admin/AdminA46Console")); // A46 AI study tools/proctoring/standards/test console
const StudentPrivacyCentre = lazy(() => import("./pages/student/StudentPrivacyDesk")); // A38 PRV
const StudentLibraryGuides = lazy(() => import("./pages/student/StudentLibraryGuides")); // A38 LIB
const StudentHelpGuides = lazy(() => import("./pages/student/StudentHelpGuides")); // A39 ONB
const StudentCreditTransfer = lazy(() => import("./pages/student/StudentCreditTransfer"));
const StudentTutorSessions = lazy(() => import("./pages/student/StudentTutorSessions"));
const StudentCatalogue = lazy(() => import("./pages/student/StudentCatalogue"));
const StudentCourseRegistration = lazy(() => import("./pages/student/StudentCourseRegistration"));
const StudentContentLibrary = lazy(() => import("./pages/student/StudentContentLibrary"));
const StudentLearningAnalytics = lazy(() => import("./pages/student/StudentLearningAnalytics"));
const VerifyStudent = lazy(() => import("./pages/VerifyStudent"));
const Verify = lazy(() => import("./pages/Verify"));
const SharedCertificate = lazy(() => import("./pages/SharedCertificate")); // A52 CER015 public share view

const TrainerDashboard = lazy(() => import("./pages/trainer/TrainerDashboard"));
const TrainerCourses = lazy(() => import("./pages/trainer/TrainerCourses"));
const TrainerGradebook = lazy(() => import("./pages/trainer/TrainerGradebook"));
const TrainerAtRisk = lazy(() => import("./pages/trainer/TrainerAtRisk"));
const TrainerVirtualLab = lazy(() => import("./pages/trainer/TrainerVirtualLab"));
const TrainerTechnologyLabs = lazy(() => import("./pages/trainer/TrainerTechnologyLabs"));
const TrainerRoster = lazy(() => import("./pages/trainer/TrainerRoster"));
const TrainerAnalytics = lazy(() => import("./pages/trainer/TrainerAnalytics"));
const TrainerCommunication = lazy(() => import("./pages/trainer/TrainerCommunication"));
const TrainerEvidenceReview = lazy(() => import("./pages/trainer/TrainerEvidenceReview"));
const TrainerPortfolioReview = lazy(() => import("./pages/trainer/TrainerPortfolioReview"));
const TrainerAiAssistant = lazy(() => import("./pages/trainer/TrainerAiAssistant"));
const TrainerAttendance = lazy(() => import("./pages/trainer/TrainerAttendance"));
const TrainerCalendar = lazy(() => import("./pages/trainer/TrainerCalendar"));
const TrainerCpd = lazy(() => import("./pages/trainer/TrainerCpd"));
const TrainerPerformance = lazy(() => import("./pages/trainer/TrainerPerformance"));
const TrainerRubrics = lazy(() => import("./pages/trainer/TrainerRubrics"));
const TrainerPracticalChecklist = lazy(() => import("./pages/trainer/TrainerPracticalChecklist"));
const TrainerSimulationReview = lazy(() => import("./pages/trainer/TrainerSimulationReview"));
const TrainerVivaReview = lazy(() => import("./pages/trainer/TrainerVivaReview"));
const TrainerForums = lazy(() => import("./pages/trainer/TrainerForums"));
const TrainerContent = lazy(() => import("./pages/trainer/TrainerContent"));
const TrainerLessonBuilder = lazy(() => import("./pages/trainer/TrainerLessonBuilder"));
const TrainerQuizDesk = lazy(() => import("./pages/trainer/TrainerQuizDesk"));
const StaffCaseworkDesk = lazy(() => import("./pages/admin/StaffCaseworkDesk")); // A52
const QualityControlDashboard = lazy(() => import("./pages/admin/QualityControlDashboard")); // A55
const TrainerLiveRoom = lazy(() => import("./pages/trainer/TrainerLiveRoom")); // A55
const TrainerDiscussionDesk = lazy(() => import("./pages/trainer/TrainerDiscussionDesk")); // A55
const TrainerLessonQuality = lazy(() => import("./pages/trainer/TrainerLessonQuality")); // A55
const StudentLiveRoom = lazy(() => import("./pages/student/StudentLiveRoom")); // A55
const StudentStudyGroups = lazy(() => import("./pages/student/StudentStudyGroups")); // A55
const StudentFeedbackCentre = lazy(() => import("./pages/student/StudentFeedbackCentre")); // A56
const TrainerSurveyStudio = lazy(() => import("./pages/trainer/TrainerSurveyStudio")); // A56
const StudentPortfolioStudio = lazy(() => import("./pages/student/StudentPortfolioStudio")); // A56
const StudentCompetencyTracker = lazy(() => import("./pages/student/StudentCompetencyTracker")); // A56
const TrainerCompetencyDesk = lazy(() => import("./pages/trainer/TrainerCompetencyDesk")); // A56
const StudentMobileCentre = lazy(() => import("./pages/student/StudentMobileCentre")); // A56
const StudentIntegrityCentre = lazy(() => import("./pages/student/StudentIntegrityCentre")); // A56
const TrainerIntegrityDesk = lazy(() => import("./pages/trainer/TrainerIntegrityDesk")); // A56
const TrainerLiveOps = lazy(() => import("./pages/trainer/TrainerLiveOps")); // A56
const StudentReadingShelf = lazy(() => import("./pages/student/StudentReadingShelf")); // A56
const StudentLiveCompanion = lazy(() => import("./pages/student/StudentLiveCompanion")); // A57
const StudentPathCoach = lazy(() => import("./pages/student/StudentPathCoach")); // A57
const StudentAiCompanion = lazy(() => import("./pages/student/StudentAiCompanion")); // A57
const TrainerPortfolioDesk = lazy(() => import("./pages/trainer/TrainerPortfolioDesk")); // A57
const TrainerPathDesk = lazy(() => import("./pages/trainer/TrainerPathDesk")); // A57
const TrainerAiControls = lazy(() => import("./pages/trainer/TrainerAiControls")); // A57
const TrainerAiStudio = lazy(() => import("./pages/trainer/TrainerAiStudio")); // A57
const AdminPathDesk = lazy(() => import("./pages/admin/AdminPathDesk")); // A57
const AdminAiOperations = lazy(() => import("./pages/admin/AdminAiOperations")); // A57
const AdminLibraryDesk = lazy(() => import("./pages/admin/AdminLibraryDesk")); // A57
const AdminIdentityDesk = lazy(() => import("./pages/admin/AdminIdentityDesk")); // A58
const AdminDataDesk = lazy(() => import("./pages/admin/AdminDataDesk")); // A58
const AdminContinuityDesk = lazy(() => import("./pages/admin/AdminContinuityDesk")); // A58
const StudentFiles = lazy(() => import("./pages/student/StudentFiles")); // A58
const TrainerFiles = lazy(() => import("./pages/trainer/TrainerFiles")); // A58
const AdminMyFiles = lazy(() => import("./pages/admin/AdminMyFiles")); // A58
const AdminFileGovernance = lazy(() => import("./pages/admin/AdminFileGovernance")); // A58
const StudentCourseFiles = lazy(() => import("./pages/student/StudentCourseFiles")); // A58
const TrainerCourseFiles = lazy(() => import("./pages/trainer/TrainerCourseFiles")); // A58
const StudentSecurityCentre = lazy(() => import("./pages/student/StudentSecurityCentre")); // A58
const StudentNotificationSettings = lazy(() => import("./pages/student/StudentNotificationSettings")); // A58
const TrainerSecurityCentre = lazy(() => import("./pages/trainer/TrainerSecurityCentre")); // A58
const TrainerPrivacyDesk = lazy(() => import("./pages/trainer/TrainerPrivacyDesk")); // A58
const TrainerNotificationSettings = lazy(() => import("./pages/trainer/TrainerNotificationSettings")); // A58
const TrainerMessageStudio = lazy(() => import("./pages/trainer/TrainerMessageStudio")); // A58
const AdminMySecurity = lazy(() => import("./pages/admin/AdminMySecurity")); // A58
const AdminMyPrivacy = lazy(() => import("./pages/admin/AdminMyPrivacy")); // A58
const AdminMyNotifications = lazy(() => import("./pages/admin/AdminMyNotifications")); // A58
const AdminMessageStudio = lazy(() => import("./pages/admin/AdminMessageStudio")); // A58
const AdminAccessDesk = lazy(() => import("./pages/admin/AdminAccessDesk")); // A58
const AdminPrivacyOffice = lazy(() => import("./pages/admin/AdminPrivacyOffice")); // A58
const AdminDeliveryDesk = lazy(() => import("./pages/admin/AdminDeliveryDesk")); // A58
const AdminFeedbackOffice = lazy(() => import("./pages/admin/AdminFeedbackOffice")); // A59
const AdminComplianceEvidence = lazy(() => import("./pages/admin/AdminComplianceEvidence")); // A59
const AdminRegulatoryRegister = lazy(() => import("./pages/admin/AdminRegulatoryRegister")); // A59
const AdminExaminerOffice = lazy(() => import("./pages/admin/AdminExaminerOffice")); // A59
const StudentMySettings = lazy(() => import("./pages/student/StudentMySettings")); // A60
const TrainerMySettings = lazy(() => import("./pages/trainer/TrainerMySettings")); // A60
const AdminMySettings = lazy(() => import("./pages/admin/AdminMySettings")); // A60
const AdminPlatformDesk = lazy(() => import("./pages/admin/AdminPlatformDesk")); // A60
const AdminExtensionsDesk = lazy(() => import("./pages/admin/AdminExtensionsDesk")); // A60
const AdminCustomiseDesk = lazy(() => import("./pages/admin/AdminCustomiseDesk")); // A60
const TrainerCourseStructure = lazy(() => import("./pages/trainer/TrainerCourseStructure")); // A60
const TrainerBuildKit = lazy(() => import("./pages/trainer/TrainerBuildKit")); // A60
const ExaminerEvidenceReview = lazy(() => import("./pages/admin/ExaminerEvidenceReview")); // A60
const StudentCurriculumDocs = lazy(() => import("./pages/student/StudentCurriculumDocs")); // A60
const StudentReassessments = lazy(() => import("./pages/student/StudentReassessments")); // A60
const TrainerReassessments = lazy(() => import("./pages/trainer/TrainerReassessments")); // A60
const AdminPerformanceDesk = lazy(() => import("./pages/admin/AdminPerformanceDesk")); // A60
const TrainerQuestionBank = lazy(() => import("./pages/trainer/TrainerQuestionBank")); // A61
const TrainerQuizStudio = lazy(() => import("./pages/trainer/TrainerQuizStudio")); // A61
const TrainerQualityDesk = lazy(() => import("./pages/trainer/TrainerQualityDesk")); // A61
const TrainerExamOffice = lazy(() => import("./pages/trainer/TrainerExamOffice")); // A61
const TrainerReportIncident = lazy(() => import("./pages/trainer/TrainerReportIncident")); // A61
const AdminQuestionBank = lazy(() => import("./pages/admin/AdminQuestionBank")); // A61
const AdminQualityDesk = lazy(() => import("./pages/admin/AdminQualityDesk")); // A61
const AdminExamOffice = lazy(() => import("./pages/admin/AdminExamOffice")); // A61
const AdminSecurityDesk = lazy(() => import("./pages/admin/AdminSecurityDesk")); // A61
const TrainerAiDesk = lazy(() => import("./pages/trainer/TrainerAiDesk")); // A62
const AdminAiDesk = lazy(() => import("./pages/admin/AdminAiDesk")); // A62
const AdminReleaseDesk = lazy(() => import("./pages/admin/AdminReleaseDesk")); // A62
const AdminDeveloperDesk = lazy(() => import("./pages/admin/AdminDeveloperDesk")); // A62
const AdminDiscussionDesk = lazy(() => import("./pages/admin/AdminDiscussionDesk")); // A62
const StudentDiscussionDesk = lazy(() => import("./pages/student/StudentDiscussionDesk")); // A62
const AdminAdministrationDesk = lazy(() => import("./pages/admin/AdminAdministrationDesk")); // A62
const TrainerAuthoringStudio = lazy(() => import("./pages/trainer/TrainerAuthoringStudio")); // A62
const AdminAuthoringStudio = lazy(() => import("./pages/admin/AdminAuthoringStudio")); // A62
const StudentAcceptanceTesting = lazy(() => import("./pages/student/StudentAcceptanceTesting")); // A62
const TrainerAcceptanceTesting = lazy(() => import("./pages/trainer/TrainerAcceptanceTesting")); // A62
const AdminTestingDesk = lazy(() => import("./pages/admin/AdminTestingDesk")); // A62
const AdminDataGovernance = lazy(() => import("./pages/admin/AdminDataGovernance")); // A60
const AdminReportsHub = lazy(() => import("./pages/admin/AdminReportsHub")); // A60
const AdminExportDesk = lazy(() => import("./pages/admin/AdminExportDesk")); // A60
const StudentMyData = lazy(() => import("./pages/student/StudentMyData")); // A60
const ExaminerPortal = lazy(() => import("./pages/admin/ExaminerPortal")); // A59
const AdminWellbeingDesk = lazy(() => import("./pages/admin/AdminWellbeingDesk")); // A59
const AdminHelpOffice = lazy(() => import("./pages/admin/AdminHelpOffice")); // A59
const AdminHelpCentre = lazy(() => import("./pages/admin/AdminHelpCentre")); // A59
const TrainerHelpCentre = lazy(() => import("./pages/trainer/TrainerHelpCentre")); // A59
const AdminTrainingOffice = lazy(() => import("./pages/admin/AdminTrainingOffice")); // A59
const TrainerPracticeDesk = lazy(() => import("./pages/trainer/TrainerPracticeDesk")); // A59
const TrainerCourseCare = lazy(() => import("./pages/trainer/TrainerCourseCare")); // A59
const TrainerGradingDesk = lazy(() => import("./pages/trainer/TrainerGradingDesk")); // A59
const TrainerReadingLists = lazy(() => import("./pages/trainer/TrainerReadingLists")); // A56
const StudentStudyAids = lazy(() => import("./pages/student/StudentStudyAids")); // A55
const TrainerSelfDesk = lazy(() => import("./pages/trainer/TrainerSelfDesk")); // A52
const TrainerExamTools = lazy(() => import("./pages/trainer/TrainerExamTools")); // A52
const TrainerAttendanceDisputes = lazy(() => import("./pages/trainer/TrainerAttendanceDisputes")); // A52
const TrainerQuizBuilder = lazy(() => import("./pages/trainer/TrainerQuizBuilder"));
const TrainerLiveTeaching = lazy(() => import("./pages/trainer/TrainerLiveTeaching"));

const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const AdminAdmissions = lazy(() => import("./pages/admin/AdminAdmissions"));
const AdminStudents = lazy(() => import("./pages/admin/AdminStudents"));
const AdminFinance = lazy(() => import("./pages/admin/AdminFinance"));
const AdminCompliance = lazy(() => import("./pages/admin/AdminCompliance"));
const AdminTrainers = lazy(() => import("./pages/admin/AdminTrainers"));
const AdminExams = lazy(() => import("./pages/admin/AdminExams"));
const AdminGovernance = lazy(() => import("./pages/admin/AdminGovernance"));
const AdminRegulatoryReports = lazy(() => import("./pages/admin/AdminRegulatoryReports"));
const AdminIntegrity = lazy(() => import("./pages/admin/AdminIntegrity"));
const AdminSupportAnalytics = lazy(() => import("./pages/admin/AdminSupportAnalytics")); // A28
const AdminSyncContract = lazy(() => import("./pages/admin/AdminSyncContract")); // A29
const AdminGraduation = lazy(() => import("./pages/admin/AdminGraduation"));
const AdminAcademicStatistics = lazy(() => import("./pages/admin/AdminAcademicStatistics"));
const AdminQualificationRegister = lazy(() => import("./pages/admin/AdminQualificationRegister"));
const AdminLedger = lazy(() => import("./pages/admin/AdminLedger"));
const AdminReceivablePayable = lazy(() => import("./pages/admin/AdminReceivablePayable"));
const AdminInstallments = lazy(() => import("./pages/admin/AdminInstallments"));
const AdminBudgets = lazy(() => import("./pages/admin/AdminBudgets"));
const AdminInventory = lazy(() => import("./pages/admin/AdminInventory"));
const AdminFinancialPlanning = lazy(() => import("./pages/admin/AdminFinancialPlanning"));
const AdminStaff = lazy(() => import("./pages/admin/AdminStaff"));
const AdminAcademicCalendar = lazy(() => import("./pages/admin/AdminAcademicCalendar"));
const AdminTimetableManagement = lazy(() => import("./pages/admin/AdminTimetableManagement"));
const AdminCommunication = lazy(() => import("./pages/admin/AdminCommunication"));
const AdminPermissionAudit = lazy(() => import("./pages/admin/AdminPermissionAudit"));
const AdminSecurity = lazy(() => import("./pages/admin/AdminSecurity"));
const AdminReports = lazy(() => import("./pages/admin/AdminReports"));
const AdminAiAssistant = lazy(() => import("./pages/admin/AdminAiAssistant"));
const AdminAiGovernance = lazy(() => import("./pages/admin/AdminAiGovernance"));
const AdminLibraryAdmin = lazy(() => import("./pages/admin/AdminLibraryAdmin"));
const AdminKuccps = lazy(() => import("./pages/admin/AdminKuccps"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers"));
const AdminAuditLog = lazy(() => import("./pages/admin/AdminAuditLog"));
const AdminOperations = lazy(() => import("./pages/admin/AdminOperations")); // Batch 67
const AdminInsights = lazy(() => import("./pages/admin/AdminInsights")); // Batch 68
const AdminSettings = lazy(() => import("./pages/admin/AdminSettings")); // Batch 69
const NotificationCentre = lazy(() => import("./pages/NotificationCentre")); // Batch 70
const StudentAccount = lazy(() => import("./pages/student/StudentAccount")); // Batch 68
const StudentRecord = lazy(() => import("./pages/student/StudentRecord")); // Batch 74
const AdminCurriculum = lazy(() => import("./pages/admin/AdminCurriculum"));
const AdminCourses = lazy(() => import("./pages/admin/AdminCourses"));
const AdminCommandCentre = lazy(() => import("./pages/admin/AdminCommandCentre"));
const AdminLibrary = lazy(() => import("./pages/admin/AdminLibrary"));
const AdminAppeals = lazy(() => import("./pages/admin/AdminAppeals"));
const AdminRpl = lazy(() => import("./pages/admin/AdminRpl"));
const AdminAnalyticsCompare = lazy(() => import("./pages/admin/AdminAnalyticsCompare")); // A31 ANA
const AdminAuditPacks = lazy(() => import("./pages/admin/AdminAuditPacks")); // A31 REG
const AdminSupportWorkflow = lazy(() => import("./pages/admin/AdminSupportWorkflow")); // A31 SUP
const AdminCompetencyMap = lazy(() => import("./pages/admin/AdminCompetencyMap")); // A31 CMP
const AdminAccessScope = lazy(() => import("./pages/admin/AdminAccessScope")); // A31 ACL
const AdminEnrolmentOps = lazy(() => import("./pages/admin/AdminEnrolmentOps")); // A32 ENR
const AdminExamOps = lazy(() => import("./pages/admin/AdminExamOps")); // A32 EXM
const AdminAccessOps = lazy(() => import("./pages/admin/AdminAccessOps")); // A32 ACL
const AdminGradeOps = lazy(() => import("./pages/admin/AdminGradeOps")); // A32 GRD
const AdminAttendanceOps = lazy(() => import("./pages/admin/AdminAttendanceOps")); // A32 ATT
const AdminRegistryOps = lazy(() => import("./pages/admin/AdminRegistryOps")); // A33 registry
const AdminCertificateOps = lazy(() => import("./pages/admin/AdminCertificateOps")); // A32 CER
const AdminInstitutionConfig = lazy(() => import("./pages/admin/AdminInstitutionConfig")); // A31 EXTN016/018
const WorkplaceAssignmentsStaff = lazy(() => import("./pages/trainer/WorkplaceAssignmentsStaff")); // A31 CBA005
const StudentWorkplaceAssignments = lazy(() => import("./pages/student/StudentWorkplaceAssignments")); // A31 CBA005
const AdminComplaints = lazy(() => import("./pages/admin/AdminComplaints"));
const AdminDepartments = lazy(() => import("./pages/admin/AdminDepartments"));
const AdminFeeStructure = lazy(() => import("./pages/admin/AdminFeeStructure"));
const AdminResearch = lazy(() => import("./pages/admin/AdminResearch"));
const AdminProcurement = lazy(() => import("./pages/admin/AdminProcurement"));
const AdminCorrectiveActions = lazy(() => import("./pages/admin/AdminCorrectiveActions"));
const AdminQualityReviews = lazy(() => import("./pages/admin/AdminQualityReviews")); // A18
const AdminExaminers = lazy(() => import("./pages/admin/AdminExaminers")); // A18
const ExaminerWorkspace = lazy(() => import("./pages/admin/ExaminerWorkspace")); // A18
const AdminEnrolmentRequests = lazy(() => import("./pages/admin/AdminEnrolmentRequests")); // A18
const AdminAccessReview = lazy(() => import("./pages/admin/AdminAccessReview")); // A19
const AdminComplianceMapping = lazy(() => import("./pages/admin/AdminComplianceMapping")); // A18
const AdminSupportTickets = lazy(() => import("./pages/admin/AdminSupportTickets"));
const AdminDocuments = lazy(() => import("./pages/admin/AdminDocuments"));
const AdminQaGovernance = lazy(() => import("./pages/admin/AdminQaGovernance"));
const AdminAssignmentModeration = lazy(() => import("./pages/admin/AdminAssignmentModeration"));
const AdminLearningPaths = lazy(() => import("./pages/admin/AdminLearningPaths"));
const AdminCourseEvaluations = lazy(() => import("./pages/admin/AdminCourseEvaluations"));
const AdminContentCatalogue = lazy(() => import("./pages/admin/AdminContentCatalogue")); // A26
const AdminInternalAudits = lazy(() => import("./pages/admin/AdminInternalAudits"));
const AdminRegistry = lazy(() => import("./pages/admin/AdminRegistry"));
const AdminResultsApproval = lazy(() => import("./pages/admin/AdminResultsApproval"));
const AdminDataExport = lazy(() => import("./pages/admin/AdminDataExport"));
const AdminDataImport = lazy(() => import("./pages/admin/AdminDataImport"));
const AdminExamSecurity = lazy(() => import("./pages/admin/AdminExamSecurity"));
const AdminIntegrations = lazy(() => import("./pages/admin/AdminIntegrations"));
const AdminVirtualLab = lazy(() => import("./pages/admin/AdminVirtualLab"));
const AdminReleaseOps = lazy(() => import("./pages/admin/AdminReleaseOps")); // A41 REL
const SearchPage = lazy(() => import("./pages/shared/Search")); // A41 SRCH
const AdminKnowledgeBase = lazy(() => import("./pages/admin/AdminKnowledgeBase"));
const AdminNotifications = lazy(() => import("./pages/admin/AdminNotifications"));
const AdminProgrammeAccreditation = lazy(() => import("./pages/admin/AdminProgrammeAccreditation"));
const AdminRolePermissions = lazy(() => import("./pages/admin/AdminRolePermissions"));
const AdminSemesters = lazy(() => import("./pages/admin/AdminSemesters"));
const AdminSimilarityChecking = lazy(() => import("./pages/admin/AdminSimilarityChecking"));
const AdminCreditTransfer = lazy(() => import("./pages/admin/AdminCreditTransfer"));
const AdminWorkflows = lazy(() => import("./pages/admin/AdminWorkflows"));
const AdminInstitutionalAnalytics = lazy(() => import("./pages/admin/AdminInstitutionalAnalytics"));
const AdminDecisionCentre = lazy(() => import("./pages/admin/AdminDecisionCentre"));

const EmployerDashboard = lazy(() => import("./pages/employer/EmployerDashboard"));
const EmployerPostings = lazy(() => import("./pages/employer/EmployerPostings"));
const EmployerPlacements = lazy(() => import("./pages/employer/EmployerPlacements"));

const AlumniDashboard = lazy(() => import("./pages/alumni/AlumniDashboard"));
const AdminReliabilityDesk = lazy(() => import("./pages/admin/AdminReliabilityDesk")); // A63
const AdminAccessibilityDesk = lazy(() => import("./pages/admin/AdminAccessibilityDesk")); // A63
const TrainerAccessibilityDesk = lazy(() => import("./pages/trainer/TrainerAccessibilityDesk")); // A63
const StudentAccessibilityDesk = lazy(() => import("./pages/student/StudentAccessibilityDesk")); // A63
const AdminOnboardingDesk = lazy(() => import("./pages/admin/AdminOnboardingDesk")); // A63
const TrainerOnboardingDesk = lazy(() => import("./pages/trainer/TrainerOnboardingDesk")); // A63
const StudentOnboardingDesk = lazy(() => import("./pages/student/StudentOnboardingDesk")); // A63
const AdminIntegrityDesk = lazy(() => import("./pages/admin/AdminIntegrityDesk")); // A63
const StudentIntegrityDesk = lazy(() => import("./pages/student/StudentIntegrityDesk")); // A63
const AdminSupportDesk = lazy(() => import("./pages/admin/AdminSupportDesk")); // A63
const AdminGamificationDesk = lazy(() => import("./pages/admin/AdminGamificationDesk")); // A63
const TrainerGamificationDesk = lazy(() => import("./pages/trainer/TrainerGamificationDesk")); // A63
const StudentGamificationDesk = lazy(() => import("./pages/student/StudentGamificationDesk")); // A63
const AdminAiTrustDesk = lazy(() => import("./pages/admin/AdminAiTrustDesk")); // A63
const TrainerAiTrustDesk = lazy(() => import("./pages/trainer/TrainerAiTrustDesk")); // A63
const StudentAiTrustDesk = lazy(() => import("./pages/student/StudentAiTrustDesk")); // A63
const AdminSearchDesk = lazy(() => import("./pages/admin/AdminSearchDesk")); // A63
const TrainerSearchDesk = lazy(() => import("./pages/trainer/TrainerSearchDesk")); // A63
const StudentSearchDesk = lazy(() => import("./pages/student/StudentSearchDesk")); // A63
const TrainerHonestAssessmentDesk = lazy(() => import("./pages/trainer/TrainerHonestAssessmentDesk")); // A63
const AdminLiveControlDesk = lazy(() => import("./pages/admin/AdminLiveControlDesk")); // A63
const TrainerLiveControlDesk = lazy(() => import("./pages/trainer/TrainerLiveControlDesk")); // A63
const AdminAssignmentsDesk = lazy(() => import("./pages/admin/AdminAssignmentsDesk")); // A64
const TrainerAssignmentsDesk = lazy(() => import("./pages/trainer/TrainerAssignmentsDesk")); // A64
const StudentCourseworkDesk = lazy(() => import("./pages/student/StudentCourseworkDesk")); // A64
const StudentMobileDesk = lazy(() => import("./pages/student/StudentMobileDesk")); // A64
const TrainerMobileTools = lazy(() => import("./pages/trainer/TrainerMobileTools")); // A64
const AdminMobileOpsDesk = lazy(() => import("./pages/admin/AdminMobileOpsDesk")); // A64
const AdminLabDesk = lazy(() => import("./pages/admin/AdminLabDesk")); // A64
const TrainerLabDesk = lazy(() => import("./pages/trainer/TrainerLabDesk")); // A64
const StudentLabDesk = lazy(() => import("./pages/student/StudentLabDesk")); // A64
const AdminFilesDesk = lazy(() => import("./pages/admin/AdminFilesDesk")); // A64
const TrainerFilesDesk = lazy(() => import("./pages/trainer/TrainerFilesDesk")); // A64
const StudentFilesDesk = lazy(() => import("./pages/student/StudentFilesDesk")); // A64
const AdminQaPeerDesk = lazy(() => import("./pages/admin/AdminQaPeerDesk")); // A64
const TrainerQaPeerDesk = lazy(() => import("./pages/trainer/TrainerQaPeerDesk")); // A64
const AdminEnrolmentDesk = lazy(() => import("./pages/admin/AdminEnrolmentDesk")); // A64
const StudentEnrolmentDesk = lazy(() => import("./pages/student/StudentEnrolmentDesk")); // A64
const AdminAppealsOffice = lazy(() => import("./pages/admin/AdminAppealsOffice")); // A64
const TrainerAppealsHelp = lazy(() => import("./pages/trainer/TrainerAppealsHelp")); // A64
const StudentAppealsHelp = lazy(() => import("./pages/student/StudentAppealsHelp")); // A64
const AdminGradingOffice = lazy(() => import("./pages/admin/AdminGradingOffice")); // A64
const TrainerGradingTools = lazy(() => import("./pages/trainer/TrainerGradingTools")); // A64
const StudentConsiderationDesk = lazy(() => import("./pages/student/StudentConsiderationDesk")); // A64
const AdminAttendanceOffice = lazy(() => import("./pages/admin/AdminAttendanceOffice")); // A64
const TrainerAttendanceTools = lazy(() => import("./pages/trainer/TrainerAttendanceTools")); // A64
const StudentMyAttendance = lazy(() => import("./pages/student/StudentMyAttendance")); // A64
const AdminCertificateOffice = lazy(() => import("./pages/admin/AdminCertificateOffice")); // A64
const TrainerCertificateTools = lazy(() => import("./pages/trainer/TrainerCertificateTools")); // A64
const StudentMyCertificates = lazy(() => import("./pages/student/StudentMyCertificates")); // A64
const AdminSkillsPractice = lazy(() => import("./pages/admin/AdminSkillsPractice")); // A64
const TrainerSkillsPractice = lazy(() => import("./pages/trainer/TrainerSkillsPractice")); // A64
const StudentSkillsPractice = lazy(() => import("./pages/student/StudentSkillsPractice")); // A64
const AdminExamSecurityDesk = lazy(() => import("./pages/admin/AdminExamSecurityDesk")); // A64
const TrainerExamDayTools = lazy(() => import("./pages/trainer/TrainerExamDayTools")); // A64
const AdminCompetencyCurriculum = lazy(() => import("./pages/admin/AdminCompetencyCurriculum")); // A64
const TrainerCompetencyCurriculum = lazy(() => import("./pages/trainer/TrainerCompetencyCurriculum")); // A64
const StudentMyCompetence = lazy(() => import("./pages/student/StudentMyCompetence")); // A64
const TrainerLiveClassTools = lazy(() => import("./pages/trainer/TrainerLiveClassTools")); // A64
const StudentLiveClassHelp = lazy(() => import("./pages/student/StudentLiveClassHelp")); // A64
const AdminLiveClassTools = lazy(() => import("./pages/admin/AdminLiveClassTools")); // A64
const AdminSimulationLabs = lazy(() => import("./pages/admin/AdminSimulationLabs")); // A64
const TrainerSimulationLabs = lazy(() => import("./pages/trainer/TrainerSimulationLabs")); // A64
const StudentSimulationLabs = lazy(() => import("./pages/student/StudentSimulationLabs")); // A64
const AdminExamBankDesk = lazy(() => import("./pages/admin/AdminExamBankDesk")); // A65
const TrainerExamBankDesk = lazy(() => import("./pages/trainer/TrainerExamBankDesk")); // A65
const StudentSitExamDesk = lazy(() => import("./pages/student/StudentSitExamDesk")); // A65
const AdminLibraryWorkbench = lazy(() => import("./pages/admin/AdminLibraryWorkbench")); // A65
const TrainerLibraryWorkbench = lazy(() => import("./pages/trainer/TrainerLibraryWorkbench")); // A65
const AdminPracticalOffice = lazy(() => import("./pages/admin/AdminPracticalOffice")); // A65
const TrainerPracticalDesk = lazy(() => import("./pages/trainer/TrainerPracticalDesk")); // A65
const AdminFeedbackQualityDesk = lazy(() => import("./pages/admin/AdminFeedbackQualityDesk")); // A65
const TrainerFeedbackDesk = lazy(() => import("./pages/trainer/TrainerFeedbackDesk")); // A65
const StudentGiveFeedback = lazy(() => import("./pages/student/StudentGiveFeedback")); // A65
const AdminUsabilityDesk = lazy(() => import("./pages/admin/AdminUsabilityDesk")); // A65
const TrainerMyReportsDesk = lazy(() => import("./pages/trainer/TrainerMyReportsDesk")); // A65
const StudentMyReportsDesk = lazy(() => import("./pages/student/StudentMyReportsDesk")); // A65
const AdminCalendarDesk = lazy(() => import("./pages/admin/AdminCalendarDesk")); // A65
const TrainerCalendarDesk = lazy(() => import("./pages/trainer/TrainerCalendarDesk")); // A65
const StudentStudyPlanner = lazy(() => import("./pages/student/StudentStudyPlanner")); // A65
const AdminAnalyticsTrustDesk = lazy(() => import("./pages/admin/AdminAnalyticsTrustDesk")); // A65
const TrainerAnalyticsDesk = lazy(() => import("./pages/trainer/TrainerAnalyticsDesk")); // A65
const AdminAccessOpsDesk = lazy(() => import("./pages/admin/AdminAccessOpsDesk")); // A65
const AdminSecurityPrivacyDesk = lazy(() => import("./pages/admin/AdminSecurityPrivacyDesk")); // A65
const StudentMyLearningDesk = lazy(() => import("./pages/student/StudentMyLearningDesk")); // A65
const TrainerTeachingPracticeDesk = lazy(() => import("./pages/trainer/TrainerTeachingPracticeDesk")); // A65
const AdminTrainerOversightDesk = lazy(() => import("./pages/admin/AdminTrainerOversightDesk")); // A65
const StudentSupportHelpDesk = lazy(() => import("./pages/student/StudentSupportHelpDesk")); // A65
const AdminLearnerSupportDesk = lazy(() => import("./pages/admin/AdminLearnerSupportDesk")); // A65
const TrainerLearnerSupportDesk = lazy(() => import("./pages/trainer/TrainerLearnerSupportDesk")); // A65
const AdminCertificateOfficeDesk = lazy(() => import("./pages/admin/AdminCertificateOfficeDesk")); // A65
const AdminAiOversightDesk = lazy(() => import("./pages/admin/AdminAiOversightDesk")); // A65
const TrainerAiOversightDesk = lazy(() => import("./pages/trainer/TrainerAiOversightDesk")); // A65
const AdminBackupSchedulesDesk = lazy(() => import("./pages/admin/AdminBackupSchedulesDesk")); // A65
const AdminMessagesAlertsDesk = lazy(() => import("./pages/admin/AdminMessagesAlertsDesk")); // A65
const TrainerMessagesAlertsDesk = lazy(() => import("./pages/trainer/TrainerMessagesAlertsDesk")); // A65
const AdminProctoringDesk = lazy(() => import("./pages/admin/AdminProctoringDesk")); // A65
const StudentProctoredExamDesk = lazy(() => import("./pages/student/StudentProctoredExamDesk")); // A65
const TrainerPortfolioReviewDesk = lazy(() => import("./pages/trainer/TrainerPortfolioReviewDesk")); // A65
const AdminPortfolioReviewDesk = lazy(() => import("./pages/admin/AdminPortfolioReviewDesk")); // A65
const StudentPortfolioCareDesk = lazy(() => import("./pages/student/StudentPortfolioCareDesk")); // A65
const AdminInstitutionalReportsDesk = lazy(() => import("./pages/admin/AdminInstitutionalReportsDesk")); // A65
const AdminSecurityResilienceDesk = lazy(() => import("./pages/admin/AdminSecurityResilienceDesk")); // A65
const TrainerCourseWorkbench = lazy(() => import("./pages/trainer/TrainerCourseWorkbench")); // A65
const AdminContentReviewDesk = lazy(() => import("./pages/admin/AdminContentReviewDesk")); // A65
const StudentHandInAndGroupsDesk = lazy(() => import("./pages/student/StudentHandInAndGroupsDesk")); // A65
const AdminCourseLifecycleDesk = lazy(() => import("./pages/admin/AdminCourseLifecycleDesk")); // A65
const StudentMyResearchDesk = lazy(() => import("./pages/student/StudentMyResearchDesk")); // A65
const TrainerMyResearchDesk = lazy(() => import("./pages/trainer/TrainerMyResearchDesk")); // A65
const AdminResearchOfficeDesk = lazy(() => import("./pages/admin/AdminResearchOfficeDesk")); // A65
const AdminEarlyWarningModelDesk = lazy(() => import("./pages/admin/AdminEarlyWarningModelDesk")); // A65
const TrainerEarlyWarningScoresDesk = lazy(() => import("./pages/trainer/TrainerEarlyWarningScoresDesk")); // A65
const AdminRoleDashboardsDesk = lazy(() => import("./pages/admin/AdminRoleDashboardsDesk")); // A65
const TrainerRoleDashboardsDesk = lazy(() => import("./pages/trainer/TrainerRoleDashboardsDesk")); // A65
const AdminCompetencyCatalogueDesk = lazy(() => import("./pages/admin/AdminCompetencyCatalogueDesk")); // A65
const TrainerCompetencyRecordsDesk = lazy(() => import("./pages/trainer/TrainerCompetencyRecordsDesk")); // A65
const AdminComplianceEvidenceDesk = lazy(() => import("./pages/admin/AdminComplianceEvidenceDesk")); // A65
const AdminPathRulesDesk = lazy(() => import("./pages/admin/AdminPathRulesDesk")); // A65
const StudentMyPathHelpDesk = lazy(() => import("./pages/student/StudentMyPathHelpDesk")); // A65
const AdminQualityReviewCasesDesk = lazy(() => import("./pages/admin/AdminQualityReviewCasesDesk")); // A65
const AdminAttendanceCasesDesk = lazy(() => import("./pages/admin/AdminAttendanceCasesDesk")); // A65
const TrainerAttendanceCasesDesk = lazy(() => import("./pages/trainer/TrainerAttendanceCasesDesk")); // A65
const StudentAttendanceDisputesDesk = lazy(() => import("./pages/student/StudentAttendanceDisputesDesk")); // A65
const AdminQuestionQualityDesk = lazy(() => import("./pages/admin/AdminQuestionQualityDesk")); // A65
const TrainerQuestionQualityDesk = lazy(() => import("./pages/trainer/TrainerQuestionQualityDesk")); // A65
const AdminSecurityScansPrivacyDesk = lazy(() => import("./pages/admin/AdminSecurityScansPrivacyDesk")); // A65
const AdminDataOwnershipDesk = lazy(() => import("./pages/admin/AdminDataOwnershipDesk")); // A65
const AdminFileOperationsDesk = lazy(() => import("./pages/admin/AdminFileOperationsDesk")); // A65
const TrainerFileOperationsDesk = lazy(() => import("./pages/trainer/TrainerFileOperationsDesk")); // A65
const AdminExtensionToolsDesk = lazy(() => import("./pages/admin/AdminExtensionToolsDesk")); // A65
const TrainerQuizQuestionToolsDesk = lazy(() => import("./pages/trainer/TrainerQuizQuestionToolsDesk")); // A65
const TrainerAssignmentReleaseDesk = lazy(() => import("./pages/trainer/TrainerAssignmentReleaseDesk")); // A65
const StudentAssignmentTextHandInDesk = lazy(() => import("./pages/student/StudentAssignmentTextHandInDesk")); // A65
const AdminPolicyComplianceDesk = lazy(() => import("./pages/admin/AdminPolicyComplianceDesk")); // A65
const AdminRegistrarActionsDesk = lazy(() => import("./pages/admin/AdminRegistrarActionsDesk")); // A65
const AdminInstitutionalOversightDesk = lazy(() => import("./pages/admin/AdminInstitutionalOversightDesk")); // A65
const AdminCredentialsDesk = lazy(() => import("./pages/admin/AdminCredentialsDesk")); // A65
const AdminKnowledgeSourcesDesk = lazy(() => import("./pages/admin/AdminKnowledgeSourcesDesk")); // A65
const TrainerKnowledgeSourcesDesk = lazy(() => import("./pages/trainer/TrainerKnowledgeSourcesDesk")); // A65
const StudentMyDocumentsDesk = lazy(() => import("./pages/student/StudentMyDocumentsDesk")); // A65
const AdminLibraryStaffDesk = lazy(() => import("./pages/admin/AdminLibraryStaffDesk")); // A65
const StudentMyReadingDesk = lazy(() => import("./pages/student/StudentMyReadingDesk")); // A65
const TrainerMyReadingDesk = lazy(() => import("./pages/trainer/TrainerMyReadingDesk")); // A65
const TrainerCourseExtrasDesk = lazy(() => import("./pages/trainer/TrainerCourseExtrasDesk")); // A65
const StudentCourseExtrasDesk = lazy(() => import("./pages/student/StudentCourseExtrasDesk")); // A65
const StudentMyExamDayDesk = lazy(() => import("./pages/student/StudentMyExamDayDesk")); // A65
const AdminExamDayOfficeDesk = lazy(() => import("./pages/admin/AdminExamDayOfficeDesk")); // A65
const TrainerExamDayOfficeDesk = lazy(() => import("./pages/trainer/TrainerExamDayOfficeDesk")); // A65
const AdminSupportActionsDesk = lazy(() => import("./pages/admin/AdminSupportActionsDesk")); // A65
const TrainerReferralsDesk = lazy(() => import("./pages/trainer/TrainerReferralsDesk")); // A65
const AdminKuccpsCodesDesk = lazy(() => import("./pages/admin/AdminKuccpsCodesDesk")); // A65
const AdminBooksOfAccountDesk = lazy(() => import("./pages/admin/AdminBooksOfAccountDesk")); // A65
const AdminMediaLibraryDesk = lazy(() => import("./pages/admin/AdminMediaLibraryDesk")); // A65
const TrainerMediaLibraryDesk = lazy(() => import("./pages/trainer/TrainerMediaLibraryDesk")); // A65
const AdminRegulatorReturnsDesk = lazy(() => import("./pages/admin/AdminRegulatorReturnsDesk")); // A65
const AdminScheduledReportsDesk = lazy(() => import("./pages/admin/AdminScheduledReportsDesk")); // A65
const TrainerReportsActivityDesk = lazy(() => import("./pages/trainer/TrainerReportsActivityDesk")); // A65
const StudentMyLearningRecordDesk = lazy(() => import("./pages/student/StudentMyLearningRecordDesk")); // A65
const TrainerGradeBoundariesDesk = lazy(() => import("./pages/trainer/TrainerGradeBoundariesDesk")); // A65
const AdminGradeBoundariesDesk = lazy(() => import("./pages/admin/AdminGradeBoundariesDesk")); // A65
const StudentMyReviewRulesDesk = lazy(() => import("./pages/student/StudentMyReviewRulesDesk")); // A65
const AdminExaminerTrailDesk = lazy(() => import("./pages/admin/AdminExaminerTrailDesk")); // A65
const AdminExaminerExportDesk = lazy(() => import("./pages/admin/AdminExaminerExportDesk")); // A65
const AdminPeopleLookupDesk = lazy(() => import("./pages/admin/AdminPeopleLookupDesk")); // A65
const TrainerInsightDesk = lazy(() => import("./pages/trainer/TrainerInsightDesk")); // A65
const AdminResultApprovalWatchDesk = lazy(() => import("./pages/admin/AdminResultApprovalWatchDesk")); // A65
const AdminBadgeStudioDesk66Page = lazy(() => import("./pages/admin/AdminBadgeStudioDesk66Page")); // A66
const TrainerBadgeAwardDesk66Page = lazy(() => import("./pages/trainer/TrainerBadgeAwardDesk66Page")); // A66
const AdminPathViewerDesk66Page = lazy(() => import("./pages/admin/AdminPathViewerDesk66Page")); // A66
const TrainerPathViewerDesk66Page = lazy(() => import("./pages/trainer/TrainerPathViewerDesk66Page")); // A66
const StudentMyPathsDesk66Page = lazy(() => import("./pages/student/StudentMyPathsDesk66Page")); // A66
const TrainerPeerThreadsDesk66Page = lazy(() => import("./pages/trainer/TrainerPeerThreadsDesk66Page")); // A66
const StudentMyPeerReviewsDesk66Page = lazy(() => import("./pages/student/StudentMyPeerReviewsDesk66Page")); // A66
const AdminFinanceStoresDesk66Page = lazy(() => import("./pages/admin/AdminFinanceStoresDesk66Page")); // A66
const AdminEventsPublishDesk66Page = lazy(() => import("./pages/admin/AdminEventsPublishDesk66Page")); // A66
const StudentCampusEventsDesk66Page = lazy(() => import("./pages/student/StudentCampusEventsDesk66Page")); // A66
const AdminAuditPermissionsDesk66Page = lazy(() => import("./pages/admin/AdminAuditPermissionsDesk66Page")); // A66
const TrainerIntegrityCasesDesk66Page = lazy(() => import("./pages/trainer/TrainerIntegrityCasesDesk66Page")); // A66
const AdminOralReviewDesk66Page = lazy(() => import("./pages/admin/AdminOralReviewDesk66Page")); // A66
const TrainerOralReviewDesk66Page = lazy(() => import("./pages/trainer/TrainerOralReviewDesk66Page")); // A66
const TrainerTeachingChecksDesk66Page = lazy(() => import("./pages/trainer/TrainerTeachingChecksDesk66Page")); // A66
const AdminSupportQueueDesk66Page = lazy(() => import("./pages/admin/AdminSupportQueueDesk66Page")); // A66
const StudentStudyRecordDesk66Page = lazy(() => import("./pages/student/StudentStudyRecordDesk66Page")); // A66
const StudentStudentExtrasDesk66Page = lazy(() => import("./pages/student/StudentStudentExtrasDesk66Page")); // A66
const StudentRplTrackDesk66Page = lazy(() => import("./pages/student/StudentRplTrackDesk66Page")); // A66
const TrainerEmbedsDesk66Page = lazy(() => import("./pages/trainer/TrainerEmbedsDesk66Page")); // A66
const StudentPrivacyRegisterDesk66Page = lazy(() => import("./pages/student/StudentPrivacyRegisterDesk66Page")); // A66
const AdminPrivacyRegisterDesk66Page = lazy(() => import("./pages/admin/AdminPrivacyRegisterDesk66Page")); // A66
const StudentHelpAnswersDesk66Page = lazy(() => import("./pages/student/StudentHelpAnswersDesk66Page")); // A66
const TrainerHelpAnswersDesk66Page = lazy(() => import("./pages/trainer/TrainerHelpAnswersDesk66Page")); // A66
const AdminLifecycleDesk66Page = lazy(() => import("./pages/admin/AdminLifecycleDesk66Page")); // A66
const AdminReportHubDesk66Page = lazy(() => import("./pages/admin/AdminReportHubDesk66Page")); // A66
const AdminExportJobsDesk66Page = lazy(() => import("./pages/admin/AdminExportJobsDesk66Page")); // A66
const AdminMigrationDesk66Page = lazy(() => import("./pages/admin/AdminMigrationDesk66Page")); // A66
const AdminSnapshotsDesk66Page = lazy(() => import("./pages/admin/AdminSnapshotsDesk66Page")); // A66
const TrainerSnapshotsDesk66Page = lazy(() => import("./pages/trainer/TrainerSnapshotsDesk66Page")); // A66
const AdminPlacementMatchesDesk66Page = lazy(() => import("./pages/admin/AdminPlacementMatchesDesk66Page")); // A66
const B7OfficialTimetableDeskPage = lazy(() => import("./pages/admin/B7OfficialTimetableDeskPage")); // B7 tvc
const B7FinanceAccessDeskPage = lazy(() => import("./pages/admin/B7FinanceAccessDeskPage")); // B7 tvc
const B7OdelStandardsDeskPage = lazy(() => import("./pages/admin/B7OdelStandardsDeskPage")); // B7 tvc
const B7AssessmentBodiesDeskPage = lazy(() => import("./pages/admin/B7AssessmentBodiesDeskPage")); // B7 tvc
const B7StudentEqualityPage = lazy(() => import("./pages/student/B7StudentEqualityPage")); // B7 qa
const B7TrainerObservationsPage = lazy(() => import("./pages/trainer/B7TrainerObservationsPage")); // B7 qa
const B7EqualityMonitoringPage = lazy(() => import("./pages/admin/B7EqualityMonitoringPage")); // B7 qa
const B7QualityAssuranceDeskPage = lazy(() => import("./pages/admin/B7QualityAssuranceDeskPage")); // B7 qa
const B7StudentSupportPlanPage = lazy(() => import("./pages/student/B7StudentSupportPlanPage")); // B7 cnl
const B7WellbeingReportingDeskPage = lazy(() => import("./pages/admin/B7WellbeingReportingDeskPage")); // B7 cnl
const B7CounsellingCaseworkDeskPage = lazy(() => import("./pages/admin/B7CounsellingCaseworkDeskPage")); // B7 cnl
const B7TrainerAssessmentsPage = lazy(() => import("./pages/trainer/B7TrainerAssessmentsPage")); // B7 att
const B7AttachmentAssuranceDeskPage = lazy(() => import("./pages/admin/B7AttachmentAssuranceDeskPage")); // B7 att
const B6EmployerAgreementPage = lazy(() => import("./pages/employer/B6EmployerAgreementPage")); // B6 att
const B6StudentAgreementPage = lazy(() => import("./pages/student/B6StudentAgreementPage")); // B6 att
const B6AttachmentDeskPage = lazy(() => import("./pages/admin/B6AttachmentDeskPage")); // B6 att
const B6QualityComplianceDeskPage = lazy(() => import("./pages/admin/B6QualityComplianceDeskPage")); // B6 qms
const B6IctSecurityDeskPage = lazy(() => import("./pages/admin/B6IctSecurityDeskPage")); // B6 ict
const B6DataProtectionDeskPage = lazy(() => import("./pages/admin/B6DataProtectionDeskPage")); // B6 dpr
const B6StudentPreferencesPage = lazy(() => import("./pages/student/B6StudentPreferencesPage")); // B6 eng
const B6StudentSurveysPage = lazy(() => import("./pages/student/B6StudentSurveysPage")); // B6 eng
const B6EmployerSharingPage = lazy(() => import("./pages/employer/B6EmployerSharingPage")); // B6 eng
const B6EmployerMessagesPage = lazy(() => import("./pages/employer/B6EmployerMessagesPage")); // B6 eng
const B6EmployerOpportunitiesPage = lazy(() => import("./pages/employer/B6EmployerOpportunitiesPage")); // B6 eng
const B6EmployerFeedbackPage = lazy(() => import("./pages/employer/B6EmployerFeedbackPage")); // B6 eng
const B6EmployerCompletionPage = lazy(() => import("./pages/employer/B6EmployerCompletionPage")); // B6 eng
const B6EmployerTraineesPage = lazy(() => import("./pages/employer/B6EmployerTraineesPage")); // B6 eng
const B6EmployerTeamPage = lazy(() => import("./pages/employer/B6EmployerTeamPage")); // B6 eng
const B6AlumniSurveysPage = lazy(() => import("./pages/alumni/B6AlumniSurveysPage")); // B6 eng
const B6AlumniPreferencesPage = lazy(() => import("./pages/alumni/B6AlumniPreferencesPage")); // B6 eng
const B6AlumniMessagesPage = lazy(() => import("./pages/alumni/B6AlumniMessagesPage")); // B6 eng
const B6AlumniCorrectionsPage = lazy(() => import("./pages/alumni/B6AlumniCorrectionsPage")); // B6 eng
const B6AlumniBoardPage = lazy(() => import("./pages/alumni/B6AlumniBoardPage")); // B6 eng
const B6AlumniProfilePage = lazy(() => import("./pages/alumni/B6AlumniProfilePage")); // B6 eng
const B6FeedbackStaffPage = lazy(() => import("./pages/admin/B6FeedbackStaffPage")); // B6 eng
const B6CompletionReviewPage = lazy(() => import("./pages/admin/B6CompletionReviewPage")); // B6 eng
const B6AlumniDeskPage = lazy(() => import("./pages/admin/B6AlumniDeskPage")); // B6 eng
const B6RetentionDeskPage = lazy(() => import("./pages/admin/B6RetentionDeskPage")); // B6 eng
const B6SharingDeskPage = lazy(() => import("./pages/admin/B6SharingDeskPage")); // B6 eng
const B6CommsDeskPage = lazy(() => import("./pages/admin/B6CommsDeskPage")); // B6 eng
const B6SurveyStudioPage = lazy(() => import("./pages/admin/B6SurveyStudioPage")); // B6 eng
const B5AttachmentDeskPage = lazy(() => import("./pages/admin/B5AttachmentDeskPage")); // B5 att
const B5ScholarshipCommitteePage = lazy(() => import("./pages/admin/B5ScholarshipCommitteePage")); // B5 std
const B5StudentScholarshipsPage = lazy(() => import("./pages/student/B5StudentScholarshipsPage")); // B5 std
const B5CommandInjectionPage = lazy(() => import("./pages/admin/B5CommandInjectionPage")); // B5 scr
const B5InspectionFindingsPage = lazy(() => import("./pages/admin/B5InspectionFindingsPage")); // B5 rin
const B5ControlTestingPage = lazy(() => import("./pages/admin/B5ControlTestingPage")); // B5 aud
const B4RootCausePage = lazy(() => import("./pages/admin/B4RootCausePage")); // B4 qa
const B4ResourceRequestsPage = lazy(() => import("./pages/admin/B4ResourceRequestsPage")); // B4 hod
const B4ExecDepartmentSpendPage = lazy(() => import("./pages/admin/B4ExecDepartmentSpendPage")); // B4 executive
const B4ContractChecksPage = lazy(() => import("./pages/admin/B4ContractChecksPage")); // B4 dpr
const B4NotificationAssessmentPage = lazy(() => import("./pages/admin/B4NotificationAssessmentPage")); // B4 dpr
const B4RetentionExceptionsPage = lazy(() => import("./pages/admin/B4RetentionExceptionsPage")); // B4 dpr
const B3ChainIntegrityPage = lazy(() => import("./pages/admin/B3ChainIntegrityPage")); // B3 workflow
const B3PolicyApprovalsPage = lazy(() => import("./pages/admin/B3PolicyApprovalsPage")); // B3 workflow
const B3DelegationLimitsPage = lazy(() => import("./pages/admin/B3DelegationLimitsPage")); // B3 workflow
const B3ReversalFollowUpPage = lazy(() => import("./pages/admin/B3ReversalFollowUpPage")); // B3 workflow
const B3ThresholdHistoryPage = lazy(() => import("./pages/admin/B3ThresholdHistoryPage")); // B3 workflow
const B3GateCoveragePage = lazy(() => import("./pages/admin/B3GateCoveragePage")); // B3 hr
const B3MinimisationPage = lazy(() => import("./pages/admin/B3MinimisationPage")); // B3 hr
const B3GrievanceRoutingPage = lazy(() => import("./pages/admin/B3GrievanceRoutingPage")); // B3 hr
const B3RetentionPage = lazy(() => import("./pages/admin/B3RetentionPage")); // B3 hr
const B3CorrectionQueuePage = lazy(() => import("./pages/admin/B3CorrectionQueuePage")); // B3 hr
const B3RecordCorrectionPage = lazy(() => import("./pages/admin/B3RecordCorrectionPage")); // B3 hr
const B3HrReportsPage = lazy(() => import("./pages/admin/B3HrReportsPage")); // B3 hr
const B3DocAccessPage = lazy(() => import("./pages/admin/B3DocAccessPage")); // B3 hr
const B3BoardAccessPage = lazy(() => import("./pages/admin/B3BoardAccessPage")); // B3 governance
const B3PerformanceTargetsPage = lazy(() => import("./pages/admin/B3PerformanceTargetsPage")); // B3 governance
const B3RegulatoryDeadlinesPage = lazy(() => import("./pages/admin/B3RegulatoryDeadlinesPage")); // B3 governance
const B3RestrictedReportsPage = lazy(() => import("./pages/admin/B3RestrictedReportsPage")); // B3 governance
const B3PolicyReviewsPage = lazy(() => import("./pages/admin/B3PolicyReviewsPage")); // B3 governance
const B9StudentRequestsPage = lazy(() => import("./pages/student/B9RequestsPage")); // B9
const B9AlumniRequestsPage = lazy(() => import("./pages/alumni/B9RequestsPage")); // B9
const B9TrainerNoticesPage = lazy(() => import("./pages/trainer/B9NoticesPage")); // B9
const B9ServiceQueuePage = lazy(() => import("./pages/admin/B9ServiceQueuePage")); // B9
const B9NoticesPage = lazy(() => import("./pages/admin/B9NoticesPage")); // B9
const B9NeedsPage = lazy(() => import("./pages/admin/B9NeedsPage")); // B9
const B10TrainerDeskPage = lazy(() => import("./pages/trainer/B10TrainerDeskPage")); // B10
const B10EmployerDeskPage = lazy(() => import("./pages/employer/B10EmployerDeskPage")); // B10
const B10DepartmentDeskPage = lazy(() => import("./pages/admin/B10DepartmentDeskPage")); // B10
const B10ProgrammeDeskPage = lazy(() => import("./pages/admin/B10ProgrammeDeskPage")); // B10
const B10RegistryControlPage = lazy(() => import("./pages/admin/B10RegistryControlPage")); // B10
const B12ServiceAssurancePage = lazy(() => import("./pages/b12/B12ServiceAssurancePage")); // B12
const B12IdentityControlsPage = lazy(() => import("./pages/b12/B12IdentityControlsPage")); // B12
const B12AssessmentEvidencePage = lazy(() => import("./pages/b12/B12AssessmentEvidencePage")); // B12
const B12StaffCareerPage = lazy(() => import("./pages/b12/B12StaffCareerPage")); // B12
const B12StudentCareerPage = lazy(() => import("./pages/b12/B12StudentCareerPage")); // B12
const B10PlatformAssurancePage = lazy(() => import("./pages/admin/B10PlatformAssurancePage")); // B10
const B10RegistrationSlipPage = lazy(() => import("./pages/student/B10RegistrationSlipPage")); // B10
const B10EventsEngagementPage = lazy(() => import("./pages/alumni/B10EventsEngagementPage")); // B10
const B10DprDeskPage = lazy(() => import("./pages/admin/B10DprDeskPage")); // B10
const B10MyDataResponsesPage = lazy(() => import("./pages/student/B10MyDataResponsesPage")); // B10
const B9CareerDeskPage = lazy(() => import("./pages/admin/B9CareerDeskPage")); // B9
const B9AuditDeskPage = lazy(() => import("./pages/admin/B9AuditDeskPage")); // B9
const B9InspectionDeskPage = lazy(() => import("./pages/admin/B9InspectionDeskPage")); // B9
const B3BoardLibraryPage = lazy(() => import("./pages/admin/B3BoardLibraryPage")); // B3 governance
const B3BoardReportsPage = lazy(() => import("./pages/admin/B3BoardReportsPage")); // B3 governance
const B3ExecStaffPerformancePage = lazy(() => import("./pages/admin/B3ExecStaffPerformancePage")); // B3 executive
const B3ExecRisksPage = lazy(() => import("./pages/admin/B3ExecRisksPage")); // B3 executive
const B3ExecBudgetPage = lazy(() => import("./pages/admin/B3ExecBudgetPage")); // B3 executive
const B3ExecDeliveryPage = lazy(() => import("./pages/admin/B3ExecDeliveryPage")); // B3 executive
const B3ExecTrendsPage = lazy(() => import("./pages/admin/B3ExecTrendsPage")); // B3 executive
const B3ExecOverviewPage = lazy(() => import("./pages/admin/B3ExecOverviewPage")); // B3 executive
const B3ApplicantCorrespondencePage = lazy(() => import("./pages/applicant/B3ApplicantCorrespondencePage")); // B3 applicant
const B3ApplicantEligibilityPage = lazy(() => import("./pages/applicant/B3ApplicantEligibilityPage")); // B3 applicant
const B3ApplicantRequirementsPage = lazy(() => import("./pages/applicant/B3ApplicantRequirementsPage")); // B3 applicant
const B3ApplicantNoticePage = lazy(() => import("./pages/applicant/B3ApplicantNoticePage")); // B3 applicant
const B3CommsComposerPage = lazy(() => import("./pages/admin/B3CommsComposerPage")); // B3 applicant
const B3AuditTrailPage = lazy(() => import("./pages/admin/B3AuditTrailPage")); // B3 applicant
const B3CapacityWatchPage = lazy(() => import("./pages/admin/B3CapacityWatchPage")); // B3 applicant
const B3AdmissionStatisticsPage = lazy(() => import("./pages/admin/B3AdmissionStatisticsPage")); // B3 applicant
const B3DuplicatesPage = lazy(() => import("./pages/admin/B3DuplicatesPage")); // B3 applicant
const B3EligibilityPage = lazy(() => import("./pages/admin/B3EligibilityPage")); // B3 applicant
const B3DocChecklistConfigPage = lazy(() => import("./pages/admin/B3DocChecklistConfigPage")); // B3 applicant
const B3NoticeAdminPage = lazy(() => import("./pages/admin/B3NoticeAdminPage")); // B3 applicant
const WorkflowPerformancePage = lazy(() => import("./pages/admin/WorkflowPerformancePage")); // B2 workflow
const HrWorkforcePage = lazy(() => import("./pages/admin/HrWorkforcePage")); // B2 hr
const GovernanceDashboardPage = lazy(() => import("./pages/admin/GovernanceDashboardPage")); // B2 governance
const AdmissionsOverviewPage = lazy(() => import("./pages/admin/AdmissionsOverviewPage")); // B2 applicant
const RecordGatePage = lazy(() => import("./pages/admin/RecordGatePage")); // B2 governance
const SecurityExceptionsPage = lazy(() => import("./pages/admin/SecurityExceptionsPage")); // B2 governance
const CapabilityMatrixPage = lazy(() => import("./pages/admin/CapabilityMatrixPage")); // B2 governance
const BoardLibraryPage = lazy(() => import("./pages/admin/BoardLibraryPage")); // B2 governance
const BoardPacksPage = lazy(() => import("./pages/admin/BoardPacksPage")); // B2 governance
const ConflictOfInterestPage = lazy(() => import("./pages/admin/ConflictOfInterestPage")); // B2 governance
const MeetingAttendancePage = lazy(() => import("./pages/admin/MeetingAttendancePage")); // B2 governance
const CommitteeRosterPage = lazy(() => import("./pages/admin/CommitteeRosterPage")); // B2 governance
const StrategicObjectivesPage = lazy(() => import("./pages/admin/StrategicObjectivesPage")); // B2 governance
const GovernanceHubPage = lazy(() => import("./pages/admin/GovernanceHubPage")); // B2 governance
const HrDepartmentRosterPage = lazy(() => import("./pages/admin/HrDepartmentRosterPage")); // B2 hr
const HrGrievanceDeskPage = lazy(() => import("./pages/admin/HrGrievanceDeskPage")); // B2 hr
const HrOffboardingDeskPage = lazy(() => import("./pages/admin/HrOffboardingDeskPage")); // B2 hr
const HrAppraisalDeskPage = lazy(() => import("./pages/admin/HrAppraisalDeskPage")); // B2 hr
const HrAttendanceDeskPage = lazy(() => import("./pages/admin/HrAttendanceDeskPage")); // B2 hr
const HrLeaveDeskPage = lazy(() => import("./pages/admin/HrLeaveDeskPage")); // B2 hr
const HrContractsDeskPage = lazy(() => import("./pages/admin/HrContractsDeskPage")); // B2 hr
const HrPersonnelFilePage = lazy(() => import("./pages/admin/HrPersonnelFilePage")); // B2 hr
const HrRecruitmentPage = lazy(() => import("./pages/admin/HrRecruitmentPage")); // B2 hr
const HrHubPage = lazy(() => import("./pages/admin/HrHubPage")); // B2 hr
const TrainerStaffGrievancePage = lazy(() => import("./pages/trainer/TrainerStaffGrievancePage")); // B2 hr
const StaffGrievancePage = lazy(() => import("./pages/admin/StaffGrievancePage")); // B2 hr
const TrainerStaffAppraisalPage = lazy(() => import("./pages/trainer/TrainerStaffAppraisalPage")); // B2 hr
const StaffAppraisalPage = lazy(() => import("./pages/admin/StaffAppraisalPage")); // B2 hr
const TrainerStaffAttendancePage = lazy(() => import("./pages/trainer/TrainerStaffAttendancePage")); // B2 hr
const StaffAttendancePage = lazy(() => import("./pages/admin/StaffAttendancePage")); // B2 hr
const TrainerStaffLeavePage = lazy(() => import("./pages/trainer/TrainerStaffLeavePage")); // B2 hr
const StaffLeavePage = lazy(() => import("./pages/admin/StaffLeavePage")); // B2 hr
const AdmissionsRetentionPage = lazy(() => import("./pages/admin/AdmissionsRetentionPage")); // B2 applicant
const AdmissionsSupportDeskPage = lazy(() => import("./pages/admin/AdmissionsSupportDeskPage")); // B2 applicant
const AdmissionsCorrectionsPage = lazy(() => import("./pages/admin/AdmissionsCorrectionsPage")); // B2 applicant
const AdmissionsAppealsPage = lazy(() => import("./pages/admin/AdmissionsAppealsPage")); // B2 applicant
const AdmissionsCapacityPage = lazy(() => import("./pages/admin/AdmissionsCapacityPage")); // B2 applicant
const AdmissionsOffersPage = lazy(() => import("./pages/admin/AdmissionsOffersPage")); // B2 applicant
const AdmissionsInfoRequestsPage = lazy(() => import("./pages/admin/AdmissionsInfoRequestsPage")); // B2 applicant
const AdmissionsJourneyHubPage = lazy(() => import("./pages/admin/AdmissionsJourneyHubPage")); // B2 applicant
const ApplicantWithdrawPage = lazy(() => import("./pages/applicant/ApplicantWithdrawPage")); // B2 applicant
const ApplicantSupportPage = lazy(() => import("./pages/applicant/ApplicantSupportPage")); // B2 applicant
const ApplicantPreferencesPage = lazy(() => import("./pages/applicant/ApplicantPreferencesPage")); // B2 applicant
const ApplicantCorrectionsPage = lazy(() => import("./pages/applicant/ApplicantCorrectionsPage")); // B2 applicant
const ApplicantMessagesPage = lazy(() => import("./pages/applicant/ApplicantMessagesPage")); // B2 applicant
const ApplicantAppealPage = lazy(() => import("./pages/applicant/ApplicantAppealPage")); // B2 applicant
const ApplicantOfferPage = lazy(() => import("./pages/applicant/ApplicantOfferPage")); // B2 applicant
const ApplicantInfoRequestsPage = lazy(() => import("./pages/applicant/ApplicantInfoRequestsPage")); // B2 applicant
const ApplicantDocumentsPage = lazy(() => import("./pages/applicant/ApplicantDocumentsPage")); // B2 applicant
const ApplicantHomePage = lazy(() => import("./pages/applicant/ApplicantHomePage")); // B2 applicant
const WorkflowCasePage = lazy(() => import("./pages/admin/WorkflowCasePage")); // B2 workflow
const WorkflowOverduePage = lazy(() => import("./pages/admin/WorkflowOverduePage")); // B2 workflow
const WorkflowVersionsPage = lazy(() => import("./pages/admin/WorkflowVersionsPage")); // B2 workflow
const ApprovalThresholdsPage = lazy(() => import("./pages/admin/ApprovalThresholdsPage")); // B2 workflow
const WorkflowDesignerPage = lazy(() => import("./pages/admin/WorkflowDesignerPage")); // B2 workflow
const WorkflowDelegationsPage = lazy(() => import("./pages/admin/WorkflowDelegationsPage")); // B2 workflow
const WorkflowReturnedPage = lazy(() => import("./pages/admin/WorkflowReturnedPage")); // B2 workflow
const WorkflowApprovalsPage = lazy(() => import("./pages/admin/WorkflowApprovalsPage")); // B2 workflow
const WorkflowHubPage = lazy(() => import("./pages/admin/WorkflowHubPage")); // B2 workflow
const StudentSignOutDesk66Page = lazy(() => import("./pages/student/StudentSignOutDesk66Page")); // A66
const TrainerSignOutDesk66Page = lazy(() => import("./pages/trainer/TrainerSignOutDesk66Page")); // A66

function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-navy focus:shadow">
        Skip to main content
      </a>
      <Nav />
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PlatformChrome /> {/* A38 LMS034/039: skip link, keyboard shortcuts, maintenance banner */}
      <Suspense fallback={<LoadingState label="Loading page…" />}>
    <Routes>
      {/* Public site */}
      <Route path="/" element={<PublicLayout><Home /></PublicLayout>} />
      <Route path="/about" element={<PublicLayout><About /></PublicLayout>} />
      <Route path="/programmes" element={<PublicLayout><Programmes /></PublicLayout>} />
      <Route path="/programmes/:slug" element={<PublicLayout><ProgrammeDetail /></PublicLayout>} />
      <Route path="/admissions" element={<PublicLayout><Admissions /></PublicLayout>} />
      <Route path="/accreditation" element={<PublicLayout><Accreditation /></PublicLayout>} />
      <Route path="/faqs" element={<PublicLayout><Faqs /></PublicLayout>} />
      <Route path="/privacy" element={<PublicLayout><Privacy /></PublicLayout>} />
      <Route path="/complaints" element={<PublicLayout><Complaints /></PublicLayout>} />
      <Route path="/rpl" element={<PublicLayout><Rpl /></PublicLayout>} />
      <Route path="/verify" element={<PublicLayout><Verify /></PublicLayout>} />
      <Route path="/verify/:documentId" element={<PublicLayout><Verify /></PublicLayout>} />
      <Route path="/verify-student" element={<PublicLayout><VerifyStudent /></PublicLayout>} />
      <Route path="/shared-certificate/:token" element={<PublicLayout><SharedCertificate /></PublicLayout>} />
      <Route path="/login" element={<PublicLayout><Login /></PublicLayout>} />
      <Route path="/change-password" element={<ChangePassword />} />
      <Route path="/account/security" element={<AccountSecurity />} />

      {/* Authenticated portals */}
      <Route element={<RequireToken />}>
      <Route element={<RequirePortalAccess />}>
        <Route path="/notifications" element={<NotificationCentre />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/student/dashboard" element={<StudentDashboard />} />
        <Route path="/student/courses" element={<StudentCourses />} />
        <Route path="/student/live-room" element={<StudentLiveRoom />} />
        <Route path="/student/study-groups" element={<StudentStudyGroups />} />
        <Route path="/student/study-aids" element={<StudentStudyAids />} />
        <Route path="/student/reading" element={<StudentReadingShelf />} />
        <Route path="/student/live-companion" element={<StudentLiveCompanion />} />
        <Route path="/student/security" element={<StudentSecurityCentre />} />
        <Route path="/student/files" element={<StudentFiles />} />
        <Route path="/student/course-files" element={<StudentCourseFiles />} />
        <Route path="/student/notification-settings" element={<StudentNotificationSettings />} />
        <Route path="/student/path-coach" element={<StudentPathCoach />} />
        <Route path="/student/ai-companion" element={<StudentAiCompanion />} />
        <Route path="/student/integrity-centre" element={<StudentIntegrityCentre />} />
        <Route path="/student/mobile-centre" element={<StudentMobileCentre />} />
        <Route path="/student/competency-tracker" element={<StudentCompetencyTracker />} />
        <Route path="/student/portfolio-studio" element={<StudentPortfolioStudio />} />
        <Route path="/student/feedback" element={<StudentFeedbackCentre />} />
        <Route path="/student/tutor" element={<AiTutor />} />
        <Route path="/student/grades" element={<StudentGrades />} />
        <Route path="/transcript/:documentId" element={<TranscriptView />} />
        <Route path="/student/fees" element={<StudentFees />} />
        <Route path="/student/account" element={<StudentAccount />} />
        <Route path="/student/record" element={<StudentRecord />} />
        <Route path="/student/attachment" element={<StudentAttachment />} />
        <Route path="/student/support" element={<StudentSupport />} />
        <Route path="/student/help" element={<StudentHelpCentre />} />
        <Route path="/student/my-settings" element={<StudentMySettings />} />
        <Route path="/student/my-data" element={<StudentMyData />} />
        <Route path="/student/reassessments" element={<StudentReassessments />} />
        <Route path="/student/course-documents" element={<StudentCurriculumDocs />} />
        <Route path="/student/labs" element={<StudentLabs />} />
        <Route path="/lab/return" element={<StudentLabs />} />
        <Route path="/observer/home" element={<ObserverHome />} />
        <Route path="/student/library" element={<StudentLibrary />} />
        <Route path="/student/wellbeing" element={<StudentWellbeing />} />
        <Route path="/student/events" element={<StudentEvents />} />
        <Route path="/student/career" element={<StudentCareer />} />
        <Route path="/student/simulation" element={<StudentSimulation />} />
        <Route path="/student/viva" element={<StudentViva />} />
        <Route path="/student/virtual-lab" element={<StudentVirtualLab />} />
        <Route path="/student/technology-labs" element={<StudentTechnologyLabs />} />
        <Route path="/student/passport" element={<StudentPassport />} />
        <Route path="/student/appeals" element={<StudentAppeals />} />
        <Route path="/dashboard/role/:slug" element={<RoleDashboardPage />} /> {/* A40 DASH004-009 */}
        <Route path="/guardian/summary" element={<RoleDashboardPage guardian />} /> {/* A40 DASH011 */}
        <Route path="/student/profile" element={<StudentProfile />} />
        <Route path="/student/graduation" element={<StudentGraduation />} />
        <Route path="/student/id-card" element={<StudentIdCard />} />
        <Route path="/student/achievements" element={<StudentAchievements />} />
        <Route path="/student/learning-history" element={<StudentLearningHistory />} />
        <Route path="/student/attendance" element={<StudentAttendance />} />
        <Route path="/student/timetable" element={<StudentTimetable />} />
        <Route path="/student/forums" element={<StudentForums />} />
        <Route path="/student/study-desk" element={<StudentStudyDesk />} />
        <Route path="/student/integrity-appeals" element={<StudentIntegrityAppeals />} />
        <Route path="/student/support-wellbeing" element={<StudentSupportWellbeing />} />
        <Route path="/student/submission-help" element={<StudentSubmissionHelp />} />
        <Route path="/student/certificates" element={<StudentCertificates />} />
        <Route path="/student/assignments" element={<StudentAssignments />} />
        <Route path="/student/peer-review/:assignmentId" element={<StudentPeerReview />} />
        <Route path="/student/learning" element={<StudentLearning />} />
        <Route path="/trainer/assignments" element={<TrainerAssignments />} />
        <Route path="/trainer/lms-tools" element={<TrainerLmsTools />} />
        <Route path="/student/roadmap" element={<StudentRoadmap />} />
        <Route path="/student/job-matches" element={<StudentJobMatches />} />
        <Route path="/student/exams" element={<StudentExams />} />
        <Route path="/student/hub" element={<StudentHub />} />
        <Route path="/student/alerts" element={<StudentAlerts />} />
        <Route path="/student/notebook" element={<StudentNotebook />} />
        <Route path="/student/portfolio" element={<StudentPortfolio />} />
        <Route path="/student/advisor" element={<StudentAiAdvisor />} />
        <Route path="/student/letters" element={<StudentLetters />} />
        <Route path="/student/receipts" element={<StudentReceipts />} />
        <Route path="/student/research" element={<StudentResearch />} />
        <Route path="/student/messages" element={<StudentMessages />} />
        <Route path="/student/accessibility" element={<StudentAccessibility />} />
        <Route path="/student/my-paths" element={<StudentMyPaths />} />
        <Route path="/student/practice" element={<StudentPractice />} />
        <Route path="/student/privacy" element={<StudentPrivacyCentre />} />
        <Route path="/student/library-guides" element={<StudentLibraryGuides />} />
        <Route path="/student/guides" element={<StudentHelpGuides />} />
        <Route path="/student/credit-transfer" element={<StudentCreditTransfer />} />
        <Route path="/student/tutor-sessions" element={<StudentTutorSessions />} />
        <Route path="/student/catalogue" element={<StudentCatalogue />} />
        <Route path="/student/course-registration" element={<StudentCourseRegistration />} />
        <Route path="/student/content-library" element={<StudentContentLibrary />} />
        <Route path="/student/learning-analytics" element={<StudentLearningAnalytics />} />

        <Route path="/trainer/dashboard" element={<TrainerDashboard />} />
        <Route path="/trainer/courses" element={<TrainerCourses />} />
        <Route path="/trainer/gradebook" element={<TrainerGradebook />} />
        <Route path="/trainer/at-risk" element={<TrainerAtRisk />} />
        <Route path="/trainer/virtual-lab" element={<TrainerVirtualLab />} />
        <Route path="/trainer/technology-labs" element={<TrainerTechnologyLabs />} />
        <Route path="/trainer/ai-assistant" element={<TrainerAiAssistant />} />
        <Route path="/trainer/attendance" element={<TrainerAttendance />} />
        <Route path="/trainer/calendar" element={<TrainerCalendar />} />
        <Route path="/trainer/cpd" element={<TrainerCpd />} />
        <Route path="/trainer/performance" element={<TrainerPerformance />} />
        <Route path="/trainer/rubrics" element={<TrainerRubrics />} />
        <Route path="/trainer/practical-checklist" element={<TrainerPracticalChecklist />} />
        <Route path="/trainer/simulation-review" element={<TrainerSimulationReview />} />
        <Route path="/trainer/viva-review" element={<TrainerVivaReview />} />
        <Route path="/trainer/forums" element={<TrainerForums />} />
        <Route path="/trainer/content" element={<TrainerContent />} />
        <Route path="/trainer/lesson-builder" element={<TrainerLessonBuilder />} />
        <Route path="/trainer/quiz-desk" element={<TrainerQuizDesk />} />
        <Route path="/trainer/my-desk" element={<TrainerSelfDesk />} />
        <Route path="/trainer/help-centre" element={<TrainerHelpCentre />} />
        <Route path="/trainer/my-settings" element={<TrainerMySettings />} />
        <Route path="/trainer/course-structure" element={<TrainerCourseStructure />} />
        <Route path="/trainer/build-kit" element={<TrainerBuildKit />} />
        <Route path="/trainer/reassessments" element={<TrainerReassessments />} />
        <Route path="/trainer/practice-desk" element={<TrainerPracticeDesk />} />
        <Route path="/trainer/course-care" element={<TrainerCourseCare />} />
        <Route path="/trainer/grading-desk" element={<TrainerGradingDesk />} />
        <Route path="/trainer/exam-tools" element={<TrainerExamTools />} />
        <Route path="/trainer/attendance-disputes" element={<TrainerAttendanceDisputes />} />
        <Route path="/trainer/quiz-builder" element={<TrainerQuizBuilder />} />
        <Route path="/trainer/live" element={<TrainerLiveTeaching />} />
        <Route path="/trainer/live-room" element={<TrainerLiveRoom />} />
        <Route path="/trainer/discussion-desk" element={<TrainerDiscussionDesk />} />
        <Route path="/trainer/lesson-quality" element={<TrainerLessonQuality />} />
        <Route path="/trainer/reading-lists" element={<TrainerReadingLists />} />
        <Route path="/trainer/live-ops" element={<TrainerLiveOps />} />
        <Route path="/trainer/portfolio-desk" element={<TrainerPortfolioDesk />} />
        <Route path="/trainer/path-desk" element={<TrainerPathDesk />} />
        <Route path="/trainer/ai-controls" element={<TrainerAiControls />} />
        <Route path="/trainer/security" element={<TrainerSecurityCentre />} />
        <Route path="/trainer/files" element={<TrainerFiles />} />
        <Route path="/trainer/course-files" element={<TrainerCourseFiles />} />
        <Route path="/trainer/privacy" element={<TrainerPrivacyDesk />} />
        <Route path="/trainer/notification-settings" element={<TrainerNotificationSettings />} />
        <Route path="/trainer/message-studio" element={<TrainerMessageStudio />} />
        <Route path="/trainer/ai-studio" element={<TrainerAiStudio />} />
        <Route path="/trainer/integrity-desk" element={<TrainerIntegrityDesk />} />
        <Route path="/trainer/competency-desk" element={<TrainerCompetencyDesk />} />
        <Route path="/trainer/survey-studio" element={<TrainerSurveyStudio />} />
        <Route path="/trainer/roster" element={<TrainerRoster />} />
        <Route path="/trainer/analytics" element={<TrainerAnalytics />} />
        <Route path="/trainer/communication" element={<TrainerCommunication />} />
        <Route path="/trainer/evidence" element={<TrainerEvidenceReview />} />
        <Route path="/trainer/portfolio-review" element={<TrainerPortfolioReview />} />

        <Route path="/admin/dashboard" element={<AdminDashboard />} />
        <Route path="/admin/admissions" element={<AdminAdmissions />} />
        <Route path="/admin/students" element={<AdminStudents />} />
        <Route path="/admin/finance" element={<AdminFinance />} />
        <Route path="/admin/compliance" element={<AdminCompliance />} />
        <Route path="/admin/trainers" element={<AdminTrainers />} />
        <Route path="/admin/exams" element={<AdminExams />} />
        <Route path="/admin/governance" element={<AdminGovernance />} />
        <Route path="/admin/regulatory-reports" element={<AdminRegulatoryReports />} />
        <Route path="/admin/integrity" element={<AdminIntegrity />} />
        <Route path="/admin/support-analytics" element={<AdminSupportAnalytics />} />
        <Route path="/admin/record-exchange" element={<AdminSyncContract />} />
        <Route path="/admin/graduation" element={<AdminGraduation />} />
        <Route path="/admin/statistics" element={<AdminAcademicStatistics />} />
        <Route path="/admin/qualifications" element={<AdminQualificationRegister />} />
        <Route path="/admin/ledger" element={<AdminLedger />} />
        <Route path="/admin/receivable-payable" element={<AdminReceivablePayable />} />
        <Route path="/admin/installments" element={<AdminInstallments />} />
        <Route path="/admin/budgets" element={<AdminBudgets />} />
        <Route path="/admin/inventory" element={<AdminInventory />} />
        <Route path="/admin/financial-planning" element={<AdminFinancialPlanning />} />
        <Route path="/admin/staff" element={<AdminStaff />} />
        <Route path="/admin/academic-calendar" element={<AdminAcademicCalendar />} />
        <Route path="/admin/timetable-admin" element={<AdminTimetableManagement />} />
        <Route path="/admin/communication" element={<AdminCommunication />} />
        <Route path="/admin/permission-audit" element={<AdminPermissionAudit />} />
        <Route path="/admin/security" element={<AdminSecurity />} />
        <Route path="/admin/reports" element={<AdminReports />} />
        <Route path="/admin/admin-assistant" element={<AdminAiAssistant />} />
        <Route path="/admin/ai-governance" element={<AdminAiGovernance />} />
        <Route path="/admin/ai-operations" element={<AdminAiOperations />} />
        <Route path="/admin/library-desk" element={<AdminLibraryDesk />} />
        <Route path="/admin/my-security" element={<AdminMySecurity />} />
        <Route path="/admin/my-privacy" element={<AdminMyPrivacy />} />
        <Route path="/admin/my-notifications" element={<AdminMyNotifications />} />
        <Route path="/admin/message-studio" element={<AdminMessageStudio />} />
        <Route path="/admin/access-desk" element={<AdminAccessDesk />} />
        <Route path="/admin/identity-desk" element={<AdminIdentityDesk />} />
        <Route path="/admin/data-desk" element={<AdminDataDesk />} />
        <Route path="/admin/continuity-desk" element={<AdminContinuityDesk />} />
        <Route path="/admin/file-governance" element={<AdminFileGovernance />} />
        <Route path="/admin/my-files" element={<AdminMyFiles />} />
        <Route path="/admin/privacy-office" element={<AdminPrivacyOffice />} />
        <Route path="/admin/delivery-desk" element={<AdminDeliveryDesk />} />
        <Route path="/admin/feedback-office" element={<AdminFeedbackOffice />} />
        <Route path="/admin/compliance-evidence" element={<AdminComplianceEvidence />} />
        <Route path="/admin/regulatory-register" element={<AdminRegulatoryRegister />} />
        <Route path="/admin/examiner-office" element={<AdminExaminerOffice />} />
        <Route path="/admin/examiner-desk" element={<ExaminerPortal />} />
        <Route path="/admin/performance-desk" element={<AdminPerformanceDesk />} />
        <Route path="/trainer/question-bank" element={<TrainerQuestionBank />} />
        <Route path="/trainer/quiz-studio" element={<TrainerQuizStudio />} />
        <Route path="/trainer/quality-desk" element={<TrainerQualityDesk />} />
        <Route path="/trainer/exam-office" element={<TrainerExamOffice />} />
        <Route path="/trainer/report-incident" element={<TrainerReportIncident />} />
        <Route path="/admin/question-bank" element={<AdminQuestionBank />} />
        <Route path="/admin/quality-desk" element={<AdminQualityDesk />} />
        <Route path="/admin/exam-office" element={<AdminExamOffice />} />
        <Route path="/admin/security-desk" element={<AdminSecurityDesk />} />
        <Route path="/admin/data-governance" element={<AdminDataGovernance />} />
        <Route path="/admin/reports-hub" element={<AdminReportsHub />} />
        <Route path="/admin/export-desk" element={<AdminExportDesk />} />
        <Route path="/admin/examiner-evidence" element={<ExaminerEvidenceReview />} />
        <Route path="/admin/my-settings" element={<AdminMySettings />} />
        <Route path="/admin/platform-desk" element={<AdminPlatformDesk />} />
        <Route path="/admin/extensions-desk" element={<AdminExtensionsDesk />} />
        <Route path="/admin/customise-desk" element={<AdminCustomiseDesk />} />
        <Route path="/admin/wellbeing-desk" element={<AdminWellbeingDesk />} />
        <Route path="/admin/help-office" element={<AdminHelpOffice />} />
        <Route path="/admin/help-centre" element={<AdminHelpCentre />} />
        <Route path="/admin/training-office" element={<AdminTrainingOffice />} />
        <Route path="/admin/path-desk" element={<AdminPathDesk />} />
        <Route path="/admin/library-admin" element={<AdminLibraryAdmin />} />
        <Route path="/admin/kuccps" element={<AdminKuccps />} />
        <Route path="/admin/users" element={<AdminUsers />} />
        <Route path="/admin/audit-log" element={<AdminAuditLog />} />
        <Route path="/admin/operations" element={<AdminOperations />} />
        <Route path="/admin/insights" element={<AdminInsights />} />
        <Route path="/admin/settings" element={<AdminSettings />} />
        <Route path="/admin/curriculum" element={<AdminCurriculum />} />
        <Route path="/admin/courses" element={<AdminCourses />} />
        <Route path="/admin/command-centre" element={<AdminCommandCentre />} />
        <Route path="/admin/library" element={<AdminLibrary />} />
        <Route path="/admin/appeals" element={<AdminAppeals />} />
        <Route path="/admin/rpl" element={<AdminRpl />} />
        <Route path="/admin/analytics-compare" element={<AdminAnalyticsCompare />} />
        <Route path="/admin/audit-packs" element={<AdminAuditPacks />} />
        <Route path="/admin/support-workflow" element={<AdminSupportWorkflow />} />
        <Route path="/admin/competency-map" element={<AdminCompetencyMap />} />
        <Route path="/admin/access-scope" element={<AdminAccessScope />} />
        <Route path="/admin/enrolment-ops" element={<AdminEnrolmentOps />} />
        <Route path="/admin/exam-ops" element={<AdminExamOps />} />
        <Route path="/admin/access-ops" element={<AdminAccessOps />} />
        <Route path="/admin/grade-ops" element={<AdminGradeOps />} />
        <Route path="/admin/attendance-ops" element={<AdminAttendanceOps />} />
        <Route path="/admin/registry-ops" element={<AdminRegistryOps />} />
        <Route path="/admin/certificate-ops" element={<AdminCertificateOps />} />
        <Route path="/admin/institution-config" element={<AdminInstitutionConfig />} />
        <Route path="/trainer/workplace-assignments" element={<WorkplaceAssignmentsStaff />} />
        <Route path="/trainer/acceptance-testing" element={<TrainerAcceptanceTesting />} />
        <Route path="/trainer/authoring-studio" element={<TrainerAuthoringStudio />} />
        <Route path="/trainer/ai-desk" element={<TrainerAiDesk />} />
        <Route path="/admin/casework" element={<StaffCaseworkDesk />} />
        <Route path="/admin/quality-control" element={<QualityControlDashboard />} />
        <Route path="/admin/workplace-assignments" element={<WorkplaceAssignmentsStaff adminLinks={[{ to: "/admin/dashboard", label: "Dashboard" }]} />} />
        <Route path="/student/workplace-assignments" element={<StudentWorkplaceAssignments />} />
        <Route path="/admin/complaints" element={<AdminComplaints />} />
        <Route path="/admin/departments" element={<AdminDepartments />} />
        <Route path="/admin/fee-structure" element={<AdminFeeStructure />} />
        <Route path="/admin/research" element={<AdminResearch />} />
        <Route path="/admin/procurement" element={<AdminProcurement />} />
        <Route path="/admin/corrective-actions" element={<AdminCorrectiveActions />} />
        <Route path="/admin/quality-reviews" element={<AdminQualityReviews />} />
        <Route path="/admin/examiners" element={<AdminExaminers />} />
        <Route path="/admin/examiner" element={<ExaminerWorkspace />} />
        <Route path="/admin/enrolment-requests" element={<AdminEnrolmentRequests />} />
        <Route path="/admin/access-review" element={<AdminAccessReview />} /> {/* A19 */}
        <Route path="/admin/compliance-mapping" element={<AdminComplianceMapping />} />
        <Route path="/admin/support-tickets" element={<AdminSupportTickets />} />
        <Route path="/admin/counsellor-queue" element={<CounsellorQueue />} />
        <Route path="/admin/documents" element={<AdminDocuments />} />
        <Route path="/admin/data-export" element={<AdminDataExport />} />
        <Route path="/admin/data-import" element={<AdminDataImport />} />
        <Route path="/admin/integrations" element={<AdminIntegrations />} />
        <Route path="/admin/virtual-lab" element={<AdminVirtualLab />} />
        <Route path="/admin/release-ops" element={<AdminReleaseOps />} />
        <Route path="/admin/role-permissions" element={<AdminRolePermissions />} />
        <Route path="/admin/semesters" element={<AdminSemesters />} />
        <Route path="/admin/programme-accreditation" element={<AdminProgrammeAccreditation />} />
        <Route path="/admin/credit-transfer" element={<AdminCreditTransfer />} />
        <Route path="/admin/exam-security" element={<AdminExamSecurity />} />
        <Route path="/admin/similarity-checking" element={<AdminSimilarityChecking />} />
        <Route path="/admin/knowledge-base" element={<AdminKnowledgeBase />} />
        <Route path="/admin/notifications" element={<AdminNotifications />} />
        <Route path="/admin/qa-governance" element={<AdminQaGovernance />} />
        <Route path="/admin/accessibility-ops" element={<AdminAccessibilityOps />} />
        <Route path="/admin/a42-console" element={<AdminA42Console />} />
        <Route path="/admin/a43-console" element={<AdminA43Console />} />
        <Route path="/admin/a44-console" element={<AdminA44Console />} />
        <Route path="/admin/a45-console" element={<AdminA45Console />} />
        <Route path="/admin/a46-console" element={<AdminA46Console />} />
        <Route path="/student/f" element={<FeaturePage portal="student" />} />
        <Route path="/student/f/:slug" element={<FeaturePage portal="student" />} />
        <Route path="/trainer/f" element={<FeaturePage portal="trainer" />} />
        <Route path="/trainer/f/:slug" element={<FeaturePage portal="trainer" />} />
        <Route path="/admin/f" element={<FeaturePage portal="admin" />} />
        <Route path="/admin/f/:slug" element={<FeaturePage portal="admin" />} />
        <Route path="/student/workspace" element={<WorkspaceArea portal="student" />} />
        <Route path="/student/workspace/:area" element={<WorkspaceArea portal="student" />} />
        <Route path="/student/workspace/:area/:code" element={<WorkspaceArea portal="student" />} />
        <Route path="/trainer/workspace" element={<WorkspaceArea portal="trainer" />} />
        <Route path="/trainer/workspace/:area" element={<WorkspaceArea portal="trainer" />} />
        <Route path="/trainer/workspace/:area/:code" element={<WorkspaceArea portal="trainer" />} />
        <Route path="/trainer/accessibility-desk" element={<TrainerAccessibilityDesk />} />
        <Route path="/trainer/onboarding-desk" element={<TrainerOnboardingDesk />} />
        <Route path="/trainer/gamification-desk" element={<TrainerGamificationDesk />} />
        <Route path="/trainer/ai-trust-desk" element={<TrainerAiTrustDesk />} />
        <Route path="/trainer/search-desk" element={<TrainerSearchDesk />} />
        <Route path="/trainer/honest-assessment" element={<TrainerHonestAssessmentDesk />} />
        <Route path="/trainer/live-control" element={<TrainerLiveControlDesk />} />
        <Route path="/trainer/assignments-desk" element={<TrainerAssignmentsDesk />} />
        <Route path="/trainer/mobile-tools" element={<TrainerMobileTools />} />
        <Route path="/trainer/business-lab" element={<TrainerLabDesk />} />
        <Route path="/trainer/files-library" element={<TrainerFilesDesk />} />
        <Route path="/trainer/qa-peer-review" element={<TrainerQaPeerDesk />} />
        <Route path="/trainer/appeals-help" element={<TrainerAppealsHelp />} />
        <Route path="/trainer/grading-tools" element={<TrainerGradingTools />} />
        <Route path="/trainer/attendance-tools" element={<TrainerAttendanceTools />} />
        <Route path="/trainer/certificate-tools" element={<TrainerCertificateTools />} />
        <Route path="/trainer/skills-practice" element={<TrainerSkillsPractice />} />
        <Route path="/trainer/exam-day-tools" element={<TrainerExamDayTools />} />
        <Route path="/trainer/competency-curriculum" element={<TrainerCompetencyCurriculum />} />
        <Route path="/trainer/live-class-tools" element={<TrainerLiveClassTools />} />
        <Route path="/trainer/simulation-labs" element={<TrainerSimulationLabs />} />
        <Route path="/trainer/exam-bank-desk" element={<TrainerExamBankDesk />} />
        <Route path="/trainer/library-workbench" element={<TrainerLibraryWorkbench />} />
        <Route path="/trainer/practical-assessment" element={<TrainerPracticalDesk />} />
        <Route path="/trainer/feedback-desk" element={<TrainerFeedbackDesk />} />
        <Route path="/trainer/my-reports" element={<TrainerMyReportsDesk />} />
        <Route path="/trainer/calendar-desk" element={<TrainerCalendarDesk />} />
        <Route path="/trainer/analytics-desk" element={<TrainerAnalyticsDesk />} />
        <Route path="/trainer/learner-insight-desk" element={<TrainerInsightDesk />} />
        <Route path="/trainer/grade-boundaries-desk" element={<TrainerGradeBoundariesDesk />} />
        <Route path="/trainer/reports-activity-desk" element={<TrainerReportsActivityDesk />} />
        <Route path="/trainer/media-library-desk" element={<TrainerMediaLibraryDesk />} />
        <Route path="/trainer/referrals-desk" element={<TrainerReferralsDesk />} />
        <Route path="/trainer/exam-day-office-desk" element={<TrainerExamDayOfficeDesk />} />
        <Route path="/trainer/course-extras-desk" element={<TrainerCourseExtrasDesk />} />
        <Route path="/trainer/my-reading-desk" element={<TrainerMyReadingDesk />} />
        <Route path="/trainer/knowledge-sources-desk" element={<TrainerKnowledgeSourcesDesk />} />
        <Route path="/trainer/assignment-release-desk" element={<TrainerAssignmentReleaseDesk />} />
        <Route path="/trainer/quiz-question-tools-desk" element={<TrainerQuizQuestionToolsDesk />} />
        <Route path="/trainer/file-operations-desk" element={<TrainerFileOperationsDesk />} />
        <Route path="/trainer/question-quality-desk" element={<TrainerQuestionQualityDesk />} />
        <Route path="/trainer/attendance-cases-desk" element={<TrainerAttendanceCasesDesk />} />
        <Route path="/trainer/competency-records-desk" element={<TrainerCompetencyRecordsDesk />} />
        <Route path="/trainer/role-dashboards-desk" element={<TrainerRoleDashboardsDesk />} />
        <Route path="/trainer/early-warning-scores-desk" element={<TrainerEarlyWarningScoresDesk />} />
        <Route path="/trainer/my-research-desk" element={<TrainerMyResearchDesk />} />
        <Route path="/trainer/course-workbench" element={<TrainerCourseWorkbench />} />
        <Route path="/trainer/portfolio-review-desk" element={<TrainerPortfolioReviewDesk />} />
        <Route path="/trainer/messages-alerts-desk" element={<TrainerMessagesAlertsDesk />} />
        <Route path="/trainer/ai-oversight-desk" element={<TrainerAiOversightDesk />} />
        <Route path="/trainer/learner-support-desk" element={<TrainerLearnerSupportDesk />} />
        <Route path="/trainer/teaching-practice-desk" element={<TrainerTeachingPracticeDesk />} />
        <Route path="/trainer/badge-award-desk" element={<TrainerBadgeAwardDesk66Page />} />
        <Route path="/trainer/path-viewer-desk" element={<TrainerPathViewerDesk66Page />} />
        <Route path="/trainer/peer-threads-desk" element={<TrainerPeerThreadsDesk66Page />} />
        <Route path="/trainer/integrity-cases-desk" element={<TrainerIntegrityCasesDesk66Page />} />
        <Route path="/trainer/oral-review-desk" element={<TrainerOralReviewDesk66Page />} />
        <Route path="/trainer/teaching-checks-desk" element={<TrainerTeachingChecksDesk66Page />} />
        <Route path="/trainer/embeds-desk" element={<TrainerEmbedsDesk66Page />} />
        <Route path="/trainer/help-answers-desk" element={<TrainerHelpAnswersDesk66Page />} />
        <Route path="/trainer/assessment-snapshots-desk" element={<TrainerSnapshotsDesk66Page />} />
        <Route path="/trainer/sign-out-desk" element={<TrainerSignOutDesk66Page />} />
        <Route path="/admin/workspace" element={<WorkspaceArea portal="admin" />} />
        <Route path="/admin/workspace/:area" element={<WorkspaceArea portal="admin" />} />
        <Route path="/admin/workspace/:area/:code" element={<WorkspaceArea portal="admin" />} />
        <Route path="/live/:sessionId/whiteboard" element={<LiveWhiteboardPage />} />
        <Route path="/admin/assignment-moderation" element={<AdminAssignmentModeration />} />
        <Route path="/admin/learning-paths" element={<AdminLearningPaths />} />
        <Route path="/admin/course-evaluations" element={<AdminCourseEvaluations />} />
        <Route path="/admin/content-catalogue" element={<AdminContentCatalogue />} /> {/* A26 */}
        <Route path="/admin/internal-audits" element={<AdminInternalAudits />} />
        <Route path="/admin/registry" element={<AdminRegistry />} />
        <Route path="/admin/results-approval" element={<AdminResultsApproval />} />
        <Route path="/admin/workflows" element={<AdminWorkflows />} />
        <Route path="/admin/institutional-analytics" element={<AdminInstitutionalAnalytics />} />
        <Route path="/admin/decision-centre" element={<AdminDecisionCentre />} />
        <Route path="/admin/testing-desk" element={<AdminTestingDesk />} />
        <Route path="/admin/authoring-studio" element={<AdminAuthoringStudio />} />
        <Route path="/admin/administration-desk" element={<AdminAdministrationDesk />} />
        <Route path="/admin/discussion-desk" element={<AdminDiscussionDesk />} />
        <Route path="/admin/developer-desk" element={<AdminDeveloperDesk />} />
        <Route path="/admin/release-desk" element={<AdminReleaseDesk />} />
        <Route path="/admin/ai-desk" element={<AdminAiDesk />} />
        <Route path="/admin/reliability-desk" element={<AdminReliabilityDesk />} />
        <Route path="/admin/accessibility-desk" element={<AdminAccessibilityDesk />} />
        <Route path="/admin/onboarding-desk" element={<AdminOnboardingDesk />} />
        <Route path="/admin/integrity-desk" element={<AdminIntegrityDesk />} />
        <Route path="/admin/support-desk" element={<AdminSupportDesk />} />
        <Route path="/admin/gamification-desk" element={<AdminGamificationDesk />} />
        <Route path="/admin/ai-trust-desk" element={<AdminAiTrustDesk />} />
        <Route path="/admin/search-desk" element={<AdminSearchDesk />} />
        <Route path="/admin/live-control" element={<AdminLiveControlDesk />} />
        <Route path="/admin/assignments-desk" element={<AdminAssignmentsDesk />} />
        <Route path="/admin/mobile-ops" element={<AdminMobileOpsDesk />} />
        <Route path="/admin/business-lab" element={<AdminLabDesk />} />
        <Route path="/admin/files-library" element={<AdminFilesDesk />} />
        <Route path="/admin/qa-peer-review" element={<AdminQaPeerDesk />} />
        <Route path="/admin/enrolment-desk" element={<AdminEnrolmentDesk />} />
        <Route path="/admin/appeals-office" element={<AdminAppealsOffice />} />
        <Route path="/admin/grading-office" element={<AdminGradingOffice />} />
        <Route path="/admin/attendance-office" element={<AdminAttendanceOffice />} />
        <Route path="/admin/certificate-office" element={<AdminCertificateOffice />} />
        <Route path="/admin/skills-practice" element={<AdminSkillsPractice />} />
        <Route path="/admin/exam-security-desk" element={<AdminExamSecurityDesk />} />
        <Route path="/admin/competency-curriculum" element={<AdminCompetencyCurriculum />} />
        <Route path="/admin/live-class-tools" element={<AdminLiveClassTools />} />
        <Route path="/admin/simulation-labs" element={<AdminSimulationLabs />} />
        <Route path="/admin/exam-bank-desk" element={<AdminExamBankDesk />} />
        <Route path="/admin/library-workbench" element={<AdminLibraryWorkbench />} />
        <Route path="/admin/practical-office" element={<AdminPracticalOffice />} />
        <Route path="/admin/feedback-quality-desk" element={<AdminFeedbackQualityDesk />} />
        <Route path="/admin/usability-desk" element={<AdminUsabilityDesk />} />
        <Route path="/admin/calendar-desk" element={<AdminCalendarDesk />} />
        <Route path="/admin/analytics-trust" element={<AdminAnalyticsTrustDesk />} />
        <Route path="/admin/result-approval-watch-desk" element={<AdminResultApprovalWatchDesk />} />
        <Route path="/admin/people-lookup-desk" element={<AdminPeopleLookupDesk />} />
        <Route path="/admin/examiner-export-desk" element={<AdminExaminerExportDesk />} />
        <Route path="/admin/examiner-trail-desk" element={<AdminExaminerTrailDesk />} />
        <Route path="/admin/grade-boundaries-desk" element={<AdminGradeBoundariesDesk />} />
        <Route path="/admin/scheduled-reports-desk" element={<AdminScheduledReportsDesk />} />
        <Route path="/admin/regulator-returns-desk" element={<AdminRegulatorReturnsDesk />} />
        <Route path="/admin/media-library-desk" element={<AdminMediaLibraryDesk />} />
        <Route path="/admin/books-of-account-desk" element={<AdminBooksOfAccountDesk />} />
        <Route path="/admin/kuccps-codes-desk" element={<AdminKuccpsCodesDesk />} />
        <Route path="/admin/support-actions-desk" element={<AdminSupportActionsDesk />} />
        <Route path="/admin/exam-day-office-desk" element={<AdminExamDayOfficeDesk />} />
        <Route path="/admin/library-staff-desk" element={<AdminLibraryStaffDesk />} />
        <Route path="/admin/knowledge-sources-desk" element={<AdminKnowledgeSourcesDesk />} />
        <Route path="/admin/credentials-desk" element={<AdminCredentialsDesk />} />
        <Route path="/admin/institutional-oversight-desk" element={<AdminInstitutionalOversightDesk />} />
        <Route path="/admin/registrar-actions-desk" element={<AdminRegistrarActionsDesk />} />
        <Route path="/admin/policy-compliance-desk" element={<AdminPolicyComplianceDesk />} />
        <Route path="/admin/extension-tools-desk" element={<AdminExtensionToolsDesk />} />
        <Route path="/admin/file-operations-desk" element={<AdminFileOperationsDesk />} />
        <Route path="/admin/data-ownership-desk" element={<AdminDataOwnershipDesk />} />
        <Route path="/admin/security-scans-privacy-desk" element={<AdminSecurityScansPrivacyDesk />} />
        <Route path="/admin/question-quality-desk" element={<AdminQuestionQualityDesk />} />
        <Route path="/admin/attendance-cases-desk" element={<AdminAttendanceCasesDesk />} />
        <Route path="/admin/quality-review-cases-desk" element={<AdminQualityReviewCasesDesk />} />
        <Route path="/admin/path-rules-desk" element={<AdminPathRulesDesk />} />
        <Route path="/admin/compliance-evidence-desk" element={<AdminComplianceEvidenceDesk />} />
        <Route path="/admin/competency-catalogue-desk" element={<AdminCompetencyCatalogueDesk />} />
        <Route path="/admin/role-dashboards-desk" element={<AdminRoleDashboardsDesk />} />
        <Route path="/admin/early-warning-model-desk" element={<AdminEarlyWarningModelDesk />} />
        <Route path="/admin/research-office-desk" element={<AdminResearchOfficeDesk />} />
        <Route path="/admin/course-lifecycle-desk" element={<AdminCourseLifecycleDesk />} />
        <Route path="/admin/content-review-desk" element={<AdminContentReviewDesk />} />
        <Route path="/admin/security-resilience-desk" element={<AdminSecurityResilienceDesk />} />
        <Route path="/admin/institutional-reports-desk" element={<AdminInstitutionalReportsDesk />} />
        <Route path="/admin/portfolio-review-desk" element={<AdminPortfolioReviewDesk />} />
        <Route path="/admin/proctoring-desk" element={<AdminProctoringDesk />} />
        <Route path="/admin/messages-alerts-desk" element={<AdminMessagesAlertsDesk />} />
        <Route path="/admin/backup-schedules-desk" element={<AdminBackupSchedulesDesk />} />
        <Route path="/admin/ai-oversight-desk" element={<AdminAiOversightDesk />} />
        <Route path="/admin/certificate-office-desk" element={<AdminCertificateOfficeDesk />} />
        <Route path="/admin/learner-support-desk" element={<AdminLearnerSupportDesk />} />
        <Route path="/admin/trainer-oversight-desk" element={<AdminTrainerOversightDesk />} />
        <Route path="/admin/security-privacy-desk" element={<AdminSecurityPrivacyDesk />} />
        <Route path="/admin/access-operations-desk" element={<AdminAccessOpsDesk />} />
        <Route path="/admin/badge-studio-desk" element={<AdminBadgeStudioDesk66Page />} />
        <Route path="/admin/path-viewer-desk" element={<AdminPathViewerDesk66Page />} />
        <Route path="/admin/stores-refunds-desk" element={<AdminFinanceStoresDesk66Page />} />
        <Route path="/admin/campus-events-desk" element={<AdminEventsPublishDesk66Page />} />
        <Route path="/admin/audit-permissions-desk" element={<AdminAuditPermissionsDesk66Page />} />
        <Route path="/admin/oral-review-desk" element={<AdminOralReviewDesk66Page />} />
        <Route path="/admin/support-queue-desk" element={<AdminSupportQueueDesk66Page />} />
        <Route path="/admin/privacy-register-desk" element={<AdminPrivacyRegisterDesk66Page />} />
        <Route path="/admin/lifecycle-desk" element={<AdminLifecycleDesk66Page />} />
        <Route path="/admin/report-hub-desk" element={<AdminReportHubDesk66Page />} />
        <Route path="/admin/export-jobs-desk" element={<AdminExportJobsDesk66Page />} />
        <Route path="/admin/migration-check-desk" element={<AdminMigrationDesk66Page />} />
        <Route path="/admin/assessment-snapshots-desk" element={<AdminSnapshotsDesk66Page />} />
        <Route path="/admin/placement-matches-desk" element={<AdminPlacementMatchesDesk66Page />} />
        <Route path="/admin/official-timetable-desk" element={<B7OfficialTimetableDeskPage />} />
        <Route path="/admin/finance-access-desk" element={<B7FinanceAccessDeskPage />} />
        <Route path="/admin/odel-standards-desk" element={<B7OdelStandardsDeskPage />} />
        <Route path="/admin/assessment-bodies-desk" element={<B7AssessmentBodiesDeskPage />} />
        <Route path="/student/equality" element={<B7StudentEqualityPage />} />
        <Route path="/trainer/observations" element={<B7TrainerObservationsPage />} />
        <Route path="/admin/equality-monitoring" element={<B7EqualityMonitoringPage />} />
        <Route path="/admin/quality-assurance-desk" element={<B7QualityAssuranceDeskPage />} />
        <Route path="/student/support-plan" element={<B7StudentSupportPlanPage />} />
        <Route path="/admin/wellbeing-reporting-desk" element={<B7WellbeingReportingDeskPage />} />
        <Route path="/admin/counselling-casework-desk" element={<B7CounsellingCaseworkDeskPage />} />
        <Route path="/trainer/workplace-assessments" element={<B7TrainerAssessmentsPage />} />
        <Route path="/admin/attachment-assurance-desk" element={<B7AttachmentAssuranceDeskPage />} />
        <Route path="/admin/attachment-agreements-desk" element={<B6AttachmentDeskPage />} />
        <Route path="/trainer/desk" element={<B10TrainerDeskPage />} />
        <Route path="/employer/desk" element={<B10EmployerDeskPage />} />
        <Route path="/employer/attachment-agreements" element={<B6EmployerAgreementPage />} />
        <Route path="/student/attachment-agreement" element={<B6StudentAgreementPage />} />
        <Route path="/admin/quality-compliance-desk" element={<B6QualityComplianceDeskPage />} />
        <Route path="/admin/ict-security-desk" element={<B6IctSecurityDeskPage />} />
        <Route path="/admin/data-protection-desk" element={<B6DataProtectionDeskPage />} />
        <Route path="/student/contact-preferences" element={<B6StudentPreferencesPage />} />
        <Route path="/student/surveys" element={<B6StudentSurveysPage />} />
        <Route path="/employer/data-sharing" element={<B6EmployerSharingPage />} />
        <Route path="/employer/messages" element={<B6EmployerMessagesPage />} />
        <Route path="/employer/alumni-openings" element={<B6EmployerOpportunitiesPage />} />
        <Route path="/employer/feedback" element={<B6EmployerFeedbackPage />} />
        <Route path="/employer/completion" element={<B6EmployerCompletionPage />} />
        <Route path="/employer/trainees" element={<B6EmployerTraineesPage />} />
        <Route path="/employer/team" element={<B6EmployerTeamPage />} />
        <Route path="/alumni/surveys" element={<B6AlumniSurveysPage />} />
        <Route path="/alumni/contact-preferences" element={<B6AlumniPreferencesPage />} />
        <Route path="/alumni/messages" element={<B6AlumniMessagesPage />} />
        <Route path="/alumni/corrections" element={<B6AlumniCorrectionsPage />} />
        <Route path="/alumni/opportunity-board" element={<B6AlumniBoardPage />} />
        <Route path="/alumni/profile" element={<B6AlumniProfilePage />} />
        <Route path="/admin/employer-feedback" element={<B6FeedbackStaffPage />} />
        <Route path="/admin/placement-completion-review" element={<B6CompletionReviewPage />} />
        <Route path="/admin/alumni-desk" element={<B6AlumniDeskPage />} />
        <Route path="/admin/retention-desk" element={<B6RetentionDeskPage />} />
        <Route path="/admin/data-sharing-desk" element={<B6SharingDeskPage />} />
        <Route path="/admin/communications-desk" element={<B6CommsDeskPage />} />
        <Route path="/admin/survey-studio" element={<B6SurveyStudioPage />} />
        <Route path="/admin/attachment-desk" element={<B5AttachmentDeskPage />} />
        <Route path="/admin/scholarship-committee" element={<B5ScholarshipCommitteePage />} />
        <Route path="/student/scholarships" element={<B5StudentScholarshipsPage />} />
        <Route path="/admin/command-injection-review" element={<B5CommandInjectionPage />} />
        <Route path="/admin/inspection-findings" element={<B5InspectionFindingsPage />} />
        <Route path="/admin/control-testing" element={<B5ControlTestingPage />} />
        <Route path="/admin/root-cause-analysis" element={<B4RootCausePage />} />
        <Route path="/admin/programme-resource-requests" element={<B4ResourceRequestsPage />} />
        <Route path="/admin/exec-department-spend" element={<B4ExecDepartmentSpendPage />} />
        <Route path="/admin/processor-contract-checks" element={<B4ContractChecksPage />} />
        <Route path="/admin/breach-notification-assessment" element={<B4NotificationAssessmentPage />} />
        <Route path="/admin/retention-exceptions" element={<B4RetentionExceptionsPage />} />
        <Route path="/admin/chain-integrity" element={<B3ChainIntegrityPage />} />
        <Route path="/admin/policy-approvals" element={<B3PolicyApprovalsPage />} />
        <Route path="/admin/delegation-limits" element={<B3DelegationLimitsPage />} />
        <Route path="/admin/reversal-follow-up" element={<B3ReversalFollowUpPage />} />
        <Route path="/admin/threshold-history" element={<B3ThresholdHistoryPage />} />
        <Route path="/admin/hr-gate-coverage" element={<B3GateCoveragePage />} />
        <Route path="/admin/hr-minimisation" element={<B3MinimisationPage />} />
        <Route path="/admin/grievance-routing" element={<B3GrievanceRoutingPage />} />
        <Route path="/admin/hr-retention" element={<B3RetentionPage />} />
        <Route path="/admin/record-corrections" element={<B3CorrectionQueuePage />} />
        <Route path="/admin/my-record-correction" element={<B3RecordCorrectionPage />} />
        <Route path="/admin/hr-reports" element={<B3HrReportsPage />} />
        <Route path="/admin/hr-doc-access" element={<B3DocAccessPage />} />
        <Route path="/admin/board-access" element={<B3BoardAccessPage />} />
        <Route path="/admin/performance-targets" element={<B3PerformanceTargetsPage />} />
        <Route path="/admin/regulatory-deadlines" element={<B3RegulatoryDeadlinesPage />} />
        <Route path="/admin/restricted-reports" element={<B3RestrictedReportsPage />} />
        <Route path="/admin/policy-reviews" element={<B3PolicyReviewsPage />} />
        <Route path="/student/requests" element={<B9StudentRequestsPage />} />
        <Route path="/student/data-responses" element={<B10MyDataResponsesPage />} />
        <Route path="/student/registration-slip" element={<B10RegistrationSlipPage />} />
        <Route path="/alumni/events-engagement" element={<B10EventsEngagementPage />} />
        <Route path="/alumni/requests" element={<B9AlumniRequestsPage />} />
        <Route path="/trainer/notices" element={<B9TrainerNoticesPage />} />
        <Route path="/admin/service-requests" element={<B9ServiceQueuePage />} />
        <Route path="/admin/staff-notices" element={<B9NoticesPage />} />
        <Route path="/admin/development-needs" element={<B9NeedsPage />} />
        <Route path="/admin/career-desk" element={<B9CareerDeskPage />} />
        <Route path="/admin/department-desk" element={<B10DepartmentDeskPage />} />
        <Route path="/admin/programme-desk" element={<B10ProgrammeDeskPage />} />
        <Route path="/admin/registry-control" element={<B10RegistryControlPage />} />
        <Route path="/admin/service-assurance" element={<B12ServiceAssurancePage />} />
        <Route path="/admin/identity-controls" element={<B12IdentityControlsPage />} />
        <Route path="/admin/assessment-evidence" element={<B12AssessmentEvidencePage />} />
        <Route path="/admin/career-appointments" element={<B12StaffCareerPage />} />
        <Route path="/student/career-appointments" element={<B12StudentCareerPage />} />
        <Route path="/admin/platform-assurance" element={<B10PlatformAssurancePage />} />
        <Route path="/admin/data-governance-desk" element={<B10DprDeskPage />} />
        <Route path="/admin/audit-desk" element={<B9AuditDeskPage />} />
        <Route path="/admin/inspection-desk" element={<B9InspectionDeskPage />} />
        <Route path="/admin/board-library" element={<B3BoardLibraryPage />} />
        <Route path="/admin/board-reports" element={<B3BoardReportsPage />} />
        <Route path="/admin/exec-staff-performance" element={<B3ExecStaffPerformancePage />} />
        <Route path="/admin/exec-risks" element={<B3ExecRisksPage />} />
        <Route path="/admin/exec-budget" element={<B3ExecBudgetPage />} />
        <Route path="/admin/exec-delivery" element={<B3ExecDeliveryPage />} />
        <Route path="/admin/exec-trends" element={<B3ExecTrendsPage />} />
        <Route path="/admin/exec-overview" element={<B3ExecOverviewPage />} />
        <Route path="/applicant/correspondence" element={<B3ApplicantCorrespondencePage />} />
        <Route path="/applicant/eligibility" element={<B3ApplicantEligibilityPage />} />
        <Route path="/applicant/requirements" element={<B3ApplicantRequirementsPage />} />
        <Route path="/applicant/privacy" element={<B3ApplicantNoticePage />} />
        <Route path="/admin/applicant-comms" element={<B3CommsComposerPage />} />
        <Route path="/admin/applicant-audit-trail" element={<B3AuditTrailPage />} />
        <Route path="/admin/capacity-watch" element={<B3CapacityWatchPage />} />
        <Route path="/admin/admission-statistics" element={<B3AdmissionStatisticsPage />} />
        <Route path="/admin/applicant-duplicates" element={<B3DuplicatesPage />} />
        <Route path="/admin/eligibility-check" element={<B3EligibilityPage />} />
        <Route path="/admin/doc-checklist" element={<B3DocChecklistConfigPage />} />
        <Route path="/admin/applicant-notice" element={<B3NoticeAdminPage />} />
        <Route path="/admin/workflow-performance" element={<WorkflowPerformancePage />} />
        <Route path="/admin/hr-workforce" element={<HrWorkforcePage />} />
        <Route path="/admin/governance-dashboard" element={<GovernanceDashboardPage />} />
        <Route path="/admin/admissions-overview" element={<AdmissionsOverviewPage />} />
        <Route path="/admin/governance-record-gate" element={<RecordGatePage />} />
        <Route path="/admin/governance-security" element={<SecurityExceptionsPage />} />
        <Route path="/admin/governance-capabilities" element={<CapabilityMatrixPage />} />
        <Route path="/admin/governance-library" element={<BoardLibraryPage />} />
        <Route path="/admin/governance-packs" element={<BoardPacksPage />} />
        <Route path="/admin/governance-conflicts" element={<ConflictOfInterestPage />} />
        <Route path="/admin/governance-attendance" element={<MeetingAttendancePage />} />
        <Route path="/admin/governance-committees" element={<CommitteeRosterPage />} />
        <Route path="/admin/governance-objectives" element={<StrategicObjectivesPage />} />
        <Route path="/admin/governance-desk" element={<GovernanceHubPage />} />
        <Route path="/admin/hr-roster" element={<HrDepartmentRosterPage />} />
        <Route path="/admin/hr-grievances" element={<HrGrievanceDeskPage />} />
        <Route path="/admin/hr-offboarding" element={<HrOffboardingDeskPage />} />
        <Route path="/admin/hr-appraisal-desk" element={<HrAppraisalDeskPage />} />
        <Route path="/admin/hr-attendance-desk" element={<HrAttendanceDeskPage />} />
        <Route path="/admin/hr-leave-desk" element={<HrLeaveDeskPage />} />
        <Route path="/admin/hr-contracts" element={<HrContractsDeskPage />} />
        <Route path="/admin/hr-personnel" element={<HrPersonnelFilePage />} />
        <Route path="/admin/hr-recruitment" element={<HrRecruitmentPage />} />
        <Route path="/admin/hr-desk" element={<HrHubPage />} />
        <Route path="/trainer/my-grievance" element={<TrainerStaffGrievancePage />} />
        <Route path="/admin/my-grievance" element={<StaffGrievancePage />} />
        <Route path="/trainer/my-appraisal" element={<TrainerStaffAppraisalPage />} />
        <Route path="/admin/my-appraisal" element={<StaffAppraisalPage />} />
        <Route path="/trainer/my-attendance" element={<TrainerStaffAttendancePage />} />
        <Route path="/admin/my-attendance" element={<StaffAttendancePage />} />
        <Route path="/trainer/my-leave" element={<TrainerStaffLeavePage />} />
        <Route path="/admin/my-leave" element={<StaffLeavePage />} />
        <Route path="/admin/admissions-retention" element={<AdmissionsRetentionPage />} />
        <Route path="/admin/admissions-support" element={<AdmissionsSupportDeskPage />} />
        <Route path="/admin/admissions-corrections" element={<AdmissionsCorrectionsPage />} />
        <Route path="/admin/admissions-appeals" element={<AdmissionsAppealsPage />} />
        <Route path="/admin/admissions-capacity" element={<AdmissionsCapacityPage />} />
        <Route path="/admin/admissions-offers" element={<AdmissionsOffersPage />} />
        <Route path="/admin/admissions-info-requests" element={<AdmissionsInfoRequestsPage />} />
        <Route path="/admin/admissions-journey-desk" element={<AdmissionsJourneyHubPage />} />
        <Route path="/applicant/withdraw" element={<ApplicantWithdrawPage />} />
        <Route path="/applicant/support" element={<ApplicantSupportPage />} />
        <Route path="/applicant/preferences" element={<ApplicantPreferencesPage />} />
        <Route path="/applicant/corrections" element={<ApplicantCorrectionsPage />} />
        <Route path="/applicant/messages" element={<ApplicantMessagesPage />} />
        <Route path="/applicant/appeal" element={<ApplicantAppealPage />} />
        <Route path="/applicant/offer" element={<ApplicantOfferPage />} />
        <Route path="/applicant/info-requests" element={<ApplicantInfoRequestsPage />} />
        <Route path="/applicant/documents" element={<ApplicantDocumentsPage />} />
        <Route path="/applicant/home" element={<ApplicantHomePage />} />
        <Route path="/admin/workflow-case" element={<WorkflowCasePage />} />
        <Route path="/admin/workflow-overdue" element={<WorkflowOverduePage />} />
        <Route path="/admin/workflow-versions" element={<WorkflowVersionsPage />} />
        <Route path="/admin/approval-thresholds" element={<ApprovalThresholdsPage />} />
        <Route path="/admin/workflow-designer" element={<WorkflowDesignerPage />} />
        <Route path="/admin/workflow-delegations" element={<WorkflowDelegationsPage />} />
        <Route path="/admin/workflow-returned" element={<WorkflowReturnedPage />} />
        <Route path="/admin/workflow-approvals" element={<WorkflowApprovalsPage />} />
        <Route path="/admin/workflow-desk" element={<WorkflowHubPage />} />
        <Route path="/student/discussion-desk" element={<StudentDiscussionDesk />} />
        <Route path="/student/acceptance-testing" element={<StudentAcceptanceTesting />} />
        <Route path="/student/accessibility-desk" element={<StudentAccessibilityDesk />} />
        <Route path="/student/onboarding-desk" element={<StudentOnboardingDesk />} />
        <Route path="/student/integrity-desk" element={<StudentIntegrityDesk />} />
        <Route path="/student/gamification-desk" element={<StudentGamificationDesk />} />
        <Route path="/student/ai-trust-desk" element={<StudentAiTrustDesk />} />
        <Route path="/student/search-desk" element={<StudentSearchDesk />} />
        <Route path="/student/coursework-desk" element={<StudentCourseworkDesk />} />
        <Route path="/student/mobile-desk" element={<StudentMobileDesk />} />
        <Route path="/student/business-lab" element={<StudentLabDesk />} />
        <Route path="/student/files-library" element={<StudentFilesDesk />} />
        <Route path="/student/enrolment-desk" element={<StudentEnrolmentDesk />} />
        <Route path="/student/appeals-help" element={<StudentAppealsHelp />} />
        <Route path="/student/special-consideration" element={<StudentConsiderationDesk />} />
        <Route path="/student/my-attendance" element={<StudentMyAttendance />} />
        <Route path="/student/my-certificates" element={<StudentMyCertificates />} />
        <Route path="/student/skills-practice" element={<StudentSkillsPractice />} />
        <Route path="/student/my-competence" element={<StudentMyCompetence />} />
        <Route path="/student/live-class-help" element={<StudentLiveClassHelp />} />
        <Route path="/student/simulation-labs" element={<StudentSimulationLabs />} />
        <Route path="/student/sit-exam" element={<StudentSitExamDesk />} />
        <Route path="/student/give-feedback" element={<StudentGiveFeedback />} />
        <Route path="/student/my-reports" element={<StudentMyReportsDesk />} />
        <Route path="/student/study-planner" element={<StudentStudyPlanner />} />
        <Route path="/student/my-review-rules-desk" element={<StudentMyReviewRulesDesk />} />
        <Route path="/student/my-learning-record-desk" element={<StudentMyLearningRecordDesk />} />
        <Route path="/student/my-exam-day-desk" element={<StudentMyExamDayDesk />} />
        <Route path="/student/course-extras-desk" element={<StudentCourseExtrasDesk />} />
        <Route path="/student/my-reading-desk" element={<StudentMyReadingDesk />} />
        <Route path="/student/my-documents-desk" element={<StudentMyDocumentsDesk />} />
        <Route path="/student/assignment-hand-in-desk" element={<StudentAssignmentTextHandInDesk />} />
        <Route path="/student/attendance-disputes-desk" element={<StudentAttendanceDisputesDesk />} />
        <Route path="/student/my-path-help-desk" element={<StudentMyPathHelpDesk />} />
        <Route path="/student/my-research-desk" element={<StudentMyResearchDesk />} />
        <Route path="/student/hand-in-groups-desk" element={<StudentHandInAndGroupsDesk />} />
        <Route path="/student/portfolio-care-desk" element={<StudentPortfolioCareDesk />} />
        <Route path="/student/proctored-exam-desk" element={<StudentProctoredExamDesk />} />
        <Route path="/student/help-and-support-desk" element={<StudentSupportHelpDesk />} />
        <Route path="/student/my-learning-desk" element={<StudentMyLearningDesk />} />
        <Route path="/student/my-paths-desk" element={<StudentMyPathsDesk66Page />} />
        <Route path="/student/my-peer-reviews-desk" element={<StudentMyPeerReviewsDesk66Page />} />
        <Route path="/student/campus-events-desk" element={<StudentCampusEventsDesk66Page />} />
        <Route path="/student/study-record-desk" element={<StudentStudyRecordDesk66Page />} />
        <Route path="/student/messages-help-desk" element={<StudentStudentExtrasDesk66Page />} />
        <Route path="/student/rpl-track-desk" element={<StudentRplTrackDesk66Page />} />
        <Route path="/student/ai-privacy-desk" element={<StudentPrivacyRegisterDesk66Page />} />
        <Route path="/student/help-answers-desk" element={<StudentHelpAnswersDesk66Page />} />
        <Route path="/student/sign-out-desk" element={<StudentSignOutDesk66Page />} />

        <Route path="/employer/dashboard" element={<EmployerDashboard />} />
        <Route path="/employer/postings" element={<EmployerPostings />} />
        <Route path="/employer/placements" element={<EmployerPlacements />} />

        <Route path="/alumni/dashboard" element={<AlumniDashboard />} />
      </Route>
      </Route>

      <Route path="/forgot-password" element={<PublicLayout><ForgotPassword /></PublicLayout>} />
      <Route path="/sso/callback" element={<PublicLayout><SsoCallback /></PublicLayout>} />
      <Route path="/accept-invitation" element={<PublicLayout><AcceptInvitation /></PublicLayout>} />
      <Route path="*" element={<PublicLayout><NotFound /></PublicLayout>} />
    </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
