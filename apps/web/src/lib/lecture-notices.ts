import "server-only";
import { db } from "./db";
import { notify } from "./notify";
import { todayKey } from "./dates";
import { formatTimeRange } from "./school-day";
import { minuteOfDayIn } from "./staff-attendance";
import { teacherOfLecture } from "./lecture-teacher";
import { memberOn } from "./stream-records";

const WORDS = {
  ADDED: { title: "academics.notifyClassAddedTitle", body: "academics.notifyClassAddedBody" },
  NOT_HELD: { title: "academics.notifyClassNotHeldTitle", body: "academics.notifyClassNotHeldBody" },
  BACK: { title: "academics.notifyClassBackTitle", body: "academics.notifyClassBackBody" },
} as const;

/**
 * The students of a class still to come are told that it was added, that it will not be held, or that it will be after
 * all; and its teacher and whoever stands in, where somebody else changed it. The reason typed is not in the notice.
 * A class whose time is over tells nobody: they were there.
 */
export async function tellClass(c: { schoolId: string; userId: string; timeZone: string }, l: { id: string; offeringId: string; dateKey: string; startMinute: number; endMinute: number; labBatchId?: string | null }, what: keyof typeof WORDS): Promise<number> {
  const today = todayKey(c.timeZone);
  if (l.dateKey < today || (l.dateKey === today && l.endMinute <= minuteOfDayIn(c.timeZone))) return 0;
  const [lecture, regs] = await Promise.all([
    db.lecture.findUniqueOrThrow({ where: { id: l.id }, select: { substituteMembershipId: true, facultyMembershipId: true, offering: { select: { facultyMembershipId: true, course: { select: { code: true, name: true } } } } } }),
    db.courseRegistration.findMany({ where: { offeringId: l.offeringId, status: "REGISTERED", student: { leftAt: null, ...(l.labBatchId ? { labBatchSeats: { some: { batchId: l.labBatchId, ...memberOn(l.dateKey) } } } : {}) } }, select: { student: { select: { userId: true } } } }),
  ]);
  const teachers = [teacherOfLecture(lecture), lecture.substituteMembershipId].filter((x): x is string => Boolean(x));
  const staff = await db.membership.findMany({ where: { id: { in: teachers }, schoolId: c.schoolId, leftAt: null, NOT: { userId: c.userId } }, select: { userId: true } });
  const { code, name } = lecture.offering.course;
  const vars = { course: `${code} ${name}`, date: l.dateKey, time: formatTimeRange(l.startMinute, l.endMinute) };
  const told = [...new Map([...staff.map((s) => [s.userId, `/faculty/lectures/${l.id}`] as const), ...regs.map((r) => [r.student.userId, "/student/academics"] as const)]).entries()];
  const words = WORDS[what];
  for (let i = 0; i < told.length; i += 10) await Promise.all(told.slice(i, i + 10).map(([userId, url]) => notify({ userId, schoolId: c.schoolId, kind: "ATTENDANCE", titleKey: words.title, titleVars: vars, bodyKey: words.body, bodyVars: vars, url })));
  return told.length;
}
