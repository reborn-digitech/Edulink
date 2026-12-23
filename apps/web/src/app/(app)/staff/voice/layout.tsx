import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { institutionKindOf } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";

/** A committee's cases are a college's: at a school this page answers the app's 404. */
export default async function StaffVoiceLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (session?.schoolId && !isCollegeKind(await institutionKindOf(session.schoolId))) notFound();
  return children;
}
