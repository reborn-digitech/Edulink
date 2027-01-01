import type { Metadata } from "next";
import { ModuleOff } from "@/components/module-off";
import { MarksSheet, PrintSheet, RegisterSheet, ShortageSheet } from "@/components/academics/print-sheets";
import { TermPicker } from "@/components/academics/term-picker";
import { internalSheet } from "@/lib/academics-assessment";
import { courseHeading, registerRows, shortageList } from "@/lib/academics-register";
import { zoneOf } from "@/lib/academics";
import { isoToDisplayDate, todayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { PrintButton } from "../../../substitutions/print/print-button";
import { academicsGate, one, type SearchParams } from "../../shared";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.printRegister"), robots: { index: false, follow: false } };
}

/** The office's papers: a term's shortage list, or, with `offeringId`, one course's register (`sheet=marks`: its internal marks; `sheet=shortage`: its shortage list). */
export default async function AttendancePrintPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, streams } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const offeringId = one(params.offeringId);
  const which = one(params.sheet);
  const [school, zone] = await Promise.all([db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { name: true } }), zoneOf(ctx.schoolId)]);
  const printed = t("academics.printedOn", { date: isoToDisplayDate(todayKey(zone)) });
  const back = { back: "/admin/academics/attendance", backLabel: t("academics.tabAttendance") };
  if (!offeringId) {
    const list = await shortageList(ctx, { termId: one(params.termId) });
    return (
      <PrintSheet {...back} tools={<><TermPicker t={t} terms={list.terms} current={list.term?.id ?? null} path="/admin/academics/attendance/print" /><PrintButton /></>} title={t("academics.shortageTitle")} lines={[school.name, list.term?.name ?? null, printed]}>
        <ShortageSheet t={t} rows={list.rows} />
      </PrintSheet>
    );
  }
  const body = which === "marks" ? <MarksSheet t={t} sheet={await internalSheet(ctx, offeringId)} /> : which === "shortage" ? <ShortageSheet t={t} rows={(await shortageList(ctx, { offeringId })).rows} /> : <RegisterSheet t={t} register={await registerRows(ctx, offeringId)} streams={streams} />;
  const head = await courseHeading(ctx.schoolId, offeringId);
  return (
    <PrintSheet {...back} tools={<PrintButton />} title={t(which === "marks" ? "academics.marksPrintTitle" : which === "shortage" ? "academics.shortageTitle" : "academics.registerPrintTitle")} lines={[school.name, [head.courseCode, head.courseName, head.divisionName].filter(Boolean).join(" · "), [head.termName, head.facultyName].filter(Boolean).join(" · "), printed]}>
      {body}
    </PrintSheet>
  );
}
