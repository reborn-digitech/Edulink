import type { ReactNode } from "react";
import { notFoundAtCollege } from "@/lib/school-only-page";

/** The questionnaires a school's review rounds ask a pupil or a guardian: a college student's surveys are under /student/voice. At a college every page here answers the app's 404 (notFoundAtCollege). */
export default async function ReviewsLayout({ children }: { children: ReactNode }) {
  await notFoundAtCollege();
  return children;
}
