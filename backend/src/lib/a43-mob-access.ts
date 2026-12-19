// A43 MOB — course access guard for the mobile services.
import { canAccessCourseContent } from "./course-access.js";
import { fail, type Actor } from "./a43-kit.js";
export async function mustSeeCourse(actor: Actor, courseId: string) {
  if (!(await canAccessCourseContent(actor, courseId))) fail(403, "You can't open this course.");
}
