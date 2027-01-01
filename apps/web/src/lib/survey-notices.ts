import "server-only";
import { COLLEGE_KINDS, type SurveyKind } from "@edulink/contracts";
import { addDaysToKey, localInputOf, safeTimeZone, todayKey } from "./dates";
import { db } from "./db";
import { eachCollege } from "./each-college";
import { freshersHere } from "./fresher-mentors";
import { inLastYear } from "./iqac";
import { isModuleOn } from "./modules";
import { noticeDate } from "./notice-dates";
import { notify, type NotifyInput } from "./notify";

/**
 * WHO IS TOLD OF A SURVEY (29 Dec 2026, the job surveys:tell): everybody it asks, once on the day it opens and once more
 * in its last days. Everybody both times, whoever has answered among them: a notice to the silent alone would say who
 * they are, and most surveys promise to keep no name. One person gets one notice for each page from a run,
 * however many surveys stand on it.
 */

/** Notices go out between these hours of the college's own day, so that a survey that opens at midnight wakes nobody. */
export const FROM_HOUR = 8;
export const TO_HOUR = 20;
/** The reminder goes on the day this many before the last one, and at the earliest as many days after the first notice. */
export const REMIND_DAYS = 2;
const AT_ONCE = 20;

type Asked = { userId: string; url: string };
type Told = { id: string; kind: string; title: string; closesOn: string; offeringId: string | null };
export type SurveyTellOutcome = { colleges: number; opened: number; reminded: number; people: number; perSchool: Record<string, Record<string, number>>; failed?: number };

const HERE = { status: "ACTIVE", leftAt: null } as const;
const PAGE = { STUDENT: "/student/voice", ALUMNUS: "/alumni/survey", FACULTY: "/faculty/research?survey=open#surveys", HOD: "/hod/research?survey=open#surveys", PARENT: "/parent/voice" } as const;

async function members(schoolId: string, roles: readonly ("STUDENT" | "ALUMNUS" | "FACULTY" | "HOD")[], ids?: string[]): Promise<Asked[]> {
  const rows = await db.membership.findMany({ where: { schoolId, role: { in: [...roles] }, ...HERE, ...(ids ? { id: { in: ids } } : {}) }, orderBy: { id: "asc" }, select: { userId: true, role: true } });
  return rows.map((m) => ({ userId: m.userId, url: PAGE[m.role as keyof typeof PAGE] }));
}

/** Whom each kind asks, as their own page offers it (iqac.ts eligibleSurveys and parentVoice). A new kind has to say whom it asks before this compiles. */
const ASKED: Record<SurveyKind, (schoolId: string, survey: Told, now: Date) => Promise<Asked[]>> = {
  SSS: (schoolId) => members(schoolId, ["STUDENT"]),
  EXIT: async (schoolId) => {
    const seats = await db.studentProgramme.findMany({ where: { schoolId, status: { not: "EXITED" } }, select: { studentMembershipId: true, yearOfStudy: true, programme: { select: { durationYears: true } } } });
    return members(schoolId, ["STUDENT"], seats.filter(inLastYear).map((x) => x.studentMembershipId));
  },
  COURSE_FEEDBACK: async (schoolId, survey) => {
    if (!survey.offeringId) return [];
    const on = await db.courseRegistration.findMany({ where: { schoolId, offeringId: survey.offeringId, status: "REGISTERED" }, select: { studentMembershipId: true } });
    return members(schoolId, ["STUDENT"], on.map((r) => r.studentMembershipId));
  },
  ALUMNI: (schoolId) => members(schoolId, ["ALUMNUS"]),
  TEACHER: (schoolId) => members(schoolId, ["FACULTY", "HOD"]),
  PARENT: async (schoolId) => {
    const rows = await db.guardianship.findMany({ where: { studentSchoolId: schoolId, status: "ACTIVE", student: HERE }, distinct: ["parentUserId"], orderBy: { parentUserId: "asc" }, select: { parentUserId: true } });
    return rows.map((r) => ({ userId: r.parentUserId, url: PAGE.PARENT }));
  },
  RAGGING: async (schoolId, _survey, now) => members(schoolId, ["STUDENT"], [...(await freshersHere(schoolId, now))]),
  // An employer has no account: the quality cell sends a link or types the paper form in.
  EMPLOYER: async () => [],
};

