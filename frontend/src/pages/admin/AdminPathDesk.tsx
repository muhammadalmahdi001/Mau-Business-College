// A57 — programme-lead view of the learning-path desk (step rules, analytics, revisions, referrals).
import PathDesk from "../../components/portal/PathDesk";
import { adminLinks as links } from "./adminLinks";

export default function AdminPathDesk() {
  return <PathDesk portal="admin" links={links} roleName="Admin portal" />;
}
