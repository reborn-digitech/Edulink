import type { Metadata } from "next";
import Link from "next/link";
import { WarningIcon } from "@phosphor-icons/react/ssr";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { LINK } from "@/components/module-flash";
import { AttendanceReportTable } from "@/components/academics/report-table";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { attendanceReport } from "@/lib/academics-attendance";
import { formatInZone } from "@/lib/dates";
import { db } from "@/lib/db";
import { getLocale, getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.defaultersTitle") };
}

/**
 * The department's defaulters this term, below their programme's rule and
 * not condoned. Opening the list tells each of them (and their guardians,
 * where the student allows) — once a week per course at most.
 */
export default async function HodDefaultersPage() {
  const ctx = await requireRole("HOD");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "ACADEMICS"))) return <ModuleOff page module="ACADEMICS" t={t} college />;
  const [report, school] = await Promise.all([attendanceReport(ctx, { defaultersOnly: "1" }), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } })]);
  const students = new Set(report.rows.map((r) => r.studentMembershipId)).size;
  return (
    <div className="space-y-6">
      <PageHeader title={t("academics.defaultersTitle")} description={t("academics.hodDefaultersIntro")} />
      <Card>
        <CardHeader icon={<WarningIcon weight="duotone" className="size-5" />} title={t("academics.defaultersCount", { n: students })} description={report.noticesSent ? t(report.noticesSent === 1 ? "academics.noticesSentOne" : "academics.noticesSent", { n: report.noticesSent }) : students ? t("academics.noticesNoneNew") : undefined} />
        <CardBody className="space-y-3">
          <p className="text-sm"><Link className={LINK} href="/hod/defaulters/print">{t("academics.printShortage")}</Link></p>
          {report.rows.length ? <p className="text-sm text-fg-muted">{t("academics.defaulterCourses", { n: report.rows.length })}</p> : null}
          <AttendanceReportTable t={t} rows={report.rows} formatAt={(iso) => formatInZone(new Date(iso), school.timezone, { day: "numeric", month: "short" }, locale)} />
        </CardBody>
      </Card>
    </div>
  );
}
