import type { Metadata } from "next";
import { ModuleOff } from "@/components/module-off";
import { MarksSheet, PrintSheet, RegisterSheet, ShortageSheet } from "@/components/academics/print-sheets";
import { internalSheet } from "@/lib/academics-assessment";
import { courseHeading, registerRows, shortageList } from "@/lib/academics-register";
import { zoneOf } from "@/lib/academics";
import { isoToDisplayDate, todayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { isModuleOn } from "@/lib/modules";
import { streamsOf } from "@/lib/streams";
import { requireRole } from "@/lib/tenancy";
import { getT } from "@/lib/i18n/server";
import { PrintButton } from "../../../../admin/substitutions/print/print-button";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.printRegister"), robots: { index: false, follow: false } };
}

/** One course's paper for its teacher and its head: `sheet` is the register (as it opens), the shortage list or the internal marks. */
export default async function OfferingPrintPage({ params, searchParams }: { params: Promise<{ offeringId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("FACULTY", "HOD");
  const t = await getT();
  if (!(await isModuleOn(ctx.schoolId, "ACADEMICS"))) return <ModuleOff page module="ACADEMICS" t={t} college />;
  const [{ offeringId }, sp] = await Promise.all([params, searchParams]);
  const which = sp.sheet === "shortage" || sp.sheet === "marks" ? sp.sheet : "register";
  // Each of the three asks for itself who may read it; the heading comes after.
  const body =
    which === "marks" ? <MarksSheet t={t} sheet={await internalSheet(ctx, offeringId)} /> : which === "shortage" ? <ShortageSheet t={t} rows={(await shortageList(ctx, { offeringId })).rows} /> : <RegisterSheet t={t} register={await registerRows(ctx, offeringId)} streams={await streamsOf(ctx.schoolId)} />;
  const [head, school, zone] = await Promise.all([courseHeading(ctx.schoolId, offeringId), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { name: true } }), zoneOf(ctx.schoolId)]);
  const lines = [school.name, [head.courseCode, head.courseName, head.divisionName].filter(Boolean).join(" · "), [head.termName, head.facultyName].filter(Boolean).join(" · "), t("academics.printedOn", { date: isoToDisplayDate(todayKey(zone)) })];
  const title = t(which === "marks" ? "academics.marksPrintTitle" : which === "shortage" ? "academics.shortageTitle" : "academics.registerPrintTitle");
  return (
    <PrintSheet back={`/faculty/offerings/${offeringId}?tab=${which === "marks" ? "marks" : "attendance"}`} backLabel={head.courseCode} tools={<PrintButton />} title={title} lines={lines}>
      {body}
    </PrintSheet>
  );
}
