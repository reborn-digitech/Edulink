import type { Metadata } from "next";
import { internshipKindsFor } from "@edulink/contracts";
import { getT } from "@/lib/i18n/server";
import { streamsOf } from "@/lib/streams";
import { listCompanies } from "@/lib/placement";
import { listInternships } from "@/lib/placement-internships";
import { supervisors } from "@/lib/placement-projects";
import { CellFrame, cellContext } from "@/components/placement/parts";
import { InternshipStaffList } from "@/components/placement/internships";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("placement.tabInternships"), robots: { index: false, follow: false } };
}

/** Every internship of the college under the AICTE policy, for the cell to approve, follow and credit. */
export default async function InternshipsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; page?: string; open?: string }> }) {
  const { ctx, t, locale, on, college, canWrite } = await cellContext();
  const { ok, error, page, open } = await searchParams;
  if (!on) return <CellFrame t={t} on={false} college={college} current="internships" title={t("placement.tabInternships")}>{null}</CellFrame>;
  // The cell corrects here, and says which company of its list an internship is at; the office and the principal read.
  const [list, people, streams, listed] = await Promise.all([listInternships(ctx, Number(page) || 1), supervisors(ctx.schoolId), streamsOf(ctx.schoolId), canWrite ? listCompanies(ctx) : null]);
  return (
    <CellFrame t={t} on college={college} current="internships" title={t("placement.tabInternships")} description={t("placement.internshipsIntro")} ok={ok} error={error}>
      <InternshipStaffList internships={list.internships} t={t} back="/placement/internships" canDecide={list.canDecide} supervisors={people} rule={list.rule} ruleKinds={list.ruleKinds} uncapped={list.uncapped} paging={list} locale={locale} kinds={internshipKindsFor(streams)} companies={listed?.companies.map(({ id, name }) => ({ id, name }))} open={open} />
    </CellFrame>
  );
}
