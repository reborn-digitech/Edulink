import type { ReactNode } from "react";
import { notFoundAtCollege } from "@/lib/school-only-page";

/** The school's review rounds, which ask about its teachers (the office's and the head's): a college asks its students through the quality cell's surveys. At a college every page here answers the app's 404 (notFoundAtCollege). */
export default async function AdminReviewsLayout({ children }: { children: ReactNode }) {
  await notFoundAtCollege();
  return children;
}
