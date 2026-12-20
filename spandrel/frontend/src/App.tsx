import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./layout/Shell";
import { useSession } from "./state/session";
import { Alert, Button, Loader } from "./ui/kit";
import SignIn from "./pages/SignIn";

const Home = lazy(() => import("./pages/Home"));
const Account = lazy(() => import("./pages/Account"));
const Assistant = lazy(() => import("./pages/chat/Assistant"));
const Knowledge = lazy(() => import("./pages/knowledge/Knowledge"));
const KnowledgeDoc = lazy(() => import("./pages/knowledge/KnowledgeDoc"));
const Documents = lazy(() => import("./pages/documents/Documents"));
const DocumentView = lazy(() => import("./pages/documents/DocumentView"));
const Research = lazy(() => import("./pages/research/Research"));
const ProjectView = lazy(() => import("./pages/research/ProjectView"));
const Learning = lazy(() => import("./pages/learning/Learning"));
const CourseView = lazy(() => import("./pages/learning/CourseView"));
const Analysis = lazy(() => import("./pages/analysis/Analysis"));
const DatasetView = lazy(() => import("./pages/analysis/DatasetView"));
const Platform = lazy(() => import("./pages/admin/Platform"));
const Models = lazy(() => import("./pages/admin/Models"));
const People = lazy(() => import("./pages/admin/People"));
const ControlRoom = lazy(() => import("./pages/control/ControlRoom"));
const Accounts = lazy(() => import("./pages/control/Accounts"));
const AiModels = lazy(() => import("./pages/control/AiModels"));
const Modules = lazy(() => import("./pages/control/Modules"));
const Content = lazy(() => import("./pages/control/Content"));
const Safeguards = lazy(() => import("./pages/control/Safeguards"));
const SettingsPage = lazy(() => import("./pages/control/Settings"));
const Readiness = lazy(() => import("./pages/control/Readiness"));
const Operations = lazy(() => import("./pages/ops/Operations"));
const PlatformOps = lazy(() => import("./pages/ops/Platform"));
const Release = lazy(() => import("./pages/ops/Release"));
const Security = lazy(() => import("./pages/security/Security"));
const Connections = lazy(() => import("./pages/connections/Connections"));
const Agents = lazy(() => import("./pages/agents/Agents"));
const Office = lazy(() => import("./pages/office/Office"));
const Desk = lazy(() => import("./pages/desk/Desk"));
const Decisions = lazy(() => import("./pages/decisions/Decisions"));
const Processes = lazy(() => import("./pages/processes/Processes"));
const Reports = lazy(() => import("./pages/intgtools/Reports"));
const Signing = lazy(() => import("./pages/intgtools/Signing"));
const RoleMap = lazy(() => import("./pages/roles/RoleMap"));
const RoleChanges = lazy(() => import("./pages/roles/RoleChanges"));
const Imports = lazy(() => import("./pages/imports/Imports"));
const Cases = lazy(() => import("./pages/cases/Cases"));
const Privacy = lazy(() => import("./pages/security/Privacy"));

function NotFound() {
  return (
    <div className="page">
      <Alert kind="warn" title="This page does not exist">
        Use the menu on the left, or press Ctrl K to jump to a screen.
      </Alert>
    </div>
  );
}

function Guard({ perm, children }: { perm?: string[]; children: JSX.Element }) {
  const { canAny } = useSession();
  if (perm && !canAny(...perm))
    return (
      <div className="page">
        <Alert kind="warn" title="Not available for your role">
          Ask a platform administrator if you need access to this area.
        </Alert>
      </div>
    );
  return children;
}

