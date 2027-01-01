import { exactKindOf, STUDENT_CONSENT_GRANTS, type CollegeDay, type StudentConsentGrant } from "@edulink/contracts";
import { useRouter } from "expo-router";
import { Button, Card, Row, Text } from "@/components";
import { useLocale, useT } from "@/lib/i18n";
import { useSessionIfAny } from "@/lib/session";
import { AttendanceRows } from "../academics/student";
import { MARK_KEY, clock, lectureKindLabel } from "../academics/words";
import { formatDateKey, hhmm } from "./shared";

/**
 * A college student's day on their home and their guardian's (22 Dec 2026), the web's components/academics/college-day.tsx:
 * today's lectures with rooms and the mark once taken, attendance by course and the next examination, where a school's
 * home has the day register, the streak and the lessons.
 */
export function CollegeDayCards({ day, closedToday, closedName, attendanceTitle, onTimetable }: { day: CollegeDay; closedToday: boolean; closedName: string | null; attendanceTitle: string; onTimetable: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const session = useSessionIfAny();
  const streams = session?.status === "signed-in" ? (session.me.streams ?? []) : [];
  const exam = day.nextExam;
  return (
    <>
      <Card title={t("academics.todayLectures")} action={<Button variant="ghost" label={t("teacher.openTimetable")} onPress={onTimetable} />}>
        {day.lectures.length === 0 ? <Text tone="muted">{closedToday ? [t("academics.closedToday"), closedName].filter(Boolean).join(" · ") : t("academics.noLecturesToday")}</Text> : null}
        {day.lectures.map((l) => (
          <Row key={l.slotId} title={`${clock(l.startMinute, l.endMinute)} · ${l.courseCode}`} caption={[l.courseName, l.roomName, lectureKindLabel(exactKindOf(l), t, streams), l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null, l.facultyName, l.mark ? t(MARK_KEY[l.mark]) : null].filter(Boolean).join(" · ")} />
        ))}
      </Card>
      {day.changes?.length ? (
        <Card title={t("academics.changesTitle")}>
          {day.changes.map((x) => (
            <Row key={x.lectureId} title={`${t(x.held ? "academics.changeAdded" : "academics.changeNotHeld")} · ${x.courseCode}`} caption={[formatDateKey(x.dateKey, locale), clock(x.startMinute, x.endMinute), x.courseName, lectureKindLabel(x.classKind, t, streams), x.roomName].filter(Boolean).join(" · ")} />
          ))}
        </Card>
      ) : null}
      <Card title={t("familyGaps.nextExam")}>
        {exam ? (
          <Row title={formatDateKey(exam.dateKey, locale)} caption={[`${exam.courseCode} ${exam.courseName}`, hhmm(exam.startMinute), exam.roomName].filter(Boolean).join(" · ")} />
        ) : (
          <Text tone="muted">{t("familyGaps.noNextExam")}</Text>
        )}
      </Card>
      <Card title={attendanceTitle}>
        <AttendanceRows rows={day.attendance} />
      </Card>
    </>
  );
}

/** Where each grant's screen is for a guardian, as the web's adult-child.tsx has the pages; placement (the web's own page) and the bus are under More. */
const GRANT_SCREENS: Record<StudentConsentGrant, string | null> = { ATTENDANCE: "attendance", RESULTS: "college-exams", MONEY: "money", HOSTEL_TRANSPORT: "hostel", PLACEMENT: null, MESSAGES: "messages" };

/** The guardian's home for an adult student at a college: what they share, one line per grant, and the attendance while it is shared (the web's adult-child.tsx). */
export function AdultChildHome({ name, childId, shares, attendance }: { name: string; childId: string; shares: readonly string[]; attendance: CollegeDay["attendance"] | null }) {
  const t = useT();
  const router = useRouter();
  return (
    <>
      <Card title={t("familyGaps.sharesTitle", { name })}>
        <Text variant="sm" tone="muted">
          {t("familyGaps.sharesBody", { name })}
        </Text>
        {STUDENT_CONSENT_GRANTS.map((grant) => {
          const on = shares.includes(grant);
          const screen = on ? GRANT_SCREENS[grant] : null;
          return <Row key={grant} title={t(`consent.grant.${grant}.name`)} caption={on ? t("familyGaps.grantOn") : t("familyGaps.grantOff")} onPress={screen ? () => router.push({ pathname: `/(app)/${screen}`, params: { child: childId } } as never) : undefined} />;
        })}
      </Card>
      {attendance ? (
        <Card title={t("familyGaps.lectureAttendanceTitle", { name })}>
          <AttendanceRows rows={attendance} />
        </Card>
      ) : null}
    </>
  );
}
