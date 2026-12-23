/**
 * Five faults of the college gap review of 22 December 2026, each held by its entry's own example at a ZZ college of this
 * suite's: the Coming up page's college papers (EXTRA-S06), the exit survey's last year (WELFARE-11), the reminder of
 * corrected marks (EXTRA-X12), a head's evidence links (EXTRA-Q04) and the school's review rounds at a college
 * (EXTRA-P12). A ZZ school stands beside it, where the rounds stay as they are.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { PrismaClient } from "@prisma/client";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { familyAgenda } from "@/lib/agenda";
import { setStudentConsent } from "@/lib/student-consent";
import { answerSurvey, closeLapsedSurveys, closeSurvey, myVoice, respondentHash, surveyResults } from "@/lib/iqac";
import { afterView, correctionsDue } from "@/lib/exam-cell-after";
import { addVisitItem, visitDetail } from "@/lib/peer-visits";
import { closeReviewRound, openReviewRound, submitReview } from "@/lib/reviews";
import { meBody } from "@/lib/api-v1";
import { NAV, hiddenByKind } from "@/lib/nav";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { GET as reviewsGet, POST as reviewsPost } from "@/app/api/v1/admin/reviews/route";
import { GET as familyReviewsGet } from "@/app/api/v1/family/reviews/route";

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
