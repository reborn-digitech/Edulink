import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { isCollegeKind } from "@/lib/institution";
import { newestCardHref } from "@/lib/report-cards";
import { menuKinds, notFoundAtCollege } from "@/lib/school-only-page";
import { getSession } from "@/lib/session";

/** The school's exams, marks and report cards that the head, a pupil and a guardian read: a college student's are /student/exams. At a college every page here answers the app's 404 (notFoundAtCollege; the owner's word of 15 November 2026), but for a student or guardian with a published card: the notice of a card stored before 23 December 2026 points here, so they are taken to the card. */
export default async function ExamsLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (session?.role === "STUDENT" || session?.role === "PARENT") {
    const kinds = await menuKinds(session);
    const card = kinds.length > 0 && kinds.every((kind) => isCollegeKind(kind)) ? await newestCardHref(session) : null;
    if (card) redirect(card);
  }
  await notFoundAtCollege();
  return children;
}
