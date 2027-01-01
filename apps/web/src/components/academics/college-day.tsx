import Link from "next/link";
import { CalendarCheckIcon, ChartBarIcon, ExamIcon } from "@phosphor-icons/react/ssr";
import { exactKindOf, type CollegeDay, type StreamCode } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { AttendanceTable, MARK_KEY, clock, lectureKindLabel } from "@/components/academics/parts";
import { formatDateKey, isoToDisplayDate } from "@/lib/dates";
import { formatTimeOfDay } from "@/lib/school-day";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * A college student's day on their home and on their guardian's (22 Dec 2026): what stands where a school's home has
 * the day register, the streak and the lessons, none of which a college keeps. lib/family-college.ts reads it.
 */
export function CollegeDayTiles({ t, locale, day }: { t: Translate; locale: string; day: CollegeDay }) {
  const first = day.lectures[0];
  const exam = day.nextExam;
  return (
    <>
      <StatTile
        label={t("academics.todayLectures")}
        value={day.lectures.length}
        icon={<CalendarCheckIcon weight="duotone" className="size-5" />}
        hint={first ? `${formatTimeOfDay(first.startMinute)} · ${first.courseCode}` : t("academics.noLecturesToday")}
      />
      <div data-testid="college-next-exam">
        <StatTile
          className="h-full"
          label={t("familyGaps.nextExam")}
          value={exam ? formatDateKey(exam.dateKey, { day: "numeric", month: "short" }, locale) : "—"}
          icon={<ExamIcon weight="duotone" className="size-5" />}
          hint={exam ? [exam.courseCode, formatTimeOfDay(exam.startMinute), exam.roomName].filter(Boolean).join(" · ") : t("familyGaps.noNextExam")}
        />
      </div>
    </>
  );
}

export function CollegeDayCards({ t, day, streams, closedSentence, lecturesBody, weekHref, attendanceTitle, attendanceBody, attendanceHref }: { t: Translate; day: CollegeDay; streams: readonly StreamCode[]; /** Why there is nothing today, on a day the college is closed. */ closedSentence: string | null; lecturesBody: string; weekHref: string; attendanceTitle: string; attendanceBody: string; attendanceHref: string }) {
  const link = "-my-3 inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline";
  return (
    <>
      <Card data-testid="college-day">
        <CardHeader icon={<CalendarCheckIcon weight="duotone" className="size-5" />} title={t("academics.todayLectures")} description={closedSentence ?? lecturesBody} action={<Link href={weekHref} className={link}>{t("teacher.openTimetable")}</Link>} />
        <CardBody>
          {day.lectures.length === 0 ? (
            <p className="py-4 text-center text-sm text-fg-muted">{closedSentence ?? t("academics.noLecturesToday")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {day.lectures.map((l) => (
                <li key={l.slotId} className="flex items-center gap-3 py-2.5">
                  <span className="w-28 shrink-0 text-sm font-medium tabular-nums text-fg">{clock(l.startMinute, l.endMinute)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-fg">{`${l.courseCode} · ${l.courseName}`}</span>
                    <span className="block text-xs text-fg-muted">
                      {[l.roomName, lectureKindLabel(exactKindOf(l), t, streams), l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null, l.facultyName].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {l.mark ? <Badge tone={l.mark === "PRESENT" ? "ok" : l.mark === "LATE" ? "warn" : "danger"} size="sm">{t(MARK_KEY[l.mark]!)}</Badge> : null}
                </li>
              ))}
            </ul>
          )}
          {day.changes?.length ? (
            <div className="mt-3 border-t border-border pt-3" data-testid="college-changes">
              <h3 className="text-sm font-semibold text-fg">{t("academics.changesTitle")}</h3>
              <ul className="mt-1 space-y-1 text-sm text-fg-muted">
                {day.changes.map((x) => (
                  <li key={x.lectureId}>
                    <Badge tone={x.held ? "info" : "warn"} size="sm">{t(x.held ? "academics.changeAdded" : "academics.changeNotHeld")}</Badge>{" "}
                    {[`${isoToDisplayDate(x.dateKey)} ${clock(x.startMinute, x.endMinute)}`, `${x.courseCode} · ${x.courseName}`, lectureKindLabel(x.classKind, t, streams), x.roomName].filter(Boolean).join(" · ")}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<ChartBarIcon weight="duotone" className="size-5" />} title={attendanceTitle} description={attendanceBody} action={<Link href={attendanceHref} className={link}>{t("familyGaps.open")}</Link>} />
        <CardBody>
          <AttendanceTable t={t} rows={day.attendance} />
        </CardBody>
      </Card>
    </>
  );
}
