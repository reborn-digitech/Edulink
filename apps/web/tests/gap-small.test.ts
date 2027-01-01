/**
 * Five faults of the college gap review of 22 December 2026, each held by its entry's own example at a ZZ college of this
 * suite's: the Coming up page's college papers (EXTRA-S06), the exit survey's last year (WELFARE-11), the reminder of
 * corrected marks (EXTRA-X12), a head's evidence links (EXTRA-Q04) and the school's review rounds at a college
 * (EXTRA-P12). A ZZ school stands beside it, where the rounds stay as they are.
 *
 * Below them, S01 to S12: what the exam cell's parts of the first wave left between them, at a ZZ college of the exam
 * cell's fixture (tag "GapSmall"). S20 to S34: the same for the records, the filings and the desks beside them (tag
 * "SmallRecords"), on 24 December 2026.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerenderToNodeStream } from "react-dom/static";

vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));

import { examSquadDeskSchema, unfairWriteSchema } from "@edulink/contracts";
import { PrismaClient } from "@prisma/client";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { familyAgenda } from "@/lib/agenda";
import { setStudentConsent } from "@/lib/student-consent";
import { answerSurvey, closeLapsedSurveys, closeSurvey, myVoice, respondentHash, surveyResults } from "@/lib/iqac";
import { afterView, checkExamDocument, correctionsDue, documentForPdf } from "@/lib/exam-cell-after";
import { renderExamDocumentPdf } from "@/lib/exam-cell-pdf";
import { addVisitItem, visitDetail } from "@/lib/peer-visits";
import { closeReviewRound, openReviewRound, submitReview } from "@/lib/reviews";
import { meBody } from "@/lib/api-v1";
import { NAV, hiddenByKind } from "@/lib/nav";
import { addDaysToKey, formatInZone, todayKey } from "@/lib/dates";
import { GET as reviewsGet, POST as reviewsPost } from "@/app/api/v1/admin/reviews/route";
import { GET as familyReviewsGet } from "@/app/api/v1/family/reviews/route";
import SquadPage from "@/app/(app)/duties/exam-squad/page";
import CasePage from "@/app/(app)/exam-cell/unfair-means/[malpracticeId]/page";
import { day, localInput, when } from "@/components/exam-cell/parts";
import { lockInternal, moderateComponent, saveComponent, saveInternalMarks } from "@/lib/academics-assessment";
import { examSquadDesk, recordSquadVisit } from "@/lib/duty-desks";
import { assignInvigilator, buildSeating, runPassRates } from "@/lib/exam-cell";
import { myExams } from "@/lib/exam-cell-after";
import { coursesThatTell, examAnalytics, importMarks, publishedRows, publishRun, resultsCsv, runResults } from "@/lib/exam-cell-marks";
import { openMissedPapers } from "@/lib/exam-missed-papers";
import { hideSmall, resultGroups, totalTells } from "@/lib/exam-result-groups";
import { saveSeatNumbers } from "@/lib/exam-seat-numbers";
import { decideMalpractice, reportMalpractice, unfairCase, writeUnfair } from "@/lib/exam-unfair";
import { holdResult } from "@/lib/exam-withheld";
import { translator } from "@/lib/i18n/dictionary";
import { askInternalCorrection, decideInternalCorrection, internalCorrections } from "@/lib/internal-corrections";
import { makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";
import { evaluateInternshipAction } from "@/app/(app)/placement/actions";
import AfterPage from "@/app/(app)/exam-cell/after/page";
import ApplicationPage from "@/app/(app)/admin/college-admissions/[applicationId]/page";
import PeoplePage from "@/app/(app)/admin/people/page";
import HodProjectsPage from "@/app/(app)/hod/projects/page";
import RegistersPage from "@/app/(app)/iqac/registers/page";
import { GET as researchGet } from "@/app/api/v1/iqac/research/route";
import { saveSeat } from "@/lib/academics";
import { leftForDesks } from "@/lib/cancelled-admission";
import { cancelAdmission } from "@/lib/college-admissions";
import { researchDesk } from "@/lib/duty-desks";
import { FORM_IDLE } from "@/lib/form-state";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { mr } from "@/lib/i18n/mr";
import { I18nProvider } from "@/lib/i18n/provider";
import { changeCycleDates, facultyRecords, listActivities, researchRegister, updateResearchItem } from "@/lib/iqac";
import { gatherFacts, naacFacts } from "@/lib/iqac-facts";
import { buildFiling, markFiled } from "@/lib/iqac-filings";
import { personExport } from "@/lib/person-export";
import { changeProjectGuide, reviewProject } from "@/lib/placement-projects";
import { listTrainings } from "@/lib/soft-skills";
import { recordStaffLeaving } from "@/lib/staff-leaving";
import { saveStudentNumbers } from "@/lib/student-numbers";

vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const mail = (who: string) => `zz-gap-small-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const madeUsers: string[] = [];
const PREFS = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } as const;
const ctxOf = (who: string, role: string, schoolId: string | null = ids.college!): ActiveContext =>
  ({ sessionId: "t", membershipId: schoolId ? ids[`${who}M`] : null, schoolId, role, user: { id: ids[who], name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: PREFS } }) as unknown as ActiveContext;

async function user(who: string, data: { birthdate?: Date; isMinor?: boolean } = {}): Promise<string> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap small ${who}`, email: mail(who.toLowerCase()), ...data }, select: { id: true } })).id;
  madeUsers.push(ids[who]!);
  return ids[who]!;
}
async function member(who: string, role: string, schoolId: string, data: { birthdate?: Date; isMinor?: boolean } = {}): Promise<string> {
  const userId = await user(who, data);
  ids[`${who}M`] = (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGS${who}${SUFFIX}` } : {}) }, select: { id: true } })).id;
  return ids[`${who}M`]!;
}
/** `count` students made at once; their membership ids. */
async function crowd(tag: string, count: number): Promise<string[]> {
  const users = await db.user.createManyAndReturn({ data: Array.from({ length: count }, (_, n) => ({ name: `ZZ Gap small ${tag} ${n}`, email: mail(`${tag}${n}`) })), select: { id: true } });
  madeUsers.push(...users.map((u) => u.id));
  const rows = await db.membership.createManyAndReturn({ data: users.map((u, n) => ({ userId: u.id, schoolId: ids.college!, role: "STUDENT", status: "ACTIVE", studentCode: `ZGS${tag}${n}${SUFFIX}` })), select: { id: true } });
  return rows.map((r) => r.id);
}
const yearsAgo = (years: number) => new Date(Date.UTC(new Date().getUTCFullYear() - years, 0, 15));
const keyOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (e) {
    return (e as { key?: string }).key ?? String(e);
  }
  return "no refusal";
};
/** "saved", or the key of the refusal. */
const refusalOr = (work: Promise<unknown>): Promise<string> => work.then(() => "saved", (e: { key?: string }) => e.key ?? String(e));
/** A session of this person at a door, as the API names it to the gate. */
async function at(route: string, who: string, role: string, schoolId: string | null): Promise<void> {
  __resetCookies();
  __setHeaders({ "x-edulink-route": route });
  await createSession(ids[who]!, { schoolId, role: role as never });
}