export default function App() {
  const { status, error, refresh } = useSession();
  if (status === "loading") return <Loader text="Opening your workspace" />;
  if (status === "error")
    return (
      <div className="page">
        <Alert kind="bad" title="Spandrel could not start" action={<Button onClick={() => refresh()}>Retry</Button>}>
          {error}
        </Alert>
      </div>
    );
  if (status === "anonymous") return <SignIn />;
  return (
    <BrowserRouter>
      <Suspense fallback={<Loader />}>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Home />} />
            <Route
              path="assistant"
              element={
                <Guard perm={["chat.use"]}>
                  <Assistant />
                </Guard>
              }
            />
            <Route
              path="assistant/:id"
              element={
                <Guard perm={["chat.use"]}>
                  <Assistant />
                </Guard>
              }
            />
            <Route
              path="knowledge"
              element={
                <Guard perm={["knowledge.read"]}>
                  <Knowledge />
                </Guard>
              }
            />
            <Route
              path="knowledge/documents/:id"
              element={
                <Guard perm={["knowledge.read"]}>
                  <KnowledgeDoc />
                </Guard>
              }
            />
            <Route
              path="documents"
              element={
                <Guard perm={["doc.use"]}>
                  <Documents />
                </Guard>
              }
            />
            <Route
              path="documents/:id"
              element={
                <Guard perm={["doc.use"]}>
                  <DocumentView />
                </Guard>
              }
            />
            <Route
              path="research"
              element={
                <Guard perm={["res.use"]}>
                  <Research />
                </Guard>
              }
            />
            <Route
              path="research/:pid"
              element={
                <Guard perm={["res.use"]}>
                  <ProjectView />
                </Guard>
              }
            />
            <Route
              path="learning"
              element={
                <Guard perm={["edu.use"]}>
                  <Learning />
                </Guard>
              }
            />
            <Route
              path="learning/:cid"
              element={
                <Guard perm={["edu.use"]}>
                  <CourseView />
                </Guard>
              }
            />
            <Route
              path="analysis"
              element={
                <Guard perm={["ana.use"]}>
                  <Analysis />
                </Guard>
              }
            />
            <Route
              path="analysis/datasets/:id"
              element={
                <Guard perm={["ana.use"]}>
                  <DatasetView />
                </Guard>
              }
            />
            <Route
              path="admin"
              element={
                <Guard perm={["platform.read"]}>
                  <Platform />
                </Guard>
              }
            />
            <Route
              path="admin/models"
              element={
                <Guard perm={["models.admin"]}>
                  <Models />
                </Guard>
              }
            />
            <Route
              path="admin/people"
              element={
                <Guard perm={["platform.read"]}>
                  <People />
                </Guard>
              }
            />
            <Route
              path="control"
              element={
                <Guard perm={["adm.use"]}>
                  <ControlRoom />
                </Guard>
              }
            />
            <Route
              path="control/people"
              element={
                <Guard perm={["adm.use"]}>
                  <Accounts />
                </Guard>
              }
            />
            <Route
              path="control/ai"
              element={
                <Guard perm={["adm.use"]}>
                  <AiModels />
                </Guard>
              }
            />
            <Route
              path="control/modules"
              element={
                <Guard perm={["adm.use"]}>
                  <Modules />
                </Guard>
              }
            />
            <Route
              path="control/content"
              element={
                <Guard perm={["adm.use"]}>
                  <Content />
                </Guard>
              }
            />
            <Route
              path="control/safeguards"
              element={
                <Guard perm={["adm.use"]}>
                  <Safeguards />
                </Guard>
              }
            />
            <Route
              path="control/settings"
              element={
                <Guard perm={["adm.use"]}>
                  <SettingsPage />
                </Guard>
              }
            />
            <Route
              path="control/readiness"
              element={
                <Guard perm={["adm.use"]}>
                  <Readiness />
                </Guard>
              }
            />
            <Route
              path="ops"
              element={
                <Guard perm={["ops.read"]}>
                  <Operations />
                </Guard>
              }
            />
            <Route
              path="ops/servers"
              element={
                <Guard perm={["ops.read"]}>
                  <PlatformOps />
                </Guard>
              }
            />
            <Route
              path="ops/release"
              element={
                <Guard perm={["ops.read"]}>
                  <Release />
                </Guard>
              }
            />
            <Route
              path="security"
              element={
                <Guard perm={["sec.officer"]}>
                  <Security />
                </Guard>
              }
            />
            <Route
              path="connections"
              element={
                <Guard perm={["intg.read"]}>
                  <Connections />
                </Guard>
              }
            />
            <Route
              path="agents"
              element={
                <Guard perm={["agt.use"]}>
                  <Agents />
                </Guard>
              }
            />
            <Route path="office" element={<Guard perm={["ins.manage"]}><Office /></Guard>} />
            <Route path="desk" element={<Guard perm={["ins.use"]}><Desk /></Guard>} />
            <Route path="decisions" element={<Guard perm={["ins.manage"]}><Decisions /></Guard>} />
            <Route path="processes" element={<Guard perm={["ins.manage"]}><Processes /></Guard>} />
            <Route path="reports" element={<Guard perm={["intg.read"]}><Reports /></Guard>} />
            <Route path="signing" element={<Guard perm={["intg.admin"]}><Signing /></Guard>} />
            <Route path="role-map" element={<Guard perm={["intg.read"]}><RoleMap /></Guard>} />
            <Route path="role-changes" element={<Guard perm={["intg.read"]}><RoleChanges /></Guard>} />
            <Route path="imports" element={<Guard perm={["ins.manage"]}><Imports /></Guard>} />
            <Route path="cases" element={<Guard perm={["ins.use"]}><Cases /></Guard>} />
            <Route path="privacy" element={<Privacy />} />
            <Route path="account" element={<Account />} />
            <Route path="home" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
