// A57 — trainer view of the learning-path desk (assign paths, analytics, step rules, support referrals).
import PathDesk from "../../components/portal/PathDesk";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerPathDesk() {
  return <PathDesk portal="trainer" links={links} roleName="Trainer portal" />;
}