const words = (surveys: readonly Told[], what: "opened" | "reminded"): Pick<Extract<NotifyInput, { titleKey: unknown }>, "titleKey" | "titleVars" | "bodyKey" | "bodyVars"> => {
  const [first] = surveys as [Told, ...Told[]];
  const date = noticeDate(surveys.map((s) => s.closesOn).sort()[0]!, "plain");
  if (surveys.length === 1) return { titleKey: what === "opened" ? "surveyDesk.tellOpen" : "surveyDesk.tellLast", titleVars: { title: first.title }, bodyKey: what === "opened" ? "surveyDesk.tellOpenBody" : "surveyDesk.tellLastBody", bodyVars: { date } };
  return { titleKey: what === "opened" ? "surveyDesk.tellOpenMany" : "surveyDesk.tellLastMany", titleVars: { n: surveys.length }, bodyKey: what === "opened" ? "surveyDesk.tellOpenManyBody" : "surveyDesk.tellLastManyBody", bodyVars: { date } };
};

async function tell(schoolId: string, surveys: readonly Told[], what: "opened" | "reminded", now: Date): Promise<number> {
  // One notice for each page: a teacher whose child studies here answers the parents' survey on another page than the teachers'.
  const pages = new Map<string, { userId: string; url: string; of: Told[] }>();
  for (const survey of surveys) {
    const asked = new Set<string>();
    for (const p of await ASKED[survey.kind as SurveyKind](schoolId, survey, now)) {
      // Somebody with two places at the college is asked once by one survey.
      if (asked.has(p.userId)) continue;
      asked.add(p.userId);
      const key = `${p.userId} ${p.url}`;
      const own = pages.get(key) ?? { ...p, of: [] };
      own.of.push(survey);
      pages.set(key, own);
    }
  }
  const all = [...pages.values()];
  for (let i = 0; i < all.length; i += AT_ONCE) {
    await Promise.all(all.slice(i, i + AT_ONCE).map((p) => notify({ userId: p.userId, schoolId, kind: "SYSTEM", ...words(p.of, what), url: p.url, meta: { event: `iqac.survey.${what}` } }).catch((error) => console.error("[surveys:tell] notify", error instanceof Error ? error.name : "unknown"))));
  }
  return new Set(all.map((p) => p.userId)).size;
}

/** The job surveys:tell, every hour. A survey is claimed before anybody is told of it, so a run made twice tells nobody twice. */
export async function tellOfSurveys(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<SurveyTellOutcome> {
  const colleges = await db.school.findMany({ where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) }, orderBy: { id: "asc" }, select: { id: true, timezone: true } });
  const out: SurveyTellOutcome = { colleges: 0, opened: 0, reminded: 0, people: 0, perSchool: {} };
  const failed = await eachCollege("surveys:tell", colleges, async (college) => {
    const zone = safeTimeZone(college.timezone);
    const hour = Number(localInputOf(now, zone).slice(11, 13));
    if (hour < FROM_HOUR || hour >= TO_HOUR || !(await isModuleOn(college.id, "IQAC"))) return;
    out.colleges += 1;
    const today = todayKey(zone, now);
    const running = await db.survey.findMany({ where: { schoolId: college.id, kind: { not: "EMPLOYER" }, closedAt: null, opensOn: { lte: today }, closesOn: { gte: today }, OR: [{ openedNoticeAt: null }, { remindedAt: null }] }, orderBy: [{ closesOn: "asc" }, { id: "asc" }], select: { id: true, kind: true, title: true, closesOn: true, offeringId: true, openedNoticeAt: true, remindedAt: true } });
    const claimed = { opened: [] as Told[], reminded: [] as Told[] };
    for (const s of running) {
      if (s.openedNoticeAt === null) {
        if ((await db.survey.updateMany({ where: { id: s.id, openedNoticeAt: null, closedAt: null }, data: { openedNoticeAt: now } })).count === 1) claimed.opened.push(s);
      } else if (s.remindedAt === null && s.closesOn <= addDaysToKey(today, REMIND_DAYS) && todayKey(zone, s.openedNoticeAt) <= addDaysToKey(today, -REMIND_DAYS)) {
        if ((await db.survey.updateMany({ where: { id: s.id, remindedAt: null, closedAt: null }, data: { remindedAt: now } })).count === 1) claimed.reminded.push(s);
      }
    }
    const counts = { opened: claimed.opened.length, reminded: claimed.reminded.length, people: 0 };
    if (counts.opened + counts.reminded === 0) return;
    if (claimed.opened.length) counts.people += await tell(college.id, claimed.opened, "opened", now);
    if (claimed.reminded.length) counts.people += await tell(college.id, claimed.reminded, "reminded", now);
    out.perSchool[college.id] = counts;
    out.opened += counts.opened;
    out.reminded += counts.reminded;
    out.people += counts.people;
  });
  return failed ? { ...out, failed } : out;
}