beforeAll(async () => {
  const school = async (key: string, kind: string) => {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap small ${key} ${STAMP}`, slug: `zz-gap-small-${key}-${STAMP}`, code: `ZG${key.slice(0, 1).toUpperCase()}${SUFFIX}`, contactEmail: mail(key), timezone: "Asia/Kolkata", kind, verifiedAt: new Date(), isTestFixture: true, ...(kind === "COLLEGE" ? { streamsJson: JSON.stringify(["ENGINEERING"]) } : {}) }, select: { id: true } })).id;
  };
  await school("college", "COLLEGE");
  await school("school", "SCHOOL");
  const c = ids.college!;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS", "IQAC"].map((module) => ({ schoolId: c, module })) });
  for (const [who, role] of [["iqac", "IQAC"], ["hod", "HOD"], ["ctrl", "EXAM_CONTROLLER"], ["principal", "PRINCIPAL"]] as const) await member(who, role, c);
  await member("minor", "STUDENT", c, { isMinor: true, birthdate: yearsAgo(17) });
  for (const who of ["adult", "other", "fresher", "leaver", "lateral"]) await member(who, "STUDENT", c, { birthdate: yearsAgo(21) });
  await user("parent");
  for (const who of ["minor", "adult"]) await db.guardianship.create({ data: { parentUserId: ids.parent!, studentMembershipId: ids[`${who}M`]!, studentSchoolId: c, relation: "PARENT", status: "ACTIVE" } });
  await member("schoolHead", "PRINCIPAL", ids.school!);
  await member("pupil", "STUDENT", ids.school!, { birthdate: yearsAgo(17) });
  await member("teacher", "TEACHER", ids.school!);
  ids.dept = (await db.department.create({ data: { schoolId: c, code: "MECH", name: "ZZ Gap small Mechanical", hodMembershipId: ids.hodM }, select: { id: true } })).id;
  ids.programme = (await db.programme.create({ data: { schoolId: c, departmentId: ids.dept, code: "BEME", name: "ZZ Gap small BE", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  ids.scheme = (await db.scheme.create({ data: { schoolId: c, programmeId: ids.programme, name: "ZZ Gap small scheme", effectiveYear: 2024, passingRules: "{}" }, select: { id: true } })).id;
  ids.term = (await db.academicTerm.create({ data: { schoolId: c, name: "ZZ Gap small Odd", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2026-12-31", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-07-15" }, select: { id: true } })).id;
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const schools = [ids.college, ids.school].filter((x): x is string => Boolean(x));
  if (madeUsers.length) await db.session.deleteMany({ where: { userId: { in: madeUsers } } });
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (madeUsers.length) {
    await db.auditLog.deleteMany({ where: { actorUserId: { in: madeUsers } } });
    await db.user.deleteMany({ where: { id: { in: madeUsers } } });
  }
  await db.$disconnect();
});

describe("EXTRA-S06: the Coming up page lists a college student's own papers", () => {
  const NOW = new Date("2026-12-28T04:30:00.000Z");
  // Four papers on 4, 6, 8 and 11 January 2027 at 10:30 in the college, and a fifth on nobody's form but another student's.
  const DAYS = [["A", "2027-01-04"], ["B", "2027-01-06"], ["C", "2027-01-08"], ["D", "2027-01-11"], ["E", "2027-01-05"]] as const;
  const course: Record<string, string> = {};

  beforeAll(async () => {
    const c = ids.college!;
    ids.winter = (await db.examSession.create({ data: { schoolId: c, name: "ZZ Winter 2026", termId: ids.term!, status: "CONDUCT" }, select: { id: true } })).id;
    for (const [letter, day] of DAYS) {
      course[letter] = (await db.course.create({ data: { schoolId: c, schemeId: ids.scheme!, code: `ZGS10${letter}`, name: `ZZ Paper ${letter}`, semester: 1, creditsL: 3 }, select: { id: true } })).id;
      ids[`paper${letter}`] = (await db.examSchedule.create({ data: { schoolId: c, sessionId: ids.winter, courseId: course[letter]!, courseCode: `ZGS10${letter}`, courseName: `ZZ Paper ${letter}`, at: new Date(`${day}T05:00:00.000Z`) }, select: { id: true } })).id;
    }
    const form = async (who: string, letters: string[], status = "APPROVED") =>
      (await db.examForm.create({ data: { schoolId: c, sessionId: ids.winter!, studentMembershipId: ids[`${who}M`]!, coursesJson: JSON.stringify(letters.map((l) => ({ courseId: course[l], kind: "REGULAR" }))), eligible: true, noDues: true, status }, select: { id: true } })).id;
    const adultForm = await form("adult", ["A", "B", "C", "D"]);
    await form("minor", ["A"]);
    await form("other", ["E"]);
    await form("fresher", ["A"], "REFUSED");
    // The hall is given for the first paper alone.
    const room = await db.examRoom.create({ data: { schoolId: c, sessionId: ids.winter, scheduleId: ids.paperA!, name: "ZZ Hall 3", capacity: 40 }, select: { id: true } });
    await db.seating.create({ data: { schoolId: c, scheduleId: ids.paperA!, examRoomId: room.id, seatNo: 1, formId: adultForm, studentMembershipId: ids.adultM! } });
  });

  it("shows three of the four papers in the fourteen days from 28 December, with the hour, and the hall once it is given", async () => {
    const agenda = await familyAgenda(ctxOf("adult", "STUDENT"), {}, NOW);
    expect(agenda.toKey).toBe("2027-01-10");
    expect(agenda.rows.map((r) => [r.kind, r.dateKey, r.at, r.title, r.detail, r.href])).toEqual([
      ["EXAM", "2027-01-04", "2027-01-04T05:00:00.000Z", "ZGS10A ZZ Paper A", "ZZ Hall 3 · ZZ Winter 2026", "/student/exams"],
      ["EXAM", "2027-01-06", "2027-01-06T05:00:00.000Z", "ZGS10B ZZ Paper B", "ZZ Winter 2026", "/student/exams"],
      ["EXAM", "2027-01-08", "2027-01-08T05:00:00.000Z", "ZGS10C ZZ Paper C", "ZZ Winter 2026", "/student/exams"],
    ]);
  });

  it("shows a student only the papers of their own form, and none of a refused one", async () => {
    expect((await familyAgenda(ctxOf("other", "STUDENT"), {}, NOW)).rows.map((r) => r.id)).toEqual([`paper:${ids.paperE}`]);
    expect((await familyAgenda(ctxOf("fresher", "STUDENT"), {}, NOW)).rows).toEqual([]);
  });

  it("shows the guardian of a minor the papers, and the guardian of an adult only with the results shared", async () => {
    const parent = ctxOf("parent", "PARENT", null);
    const minor = await familyAgenda(parent, { student: ids.minorM }, NOW);
    expect(minor.rows.map((r) => [r.id, r.href])).toEqual([[`paper:${ids.paperA}`, `/parent/results?child=${ids.minorM}`]]);
    expect(minor.sharedOnly).toBeUndefined();
    expect(await keyOf(familyAgenda(parent, { student: ids.adultM }, NOW))).toBe("consent.refuseNotGranted");
    // A closure is the attendance's to share, so it stays out with the results alone.
    await db.holiday.create({ data: { schoolId: ids.college!, name: "ZZ Founders' day", kind: "HOLIDAY", startDateKey: "2027-01-07", endDateKey: "2027-01-07" } });
    await setStudentConsent(ctxOf("adult", "STUDENT"), "RESULTS", true);
    const adult = await familyAgenda(parent, { student: ids.adultM }, NOW);
    expect(adult.sharedOnly).toBe(true);
    expect(adult.rows.map((r) => r.id)).toEqual([`paper:${ids.paperA}`, `paper:${ids.paperB}`, `paper:${ids.paperC}`]);
    await setStudentConsent(ctxOf("adult", "STUDENT"), "RESULTS", false);
    expect(await keyOf(familyAgenda(parent, { student: ids.adultM }, NOW))).toBe("consent.refuseNotGranted");
  });

  it("the guardian's page says that an adult has not shared, and never draws another child's days in their place", async () => {
    const { default: Page } = await import("@/app/(app)/parent/agenda/page");
    const drawn = async (child?: string) => {
      await at("", "parent", "PARENT", null);
      const names: string[] = [];
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(walk);
        const el = node as { type?: { name?: string }; props?: { name?: string; agenda?: { student: { studentMembershipId: string } }; children?: unknown } } | null;
        if (!el || typeof el !== "object" || !el.props) return;
        if (el.type?.name === "NotSharedState") names.push(`not shared: ${el.props.name}`);
        if (el.type?.name === "AgendaList") names.push(`days of ${el.props.agenda!.student.studentMembershipId}`);
        walk(el.props.children);
      };
      walk(await Page({ searchParams: Promise.resolve({ child }) }));
      return names;
    };
    expect(await drawn(ids.adultM)).toEqual(["not shared: ZZ Gap small adult"]);
    expect(await drawn(ids.minorM)).toEqual([`days of ${ids.minorM}`]);
    expect(await drawn(ids.otherM)).toEqual([`days of ${ids.minorM}`]);
    await setStudentConsent(ctxOf("adult", "STUDENT"), "RESULTS", true);
    expect(await drawn(ids.adultM)).toEqual([`days of ${ids.adultM}`]);
    await setStudentConsent(ctxOf("adult", "STUDENT"), "RESULTS", false);
  });
});

describe("WELFARE-11: the exit survey is the last year's", () => {
  const seat = (studentMembershipId: string, yearOfStudy: number, entryYear: number, status = "ACTIVE") => ({ schoolId: ids.college!, studentMembershipId, programmeId: ids.programme!, schemeId: ids.scheme!, entryYear, yearOfStudy, semester: yearOfStudy * 2 - 1, status });
  const answers = (value: number) => JSON.stringify({ PO_KNOWLEDGE: value, PO_PROBLEM: value });
  const survey = async (title: string, closesOn: string) =>
    (await db.survey.create({ data: { schoolId: ids.college!, kind: "EXIT", title, opensOn: addDaysToKey(TODAY, -5), closesOn, questionsJson: JSON.stringify(["PO_KNOWLEDGE", "PO_PROBLEM"]), salt: `zz-salt-${title}` }, select: { id: true, salt: true } }));
  let last: string[] = [];
  let first: string[] = [];
  /** The entry's answers as the old page took them: 40 of the last year averaging 3.5, 60 of the first year at 2. */
  const answer = async (s: { id: string; salt: string }) => {
    const row = (m: string, value: number) => ({ schoolId: ids.college!, surveyId: s.id, respondentHash: respondentHash(s.id, m, s.salt), answersJson: answers(value) });
    await db.surveyResponse.createMany({ data: [...last.map((m, n) => row(m, n % 2 === 0 ? 3 : 4)), ...first.map((m) => row(m, 2))] });
  };

  beforeAll(async () => {
    last = await crowd("last", 40);
    first = await crowd("first", 60);
    // Two of the forty came in at the second year, so their year of entry alone would put them in the third.
    await db.studentProgramme.createMany({ data: [...last.map((m, n) => seat(m, 4, n < 2 ? 2024 : 2023)), ...first.map((m) => seat(m, 1, 2026)), seat(ids.fresherM!, 1, 2026), seat(ids.leaverM!, 4, 2023), seat(ids.lateralM!, 4, 2024)] });
  });

  it("is offered to the last year, a lateral entrant among them, and to no first-year student", async () => {
    const s = await survey("ZZ Exit offered", addDaysToKey(TODAY, 5));
    const offered = async (who: string) => (await myVoice(ctxOf(who, "STUDENT"))).surveys.some((x) => x.id === s.id);
    expect({ leaver: await offered("leaver"), lateral: await offered("lateral"), fresher: await offered("fresher") }).toEqual({ leaver: true, lateral: true, fresher: false });
    expect(await keyOf(answerSurvey(ctxOf("fresher", "STUDENT"), s.id, { PO_KNOWLEDGE: 2, PO_PROBLEM: 2 }))).toBe("iqac.refuseNotYourSurvey");
    expect(await keyOf(answerSurvey(ctxOf("lateral", "STUDENT"), s.id, { PO_KNOWLEDGE: 4, PO_PROBLEM: 4 }))).toBe("no refusal");
  });

  it("closed, it averages the 40 of the last year at 3.5 and not all 100 at 2.6; the 60 earlier answers stay stored", async () => {
    const s = await survey("ZZ Exit 2026", addDaysToKey(TODAY, 5));
    await answer(s);
    await closeSurvey(ctxOf("iqac", "IQAC"), s.id);
    const r = await surveyResults(ctxOf("iqac", "IQAC"), s.id);
    expect({ overall: r.overall, responses: r.survey.responses, means: r.questions.map((q) => q.mean) }).toEqual({ overall: 3.5, responses: 40, means: [3.5, 3.5] });
    expect(await db.surveyResponse.count({ where: { surveyId: s.id } })).toBe(100);
    expect(await db.surveyResponse.count({ where: { surveyId: s.id, respondentMembershipId: { not: null } } })).toBe(0);
  });

  it("counts the same when the closing date passes and nobody presses the button", async () => {
    const s = await survey("ZZ Exit lapsed", addDaysToKey(TODAY, -1));
    await answer(s);
    expect(await closeLapsedSurveys(new Date(), { schoolIds: [ids.college!], surveyIds: [s.id] })).toBe(1);
    const r = await surveyResults(ctxOf("iqac", "IQAC"), s.id);
    expect({ overall: r.overall, responses: r.survey.responses }).toEqual({ overall: 3.5, responses: 40 });
  });
});

describe("EXTRA-X12: the reminder counts every corrected mark of the session", () => {
  it("says 4 of a session's 360 requests wait, though none of the newest 300 changed a mark, and the lists say what they leave out", async () => {
    const c = ids.college!;
    const session = (await db.examSession.create({ data: { schoolId: c, name: "ZZ Summer 2026", termId: ids.term!, status: "ASSESSMENT" }, select: { id: true } })).id;
    const askers = await crowd("asker", 360);
    const start = Date.UTC(2026, 9, 1);
    await db.revaluation.createMany({
      data: askers.map((studentMembershipId, n) => ({ schoolId: c, sessionId: session, courseId: "zz-course", studentMembershipId, kind: n % 3 === 0 ? "PHOTOCOPY" : "REVAL", status: "DECIDED", outcome: [1, 17, 31, 59].includes(n) ? "CHANGED" : n % 3 === 0 ? "PROVIDED" : "UNCHANGED", decidedAt: new Date(start + 86_400_000), createdAt: new Date(start + n * 60_000) })),
    });
    await db.creditPush.createMany({ data: askers.slice(0, 310).map((studentMembershipId) => ({ schoolId: c, studentMembershipId, termId: ids.term!, runId: "zz-run", creditsTenths: 30 })) });
    expect(await correctionsDue(ctxOf("ctrl", "EXAM_CONTROLLER"), session)).toEqual({ runDue: 4, publishDue: 0 });
    const after = await afterView(ctxOf("ctrl", "EXAM_CONTROLLER"));
    expect({ decided: after.revaluations.length, decidedTotal: after.decidedTotal, credits: after.credits.length, creditsTotal: after.creditsTotal }).toEqual({ decided: 300, decidedTotal: 360, credits: 300, creditsTotal: 310 });
  });
});

describe("EXTRA-Q04: a head's evidence list leads only where the head may go", () => {
  let visit = "";
  const evidence = (title: string, linkKind: string, linkId?: string) => ({ kind: "EVIDENCE" as const, criterion: "1.1", title, linkKind: linkKind as never, ...(linkId ? { linkId } : {}), note: "" });
  beforeAll(async () => {
    const c = ids.college!;
    ids.sar = (await db.collegeFiling.create({ data: { schoolId: c, kind: "NBA_SAR", year: 2026, format: "JSON", body: "{}", hash: "b".repeat(64), status: "DRAFT", departmentId: ids.dept }, select: { id: true } })).id;
    await db.filingWorksheet.create({ data: { schoolId: c, kind: "NBA_SAR", year: 2026, departmentId: ids.dept! } });
    const file = async (title: string, purpose: string, by: string) => (await db.iqacFile.create({ data: { schoolId: c, fileId: `zz-gap-small-${title}-${STAMP}`, title: `ZZ ${title}`, purpose, uploadedByUserId: ids[by]! }, select: { id: true } })).id;
    ids.minutes = await file("minutes", "EVIDENCE", "iqac");
    ids.paper = await file("paper", "RESEARCH", "iqac");
    ids.own = await file("own", "EVIDENCE", "hod");
    // A visit made before 24 December 2026, with no programme: the coordinator's file on one for a programme opens (gap-visitors).
    visit = (await db.peerTeamVisit.create({ data: { schoolId: c, framework: "NBA", departmentId: ids.dept, year: 2026, title: "ZZ NBA visit", fromDate: "2027-01-11", toDate: "2027-01-12", createdByUserId: ids.hod! }, select: { id: true } })).id;
  });

  it("the report and the written answers open the head's own page, and the coordinator's file and a metric are not offered", async () => {
    const hod = ctxOf("hod", "HOD");
    await addVisitItem(hod, visit, evidence("ZZ The report", "FILING", ids.sar));
    const d = await addVisitItem(hod, visit, evidence("ZZ The written answers", "WORKSHEET"));
    expect(d.evidence.map((e) => e.resolved?.href)).toEqual([`/hod/nba?year=2026&departmentId=${ids.dept}`, `/hod/nba?year=2026&departmentId=${ids.dept}`]);
    expect(d.pack.filings.map((f) => f.href)).toEqual([`/hod/nba?year=2026&departmentId=${ids.dept}`]);
    expect(await keyOf(addVisitItem(hod, visit, evidence("ZZ The minutes", "FILE", ids.minutes)))).toBe("peerVisit.refuseLink");
    expect(await keyOf(addVisitItem(hod, visit, evidence("ZZ A metric", "METRIC", "3.2.1")))).toBe("peerVisit.refuseMetric");
    expect(d.options.files.map((f) => f.label).sort()).toEqual(["ZZ own", "ZZ paper"]);
  });

  it("the coordinator's file on the same visit is named to the head with no link, and the coordinator's own pages stay", async () => {
    const d = await addVisitItem(ctxOf("iqac", "IQAC"), visit, evidence("ZZ Coordinator's minutes", "FILE", ids.minutes));
    expect(d.evidence.map((e) => e.resolved?.href)).toEqual([`/iqac/documents/nba?year=2026&departmentId=${ids.dept}`, `/iqac/documents/nba?year=2026&departmentId=${ids.dept}`, `/api/files/zz-gap-small-minutes-${STAMP}`]);
    expect((await visitDetail(ctxOf("hod", "HOD"), visit)).evidence[2]?.resolved).toMatchObject({ ok: true, label: "ZZ minutes", href: null });
  });
});

describe("EXTRA-P12: the school's review rounds are not a college's", () => {
  it("are in no menu at a college, where the head and the office have the quality cell's surveys instead", () => {
    expect(hiddenByKind(NAV.PRINCIPAL, ["COLLEGE"])).toContain("/admin/reviews");
    expect(hiddenByKind(NAV.ADMIN, ["AUTONOMOUS_COLLEGE"])).toContain("/admin/reviews");
    for (const role of ["STUDENT", "PARENT"] as const) expect(hiddenByKind(NAV[role], ["COLLEGE"]), role).toContain("/reviews");
    for (const role of ["PRINCIPAL", "ADMIN"] as const) {
      const menu = NAV[role].map((i) => i.href);
      expect(menu[menu.indexOf("/admin/reviews") + 1], role).toBe("/iqac/surveys");
      expect(NAV[role].find((i) => i.href === "/iqac/surveys"), role).toMatchObject({ module: "IQAC" });
      expect(hiddenByKind(NAV[role], ["SCHOOL"])).toEqual([]);
    }
  });

  it("their pages answer the app's not-found at a college and draw at a school", async () => {
    for (const file of ["admin/reviews/layout.tsx", "reviews/layout.tsx"]) {
      const { default: Layout } = (await import(/* @vite-ignore */ `${process.cwd()}/src/app/(app)/${file}`)) as { default: (p: { children: string }) => Promise<unknown> };
      for (const [who, role, schoolId] of [["principal", "PRINCIPAL", ids.college!], ["adult", "STUDENT", ids.college!], ["parent", "PARENT", null]] as const) {
        await at("", who, role, schoolId);
        await expect(Layout({ children: "page" }), role).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
      }
      await at("", "schoolHead", "PRINCIPAL", ids.school!);
      expect(await Layout({ children: "page" })).toBe("page");
    }
  });

  it("the doors answer 404 at a college, to the head, the student and a guardian of college children, and 200 at a school", async () => {
    const status = async (route: string, who: string, role: string, schoolId: string | null, call: () => Promise<Response>) => {
      await at(route, who, role, schoolId);
      return (await call()).status;
    };
    const read = () => reviewsGet(new Request("http://localhost/api/v1/admin/reviews"));
    const open = () => reviewsPost(new Request("http://localhost/api/v1/admin/reviews", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ teacherMembershipIds: [], audience: "STUDENTS", closesDateKey: addDaysToKey(TODAY, 7) }) }));
    expect({
      head: await status("GET /api/v1/admin/reviews", "principal", "PRINCIPAL", ids.college!, read),
      opening: await status("POST /api/v1/admin/reviews", "principal", "PRINCIPAL", ids.college!, open),
      student: await status("GET /api/v1/family/reviews", "adult", "STUDENT", ids.college!, familyReviewsGet),
      guardian: await status("GET /api/v1/family/reviews", "parent", "PARENT", null, familyReviewsGet),
      schoolHead: await status("GET /api/v1/admin/reviews", "schoolHead", "PRINCIPAL", ids.school!, read),
      pupil: await status("GET /api/v1/family/reviews", "pupil", "STUDENT", ids.school!, familyReviewsGet),
    }).toEqual({ head: 404, opening: 404, student: 404, guardian: 404, schoolHead: 200, pupil: 200 });
  });

  it("the pages' own writes refuse at a college as the doors do, and a school still opens and closes a round", async () => {
    const input = { teacherMembershipIds: [], audience: "STUDENTS" as const, closesDateKey: addDaysToKey(TODAY, 7) };
    expect(await keyOf(openReviewRound(ctxOf("principal", "PRINCIPAL"), input))).toBe("schoolCampus.refuseNotThisKind");
    const old = await db.reviewRound.create({ data: { schoolId: ids.college!, audience: "STUDENTS", closesDateKey: addDaysToKey(TODAY, 7) }, select: { id: true } });
    expect(await keyOf(closeReviewRound(ctxOf("principal", "PRINCIPAL"), old.id))).toBe("schoolCampus.refuseNotThisKind");
    expect(await keyOf(submitReview(ctxOf("adult", "STUDENT"), { roundId: old.id, teacherMembershipId: ids.hodM!, scores: {} }))).toBe("schoolCampus.refuseNotThisKind");
    const made = await openReviewRound(ctxOf("schoolHead", "PRINCIPAL", ids.school!), { ...input, teacherMembershipIds: [ids.teacherM!] });
    expect(made.ok).toBe(true);
    expect(await closeReviewRound(ctxOf("schoolHead", "PRINCIPAL", ids.school!), (made as { roundId: string }).roundId)).toEqual({ ok: true });
  });

  it("tells the phone when every child of a guardian is at a college, whose session names no school", async () => {
    await at("GET /api/v1/me", "parent", "PARENT", null);
    expect(((await meBody(ctxOf("parent", "PARENT", null))) as { childrenAtCollegesOnly?: boolean }).childrenAtCollegesOnly).toBe(true);
    expect("childrenAtCollegesOnly" in (await meBody(ctxOf("principal", "PRINCIPAL")))).toBe(false);
  });
});

describe("S01 to S12: the exam cell's parts of the first wave together", () => {
  const t = translator("en");
  const at = (iso: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
  const PAPER = "2026-12-01T05:00:00Z";
  let c: College;
  const staff = {} as Record<"teacher" | "ravi" | "hod" | "iqac", ActiveContext>;
  const made: College[] = [];
  let n = 0;

  /** A teacher, a flying-squad member, a head of the department and the quality cell. */
  async function staffed(of: College, into: Partial<Record<keyof typeof staff, ActiveContext>>): Promise<void> {
    for (const [name, role] of [["teacher", "FACULTY"], ["ravi", "FACULTY"], ["hod", "HOD"], ["iqac", "IQAC"]] as const) {
      const u = await db.user.create({ data: { name: `ZZ Small ${name}`, email: `zz-gap-small-x-${name}-${of.stamp}@test.invalid` }, select: { id: true } });
      const m = await db.membership.create({ data: { userId: u.id, schoolId: of.id, role, status: "ACTIVE", ...(name === "ravi" ? { dutiesJson: JSON.stringify(["EXAM_SQUAD"]) } : {}) }, select: { id: true } });
      into[name] = { ...of.ctx("ctrl"), role, membershipId: m.id, duties: name === "ravi" ? ["EXAM_SQUAD"] : [], user: { ...of.ctx("ctrl").user, id: u.id, name: `ZZ Small ${name}` } } as ActiveContext;
    }
    const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: of.programmeId }, select: { departmentId: true } });
    await db.department.update({ where: { id: departmentId }, data: { hodMembershipId: into.hod!.membershipId } });
    for (const who of [into.teacher!, into.ravi!]) await db.departmentFaculty.create({ data: { schoolId: of.id, membershipId: who.membershipId!, departmentId } });
  }
  beforeAll(async () => {
    c = await makeCollege("GapSmall", { students: 4 });
    made.push(c);
    await staffed(c, staff);
  }, 120_000);
  afterEach(() => void vi.useRealTimers());
  afterAll(async () => {
    vi.useRealTimers();
    __resetCookies();
    // Their addresses carry the college's stamp, by which it removes them.
    for (const x of made) await x.drop();
  }, 120_000);

  const signIn = async (ctx: ActiveContext) => {
    __resetCookies();
    __setHeaders({});
    await createSession(ctx.user.id, { schoolId: ctx.schoolId!, role: ctx.role as never });
  };
  const drawn = async (who: ActiveContext, view: () => Promise<React.ReactElement>) => (await signIn(who), renderToStaticMarkup(await view()).replace(/<!-- -->/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'"));
  /** A session with one paper of the first course and a hall where all four sit. */
  async function paper(): Promise<{ session: string; schedule: string; room: string }> {
    n += 1;
    const session = await c.session(`ZZ Small ${n}`);
    const schedule = (await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId: c.c1, courseCode: `ZSM${n}`, courseName: "ZZ Mechanics", at: new Date(PAPER), durationMin: 180 }, select: { id: true } })).id;
    const room = (await db.examRoom.create({ data: { schoolId: c.id, sessionId: session, scheduleId: schedule, name: "ZZ Hall", capacity: 10 }, select: { id: true } })).id;
    await buildSeating(c.ctx("ctrl"), session, schedule);
    return { session, schedule, room };
  }
  type Paper = Awaited<ReturnType<typeof paper>>;
  const report = async (x: Paper, student: string, more: object = {}) => (await reportMalpractice(c.ctx("ctrl"), x.session, { scheduleId: x.schedule, studentMembershipId: student, note: "ZZ a chit", ...more })).id!;
  const write = (id: string, input: object) => writeUnfair(c.ctx("ctrl"), id, unfairWriteSchema.parse(input));
  const seen = async (who: ActiveContext, id: string) => examSquadDeskSchema.parse(await examSquadDesk(who)).visits.find((v) => v.id === id)!;
  const told = (of: College, who: string, prefix: string) => db.notification.findMany({ where: { userId: of.user[who]!, titleKey: { startsWith: prefix } }, orderBy: { createdAt: "asc" }, select: { titleKey: true, title: true, body: true } });

  it("S01: a visit whose words were taken back opens no case and says why; one that was another student's is offered again", async () => {
    const x = await paper();
    const ctrl = c.ctx("ctrl");
    at("2026-12-01T06:00:00Z");
    const id = await report(x, c.students[0]!);
    at("2026-12-01T06:10:00Z");
    const visit = await recordSquadVisit(staff.ravi, { scheduleId: x.schedule, examRoomId: x.room, members: "ZZ Ravi", flagged: true, note: "ZZ a ruler taken for a chit", studentMembershipIds: [c.students[0]!] });
    const entered = (await unfairCase(ctrl, id)).steps.find((s) => s.kind === "OTHER")!;
    expect(entered).toMatchObject({ fromVisit: true });
    expect(await drawn(ctrl, () => CasePage({ params: Promise.resolve({ malpracticeId: id }) }))).toContain(t("examCell.unfairOtherStudent"));
    await write(id, { act: "STRIKE", stepId: entered.id, reason: "ZZ it was a ruler" });
    const mine = await seen(ctrl, visit.id);
    expect(mine).not.toHaveProperty("seats");
    expect(mine).toMatchObject({ takenBack: { reason: "ZZ it was a ruler" }, note: "" });
    expect(await seen(staff.ravi, visit.id)).toMatchObject({ takenBack: { reason: null } });
    expect(await drawn(ctrl, () => SquadPage({ searchParams: Promise.resolve({}) }))).toContain(t("duties.examSquad.visitTakenBackWhy", { reason: "ZZ it was a ruler" }));
    // From a page drawn before it was taken back.
    expect(await refusalOf(report(x, c.students[1]!, { note: "", squadVisitId: visit.id }))).toMatchObject({ key: "examCell.refuseVisitTakenBack", status: 409 });
    expect(await db.malpractice.count({ where: { sessionId: x.session } })).toBe(1);
  }, 120_000);

  it("S01: a visit from before the link existed, on whose student a case stands, offers no other", async () => {
    const x = await paper();
    const ctrl = c.ctx("ctrl");
    const old = (iso: string, note: string) => db.examSquadVisit.create({ data: { schoolId: c.id, scheduleId: x.schedule, examRoomId: x.room, byMembershipId: staff.ravi.membershipId!, at: new Date(iso), members: "ZZ Ravi", flagged: true, note }, select: { id: true } });
    const [named, other] = [await old("2026-12-01T06:00:00Z", "Chits found on ZZ TACEC s1, second row"), await old("2026-12-01T06:05:00Z", "ZZ talking in the last row")];
    expect((await seen(ctrl, named.id)).seats).toHaveLength(4);
    at("2026-12-01T07:00:00Z");
    const id = await report(x, c.students[0]!);
    const { number } = await unfairCase(ctrl, id);
    expect(await seen(ctrl, named.id)).toMatchObject({ onCase: { numbers: [number] } });
    expect(await seen(ctrl, named.id)).not.toHaveProperty("seats");
    expect(await seen({ ...c.ctx("principal"), role: "ADMIN" } as ActiveContext, named.id)).toMatchObject({ note: "", onCase: { numbers: [] } });
    // One that names nobody is offered as before, and pressing the old button gives the case that stands.
    expect((await seen(ctrl, other.id)).seats).toHaveLength(4);
    expect(await report(x, c.students[0]!, { note: "", squadVisitId: named.id })).toBe(id);
    expect(await db.malpractice.count({ where: { sessionId: x.session } })).toBe(1);
  }, 120_000);

  it("S02: a notice taken back is told to the student once, in words true of what stays on their page", async () => {
    const x = await paper();
    at("2026-12-01T09:00:00Z");
    const id = await report(x, c.students[1]!);
    for (const text of ["ZZ first", "ZZ second"]) await write(id, { act: "STEP", kind: "NOTICE", onDay: "2026-12-01", text });
    const [first, second] = (await unfairCase(c.ctx("ctrl"), id)).steps.filter((s) => s.kind === "NOTICE");
    const off = async () => (await told(c, "s2", "examCell.notifyUnfairNoticeOff")).map((m) => m.body);
    await write(id, { act: "STRIKE", stepId: first!.id, reason: "ZZ sent twice" });
    expect(await off()).toEqual([t("examCell.notifyUnfairNoticeOffBody")]);
    await write(id, { act: "STRIKE", stepId: second!.id, reason: "ZZ another student" });
    expect(await off()).toEqual([t("examCell.notifyUnfairNoticeOffBody"), t("examCell.notifyUnfairNoticeGoneBody")]);
  }, 120_000);

  it("S04: a result held for unfair means says only that it is held, until the student has been told of the case", async () => {
    const x = await paper();
    at("2026-12-01T09:00:00Z");
    const id = await report(x, c.students[0]!);
    for (const s of c.students) for (const course of [c.c1, c.c2]) await c.mark(x.session, course, s, 40_000);
    await holdResult(c.ctx("ctrl"), x.session, { studentMembershipId: c.students[0]!, reason: "UNFAIR_MEANS_OPEN" });
    await holdResult(c.ctx("ctrl"), x.session, { studentMembershipId: c.students[1]!, reason: "RECORD_CHECK" });
    await publishRun(c.ctx("ctrl"), x.session, (await runResults(c.ctx("ctrl"), x.session)).id!);
    const held = async (who: "s1" | "s2") => (await myExams(c.ctx(who))).heldBack!.find((h) => h.sessionId === x.session)!;
    expect(await held("s1")).toMatchObject({ reason: null });
    // Said the same way, or having no reason would itself say which it is.
    expect(await held("s2")).toMatchObject({ reason: null });
    for (const who of ["s1", "s2"]) expect((await told(c, who, "examCell.notifyHeld")).map((m) => m.body)).toEqual([t("examCell.notifyHeldFamilyBody")]);
    await write(id, { act: "STEP", kind: "NOTICE", onDay: "2026-12-01", text: "ZZ answer this" });
    expect(await held("s1")).toMatchObject({ reason: "UNFAIR_MEANS_OPEN" });
  }, 120_000);

  it("S05: nobody watches two halls whose hours overlap, whichever paper starts first", async () => {
    const x = await paper();
    const hallAt = async (iso: string, durationMin: number) => {
      const session = await c.session(`ZZ Hours ${iso}`);
      const schedule = (await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId: c.c2, courseCode: `ZSH${iso.slice(11, 13)}`, courseName: "ZZ Optics", at: new Date(iso), durationMin }, select: { id: true } })).id;
      return { session, room: (await db.examRoom.create({ data: { schoolId: c.id, sessionId: session, scheduleId: schedule, name: "ZZ Hall", capacity: 5 }, select: { id: true } })).id };
    };
    const assign = (at: { session: string; room: string }) => assignInvigilator(c.ctx("ctrl"), at.session, { examRoomId: at.room, staffMembershipId: staff.teacher.membershipId! } as never);
    // 05:00 to 08:00 is taken.
    await assign(x);
    const [earlier, inside, after] = [await hallAt("2026-12-01T04:00:00Z", 90), await hallAt("2026-12-01T07:00:00Z", 60), await hallAt("2026-12-01T08:00:00Z", 60)];
    for (const other of [earlier, inside]) expect(await refusalOf(assign(other))).toMatchObject({ key: "examCell.refuseInvigilatorBusy" });
    await assign(after);
  }, 120_000);

  it("S07: the page of a decided case asks nobody else to decide it", async () => {
    const x = await paper();
    at("2026-12-01T09:00:00Z");
    const id = await report(x, c.students[2]!);
    const open = () => drawn(c.ctx("ctrl"), () => CasePage({ params: Promise.resolve({ malpracticeId: id }) }));
    expect(await open()).toContain(t("examCell.refuseUnfairOwn"));
    await decideMalpractice(c.ctx("ctrl2"), id, { decision: "WARNING", note: "ZZ warned" });
    const html = await open();
    expect(html).not.toContain(t("examCell.refuseUnfairOwn"));
    expect(html).not.toContain(t("examCell.refuseUnfairNobody"));
  }, 120_000);

  it("S10: a day and an hour are the college's own, on its pages and in what its student reads", async () => {
    // 1 December, 20:00 in London and 2 December, 01:30 in Pune.
    const iso = "2026-12-01T20:00:00Z";
    expect([day(iso, "en", "Europe/London"), day(iso, "en", "Asia/Kolkata")]).toEqual(["01/12/2026", "02/12/2026"]);
    expect(when(iso, "en", "Europe/London")).toContain("01/12/2026");
    expect(localInput(iso, "Europe/London")).toBe("2026-12-01T20:00");
    await db.school.update({ where: { id: c.id }, data: { timezone: "Europe/London" } });
    expect((await myExams(c.ctx("s1"))).timeZone).toBe("Europe/London");
    // The paper itself and its public check say the day that the pages say.
    const code = `ZZGS${String(c.stamp).slice(-8)}`;
    const data = { kind: "GRADE_CARD", college: { name: "ZZ College", university: null, autonomous: true }, student: { name: "ZZ One", code: "1", prn: "1", programme: "ZZ" }, terms: [], cgpa: 8, creditsEarned: 4, cls: null, yearOfPassing: null };
    const card = await db.examDocument.create({ data: { schoolId: c.id, studentMembershipId: c.students[0]!, kind: "GRADE_CARD", yearLabel: "ZZ", number: 901, serial: "ZZGC/901", code, studentName: "ZZ One", dataJson: JSON.stringify(data), issuedByUserId: c.user.ctrl!, issuedAt: new Date(iso) }, select: { id: true } });
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({ data: new Uint8Array(await renderExamDocumentPdf(await documentForPdf(c.ctx("ctrl"), card.id), t, "http://localhost")), verbosity: 0 }).promise;
    const words = (await (await pdf.getPage(1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ").replace(/\s+/g, " ");
    expect(words).toContain(formatInZone(new Date(iso), "Europe/London", { day: "numeric", month: "short", year: "numeric" }));
    expect(await checkExamDocument(null, code)).toMatchObject({ valid: true, timeZone: "Europe/London" });
    await db.examDocument.delete({ where: { id: card.id } });
    await db.school.update({ where: { id: c.id }, data: { timezone: "Asia/Kolkata" } });
  });

  it("S11: the students' notices of their seat numbers wait until the save has answered", async () => {
    const x = await paper();
    for (const [i, s] of c.students.entries()) await db.hallTicket.create({ data: { schoolId: c.id, sessionId: x.session, studentMembershipId: s, number: `ZS${n}-${i}`, code: `zz-small-${c.stamp}-${n}-${i}`, issuedByUserId: c.user.ctrl!, formId: (await db.examForm.findFirstOrThrow({ where: { sessionId: x.session, studentMembershipId: s }, select: { id: true } })).id } });
    const later: (() => Promise<unknown>)[] = [];
    const lines = c.students.map((s, i) => `ZC${s.slice(-8)}`.toUpperCase() + `,Z${n}${i}`).join("\n");
    expect(await saveSeatNumbers(c.ctx("ctrl"), x.session, lines, { defer: (work) => void later.push(work as never) })).toMatchObject({ saved: 4 });
    expect(await told(c, "s1", "examCell.notifySeatNo")).toEqual([]);
    expect(later).toHaveLength(1);
    await later[0]!();
    for (const who of ["s1", "s2", "s3", "s4"]) expect(await told(c, who, "examCell.notifySeatNo")).toHaveLength(1);
  }, 120_000);

  it("S12: a paper opened again on a published result: no reader of the stored run counts or prints that student as passed", async () => {
    const d = await makeCollege("GapSmallOld", { students: 2 });
    made.push(d);
    for (const offeringId of [d.o1, d.o2]) await db.courseRegistration.createMany({ data: d.students.map((studentMembershipId) => ({ schoolId: d.id, termId: d.term, offeringId, studentMembershipId, kind: "CORE", status: "REGISTERED" })) });
    const ctrl = d.ctx("ctrl");
    const session = await d.session("ZZ Old", { students: [d.students[1]!] });
    // The first was sent a form for one paper of the two.
    await db.examForm.create({ data: { schoolId: d.id, sessionId: session, studentMembershipId: d.students[0]!, coursesJson: JSON.stringify([{ courseId: d.c1, kind: "REGULAR" }]), eligibilityJson: "{}", eligible: true, noDues: true, status: "APPROVED", submittedAt: new Date(), lockedAt: new Date() } });
    await d.mark(session, d.c1, d.students[0]!, 50_000);
    for (const course of [d.c1, d.c2]) await d.mark(session, course, d.students[1]!, 50_000);
    const run = (await runResults(ctrl, session)).id!;
    // As published before old papers were opened by it: the stored line says PASS.
    await db.resultRun.update({ where: { id: run }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    await db.examSession.update({ where: { id: session }, data: { status: "PUBLISHED" } });
    await db.termResult.updateMany({ where: { runId: run }, data: { status: "PASS", cls: "FIRST" } });
    const rate = async () => (await runPassRates([{ id: run, kind: "REGULAR" }])).get(run)!.passRatePercent;
    expect(await rate()).toBe(100);
    await openMissedPapers(ctrl, session);
    expect(await db.termResult.count({ where: { runId: run, status: "PASS" } }), "the stored lines stay as they were published").toBe(2);
    expect(await rate()).toBe(50);
    const terms = (await publishedRows(d.id, d.term)).firstTerms;
    expect(terms.find((x) => x.studentMembershipId === d.students[0])).toMatchObject({ status: "ATKT", cls: null });
    expect(terms.find((x) => x.studentMembershipId === d.students[1])).toMatchObject({ status: "PASS", cls: "FIRST" });
    expect((await myExams(d.ctx("s1"))).results[0]!.result).toMatchObject({ status: "ATKT" });
    const lines = (await resultsCsv(ctrl, session)).csv.split("\n").slice(1).filter(Boolean);
    expect(lines.filter((l) => l.endsWith("UNDER_CORRECTION,"))).toHaveLength(1);
    expect(lines.filter((l) => l.endsWith("PASS,FIRST"))).toHaveLength(2);
  }, 120_000);

  describe("S03 and S08: a mark corrected after the result", () => {
    let d: College;
    const p = {} as typeof staff;
    let session = "";
    let there = "";
    let test2 = "";
    const s1 = () => d.students[0]!;
    /** The first class locked and its result out; then the first student moves to a second class of the course, still open, and the mark is taken along. */
    beforeAll(async () => {
      d = await makeCollege("GapSmallMove", { students: 2 });
      made.push(d);
      await staffed(d, p);
      await db.internalLock.deleteMany({ where: { schoolId: d.id } });
      for (const offeringId of [d.o1, d.o2]) {
        await db.courseOffering.update({ where: { id: offeringId }, data: { facultyMembershipId: p.teacher.membershipId } });
        await db.courseRegistration.createMany({ data: d.students.map((studentMembershipId) => ({ schoolId: d.id, termId: d.term, offeringId, studentMembershipId, kind: "CORE", status: "REGISTERED" })) });
      }
      const test = async (offeringId: string, marks: [string, number][]) => {
        const { id } = await saveComponent(p.teacher, offeringId, { name: "ZZ Test", kind: "UNIT_TEST", maxMarks: 30, weight: 30, coCodes: [] } as never);
        if (marks.length) await saveInternalMarks(p.teacher, offeringId, { componentId: id, entries: marks.map(([studentMembershipId, m]) => ({ studentMembershipId, marks: m })) });
        return id;
      };
      await moderateComponent(p.ravi, await test(d.o1, [[s1(), 12], [d.students[1]!, 18]]));
      await lockInternal(p.hod, d.o1);
      session = await d.session("ZZ Out", { courses: [{ courseId: d.c1, kind: "REGULAR" }] });
      for (const s of d.students) await d.mark(session, d.c1, s, 40_000);
      await publishRun(d.ctx("ctrl"), session, (await runResults(d.ctx("ctrl"), session)).id!);
      there = (await db.courseOffering.create({ data: { schoolId: d.id, termId: d.term, courseId: d.c1, facultyMembershipId: p.teacher.membershipId }, select: { id: true } })).id;
      await db.courseRegistration.updateMany({ where: { offeringId: d.o1, studentMembershipId: s1() }, data: { status: "DROPPED" } });
      await db.courseRegistration.create({ data: { schoolId: d.id, termId: d.term, offeringId: there, studentMembershipId: s1(), kind: "CORE", status: "REGISTERED" } });
      test2 = await test(there, []);
    }, 180_000);
    const type = (marks: number) => saveInternalMarks(p.teacher, there, { componentId: test2, entries: [{ studentMembershipId: s1(), marks }] });
    const underCorrection = async () => (await myExams(d.ctx("s1"))).results.find((r) => r.sessionId === session)!.underCorrection;

    it("the new class's sheet takes the published mark and no other, and it changes there by a request the controller agrees to", async () => {
      // The sheet is empty: what is typed is held to the mark that the result has.
      expect(await refusalOf(type(21))).toMatchObject({ key: "academics.refuseMarkFixed", status: 409, vars: { mark: "12" } });
      expect(await type(12)).toMatchObject({ saved: 1 });
      expect(await refusalOf(type(21))).toMatchObject({ key: "academics.refuseMarkFixed" });
      // The page of the open class offers the request, for that student alone.
      const { ask } = await internalCorrections(p.teacher, { offeringId: there });
      expect(ask).toMatchObject({ tests: [{ componentId: test2 }], students: [{ studentMembershipId: s1() }] });
      expect(await underCorrection()).toEqual([]);
      const { id } = await askInternalCorrection(p.teacher, { componentId: test2, studentMembershipId: s1(), marks: 21, reason: "ZZ the book says 21" });
      expect(await refusalOf(decideInternalCorrection(p.hod, id, { approve: true }))).toMatchObject({ key: "academics.refuseCorrectionCell" });
      await decideInternalCorrection(d.ctx("ctrl"), id, { approve: true });
      expect(await underCorrection()).toEqual([d.c1]);
      // Nor is what was agreed to typed back.
      expect(await refusalOf(type(12))).toMatchObject({ key: "academics.refuseMarkFixed", vars: { mark: "21" } });
    }, 120_000);

    it("the file that copied the old class's total does not undo it, and the student reads 'under correction' until the corrected run is out", async () => {
      await moderateComponent(p.ravi, test2);
      await lockInternal(p.hod, there);
      expect(await underCorrection()).toEqual([d.c1]);
      const { prn } = await db.studentProgramme.findFirstOrThrow({ where: { studentMembershipId: s1() }, select: { prn: true } });
      expect(await importMarks(d.ctx("ctrl"), session, `PRN,COURSE_CODE,INTERNAL,EXTERNAL\n${prn},ZCA${d.suffix},12,40`)).toMatchObject({ internalsKept: [2] });
      expect((await db.examMark.findFirstOrThrow({ where: { sessionId: session, studentMembershipId: s1() }, orderBy: { version: "desc" }, select: { internalMilli: true } })).internalMilli).toBe(21_000);
      const run = (await runResults(d.ctx("ctrl"), session, "ZZ corrected")).id!;
      expect(await underCorrection()).toEqual([d.c1]);
      await publishRun(d.ctx("principal"), session, run);
      expect(await underCorrection()).toEqual([]);
      expect(await db.courseResult.findFirst({ where: { runId: run, studentMembershipId: s1() }, select: { internalMilli: true } })).toEqual({ internalMilli: 21_000 });
    }, 120_000);
  });

  describe("S09: a small group beside a line where everybody passed", () => {
    const of = (...rows: [string, number, number][]) => rows.map(([key, appeared, passed]) => ({ key, label: key, appeared, passed }));

    it("the total tells a small group's result only where everybody passed, or nobody did", () => {
      expect(totalTells(of(["ST", 2, 2], ["OBC", 10, 10]))).toBe(true);
      expect(totalTells(of(["ST", 2, 0], ["OBC", 10, 0]))).toBe(true);
      expect(totalTells(of(["ST", 2, 2], ["OBC", 10, 9]))).toBe(false);
      expect(totalTells(of(["F", 5, 5], ["M", 10, 10]))).toBe(false);
      // All groups but one at 100 per cent: the hidden ones together do not say it.
      expect(hideSmall(of(["SC", 2, 2], ["OBC", 10, 10], ["VJ", 12, 12], ["GENERAL", 20, 8])).filter((r) => r.passed === null).map((r) => r.key)).toEqual(["SC", "OBC", "VJ", "GENERAL"]);
    });

    it("the analysis then shows neither the total nor any table that adds up to it, and the quality cell no course that says it", async () => {
      const d = await makeCollege("GapSmallAll", { students: 7 });
      made.push(d);
      const q = {} as typeof staff;
      await staffed(d, q);
      for (const [i, s] of d.students.entries()) {
        await db.pupilRecord.create({ data: { schoolId: d.id, studentMembershipId: s, gender: i < 2 ? "F" : "M" } as never });
        // A class of two and one of five in the first course; the second is one class.
        for (const offeringId of [d.o1, d.o2]) if (offeringId === d.o2 || i >= 2) await db.courseRegistration.create({ data: { schoolId: d.id, termId: d.term, offeringId, studentMembershipId: s, kind: "CORE", status: "REGISTERED" } });
      }
      const small = (await db.courseOffering.create({ data: { schoolId: d.id, termId: d.term, courseId: d.c1 }, select: { id: true } })).id;
      for (const s of d.students.slice(0, 2)) await db.courseRegistration.create({ data: { schoolId: d.id, termId: d.term, offeringId: small, studentMembershipId: s, kind: "CORE", status: "REGISTERED" } });
      const session = await d.session("ZZ All");
      for (const s of d.students) for (const course of [d.c1, d.c2]) await d.mark(session, course, s, 50_000);
      const ctrl = d.ctx("ctrl");
      await publishRun(ctrl, session, (await runResults(ctrl, session)).id!);
      const groups = async (who: ActiveContext) => (await resultGroups(who, { termId: d.term })).groups!;
      for (const who of [ctrl, q.iqac]) {
        const g = await groups(who);
        expect(g.all, who.role!).toMatchObject({ appeared: 7, passed: null, passRatePercent: null });
        for (const table of [g.byProgramme, g.byGender!, g.byCategory!]) expect(table.every((r) => r.passed === null), who.role!).toBe(true);
        expect(g.grades).toEqual([]);
      }
      expect(await coursesThatTell(d.id, d.term, (await publishedRows(d.id, d.term)).satRows)).toEqual(new Set([d.c1]));
      const [cell, iqac] = [await examAnalytics(ctrl, d.term), await examAnalytics(q.iqac, d.term)];
      expect(cell.byCourse).toHaveLength(2);
      expect(iqac.byCourse.map((r) => r.key)).toEqual([d.c2]);
      expect(iqac.trend).toEqual([]);
      expect(iqac.smallLeftOut).toBeGreaterThan(0);
      // One who failed, not among the few: the total is shown again, and says nothing of them.
      const run = await db.resultRun.findFirstOrThrow({ where: { sessionId: session }, select: { id: true } });
      for (const s of d.students.slice(5)) await db.courseResult.updateMany({ where: { runId: run.id, studentMembershipId: s, courseId: d.c2 }, data: { status: "FAIL" } });
      expect((await groups(ctrl)).all).toMatchObject({ appeared: 7, passed: 5 });
    }, 180_000);
  });
});

describe("S20 to S34: what the records' parts of the first wave left between them", () => {
  const NOW = "2026-12-24T06:00:00Z";
  const to = (iso: string) => vi.setSystemTime(new Date(iso));
  let c: College;
  const p = {} as Record<"office" | "iqac" | "cell" | "head" | "guide" | "colleague", ActiveContext>;
  const file = (kind: string, year: number, status: string, day: string, more: object = {}) =>
    db.collegeFiling.create({ data: { schoolId: c.id, kind, year, status, format: "text", body: "x", hash: "x", generatedAt: new Date(`${day}T06:00:00Z`), ...more }, select: { id: true } }).then((f) => f.id);
  /** An entry of the research register of 2025, written before any paper of these cases. */
  const entry = (data: object) => db.researchItem.create({ data: { schoolId: c.id, year: 2025, title: "ZZ Entry", createdByUserId: p.iqac.user.id, createdAt: new Date("2025-07-01T00:00:00Z"), ...data } as never, select: { id: true } }).then((x) => x.id);
  const noPapers = () => db.collegeFiling.deleteMany({ where: { schoolId: c.id } });
  const numbersOf = (id: string) => db.pupilRecord.findUnique({ where: { studentMembershipId: id }, select: { apaarId: true, abcId: true, prn: true } });
  const signIn = async (ctx: ActiveContext) => {
    __resetCookies();
    __setHeaders({});
    await createSession(ctx.user.id, { schoolId: ctx.schoolId!, role: ctx.role as never });
  };
  const drawn = async (ctx: ActiveContext, view: () => Promise<React.ReactNode>): Promise<string> => {
    await signIn(ctx);
    const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], await view()));
    const parts: Buffer[] = [];
    for await (const part of prelude) parts.push(Buffer.from(part as Uint8Array));
    return Buffer.concat(parts).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
    c = await makeCollege("SmallRecords", { autonomous: true, students: 6 });
    await db.schoolModule.createMany({ data: ["ADMISSIONS", "IQAC", "PLACEMENT"].map((module) => ({ schoolId: c.id, module })) });
    const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } });
    ids.recordsDept = departmentId;
    for (const [name, role] of [["office", "ADMIN"], ["iqac", "IQAC"], ["cell", "TPO"], ["head", "HOD"], ["guide", "FACULTY"], ["colleague", "FACULTY"]] as const) {
      const u = await db.user.create({ data: { name: `ZZ Records ${name}`, email: `zz-gap-small-r-${name}-${c.stamp}@test.invalid`, prefs: "{}" }, select: { id: true } });
      const m = await db.membership.create({ data: { userId: u.id, schoolId: c.id, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
      p[name] = { ...c.ctx("ctrl"), role, membershipId: m.id, duties: [], user: { ...c.ctx("ctrl").user, id: u.id, name: `ZZ Records ${name}` } } as ActiveContext;
    }
    await db.department.update({ where: { id: departmentId }, data: { hodMembershipId: p.head.membershipId } });
    for (const who of [p.guide, p.colleague]) await db.departmentFaculty.create({ data: { schoolId: c.id, membershipId: who.membershipId!, departmentId } });
  }, 120_000);
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) }));
  afterAll(async () => {
    vi.useRealTimers();
    __resetCookies();
    __setHeaders({});
    if (c) {
      await db.session.deleteMany({ where: { userId: { in: Object.values(p).map((x) => x.user.id) } } });
      await c.drop();
    }
  }, 120_000);

  it("S20: a cancelled admission ends the class, the courses, the mentoring group and the bus that day, and names what a desk still holds", async () => {
    const student = c.students[0]!;
    const klass = await db.class.create({ data: { schoolId: c.id, name: "ZZ Records FY A", joinCode: `ZSR${c.suffix}` }, select: { id: true } });
    await db.enrollment.create({ data: { schoolId: c.id, classId: klass.id, studentMembershipId: student, rollNumber: 1 } });
    const spring = await db.academicTerm.create({ data: { schoolId: c.id, name: "ZZ Records Even", academicYear: "2026-27", startsOn: "2026-12-01", endsOn: "2027-04-30", registrationOpensOn: "2026-12-01", registrationClosesOn: "2026-12-15" }, select: { id: true } });
    const offering = await db.courseOffering.create({ data: { schoolId: c.id, termId: spring.id, courseId: c.c1 }, select: { id: true } });
    for (const [offeringId, termId] of [[c.o1, c.term], [offering.id, spring.id]] as const) await db.courseRegistration.create({ data: { schoolId: c.id, termId, offeringId, studentMembershipId: student, kind: "CORE", status: "REGISTERED" } });
    const group = await db.mentoringGroup.create({ data: { schoolId: c.id, facultyMembershipId: p.guide.membershipId!, termId: spring.id, name: "ZZ Group" }, select: { id: true } });
    await db.mentoringMember.create({ data: { schoolId: c.id, groupId: group.id, studentMembershipId: student } });
    await c.session("ZZ Records exam", { students: [student], termId: spring.id });
    const round = await db.admissionRound.create({ data: { schoolId: c.id, programmeId: c.programmeId, intakeYear: 2026, kind: "MERIT", name: "ZZ Records round", opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2027-05-31T00:00:00Z"), seatsJson: "{}", refundRulesJson: JSON.stringify({ rule: "UGC_2018", lastDateKey: "2027-01-31" }) } as never, select: { id: true } });
    const application = await db.collegeApplication.create({ data: { schoolId: c.id, roundId: round.id, programmeId: c.programmeId, number: 1, applicantName: "ZZ Records applicant", category: "OPEN", quota: "INSTITUTE", status: "ADMITTED", admittedMembershipId: student, birthdate: new Date("2006-05-20T00:00:00Z") } as never, select: { id: true } });
    await cancelAdmission(p.office, application.id, { reason: "ZZ went elsewhere" });
    expect(await db.enrollment.findFirstOrThrow({ where: { studentMembershipId: student }, select: { status: true, removedAt: true } })).toEqual({ status: "REMOVED", removedAt: new Date(NOW) });
    // The term that is over keeps its course; the one still running loses it.
    expect((await db.courseRegistration.findMany({ where: { studentMembershipId: student }, orderBy: { term: { startsOn: "asc" } }, select: { status: true } })).map((r) => r.status)).toEqual(["REGISTERED", "DROPPED"]);
    expect(await db.mentoringMember.count({ where: { studentMembershipId: student } })).toBe(0);
    expect(await leftForDesks(c.id, student)).toMatchObject({ examForms: 1, classes: [] });
    const page = await drawn(p.office, () => ApplicationPage({ params: Promise.resolve({ applicationId: application.id }), searchParams: Promise.resolve({}) }));
    expect(page).toContain(translator("en")("collegeOffice.cancelledExamForms", { count: 1 }));
  }, 120_000);

  it("S21: the numbers of a student admitted again move from the person's own earlier record, and another's stay refused", async () => {
    const apaar = `7${String(STAMP).slice(-8)}001`;
    const [earlier, other] = [c.students[1]!, c.students[2]!];
    await db.pupilRecord.create({ data: { schoolId: c.id, studentMembershipId: earlier, apaarId: apaar, abcId: apaar, prn: `ZR${c.suffix}` } as never });
    await db.studentProgramme.update({ where: { studentMembershipId: earlier }, data: { prn: `ZR${c.suffix}` } });
    const born = new Date("2006-02-03T00:00:00Z");
    await db.user.update({ where: { id: c.user.s2! }, data: { birthdate: born } });
    // The same person under a new account, as a second application makes one.
    const user = await db.user.create({ data: { name: "ZZ Records again", email: `zz-gap-small-r-again-${c.stamp}@test.invalid`, prefs: "{}", birthdate: born }, select: { id: true } });
    const again = (await db.membership.create({ data: { userId: user.id, schoolId: c.id, role: "STUDENT", status: "ACTIVE", studentCode: `ZR9${c.suffix}` }, select: { id: true } })).id;
    const give = (id: string) => refusalOr(saveStudentNumbers(p.office, id, { apaarId: apaar } as never));
    expect(await give(again), "while the earlier record is still on the rolls").toBe("collegeOffice.numbersApaarTaken");
    await db.membership.update({ where: { id: earlier }, data: { leftAt: new Date("2026-06-01T00:00:00Z") } });
    expect(await give(other), "somebody of another date of birth").toBe("collegeOffice.numbersApaarTaken");
    expect(await give(again)).toBe("saved");
    expect([(await numbersOf(earlier))!.apaarId, (await numbersOf(again))!.apaarId, (await numbersOf(earlier))!.abcId]).toEqual([null, apaar, apaar]);
    const seat = { programmeId: c.programmeId, schemeId: c.schemeId, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId: null, rollNumber: null, prn: `ZR${c.suffix}` };
    expect(await refusalOr(saveSeat(p.office, { studentMembershipId: other, ...seat } as never))).toBe("academics.refusePrnTaken");
    expect(await refusalOr(saveSeat(p.office, { studentMembershipId: again, ...seat } as never))).toBe("saved");
    expect((await db.studentProgramme.findMany({ where: { studentMembershipId: { in: [earlier, again] } }, select: { studentMembershipId: true, prn: true } })).filter((x) => x.prn).map((x) => x.studentMembershipId)).toEqual([again]);
    const log = await db.auditLog.findMany({ where: { schoolId: c.id, action: "pupilRecord.numbers", targetId: { in: [earlier, again] } }, select: { targetId: true, meta: true } });
    expect(new Set(log.map((l) => l.targetId))).toEqual(new Set([earlier, again]));
    expect(JSON.stringify(log), "the log holds no number").not.toContain(apaar);
  }, 120_000);

  it("S22: a teacher who leaves is shown with the internships and projects they guide, and whoever names another is told once", async () => {
    const at = { schoolId: c.id, studentMembershipId: c.students[2]!, companyName: "ZZ Works", kind: "INDUSTRY", fromKey: "2026-12-01", toKey: "2027-01-31", hours: 240, windowSemester: 4, supervisorName: "ZZ Rao", facultyMembershipId: p.guide.membershipId! };
    await db.internship.createMany({ data: [{ ...at, status: "APPROVED" }, { ...at, status: "CREDITED" }, { ...at, status: "APPROVED", facultyMembershipId: p.colleague.membershipId! }] });
    await db.project.createMany({ data: [null, 40].map((marks) => ({ schoolId: c.id, guideMembershipId: p.guide.membershipId!, studentMembershipIds: JSON.stringify([c.students[2]]), title: "ZZ Bridge", marks, createdByUserId: p.head.user.id })) });
    expect(await recordStaffLeaving(p.office, p.guide.membershipId!, { lastDay: "2026-12-23", reason: "RESIGNED" })).toMatchObject({ ok: true });
    const told = await db.notification.findMany({ where: { schoolId: c.id, titleKey: "people.guideLeavingTitle" }, orderBy: { url: "asc" }, select: { userId: true, url: true, body: true } });
    expect(told.map((n) => [n.userId, n.url])).toEqual([[p.head.user.id, "/hod/projects"], [p.cell.user.id, "/placement/internships"]]);
    const page = await drawn(p.office, () => PeoplePage({ searchParams: Promise.resolve({ member: p.guide.membershipId! }) } as never));
    expect(page).toContain(translator("en")("people.guidingLine", { internships: 1, projects: 1 }));
    const line = page.slice(page.indexOf('data-testid="guiding"')).split("</p>")[0]!;
    expect(line).toMatch(/The placement cell names another guide for each internship\.[^]*href="\/placement\/internships"[^]*The head of the department names another guide for each project, on the projects page\./);
    // The head told of a project names another guide on that page, who records its reviews from then on.
    const { id } = await db.project.findFirstOrThrow({ where: { schoolId: c.id, guideMembershipId: p.guide.membershipId!, marks: null }, select: { id: true } });
    const guideNow = async () => (await db.project.findUniqueOrThrow({ where: { id }, select: { guideMembershipId: true } })).guideMembershipId;
    expect(await drawn(p.head, () => HodProjectsPage({ searchParams: Promise.resolve({}) } as never))).toContain(translator("en")("placement.projectGuide"));
    expect(await refusalOr(changeProjectGuide(p.colleague, id, { guideMembershipId: p.colleague.membershipId! })), "a teacher takes no project over").not.toBe("saved");
    expect(await refusalOr(changeProjectGuide(p.head, id, { guideMembershipId: p.guide.membershipId! })), "nor is it given to one who has left").toBe("placement.refuseNeedSupervisor");
    expect(await guideNow()).toBe(p.guide.membershipId);
    await changeProjectGuide(p.head, id, { guideMembershipId: p.colleague.membershipId! });
    expect(await guideNow()).toBe(p.colleague.membershipId);
    await reviewProject(p.colleague, id, { on: "2026-12-24", note: "ZZ taken over", marks: null, final: false });
  }, 120_000);

  it("S23: a student's copy of their data holds the corrections of their internal marks and their presence in the halls, and no other's name", async () => {
    const student = c.students[3]!;
    const session = await c.session("ZZ Records halls", { students: [student] });
    const form = await db.examForm.findFirstOrThrow({ where: { sessionId: session, studentMembershipId: student }, select: { id: true } });
    for (const [courseId, at, present] of [[c.c1, "2026-12-01T05:00:00Z", false], [c.c2, "2027-01-05T05:00:00Z", null]] as const) {
      const schedule = await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId, courseCode: "ZSR1", courseName: "ZZ Mechanics", at: new Date(at) }, select: { id: true } });
      const room = await db.examRoom.create({ data: { schoolId: c.id, sessionId: session, scheduleId: schedule.id, name: "ZZ Hall 3", capacity: 5 }, select: { id: true } });
      await db.seating.create({ data: { schoolId: c.id, scheduleId: schedule.id, examRoomId: room.id, seatNo: 4, formId: form.id, studentMembershipId: student, present, markedByUserId: p.colleague.user.id } });
    }
    const component = await db.internalComponent.create({ data: { schoolId: c.id, offeringId: c.o1, name: "ZZ Test 1", kind: "UNIT_TEST", maxMarks: 30, weight: 20, releasedAt: new Date("2026-10-01T00:00:00Z") }, select: { id: true } });
    const asked = { schoolId: c.id, offeringId: c.o1, componentId: component.id, fromTenths: 120, toTenths: 210, reason: "ZZ the answer book says 21", status: "APPROVED", askedByUserId: p.colleague.user.id, decidedByUserId: p.head.user.id, decidedAt: new Date("2026-10-08T00:00:00Z") };
    await db.internalCorrection.createMany({ data: [{ ...asked, studentMembershipId: student }, { ...asked, studentMembershipId: c.students[4]!, reason: "ZZ of somebody else" }] });
    await signIn(c.ctx("s4"));
    const { document } = await personExport(c.ctx("s4") as Parameters<typeof personExport>[0]);
    expect(document.examHalls).toEqual([expect.objectContaining({ course: "ZSR1", hall: "ZZ Hall 3", seat: 4, present: false })]);
    expect(document.internalMarkCorrections).toEqual([expect.objectContaining({ test: "ZZ Test 1", from: 12, to: 21, maxMarks: 30, status: "APPROVED", reason: "ZZ the answer book says 21" })]);
    const said = JSON.stringify([document.examHalls, document.internalMarkCorrections]);
    for (const never of ["ZZ Records colleague", "ZZ Records head", "ZZ of somebody else"]) expect(said).not.toContain(never);
  }, 120_000);

  it("S24: the desks of research, activities and training send fifty to a page, with the count", async () => {
    await db.researchItem.createMany({ data: Array.from({ length: 53 }, (_, n) => ({ schoolId: c.id, kind: "PUBLICATION", title: `ZZ Paper ${n}`, year: 2024, createdByUserId: p.iqac.user.id })) });
    await db.activity.createMany({ data: Array.from({ length: 52 }, (_, n) => ({ schoolId: c.id, kind: "STUDENT_AWARD", title: `ZZ Award ${n}`, at: "2024-08-15", participants: 1 })) });
    await db.softSkillsTraining.createMany({ data: Array.from({ length: 51 }, (_, n) => ({ schoolId: c.id, title: `ZZ Training ${String(n).padStart(2, "0")}`, skill: "COMMUNICATION", capacity: 10, createdByUserId: p.cell.user.id })) });
    for (const read of [(page: number) => researchDesk(p.office, page), (page: number) => listTrainings(p.cell, undefined, page)] as ((page: number) => Promise<Record<string, unknown>>)[]) {
      const [one, two] = [await read(1), await read(2)];
      const rows = (x: Record<string, unknown>) => ((x.items ?? x.trainings) as { id: string }[]).map((r) => r.id);
      expect(rows(one)).toHaveLength(50);
      expect(one.paging).toMatchObject({ page: 1, pages: 2, from: 1, to: 50 });
      expect(new Set([...rows(one), ...rows(two)]).size, "no row twice, none left out").toBe((one.paging as { total: number }).total);
    }
    expect((await listActivities(p.iqac, undefined, 2)).paging).toMatchObject({ page: 2, from: 51, to: 52, total: 52 });
    await signIn(p.iqac);
    const door = async (query: string) => {
      const answer = await researchGet(new Request(`http://localhost/api/v1/iqac/research${query}`));
      return [answer.status, answer.ok ? ((await answer.json()) as { items: unknown[] }).items.length : 0];
    };
    expect([await door(""), await door("?page=2"), await door("?page=0")]).toEqual([[200, 50], [200, 3], [422, 0]]);
    const page = await drawn(p.iqac, () => RegistersPage({ searchParams: Promise.resolve({ page: "2" }) } as never));
    expect(page).toContain(translator("en")("bankDesk.rangeOf", { from: 51, to: 53, total: 53 }));
    // An entry or an activity opened to be corrected is on the page that holds it: the phone's link names the year and no page.
    const [late] = (await listActivities(p.iqac, 2024, 2)).items;
    const [old] = (await researchRegister(p.iqac, 2)).items;
    const opened = await drawn(p.iqac, () => RegistersPage({ searchParams: Promise.resolve({ year: "2024", activity: late!.id, edit: old!.id }) } as never));
    expect(opened).not.toContain(translator("en")("iqac.activityDetail.notHere"));
    expect(opened).toMatch(new RegExp(`value="${late!.title}"`));
    expect(opened).toMatch(new RegExp(`value="${old!.title}"`));
    await db.researchItem.deleteMany({ where: { schoolId: c.id } });
    await db.activity.deleteMany({ where: { schoolId: c.id } });
  }, 120_000);

  it("S25: each table counts what it asks for: the courses the college offered, and what was won or done together wherever it was", async () => {
    const elsewhere = JSON.stringify({ held: "ATTENDED" });
    const line = (kind: string, title: string, more: object = {}) => ({ schoolId: c.id, kind, title, at: "2025-08-11", participants: 10, ...more });
    await db.activity.createMany({
      data: [
        line("VALUE_ADDED_COURSE", "ZZ Our course", { hours: 40 }),
        line("VALUE_ADDED_COURSE", "ZZ A course online", { hours: 40, participants: 7, detailJson: elsewhere }),
        line("COLLABORATION", "ZZ Exchange", { detailJson: elsewhere }),
        line("STUDENT_AWARD", "ZZ Medal", { detailJson: elsewhere }),
      ],
    });
    const gathered = await gatherFacts(c.id, "2025-06-01", "2026-05-31", {});
    const of = (list: Parameters<typeof naacFacts>[0], yearly = false) => {
      const f = naacFacts(list, gathered, yearly);
      return [f.facts.valueAddedCourses, f.facts.valueAddedParticipants, f.reasons.valueAddedParticipants];
    };
    expect(of("AFFILIATED_2023"), "the council's list counts the online courses completed too").toEqual([2, 17, undefined]);
    expect(of("AFFILIATED_UG", true), "the yearly report: those offered").toEqual([1, 10, "attended:1"]);
    expect(of("AUTONOMOUS")).toEqual([1, 10, "attended:1"]);
    expect(Object.keys(naacFacts("AUTONOMOUS_2023", gathered).facts).filter((k) => k.startsWith("valueAddedHeld"))).toEqual([]);
    expect([gathered.facts.collaborations, gathered.facts.studentAwards]).toEqual([1, 1]);
    await db.activity.deleteMany({ where: { schoolId: c.id } });
  }, 120_000);

  it("S25: a programme of fewer than five days counts neither on the teacher's own line nor in the yearly report, and the line says the rule", async () => {
    const programme = (title: string, endsOn: string) => ({ schoolId: c.id, kind: "FDP", title, at: "2025-08-11", endsOn, participants: 1, detailJson: JSON.stringify({ held: "ATTENDED" }), participantIdsJson: JSON.stringify([p.colleague.membershipId]) });
    await db.activity.createMany({ data: [programme("ZZ Five days", "2025-08-15"), programme("ZZ Two days", "2025-08-12")] });
    const { facts, reasons } = await gatherFacts(c.id, "2025-06-01", "2026-05-31", {});
    expect([facts.teachersInFdp, reasons.teachersInFdp]).toEqual([1, "trainings:1"]);
    const mine = (await facultyRecords(p.office)).items.find((x) => x.membershipId === p.colleague.membershipId)!;
    expect(mine.fdps).toBe(1);
    expect(translator("en")("iqac.countsLine", { fdps: mine.fdps, publications: 0 })).toBe("FDPs of five days or more: 1 · Publications: 0");
    await db.activity.deleteMany({ where: { schoolId: c.id } });
  }, 120_000);

  it("S26: the yearly report of an earlier year prints the grade that held on that year's last day", async () => {
    await db.school.update({ where: { id: c.id }, data: { naacGrade: "A++", naacValidUntil: new Date("2031-09-30T00:00:00Z") } });
    const rows = async (year: number) => {
      const { sections } = JSON.parse((await buildFiling(c.id, "AQAR", year, null)).body) as { sections: { rows?: [string, string][] }[] };
      return sections[0]!.rows!.filter(([k]) => /grade|valid/i.test(k));
    };
    const today = await rows(2024);
    expect(today.map(([, v]) => v), "with no accreditation entered, the profile's as before").toEqual(["A++", "30 September 2031"]);
    const by = { schoolId: c.id, body: "NAAC", createdByUserId: p.iqac.user.id };
    await db.accreditationRecord.createMany({ data: [{ ...by, cycleNumber: 1, grade: "B+", fromOn: "2020-10-01", toOn: "2025-09-30" }, { ...by, cycleNumber: 2, grade: "A++", fromOn: "2026-10-01", toOn: "2031-09-30" }] });
    expect(await rows(2024)).toEqual([["NAAC grade on 31 May 2025", "B+"], [today[1]![0], "30 September 2025"]]);
    expect((await rows(2026)).map(([, v]) => v)).toEqual(["A++", "30 September 2031"]);
    await db.accreditationRecord.deleteMany({ where: { schoolId: c.id } });
  }, 120_000);

  it("S27: only the newest signed copy is marked filed", async () => {
    const cycle = await db.accreditationCycle.create({ data: { schoolId: c.id, framework: "AUTONOMOUS", institutionType: "AUTONOMOUS", windowFrom: "2021-06-01", windowTo: "2026-05-31", status: "OPEN" }, select: { id: true } });
    const old = await file("AQAR", 2025, "SIGNED_OFF", "2026-12-01", { cycleId: cycle.id, signedOffAt: new Date("2026-12-02T06:00:00Z") });
    const newer = await file("AQAR", 2025, "DRAFT", "2026-12-10", { cycleId: cycle.id });
    expect((await refusalOf(markFiled(p.iqac, old, {}))).key).toBe("iqac.refuseNewerCopy");
    expect((await db.collegeFiling.findUniqueOrThrow({ where: { id: old }, select: { status: true } })).status).toBe("SIGNED_OFF");
    await db.collegeFiling.update({ where: { id: newer }, data: { status: "SIGNED_OFF", signedOffAt: new Date("2026-12-11T06:00:00Z") } });
    expect(await refusalOr(markFiled(p.iqac, newer, {}))).toBe("saved");
    // NAAC's first letter is made anew each time as well.
    const letter = await file("IIQA", 2025, "SIGNED_OFF", "2026-12-01", { signedOffAt: new Date("2026-12-02T06:00:00Z") });
    const again = await file("IIQA", 2025, "SIGNED_OFF", "2026-12-10", { signedOffAt: new Date("2026-12-11T06:00:00Z") });
    expect((await refusalOf(markFiled(p.iqac, letter, {}))).key).toBe("iqac.refuseNewerCopy");
    expect(await refusalOr(markFiled(p.iqac, again, {}))).toBe("saved");
    await noPapers();
    await db.accreditationCycle.delete({ where: { id: cycle.id } });
  }, 120_000);

  it("S27: a cycle's dates wait while its yearly report is with the principal, and never take a filed year out of it", async () => {
    const cycle = await db.accreditationCycle.create({ data: { schoolId: c.id, framework: "AUTONOMOUS", institutionType: "AUTONOMOUS", windowFrom: "2021-06-01", windowTo: "2026-05-31", status: "OPEN" }, select: { id: true } });
    const paper = await file("AQAR", 2025, "AWAITING_SIGNOFF", "2026-12-10", { cycleId: cycle.id });
    const move = (from: number, last = from + 5) => refusalOr(changeCycleDates(p.iqac, cycle.id, { windowFrom: `${from}-06-01`, windowTo: `${last}-05-31` }));
    expect(await move(2020)).toBe("iqac.refuseDatesSent");
    // Filed: the year stays in the cycle it was made on; dates that keep it there may move.
    await db.collegeFiling.update({ where: { id: paper }, data: { status: "FILED" } });
    expect(await move(2020)).toBe("iqac.refuseDatesYear");
    expect(await move(2022)).toBe("saved");
    await noPapers();
    expect(await move(2020)).toBe("saved");
  }, 120_000);

  it("S28: an agreement a filed report holds may be extended and not shortened", async () => {
    const mou = await entry({ kind: "MOU", title: "ZZ Agreement", endsOn: "2026-01-31" });
    await file("AQAR", 2025, "FILED", "2026-12-01");
    const change = (id: string, more: object) => refusalOr(updateResearchItem(p.iqac, id, more as never));
    expect(await change(mou, { endsOn: "2028-01-31" }), "extended").toBe("saved");
    expect(await change(mou, { endsOn: "2025-12-31" }), "shortened into the year").toBe("papers.refuseFiledYearly");
    expect((await db.researchItem.findUniqueOrThrow({ where: { id: mou } })).endsOn).toBe("2028-01-31");
    await noPapers();
  }, 120_000);

  it("S29: a conference grant is not made a paper of a closed year, and a paper already counted takes its journal", async () => {
    const grant = await entry({ kind: "CONFERENCE", title: "ZZ Conference", amountLakhs: 0.5, detailJson: JSON.stringify({ agency: "ZZ Council" }) });
    const paper = await entry({ kind: "PUBLICATION", title: "ZZ Paper", indexing: "SCOPUS" });
    await file("AQAR", 2025, "FILED", "2026-12-01");
    const change = (id: string, more: object) => refusalOr(updateResearchItem(p.iqac, id, more as never));
    const journal = { detail: { agency: "ZZ Council", journal: "ZZ Proceedings" } };
    const refused = await refusalOf(updateResearchItem(p.iqac, grant, journal as never));
    expect(refused.key).toBe("papers.refuseMovesYearly");
    expect(translator("en")(refused.key as never, refused.vars as never)).toContain("2025-26");
    expect(await change(paper, { detail: { journal: "ZZ Journal", doi: "10.1000/zz.1" } }), "what identifies a paper already counted").toBe("saved");
    await noPapers();
    expect(await change(grant, journal)).toBe("saved");
  }, 120_000);

  it("S30: two reviews of a project at one moment are both kept, and one pressed twice is one", async () => {
    const project = await db.project.create({ data: { schoolId: c.id, guideMembershipId: p.colleague.membershipId!, studentMembershipIds: JSON.stringify([c.students[4]]), title: "ZZ Pump", createdByUserId: p.head.user.id }, select: { id: true } });
    const review = (note: string) => reviewProject(p.colleague, project.id, { on: "2026-12-20", note, marks: 8, final: false });
    await Promise.all(["ZZ one", "ZZ two", "ZZ three", "ZZ four"].map(review));
    const notes = async () => (JSON.parse((await db.project.findUniqueOrThrow({ where: { id: project.id } })).reviews) as { note: string }[]).map((r) => r.note);
    expect((await notes()).sort()).toEqual(["ZZ four", "ZZ one", "ZZ three", "ZZ two"]);
    await review("ZZ five");
    await review("ZZ five");
    expect((await notes()).filter((n) => n === "ZZ five")).toHaveLength(1);
  }, 120_000);

  it("S31: the form that issues the last certificate names it as the paper does", async () => {
    const t = translator("en");
    const option = async () => /<option value="DEGREE">([^<]*)</.exec(await drawn(c.ctx("ctrl"), () => AfterPage({ searchParams: Promise.resolve({}) } as never)))?.[1];
    expect(await option()).toBe(t("examCell.docDegree"));
    await db.programme.update({ where: { id: c.programmeId }, data: { level: "DIPLOMA" } });
    expect(await option()).toBe(t("examCell.docAward"));
    const degree = await db.programme.create({ data: { schoolId: c.id, departmentId: ids.recordsDept!, code: `ZSD${c.suffix}`, name: "ZZ BSc", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } });
    expect(await option(), "a college that gives both").toBe(t("examCell.docDegreeOrAward"));
    await db.programme.delete({ where: { id: degree.id } });
    await db.programme.update({ where: { id: c.programmeId }, data: { level: "UG" } });
  }, 120_000);

  it("S32: a six-month course has one semester, and a student is not placed in its second", async () => {
    const short = await db.programme.create({ data: { schoolId: c.id, departmentId: ids.recordsDept!, code: `ZSC${c.suffix}`, name: "ZZ Certificate in Tally", level: "CERTIFICATE", durationYears: 1, months: 6, regulator: "NONE" }, select: { id: true } });
    const scheme = await db.scheme.create({ data: { schoolId: c.id, programmeId: short.id, name: "ZZ Tally 2026", effectiveYear: 2026 }, select: { id: true } });
    const seat = (semester: number, more: object = {}) => saveSeat(p.office, { studentMembershipId: c.students[5]!, programmeId: short.id, schemeId: scheme.id, entryYear: 2026, yearOfStudy: 1, semester, divisionId: null, rollNumber: null, prn: null, ...more } as never);
    expect(await refusalOf(seat(2))).toMatchObject({ key: "academics.refuseSemesterOne", status: 422 });
    expect(await refusalOf(seat(7, { programmeId: c.programmeId, schemeId: c.schemeId, yearOfStudy: 3 }))).toMatchObject({ key: "academics.refuseSemester", vars: { last: 6 } });
    expect(await refusalOr(seat(1))).toBe("saved");
  }, 120_000);

  it("S33: a class that all divisions share is named as such in the refusal", async () => {
    await db.internalLock.deleteMany({ where: { schoolId: c.id, offeringId: c.o1 } });
    await db.courseOffering.update({ where: { id: c.o1 }, data: { facultyMembershipId: p.colleague.membershipId } });
    const student = c.students[4]!;
    await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId: c.o1, studentMembershipId: student, kind: "CORE", status: "REGISTERED" } });
    const test = await db.internalComponent.create({ data: { schoolId: c.id, offeringId: c.o1, name: "ZZ Test 2", kind: "UNIT_TEST", maxMarks: 30, weight: 30, moderatedAt: new Date(), moderatedByUserId: p.head.user.id, marks: { create: { schoolId: c.id, studentMembershipId: student, marksTenths: 120, enteredByUserId: p.colleague.user.id } } }, select: { id: true } });
    const term = await db.academicTerm.findUniqueOrThrow({ where: { id: c.term }, select: { name: true } });
    const total = JSON.stringify([{ studentMembershipId: student, totalHundredths: 2000 }]);
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: c.o1, termId: c.term, outOf: 30, totalsJson: "[]", lockedByUserId: p.head.user.id } });
    const shared = await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: c.c1 }, select: { id: true } });
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: shared.id, termId: c.term, outOf: 30, totalsJson: total, lockedByUserId: p.head.user.id } });
    const refused = await refusalOf(askInternalCorrection(p.colleague, { componentId: test.id, studentMembershipId: student, marks: 21, reason: "ZZ the book says 21" }));
    expect(refused).toMatchObject({ key: "academics.refuseCorrectionClassShared", vars: { course: `ZCA${c.suffix}`, term: term.name } });
    expect(translator("en")(refused.key as never, refused.vars as never)).toContain(`the class of ZCA${c.suffix} that all divisions share`);
  }, 120_000);

  it("S33: the college's Marathi has one word for a roll number, and the accreditation board's name is not an assessment's", () => {
    // The two that are left are a school's own sentences.
    const rolls: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (typeof node === "string") return void (/रोल (नंबर|क्रमांक)/.test(node) && rolls.push(path));
      for (const [k, v] of Object.entries(node as object)) walk(v, path ? `${path}.${k}` : k);
    };
    walk(mr, "");
    expect(rolls).toHaveLength(2);
    expect(rolls.filter((path) => /^(college|academics|collegeOffice|examCell)\b/.test(path))).toEqual([]);
    expect(translator("mr", "COLLEGE")("approvals.body.NBA" as never)).not.toContain("मूल्यांकन");
  });

  it("S33: a visit with no day is refused at its own box, and nothing is written", async () => {
    const internship = await db.internship.create({ data: { schoolId: c.id, studentMembershipId: c.students[4]!, companyName: "ZZ Visit works", kind: "INDUSTRY", fromKey: "2026-12-01", toKey: "2027-01-31", hours: 240, windowSemester: 4, supervisorName: "ZZ Rao", facultyMembershipId: p.colleague.membershipId!, status: "APPROVED" }, select: { id: true, updatedAt: true } });
    await signIn(p.colleague);
    const form = new FormData();
    for (const [k, v] of Object.entries({ back: "/faculty/supervision", internshipId: internship.id, visitOn: "", visitMode: "ON_SITE", visitNote: "" })) form.set(k, v);
    const answer = await evaluateInternshipAction(FORM_IDLE, form);
    expect(answer).toMatchObject({ ok: false, field: "visitOn" });
    expect((await db.internship.findUniqueOrThrow({ where: { id: internship.id } })).visitsJson).toBeNull();
  }, 120_000);

  it("S34: a paper sat two college days ago stays on the squad's list to the end of the college's day", async () => {
    const session = await c.session("ZZ Records squad", { students: [] });
    // 23:00 UTC on 21 December is the morning of the 22nd here; 23:00 IST on the 24th is still the 24th.
    const papers: string[] = [];
    for (const [courseId, at] of [[c.c1, "2026-12-22T02:30:00Z"], [c.c2, "2026-12-21T18:00:00Z"]] as const) papers.push((await db.examSchedule.create({ data: { schoolId: c.id, sessionId: session, courseId, courseCode: "ZSQ", courseName: "ZZ Squad", at: new Date(at) }, select: { id: true } })).id);
    const listed = async () => (await examSquadDesk(c.ctx("ctrl"))).papers.map((x) => x.scheduleId).filter((id) => papers.includes(id));
    to("2026-12-24T17:30:00Z");
    expect(await listed(), "sat at 08:00 on the 22nd, read at 23:00 on the 24th").toEqual([papers[0]]);
    to("2026-12-24T18:31:00Z");
    expect(await listed(), "a minute into the 25th").toEqual([]);
  }, 120_000);
});
