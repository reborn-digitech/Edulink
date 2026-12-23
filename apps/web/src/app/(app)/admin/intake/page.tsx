import type { Metadata } from "next";
import { requireRole } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { todayKey } from "@/lib/dates";
import { IntakeForm } from "./form";
import { PageHeader } from "@/components/ui/page-header";
import { schoolMark } from "@/lib/unchecked-school";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("meta.intake") };
}

export default async function IntakePage() {
  const t = await getT();
  const ctx = await requireRole("ADMIN");

  const [classes, school] = await Promise.all([
    db.class.findMany({
      where: { schoolId: ctx.schoolId, archivedAt: null },
      select: { name: true },
      orderBy: { name: "asc" },
    }),
    db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } }),
  ]);
  const mark = await schoolMark(ctx.schoolId);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("intake.title")} description={t(mark.college ? "intake.subtitleCollege" : "intake.subtitle")} back={{ href: "/admin/people", label: t("intake.backToPeople") }} />


      {/* The school's own state, said to the school: the refusal a linking
          row gets is uniform on purpose, so this is the only place the office
          learns why a code or a PEN brings nobody over. */}
      {!mark.checked && (
        <p className="mt-4 rounded-[var(--radius-md)] border border-warn/40 bg-surface-muted px-4 py-3 text-sm leading-relaxed text-fg-muted">
          {t(mark.college ? "intake.awaitingCheckCollege" : "intake.awaitingCheck")}
        </p>
      )}

      <IntakeForm className="mt-7" classNames={classes.map((c) => c.name)} today={todayKey(school.timezone)} college={mark.college} />
    </div>
  );
}
