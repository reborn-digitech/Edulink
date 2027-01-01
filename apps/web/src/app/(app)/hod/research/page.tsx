import type { Metadata } from "next";
import { activityYearQuerySchema } from "@edulink/contracts";
import { getT } from "@/lib/i18n/server";
import { TeacherResearch } from "@/components/iqac/teacher-research";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.navDeptResearch"), robots: { index: false, follow: false } };
}

/** The department's research, activities and course feedback (module IQAC, 4 Oct 2026), under the HOD's home. */
export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; edit?: string; year?: string; activity?: string; page?: string; list?: string }> }) {
  const { ok, error, edit, year, activity, page, list } = await searchParams;
  return <TeacherResearch role="HOD" back="/hod/research" ok={ok} error={error} edit={edit} year={activityYearQuerySchema.safeParse({ year: year || undefined }).data?.year} activity={activity} page={page} list={list} />;
}
