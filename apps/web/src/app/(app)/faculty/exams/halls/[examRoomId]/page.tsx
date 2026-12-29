import type { Metadata } from "next";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatInZone } from "@/lib/dates";
import { hallView } from "@/lib/exam-hall";
import { PageHeader } from "@/components/ui/page-header";
import { HallSheet } from "@/components/exam-cell/hall-sheet";
import { CellOff } from "@/components/exam-cell/parts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.hallOpen"), robots: { index: false, follow: false } };
}

/** One hall for its paper: who sat, and with which answer book. For whoever watches the hall and for the exam cell's own readers; who may mark is the library's to say. */
export default async function HallPage({ params }: { params: Promise<{ examRoomId: string }> }) {
  const ctx = await requireRole("FACULTY", "HOD", "EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
  const [t, locale, on, kind] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { examRoomId } = await params;
  const hall = await hallView(ctx, examRoomId);
  const own = ctx.role === "FACULTY" || ctx.role === "HOD";
  const when = formatInZone(new Date(hall.at), hall.timeZone, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }, locale);
  return (
    <div className="space-y-5">
      <PageHeader
        title={[hall.courseCode, hall.roomName].join(" · ")}
        description={[hall.courseName, when, hall.sessionName].join(" · ")}
        back={own ? { href: "/faculty/exams", label: t("examCell.dutiesTitle") } : { href: `/exam-cell/sessions/${hall.sessionId}/seating/${hall.scheduleId}`, label: t("examCell.viewSeating") }}
      />
      <HallSheet t={t} locale={locale} hall={hall} back={`/faculty/exams/halls/${hall.examRoomId}`} />
    </div>
  );
}
