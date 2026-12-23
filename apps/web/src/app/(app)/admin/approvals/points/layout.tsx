import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { institutionKindOf } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";

/** The points of a council's letter are a college's: at a school every page here answers the app's 404. */
export default async function PointsLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (session?.schoolId && !isCollegeKind(await institutionKindOf(session.schoolId))) notFound();
  return children;
}
