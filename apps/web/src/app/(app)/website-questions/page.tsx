import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { requireRole } from "@/lib/tenancy";
import { isAdmissionsContact } from "@/lib/enquiries";
import { isModuleOn } from "@/lib/modules";
import { siteInbox } from "@/lib/site-inbox";
import { PageHeader } from "@/components/ui/page-header";
import { QuestionsPanel } from "./questions-panel";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("website.enquiriesTitle") };
}

/**
 * /website-questions — the website's questions for the teacher, lecturer or head of department the school named as its
 * admissions contact: that person alone is told of each question, and the website editor, where the office and the head
 * answer them, is closed to them. Not here for anybody else.
 */
export default async function WebsiteQuestionsPage() {
  const ctx = await requireRole("TEACHER", "FACULTY", "HOD");
  if (!(await isAdmissionsContact(ctx)) || !(await isModuleOn(ctx.schoolId, "WEBSITE"))) notFound();
  const t = await getT();
  const [inbox, school] = await Promise.all([siteInbox(ctx), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } })]);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("website.enquiriesTitle")} description={t("enquiries.websiteIntro")} back={{ href: "/enquiries", label: t("enquiries.title") }} />
      <QuestionsPanel inbox={inbox} timeZone={school.timezone} />
    </div>
  );
}
