import type { Metadata } from "next";
import { ModuleOff } from "@/components/module-off";
import { PrintSheet, ShortageSheet } from "@/components/academics/print-sheets";
import { TermPicker } from "@/components/academics/term-picker";
import { shortageList } from "@/lib/academics-register";
import { zoneOf } from "@/lib/academics";
import { isoToDisplayDate, todayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { getT } from "@/lib/i18n/server";
import { PrintButton } from "../../../admin/substitutions/print/print-button";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.shortageTitle"), robots: { index: false, follow: false } };
}

/** The shortage list of the head's departments for a term, on paper. Opening it tells no student anything. */
export default async function HodShortagePrintPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("HOD");
  const t = await getT();
  if (!(await isModuleOn(ctx.schoolId, "ACADEMICS"))) return <ModuleOff page module="ACADEMICS" t={t} college />;
  const { termId } = await searchParams;
  const [list, school, zone, departments] = await Promise.all([
    shortageList(ctx, { termId: typeof termId === "string" ? termId : undefined }),
    db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { name: true } }),
    zoneOf(ctx.schoolId),
    db.department.findMany({ where: { schoolId: ctx.schoolId, hodMembershipId: ctx.membershipId }, select: { name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <PrintSheet
      back="/hod/defaulters"
      backLabel={t("academics.defaultersTitle")}
      tools={<><TermPicker t={t} terms={list.terms} current={list.term?.id ?? null} path="/hod/defaulters/print" /><PrintButton /></>}
      title={t("academics.shortageTitle")}
      lines={[school.name, departments.map((d) => d.name).join(", "), list.term?.name ?? null, t("academics.printedOn", { date: isoToDisplayDate(todayKey(zone)) })]}
    >
      <ShortageSheet t={t} rows={list.rows} />
    </PrintSheet>
  );
}
