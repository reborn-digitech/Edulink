/**
 * The anti-ragging squad's rounds of every place, seniors for freshers, the safety register and the doctor a hostel calls
 * (29 December 2026), at a ZZ college of this suite's own that keeps no hostel, one that does, and a ZZ school.
 *
 *  WELFARE-06  a round away from the hostels with no hostel module, a finding told to the committee, a senior for a fresher
 *  CAMPUS-07   the safety register: who keeps what of it, what it counts, how an entry is corrected and taken back
 *  CAMPUS-22   a hostel check that is over when its last fault is right, and the doctor a hostel calls
 *  EXTRA-L06   course feedback opened for a whole term, by department
 *  EXTRA-K10   a survey corrected, given more days or removed, and a paper answer put right
 *  EXTRA-K11   the course feedback a head and a lecturer read
 *  EXTRA-K09   everybody a survey asks told once and reminded once
 *  WELFARE-17  the first-years asked about ragging each fortnight with no name kept, and the reports on it with the day sent
 *  WELFARE-08  the internal committee's yearly report: the day it went, and a word before 30 June
 *  EXTRA-D08   the internal committee on the Government's portal, and a complaint that came through it
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { academicYearOf, type AntiRaggingRoundSave } from "@edulink/contracts";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { addDaysToKey, todayKey, zoneInstantOfLocalInput } from "@/lib/dates";
import { FORM_IDLE } from "@/lib/form-state";
import { antiRaggingRegister, antiRaggingRounds, removeAntiRaggingRound, saveAntiRaggingRound } from "@/lib/anti-ragging";
import { hostelTable, listSquadRounds, logSquadRound, saveHostelRules } from "@/lib/college-campus";
import { fresherMentors, ownFirstYear, saveFresherMentors } from "@/lib/fresher-mentors";
import { familyHostel, hostelOverview } from "@/lib/hostel";
import { studentAcademics } from "@/lib/academics-homes";
import { safetyEvent, safetyEventPaper, safetyRegister, saveSafetyEvent, strikeSafetyEvent } from "@/lib/safety-register";
import { ticketForStored } from "@/lib/fresh-file";
import { gateRequest } from "@/lib/role-gate";
import { GET as roundsGet, POST as roundsPost } from "@/app/api/v1/duties/anti-ragging/rounds/route";
import { GET as mentorsGet, POST as mentorsPost } from "@/app/api/v1/duties/anti-ragging/mentors/route";
import { GET as safetyGet, POST as safetyPost } from "@/app/api/v1/office/safety-register/route";
import { POST as strikePost } from "@/app/api/v1/office/safety-register/[eventId]/strike/route";
import { GET as paperGet } from "@/app/api/v1/office/safety-register/[eventId]/file/route";
import { antiRaggingRoundAction, fresherMentorsAction } from "@/app/(app)/duties/actions";
import { hostelRulesAction } from "@/app/(app)/accounts/actions";
import { safetyEventAction } from "@/app/(app)/admin/safety-register/actions";
import { closeSurvey, createSurvey, listSurveys, answerSurvey, myVoice, surveyResults, transcribeResponse } from "@/lib/iqac";
import { changePaperAnswer, changeSurvey, courseFeedback, feedbackPlan, openTermFeedback, paperAnswers, removePaperAnswer, removeSurvey } from "@/lib/iqac-surveys";
import { tellOfSurveys } from "@/lib/survey-notices";
import { openRaggingSurveys, raggingFortnights, raggingSurveys, removeRaggingSurvey } from "@/lib/ragging-surveys";
import { committeeReportPaper, committeeReports, remindCommitteeReports, removeCommitteeReport, reportPeriod, saveCommitteeReport } from "@/lib/committee-reports";
import { portalEntry, savePortalEntry } from "@/lib/committee-portal";
import { listCommittees } from "@/lib/iqac";
import { gatherFacts } from "@/lib/iqac-facts";
import { authorizeFileRead } from "@/lib/files";
import { POST as enterCasePost } from "@/app/api/v1/cases/route";
import { GET as reportsGet, POST as reportsPost } from "@/app/api/v1/committees/reports/route";
import { POST as reportRemovePost } from "@/app/api/v1/committees/reports/[reportId]/remove/route";
import { GET as reportFileGet } from "@/app/api/v1/committees/reports/[reportId]/file/route";
import { POST as portalPost } from "@/app/api/v1/committees/[committeeId]/portal/route";
import { GET as ragSurveysGet, POST as ragSurveysPost } from "@/app/api/v1/duties/anti-ragging/surveys/route";
import { POST as ragSurveyRemovePost } from "@/app/api/v1/duties/anti-ragging/surveys/[surveyId]/remove/route";
import { openRaggingSurveysAction, removeRaggingSurveyAction } from "@/app/(app)/duties/actions";
import { committeeReportAction, portalEntryAction, removeCommitteeReportAction } from "@/app/(app)/cases/report/actions";
import RaggingSurveysPage from "@/app/(app)/duties/anti-ragging/surveys/page";
import ReportsSentPage from "@/app/(app)/cases/report/sent/page";
import CommitteesPage from "@/app/(app)/admin/committees/page";
import StudentVoicePage from "@/app/(app)/student/voice/page";
import { runJob } from "@/lib/jobs";
import { SURVEY_QUESTIONS, type SurveyKind } from "@edulink/contracts";
import { GET as surveysGet } from "@/app/api/v1/iqac/surveys/route";
import { POST as termPost } from "@/app/api/v1/iqac/surveys/term/route";
import { POST as changePost } from "@/app/api/v1/iqac/surveys/[surveyId]/route";
import { POST as removePost } from "@/app/api/v1/iqac/surveys/[surveyId]/remove/route";
import { GET as feedbackGet } from "@/app/api/v1/iqac/feedback/route";
import { changePaperAction, changeSurveyAction, openTermFeedbackAction, removeSurveyAction } from "@/app/(app)/iqac/surveys/actions";
import { createSurveyAction } from "@/app/(app)/iqac/actions";
import SurveysPage from "@/app/(app)/iqac/surveys/page";
import SurveyPage from "@/app/(app)/iqac/surveys/[surveyId]/page";
import HeadFeedbackPage from "@/app/(app)/hod/feedback/page";
import OwnFeedbackPage from "@/app/(app)/faculty/feedback/page";
import AntiRaggingPage from "@/app/(app)/duties/anti-ragging/page";
import MentorsPage from "@/app/(app)/duties/anti-ragging/mentors/page";
import SquadPage from "@/app/(app)/hostel/squad/page";
import HostelPage from "@/app/(app)/hostel/page";
import SafetyPage from "@/app/(app)/admin/safety-register/page";
import NewSafetyPage from "@/app/(app)/admin/safety-register/new/page";
import SafetyEventPage from "@/app/(app)/admin/safety-register/[eventId]/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;
const html = async (page: (props: never) => Promise<React.ReactNode>, searchParams: Record<string, string> = {}, params: Record<string, string> = {}) => renderToStaticMarkup(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams), params: Promise.resolve(params) } as never)));

const db = new PrismaClient();
const STAMP = Date.now();
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const YEAR = academicYearOf(TODAY);
const day = (n: number) => addDaysToKey(TODAY, n);
const iso = (key: string, hhmm = "10:00") => new Date(`${key}T${hhmm}:00+05:30`).toISOString();
const made = { schools: [] as string[], users: [] as string[] };
/** plain keeps no hostel; hosted does; school is a school. */
const ids = {} as Record<"plain" | "hosted" | "school" | "hostel" | "asking", string>;
type Who = { userId: string; membershipId: string; schoolId: string; role: string };
const people = {} as Record<string, Who>;

async function person(tag: string, at: keyof typeof ids, role: string, more: Record<string, unknown> = {}): Promise<Who> {
  const u = await db.user.create({ data: { name: `ZZ ${tag}`, email: `zz-gap-safety-${made.users.length}-${STAMP}@test.invalid`, birthdate: new Date("2005-01-01T00:00:00Z"), isMinor: false }, select: { id: true } });
  made.users.push(u.id);
  const m = await db.membership.create({ data: { userId: u.id, schoolId: ids[at], role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGS${made.users.length}${String(STAMP).slice(-6)}` } : {}), ...more } as never, select: { id: true } });
  return (people[tag] = { userId: u.id, membershipId: m.id, schoolId: ids[at], role });
}
async function as(tag: string) {
  const w = people[tag]!;
  __resetCookies();
  __setHeaders({});
  await createSession(w.userId, { schoolId: w.schoolId, role: w.role as never });
  return (await getSession())!;
}
const told = (tag: string, titleKey: string) => db.notification.count({ where: { userId: people[tag]!.userId, titleKey } });
const json = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (path: string) => new Request(`http://localhost${path}`);
const formOf = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const round = (more: Partial<AntiRaggingRoundSave> = {}): AntiRaggingRoundSave => ({ place: "CANTEEN", placeName: "", at: iso(day(-1), "13:10"), members: "ZZ Dr A, ZZ Dr B", note: "", flagged: false, ...more });
const event = (more: Record<string, unknown> = {}) => ({ kind: "THEFT" as const, at: iso(day(-3)), place: "ZZ physics store", what: "ZZ a projector is gone", ...more });

beforeAll(async () => {
  for (const [tag, kind, modules] of [["plain", "COLLEGE", ["ACADEMICS", "IQAC"]], ["hosted", "COLLEGE", ["ACADEMICS", "IQAC", "HOSTEL"]], ["school", "SCHOOL", ["HOSTEL"]]] as const) {
    ids[tag] = (await db.school.create({ data: { name: `ZZ Gap safety ${tag} ${STAMP}`, slug: `zz-gap-safety-${tag}-${STAMP}`, code: `ZS${tag.slice(0, 2).toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-safety-${tag}-${STAMP}@test.invalid`, timezone: TZ, kind }, select: { id: true } })).id;
    made.schools.push(ids[tag]);
    await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: ids[tag], module })) });
  }
  const squad = { dutiesJson: JSON.stringify(["ANTI_RAGGING_SQUAD"]) };
  await person("office", "plain", "ADMIN");
  await person("head", "plain", "PRINCIPAL");
  await person("squad", "plain", "FACULTY", squad);
  await person("squad2", "plain", "FACULTY", squad);
  await person("seat", "plain", "LIBRARIAN");
  await person("teacher", "plain", "FACULTY");
  await person("office2", "hosted", "ADMIN");
  await person("head2", "hosted", "PRINCIPAL");
  await person("warden", "hosted", "WARDEN");
  await person("schoolOffice", "school", "ADMIN");
  ids.hostel = (await db.hostel.create({ data: { schoolId: ids.hosted, name: "ZZ Hill house", kind: "MIXED" }, select: { id: true } })).id;
  const committee = await db.committee.create({ data: { schoolId: ids.plain, kind: "ANTI_RAGGING", name: "ZZ Anti-ragging" }, select: { id: true } });
  await db.committeeMember.create({ data: { schoolId: ids.plain, committeeId: committee.id, membershipId: people.seat!.membershipId, name: "ZZ seat", seat: "TEACHER", confirmedAt: new Date("2026-06-01T06:00:00Z"), confirmedByUserId: people.head!.userId } });
  const dept = await db.department.create({ data: { schoolId: ids.plain, code: "ZZ", name: "ZZ Gap safety department" }, select: { id: true } });
  const programme = await db.programme.create({ data: { schoolId: ids.plain, departmentId: dept.id, code: "ZZS", name: "ZZ Gap safety BSc", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } });
  const scheme = await db.scheme.create({ data: { schoolId: ids.plain, programmeId: programme.id, name: "ZZ 2024", effectiveYear: 2024 }, select: { id: true } });
  for (const [tag, entryYear, more] of [["fresher1", YEAR, {}], ["fresher2", YEAR, {}], ["lateral", YEAR, { yearOfStudy: 2, semester: 3 }], ["senior1", YEAR - 1, { yearOfStudy: 2, semester: 3 }], ["senior2", YEAR - 2, { yearOfStudy: 3, semester: 5 }]] as const) {
    const s = await person(tag, "plain", "STUDENT");
    await db.studentProgramme.create({ data: { schoolId: ids.plain, studentMembershipId: s.membershipId, programmeId: programme.id, schemeId: scheme.id, entryYear, ...more } });
  }
}, 60_000);

afterAll(async () => {
  if (made.users.length) await db.uploadTicket.deleteMany({ where: { userId: { in: made.users } } });
  if (made.schools.length) await db.auditLog.deleteMany({ where: { schoolId: { in: made.schools } } });
  for (const id of made.schools) await db.school.delete({ where: { id } });
  if (made.users.length) await db.user.deleteMany({ where: { id: { in: made.users } } });
  await db.$disconnect();
}, 60_000);

describe("the anti-ragging squad's rounds", () => {
  it("logs a canteen round with no hostel in the app, reads it back, and counts it for no hostel", async () => {
    const squad = await as("squad");
    const saved = await saveAntiRaggingRound(squad, round({ note: "ZZ quiet at lunch" }));
    expect(saved).toMatchObject({ place: "CANTEEN", hostelName: "", flagged: false, note: "ZZ quiet at lunch" });
    // The same press again is the same round.
    expect((await saveAntiRaggingRound(squad, round({ note: "ZZ quiet at lunch" }))).id).toBe(saved.id);
    const r = await antiRaggingRegister(squad);
    expect(r).toMatchObject({ hostelOn: false, roundsTotal: 1, summary: { rounds30: 1, flagged30: 0 }, log: { hostels: [], me: "ZZ squad" } });
    expect(r.rounds.map((x) => x.id)).toEqual([saved.id]);
    expect(await html(AntiRaggingPage)).toContain("The canteen");
    // Another member of the squad reads the round without its note, and may not correct it.
    const other = (await antiRaggingRounds(await as("squad2"))).items[0]!;
    expect(other).not.toHaveProperty("note");
    expect(other).not.toHaveProperty("version");
    await expect(removeAntiRaggingRound(await as("squad2"), saved.id)).rejects.toMatchObject({ key: "collegeOffice.notFound" });
  });

  it("asks for one place, a name where the place has none of its own, and a word on what was found", async () => {
    const squad = await as("squad");
    await expect(saveAntiRaggingRound(squad, round({ place: undefined }))).rejects.toMatchObject({ key: "duties.antiRagging.refusePlace" });
    await expect(saveAntiRaggingRound(squad, round({ place: "PRIVATE_HOSTEL" }))).rejects.toMatchObject({ key: "duties.antiRagging.refusePlaceName" });
    await expect(saveAntiRaggingRound(squad, round({ flagged: true }))).rejects.toMatchObject({ key: "duties.antiRagging.refuseNeedNote" });
    await expect(saveAntiRaggingRound(squad, round({ at: iso(day(2)) }))).rejects.toMatchObject({ key: "duties.antiRagging.refuseAhead" });
    // Today with an hour still to come: the day is right, and the sentence speaks of the time.
    await expect(saveAntiRaggingRound(squad, round({ at: new Date(Date.now() + 2 * 3_600_000).toISOString() }))).rejects.toMatchObject({ key: "duties.antiRagging.refuseAhead" });
    // A form keeps what was typed and says which box it is about.
    const f = await antiRaggingRoundAction(FORM_IDLE, formOf({ place: "p:PRIVATE_HOSTEL", placeName: "", at: `${day(-1)}T20:15`, members: "ZZ Dr A", note: "ZZ typed", flagged: "" }));
    expect(f).toMatchObject({ ok: false, field: "placeName", values: { note: "ZZ typed" } });
  });

  it("tells the office, the principal and the committee of a finding once, and tells them again when it was a mistake", async () => {
    const squad = await as("squad");
    const found = await saveAntiRaggingRound(squad, round({ place: "PRIVATE_HOSTEL", placeName: "ZZ Lodge", flagged: true, note: "ZZ freshers made to stand outside" }));
    for (const who of ["office", "head", "seat"]) expect([who, await told(who, "duties.antiRagging.notifyFoundTitle")]).toEqual([who, 1]);
    expect(await told("squad", "duties.antiRagging.notifyFoundTitle")).toBe(0);
    expect(await told("squad2", "duties.antiRagging.notifyFoundTitle")).toBe(0);
    // A member of the committee with no duty reads the finding and its note, and logs nothing.
    const seat = await as("seat");
    expect((await antiRaggingRounds(seat)).items.find((x) => x.id === found.id)).toMatchObject({ placeName: "ZZ Lodge", note: "ZZ freshers made to stand outside" });
    await expect(saveAntiRaggingRound(seat, round())).rejects.toMatchObject({ key: "access.wrongRoleForThisAction" });
    expect((await roundsGet()).status).toBe(200);
    expect(await html(AntiRaggingPage)).toContain("ZZ freshers made to stand outside");
    // Corrected with words alone, nobody is told again; from an older page it is refused; with the finding gone they hear of it.
    await as("squad");
    const words = await saveAntiRaggingRound(squad, round({ id: found.id, version: found.version, place: "PRIVATE_HOSTEL", placeName: "ZZ Lodge", flagged: true, note: "ZZ freshers stood outside" }));
    expect(await told("office", "duties.antiRagging.notifyFoundTitle")).toBe(1);
    await expect(saveAntiRaggingRound(squad, round({ id: found.id, version: found.version, note: "ZZ older page" }))).rejects.toMatchObject({ key: "duties.antiRagging.refuseChanged" });
    await expect(removeAntiRaggingRound(squad, found.id)).rejects.toMatchObject({ key: "duties.antiRagging.refuseRemoveFinding" });
    await saveAntiRaggingRound(squad, round({ id: found.id, version: words.version, place: "PRIVATE_HOSTEL", placeName: "ZZ Lodge", note: "ZZ a queue for tickets" }));
    for (const who of ["office", "head", "seat"]) expect([who, await told(who, "duties.antiRagging.notifyClearedTitle")]).toEqual([who, 1]);
    await removeAntiRaggingRound(squad, found.id);
    expect(await db.hostelSquadRound.count({ where: { id: found.id } })).toBe(0);
  });

  it("lets the pages open to the committee's member, the squad and the warden, before the page is drawn", async () => {
    const gate = async (tag: string, path: string, duties: string[] = []) => gateRequest(`GET ${path}`, { role: (await as(tag)).role, schoolId: people[tag]!.schoolId, duties, userId: people[tag]!.userId, membershipId: people[tag]!.membershipId });
    for (const path of ["/duties/anti-ragging", "/duties/anti-ragging/mentors"]) expect([path, await gate("seat", path)]).toEqual([path, "pass"]);
    expect(await gate("squad", "/duties/anti-ragging", ["ANTI_RAGGING_SQUAD"])).toBe("pass");
    expect(await gate("teacher", "/duties/anti-ragging")).not.toBe("pass");
    expect(await gate("warden", "/admin/safety-register/new")).toBe("pass");
    expect(await gate("seat", "/admin/safety-register")).not.toBe("pass");
  });

  it("opens to nobody else: a teacher without the duty or a seat, and a school", async () => {
    await as("teacher");
    expect((await roundsGet()).status).toBe(403);
    expect((await roundsPost(json("/x", round()))).status).toBe(403);
    await as("schoolOffice");
    expect((await roundsGet()).status).toBeGreaterThanOrEqual(403);
  });

  it("keeps the hostel's desk: a warden's list is the hostels' and their own, and criterion 5 counts hostels alone", async () => {
    const office = await as("office2");
    await saveAntiRaggingRound(office, round({ place: "BUS_STOP", placeName: "ZZ Gate 2", at: iso(TODAY, "00:01") }));
    const warden = await as("warden");
    const mine = await logSquadRound(warden, { ...round({ at: iso(TODAY, "00:02") }), place: undefined, hostelId: ids.hostel });
    expect(mine).toMatchObject({ hostelName: "ZZ Hill house" });
    expect((await listSquadRounds(warden)).items.map((x) => x.id)).toEqual([mine.id]);
    expect((await listSquadRounds(await as("office2"))).total).toBe(2);
    expect((await hostelTable(ids.hosted)).squadRounds).toBe(1);
    await as("warden");
    expect(await html(SquadPage, { fix: mine.id })).toContain("Save the correction");
  });
});

describe("a senior for each fresher", () => {
  it("lists those in their first year here, a lateral entrant among them, and gives them a senior who is told", async () => {
    const seat = await as("seat");
    const before = await fresherMentors(seat, { find: "ZZ senior" });
    expect(before).toMatchObject({ year: YEAR, canWrite: true, freshers: 3, withoutTotal: 3, seniorsTotal: 2, groups: [] });
    expect(before.without.map((p) => p.name)).toEqual(["ZZ fresher1", "ZZ fresher2", "ZZ lateral"]);
    const [f1, f2, lateral, s1, s2] = ["fresher1", "fresher2", "lateral", "senior1", "senior2"].map((k) => people[k]!.membershipId) as [string, string, string, string, string];
    expect(await saveFresherMentors(seat, { seniorMembershipId: s1, freshers: [f1, f2, lateral].map((membershipId) => ({ membershipId, was: null })) })).toEqual({ changed: 3 });
    expect(await saveFresherMentors(seat, { seniorMembershipId: s1, freshers: [{ membershipId: f1 }] })).toEqual({ changed: 0 });
    expect([await told("fresher1", "duties.freshers.notifyFresher"), await told("senior1", "duties.freshers.notifySenior")]).toEqual([1, 1]);
    // Each student reads the other's name on their own page, and nobody else's.
    expect((await studentAcademics(await as("fresher1"))).firstYear).toEqual({ senior: "ZZ senior1", freshers: [] });
    expect(await ownFirstYear(ids.plain, s1)).toEqual({ senior: null, freshers: ["ZZ fresher1", "ZZ fresher2", "ZZ lateral"] });
    expect((await studentAcademics(await as("senior2"))).firstYear).toBeUndefined();
    // A page that shows an older senior does not take a fresher over.
    await as("seat");
    await saveFresherMentors(seat, { seniorMembershipId: s2, freshers: [{ membershipId: f2, was: s1 }] });
    await expect(saveFresherMentors(seat, { seniorMembershipId: null, freshers: [{ membershipId: f2, was: s1 }] })).rejects.toMatchObject({ key: "duties.freshers.refuseChanged" });
    expect(await db.fresherMentor.count({ where: { schoolId: ids.plain, fresherMembershipId: f2 } })).toBe(1);
  });

  it("refuses a fresher as a senior and a senior as a fresher, and says when a senior has left", async () => {
    const office = await as("office");
    const id = (k: string) => people[k]!.membershipId;
    await expect(saveFresherMentors(office, { seniorMembershipId: id("fresher1"), freshers: [{ membershipId: id("fresher2") }] })).rejects.toMatchObject({ key: "duties.freshers.refuseSenior" });
    await expect(saveFresherMentors(office, { seniorMembershipId: id("senior1"), freshers: [{ membershipId: id("senior2") }] })).rejects.toMatchObject({ key: "duties.freshers.refuseFresher" });
    await db.membership.update({ where: { id: id("senior2") }, data: { leftAt: new Date() } });
    const now = await fresherMentors(office, { find: "senior2" });
    expect(now.seniorsTotal).toBe(0);
    expect(now.groups.find((g) => g.senior.membershipId === id("senior2"))?.senior.left).toBe(true);
    expect(now.without.map((p) => p.name)).toEqual(["ZZ fresher2"]);
    expect(await html(MentorsPage, { find: "senior1" })).toContain("This senior has left. These freshers need another.");
    const f = await fresherMentorsAction(FORM_IDLE, formOf({ seniorMembershipId: id("senior1"), do: "move", freshers: `${id("fresher2")}|${id("senior2")}` }));
    expect(f).toMatchObject({ ok: true, message: "Freshers changed: 1. They and the senior are told." });
  });

  it("opens to nobody else", async () => {
    await as("squad");
    expect((await mentorsGet(get("/x"))).status).toBe(403);
    await as("fresher1");
    expect((await mentorsPost(json("/x", { seniorMembershipId: null, freshers: [{ membershipId: people.fresher1!.membershipId }] }))).status).toBe(403);
    await as("schoolOffice");
    expect((await mentorsGet(get("/x"))).status).toBeGreaterThanOrEqual(403);
  });
});

describe("the safety register", () => {
  it("counts the year's drills, trainings and assessments, not what was taken back, and keeps what is still to do", async () => {
    const office = await as("office");
    // At a college with no hostel no check is offered.
    expect((await safetyRegister(office)).kinds).not.toContain("HOSTEL_CHECK");
    const drill = await saveSafetyEvent(office, event({ kind: "DRILL", what: "ZZ fire drill", participants: 240 }));
    expect(drill.closedOn).toBe(day(-3));
    const again = await saveSafetyEvent(office, event({ kind: "DRILL", what: "ZZ fire drill", participants: 240 }));
    expect(again.id).toBe(drill.id);
    // Its day put right by the form, which holds the day it was over as it was: a drill is over on its own day.
    const later = { kind: "DRILL", what: "ZZ fire drill", place: "ZZ physics store", participants: "240", id: drill.id, closedOn: drill.closedOn! };
    expect(await safetyEventAction(FORM_IDLE, formOf({ ...later, version: drill.version, at: `${day(-1)}T10:00` }))).toMatchObject({ ok: true });
    const moved = await safetyEvent(office, drill.id);
    expect(moved.closedOn).toBe(day(-1));
    expect((await saveSafetyEvent(office, event({ kind: "DRILL", what: "ZZ fire drill", participants: 240, id: drill.id, version: moved.version }))).closedOn).toBe(day(-3));
    const wrong = await saveSafetyEvent(office, event({ kind: "DRILL", what: "ZZ entered twice" }));
    await saveSafetyEvent(office, event({ kind: "TRAINING", what: "ZZ extinguisher training", participants: 30 }));
    await saveSafetyEvent(office, event({ kind: "RISK_ASSESSMENT", what: "ZZ laboratories walked", closedOn: day(-1) }));
    const theft = await saveSafetyEvent(office, event({ policeToldAt: iso(day(-2)) }));
    expect(theft.closedOn).toBeNull();
    // The year asked for is the one the day is in.
    const year = String(academicYearOf(day(-3)));
    const s = async () => (await safetyRegister(office, { year: Number(year) })).summary;
    expect(await s()).toEqual({ drills: 2, trainings: 1, riskAssessments: 1, open: 1 });
    await strikeSafetyEvent(office, wrong.id, "ZZ the same drill twice");
    expect(await s()).toEqual({ drills: 1, trainings: 1, riskAssessments: 1, open: 1 });
    const r = await safetyRegister(office, { year: Number(year) });
    expect(r.items.find((x) => x.id === wrong.id)?.struck).toMatchObject({ reason: "ZZ the same drill twice", byName: "ZZ office" });
    await expect(saveSafetyEvent(office, event({ id: wrong.id, version: wrong.version, kind: "DRILL", what: "ZZ x y" }))).rejects.toMatchObject({ key: "safetyRegister.refuseStruck" });
    expect((await safetyRegister(office, { open: "1" })).items.map((x) => x.id)).toEqual([theft.id]);
    // The principal is told of the theft and of no drill, and whoever wrote it is not told.
    expect([await told("head", "safetyRegister.notifyEvent"), await told("office", "safetyRegister.notifyEvent")]).toEqual([1, 0]);
    expect(await html(SafetyPage, { year })).toContain("Taken back");
    expect(await html(SafetyEventPage, {}, { eventId: theft.id })).toContain("No student&#x27;s name here.");
    const closed = await saveSafetyEvent(office, event({ id: theft.id, version: theft.version, policeToldAt: iso(day(-2)), closedOn: TODAY, done: "ZZ claimed" }));
    expect(closed.closedOn).toBe(TODAY);
    await expect(saveSafetyEvent(office, event({ id: theft.id, version: theft.version, what: "ZZ older page" }))).rejects.toMatchObject({ key: "safetyRegister.refuseChanged" });
  });

  it("refuses days that cannot be, and answers that belong to another kind", async () => {
    const office = await as("office");
    const no = (more: Record<string, unknown>, key: string) => expect(saveSafetyEvent(office, event(more))).rejects.toMatchObject({ key: `safetyRegister.${key}` });
    await no({ at: iso(day(2)) }, "refuseAhead");
    await no({ policeToldAt: iso(day(-5)) }, "refusePolice");
    await no({ kind: "DRILL", policeToldAt: iso(day(-2)) }, "refusePoliceHere");
    await no({ participants: 4 }, "refusePeopleHere");
    await no({ closedOn: day(-9) }, "refuseClosed");
    await no({ place: "" }, "refusePlace");
    await no({ kind: "HOSTEL_CHECK" }, "refuseHostel");
    await no({ faults: [{ item: "FAN", where: "ZZ 3" }] }, "refuseFaultsHere");
  });

  it("shuts a hostel check with its last fault, and gives a warden what is of a hostel alone", async () => {
    const office = await as("office2");
    const store = await saveSafetyEvent(office, event());
    const warden = await as("warden");
    const check = { kind: "HOSTEL_CHECK" as const, at: iso(day(-3)), hostelId: ids.hostel, what: "ZZ fans, roof and balconies" };
    const clean = await saveSafetyEvent(warden, { ...check, what: "ZZ nothing wrong" });
    expect(clean).toMatchObject({ closedOn: day(-3), place: "ZZ Hill house" });
    const faults = [{ item: "FAN" as const, where: "ZZ 14", note: "ZZ loose" }, { item: "ROOF" as const, where: "ZZ terrace", rightOn: day(-2) }];
    const c = await saveSafetyEvent(warden, { ...check, faults });
    expect(c.closedOn).toBeNull();
    expect([await told("office2", "safetyRegister.notifyFaults"), await told("head2", "safetyRegister.notifyFaults"), await told("warden", "safetyRegister.notifyFaults")]).toEqual([1, 1, 0]);
    const done = await saveSafetyEvent(warden, { ...check, id: c.id, version: c.version, faults: [{ ...faults[0]!, rightOn: day(-1) }, faults[1]!] });
    expect(done.closedOn).toBe(day(-1));
    await expect(saveSafetyEvent(warden, { ...check, faults: [{ ...faults[0]!, rightOn: day(-4) }] })).rejects.toMatchObject({ key: "safetyRegister.refuseRightOn" });
    // Elsewhere is the office's.
    const r = await safetyRegister(warden, { year: academicYearOf(day(-3)) });
    expect(r.items.map((x) => x.id).sort()).toEqual([clean.id, c.id].sort());
    expect(r.mustNameHostel).toBe(true);
    await expect(safetyEvent(warden, store.id)).rejects.toMatchObject({ key: "access.entryNotFound" });
    await expect(strikeSafetyEvent(warden, store.id, "ZZ not mine")).rejects.toMatchObject({ key: "access.entryNotFound" });
    await expect(saveSafetyEvent(warden, event())).rejects.toMatchObject({ key: "safetyRegister.refuseWardenHostel" });
    expect(await html(NewSafetyPage, { check: "1" })).toContain("Faults found");
    // The form's own lines: half a line is refused with the box it lacks, and a whole one is kept in the college's time.
    const fields = { kind: "HOSTEL_CHECK", hostelId: ids.hostel, at: `${day(-1)}T07:30`, what: "ZZ by the form", faultLines: "2" };
    expect(await safetyEventAction(FORM_IDLE, formOf({ ...fields, item0: "", where0: "ZZ 21" }))).toMatchObject({ ok: false, field: "item0" });
    const opened = await safetyEventAction(FORM_IDLE, formOf({ ...fields, item0: "WINDOW", where0: "ZZ 21" })).then(() => null, (e: { digest?: string }) => e.digest);
    const kept = await db.safetyEvent.findFirstOrThrow({ where: { schoolId: ids.hosted, what: "ZZ by the form" } });
    expect(opened).toContain(`/admin/safety-register/${kept.id}?saved=1`);
    expect(kept.at.toISOString()).toBe(iso(day(-1), "07:30"));
    // With the hostel taken off the app the warden has no register, and the office keeps its own.
    await db.schoolModule.deleteMany({ where: { schoolId: ids.hosted, module: "HOSTEL" } });
    try {
      await expect(safetyRegister(await as("warden"))).rejects.toMatchObject({ code: "MODULE_OFF" });
      expect((await safetyRegister(await as("office2"))).kinds).not.toContain("HOSTEL_CHECK");
      // Its form asks for no hostel then: a check still open is finished with the hostel it names, and no new entry names one.
      const still = await safetyEvent(await as("office2"), kept.id);
      expect(still).toMatchObject({ hostelId: ids.hostel, closedOn: null });
      const shut = { id: still.id, version: still.version, kind: "HOSTEL_CHECK", at: `${day(-1)}T07:30`, what: "ZZ by the form", faultLines: "1", item0: "WINDOW", where0: "ZZ 21", right0: TODAY };
      expect(await safetyEventAction(FORM_IDLE, formOf(shut))).toMatchObject({ ok: true });
      expect(await safetyEvent(await as("office2"), kept.id)).toMatchObject({ hostelId: ids.hostel, hostelName: "ZZ Hill house", place: "ZZ Hill house", closedOn: TODAY });
      await expect(saveSafetyEvent(await as("office2"), { ...check, what: "ZZ a new one" })).rejects.toMatchObject({ key: "safetyRegister.refuseHostel" });
    } finally {
      await db.schoolModule.create({ data: { schoolId: ids.hosted, module: "HOSTEL" } });
    }
  });

  it("takes only the writer's own fresh paper, and serves it at this door alone", async () => {
    const office = await as("office");
    const mine = await ticketForStored(people.office!.userId, { fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 });
    const theirs = await ticketForStored(people.head!.userId, { fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 });
    await expect(saveSafetyEvent(office, event({ kind: "DAMAGE", what: "ZZ wall", fileId: theirs }))).rejects.toBeTruthy();
    const e = await saveSafetyEvent(office, event({ kind: "DAMAGE", what: "ZZ wall", fileId: mine }));
    expect(e.hasPaper).toBe(true);
    expect(JSON.stringify(e)).not.toContain(mine);
    // A correction that says nothing of the paper keeps it.
    expect((await saveSafetyEvent(office, event({ id: e.id, version: e.version, kind: "DAMAGE", what: "ZZ wall of block B" }))).hasPaper).toBe(true);
    // Its bytes are not in this test's storage: the door gets as far as the file and answers 404.
    await expect(safetyEventPaper(office, e.id)).rejects.toMatchObject({ key: "access.entryNotFound" });
    await as("teacher");
    expect((await paperGet(get("/x"), { params: Promise.resolve({ eventId: e.id }) })).status).toBe(403);
  });

  it("answers its doors to the office, the principal and the warden, and to nobody else", async () => {
    await as("head");
    const posted = await safetyPost(json("/x", event({ what: "ZZ by the principal" })));
    expect(posted.status).toBe(200);
    const { id } = (await posted.json()) as { id: string };
    expect((await strikePost(json("/x", {}), { params: Promise.resolve({ eventId: id }) })).status).toBe(422);
    expect((await strikePost(json("/x", { reason: "ZZ a mistake" }), { params: Promise.resolve({ eventId: id }) })).status).toBe(200);
    expect((await safetyPost(json("/x", { kind: "THEFT" }))).status).toBe(422);
    for (const who of ["teacher", "seat", "fresher1"]) {
      await as(who);
      expect([who, (await safetyGet(get("/x"))).status]).toEqual([who, 403]);
    }
    await as("schoolOffice");
    expect((await safetyGet(get("/x"))).status).toBeGreaterThanOrEqual(403);
    // The other college reads nothing of it.
    expect((await safetyRegister(await as("office2"), { year: academicYearOf(day(-3)) })).items.some((x) => x.id === id)).toBe(false);
  });
});

describe("the doctor a hostel calls", () => {
  it("is kept with the hostel's rules, read by the warden, and left alone by an older caller", async () => {
    await as("office2");
    const rules = { hostelId: ids.hostel, curfew: "21:30", mess: "3000", back: "/admin/college-campus" };
    expect(await hostelRulesAction(FORM_IDLE, formOf({ ...rules, doctorProvider: "", doctorPhone: "ZZ 020" }))).toMatchObject({ ok: false, field: "doctorProvider" });
    expect(await hostelRulesAction(FORM_IDLE, formOf({ ...rules, doctorProvider: "ZZ Clinic", doctorDistance: "0.8", doctorHours: "ZZ day and night", doctorPhone: "ZZ 020" }))).toMatchObject({ ok: true });
    const kept = { provider: "ZZ Clinic", distanceKm: 0.8, hours: "ZZ day and night", phone: "ZZ 020" };
    const office = await as("office2");
    expect((await saveHostelRules(office, ids.hostel, { curfewMinute: 1290, nightOutAllowed: false, messMonthlyPaise: 300000 })).medical).toEqual(kept);
    const warden = await as("warden");
    expect((await hostelOverview(warden)).hostels[0]).toMatchObject({ doctor: kept });
    expect(await html(HostelPage)).toContain("When a boarder is ill: ZZ Clinic · 0.8 km away · ZZ day and night · ZZ 020");
    // A boarder reads it too, on the page of their own bed.
    const boarder = await person("boarder", "hosted", "STUDENT");
    const room = await db.hostelRoom.create({ data: { schoolId: ids.hosted, hostelId: ids.hostel, number: "14", beds: 4 }, select: { id: true } });
    await db.hostelAllotment.create({ data: { schoolId: ids.hosted, membershipId: boarder.membershipId, roomId: room.id, bed: 1, fromDate: day(-30), status: "ACTIVE", activePupilKey: boarder.membershipId, activeBedKey: `${room.id}:1`, allottedByUserId: people.warden!.userId } });
    expect((await familyHostel(await as("boarder"))).allotment?.doctor).toEqual(kept);
  });
});

describe("a time typed on a form", () => {
  it("is the college's own, wherever it is", () => {
    expect(zoneInstantOfLocalInput("2026-07-01T09:00", "Asia/Kolkata")).toBe("2026-07-01T03:30:00.000Z");
    expect(zoneInstantOfLocalInput("2026-07-01T09:00", "Asia/Dubai")).toBe("2026-07-01T05:00:00.000Z");
    expect(zoneInstantOfLocalInput("", "Asia/Dubai")).toBeNull();
  });
});

/* The surveys (EXTRA-L06, K09, K10, K11), at a college of their own. */
describe("the survey desk", () => {
  const of = {} as Record<"now" | "before" | "phy" | "che" | "phy1" | "phy2" | "phyEmpty" | "che1" | "old", string>;
  const all = (kind: SurveyKind, v: number) => Object.fromEntries(SURVEY_QUESTIONS[kind].map((q) => [q, v]));
  const make = async (more: Record<string, unknown> = {}) => (await db.survey.create({ data: { schoolId: ids.asking, kind: "COURSE_FEEDBACK", title: "ZZ feedback", opensOn: day(-1), closesOn: day(9), offeringId: of.phy1, questionsJson: JSON.stringify(SURVEY_QUESTIONS.COURSE_FEEDBACK), salt: randomUUID(), openedNoticeAt: new Date(), remindedAt: new Date(), ...more }, select: { id: true } })).id;
  const row = async (tag: string, id: string) => (await listSurveys(await as(tag))).items.find((x) => x.id === id)!;
  const wipe = async () => {
    await db.survey.deleteMany({ where: { schoolId: ids.asking } });
    await db.notification.deleteMany({ where: { schoolId: ids.asking } });
  };
  const notices = (tag: string) => db.notification.findMany({ where: { userId: people[tag]!.userId }, orderBy: { createdAt: "asc" }, select: { titleKey: true, titleVars: true, bodyVars: true, url: true } });
  const at = (n: number, hhmm = "10:35") => new Date(iso(day(n), hhmm));
  const scope = () => ({ schoolIds: [ids.asking] });

  beforeAll(async () => {
    ids.asking = (await db.school.create({ data: { name: `ZZ Gap safety asking ${STAMP}`, slug: `zz-gap-safety-asking-${STAMP}`, code: `ZSAS${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-safety-asking-${STAMP}@test.invalid`, timezone: TZ, kind: "COLLEGE" }, select: { id: true } })).id;
    made.schools.push(ids.asking);
    await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.asking, module })) });
    for (const [tag, role] of [["cell", "IQAC"], ["askOffice", "ADMIN"], ["askHead", "PRINCIPAL"], ["hod", "HOD"], ["phyTeacher", "FACULTY"], ["cheTeacher", "FACULTY"], ["former", "ALUMNUS"]] as const) await person(tag, "asking", role);
    const schoolId = ids.asking;
    const term = async (name: string, from: number, to: number) => (await db.academicTerm.create({ data: { schoolId, name, academicYear: "ZZ", startsOn: day(from), endsOn: day(to), registrationOpensOn: day(from), registrationClosesOn: day(from + 5) }, select: { id: true } })).id;
    of.now = await term("ZZ Autumn", -60, 40);
    of.before = await term("ZZ Spring", -300, -200);
    const dept = async (code: string, hod: string | null, teacher: string) => {
      const d = await db.department.create({ data: { schoolId, code, name: `ZZ ${code} department`, hodMembershipId: hod }, select: { id: true } });
      await db.departmentFaculty.create({ data: { schoolId, departmentId: d.id, membershipId: people[teacher]!.membershipId } });
      const p = await db.programme.create({ data: { schoolId, departmentId: d.id, code: `ZZ${code}`, name: `ZZ ${code} BSc`, level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } });
      const sch = await db.scheme.create({ data: { schoolId, programmeId: p.id, name: "ZZ 2024", effectiveYear: 2024 }, select: { id: true } });
      const course = async (no: string, name: string, termId: string) => {
        const c = await db.course.create({ data: { schoolId, schemeId: sch.id, code: `${code}${no}`, name, semester: 1 }, select: { id: true } });
        return (await db.courseOffering.create({ data: { schoolId, termId, courseId: c.id, facultyMembershipId: people[teacher]!.membershipId }, select: { id: true } })).id;
      };
      return { id: d.id, programmeId: p.id, schemeId: sch.id, course };
    };
    const phy = await dept("PHY", people.hod!.membershipId, "phyTeacher");
    const che = await dept("CHE", null, "cheTeacher");
    of.phy = phy.id;
    of.che = che.id;
    of.phy1 = await phy.course("101", "Mechanics", of.now);
    of.phy2 = await phy.course("102", "Optics", of.now);
    of.phyEmpty = await phy.course("103", "Nobody's", of.now);
    of.old = await phy.course("001", "Waves", of.before);
    of.che1 = await che.course("201", "Bonds", of.now);
    // Six students: five on both physics courses, the last in the third year and on the chemistry one; the sixth has left.
    for (let i = 1; i <= 6; i++) {
      const s = await person(`asked${i}`, "asking", "STUDENT", i === 6 ? { leftAt: new Date(Date.now() - 86_400_000) } : {});
      await db.studentProgramme.create({ data: { schoolId, studentMembershipId: s.membershipId, programmeId: phy.programmeId, schemeId: phy.schemeId, entryYear: YEAR, yearOfStudy: i === 5 ? 3 : 1, semester: i === 5 ? 5 : 1 } });
      for (const o of i === 5 ? [of.phy1, of.phy2, of.che1] : [of.phy1, of.phy2]) await db.courseRegistration.create({ data: { schoolId, studentMembershipId: s.membershipId, offeringId: o, termId: of.now, kind: "CORE" } });
    }
    const g = await db.user.create({ data: { name: "ZZ guardian", email: `zz-gap-safety-guardian-${STAMP}@test.invalid` }, select: { id: true } });
    made.users.push(g.id);
    people.guardian = { userId: g.id, membershipId: "", schoolId: ids.asking, role: "PARENT" };
    await db.guardianship.createMany({ data: ["asked1", "asked2"].map((x) => ({ parentUserId: g.id, studentMembershipId: people[x]!.membershipId, studentSchoolId: ids.asking, status: "ACTIVE" })) });
  }, 60_000);

  afterEach(wipe);

  it("offers the running term's courses by department and opens them together, once", async () => {
    const cell = await as("cell");
    const plan = await feedbackPlan(cell);
    expect(plan.term?.name).toBe("ZZ Autumn");
    expect(plan.departments.map((d) => [d.name, d.courses.map((c) => [c.code, c.registered, c.teacher])])).toEqual([["ZZ CHE department", [["CHE201", 1, "ZZ cheTeacher"]]], ["ZZ PHY department", [["PHY101", 5, "ZZ phyTeacher"], ["PHY102", 5, "ZZ phyTeacher"], ["PHY103", 0, "ZZ phyTeacher"]]]]);
    expect((await feedbackPlan(cell, of.before)).departments.flatMap((d) => d.courses.map((c) => c.code))).toEqual(["PHY001"]);
    const input = { termId: of.now, departmentIds: [of.phy], title: "ZZ Autumn feedback", opensOn: TODAY, closesOn: day(10) };
    // Two people press at once: each course is asked of once.
    const both = await Promise.all([openTermFeedback(cell, input), openTermFeedback(cell, input)]);
    expect(both.map((x) => [x.opened, x.alreadyOpen, x.nobodyRegistered]).sort()).toEqual([[0, 2, 1], [2, 0, 1]]);
    const made = await db.survey.findMany({ where: { schoolId: ids.asking }, orderBy: { title: "asc" }, select: { title: true, offeringId: true, termId: true, closesOn: true } });
    expect(made).toEqual([{ title: "PHY101 Mechanics: ZZ Autumn feedback", offeringId: of.phy1, termId: of.now, closesOn: day(10) }, { title: "PHY102 Optics: ZZ Autumn feedback", offeringId: of.phy2, termId: of.now, closesOn: day(10) }]);
    // The other department on its own, through the form; what was left out stays on the page.
    const done = await openTermFeedbackAction(FORM_IDLE, formOf({ ...input, departmentIds: [of.phy, of.che] }));
    expect(done).toMatchObject({ ok: true, note: "Course surveys made: 1. Left out as feedback for them is open already: 2. Left out as no student is registered: 1." });
    expect(await openTermFeedbackAction(FORM_IDLE, formOf({ ...input, departmentIds: [] }))).toMatchObject({ ok: false, message: "Tick at least one department.", values: { title: "ZZ Autumn feedback" } });
    await expect(openTermFeedback(cell, { ...input, closesOn: day(-1), opensOn: day(-3) })).rejects.toMatchObject({ key: "surveyDesk.refusePast", field: "closesOn" });
    const page = await html(SurveysPage);
    expect(page).toContain("Course feedback for all of ZZ Autumn");
    expect(page).toContain("Courses to open: 0. Open already: 2. With no student registered: 1.");
    expect(page).toContain("PHY102 Optics · ZZ phyTeacher");
    // Another college's term and department are not this one's.
    const other = await as("office2");
    await expect(openTermFeedback(other, input)).rejects.toMatchObject({ key: "surveyDesk.refuseTerm" });
  });

  it("asks for a last day to come, and opens one survey of a button pressed twice", async () => {
    const cell = await as("cell");
    const input = { kind: "TEACHER" as const, title: "ZZ teachers", opensOn: TODAY, closesOn: day(5), offeringId: null, termId: null };
    await expect(createSurvey(cell, { ...input, kind: "COURSE_FEEDBACK", offeringId: of.phy1, opensOn: day(-9), closesOn: day(-1) })).rejects.toMatchObject({ key: "surveyDesk.refusePast", field: "closesOn" });
    const feedback = { ...input, kind: "COURSE_FEEDBACK" as const, offeringId: of.phy1, closesOn: TODAY };
    await Promise.all([createSurvey(cell, feedback), createSurvey(cell, feedback)]);
    expect(await db.survey.count({ where: { schoolId: ids.asking } })).toBe(1);
    expect(await createSurveyAction(FORM_IDLE, formOf({ kind: "COURSE_FEEDBACK", title: "ZZ again", opensOn: day(2), closesOn: day(1), offeringId: of.phy1 }))).toMatchObject({ ok: false, field: "closesOn", values: { title: "ZZ again" } });
  });

  it("corrects title and days until the first answer, and moves the last day alone after it", async () => {
    const id = await make({ title: "ZZ wrng title", opensOn: TODAY });
    const seen = (await row("cell", id)).version!;
    const cell = await as("cell");
    const later = { title: "ZZ right title", opensOn: day(3), closesOn: day(12), seen };
    expect((await changeSurvey(cell, id, later)).items[0]).toMatchObject({ title: "ZZ right title", opensOn: day(3), closesOn: day(12), status: "UPCOMING", toldAt: null, remindedAt: null });
    // The same press again, and somebody with the older page before them.
    await changeSurvey(cell, id, later);
    expect(await db.auditLog.count({ where: { targetId: id, action: "iqac.survey.change" } })).toBe(1);
    await expect(changeSurvey(cell, id, { ...later, title: "ZZ third" })).rejects.toMatchObject({ key: "surveyDesk.refuseChanged" });
    const now = (await row("cell", id)).version!;
    await changeSurvey(await as("askOffice"), id, { ...later, opensOn: TODAY, seen: now });
    await answerSurvey(await as("asked1"), id, all("COURSE_FEEDBACK", 4));
    const open = (await row("cell", id)).version!;
    const desk = await as("cell");
    expect(await changeSurveyAction(FORM_IDLE, formOf({ surveyId: id, title: "ZZ late title", opensOn: TODAY, closesOn: day(12), seen: open }))).toMatchObject({ ok: false, field: "title", values: { title: "ZZ late title" } });
    expect((await changeSurvey(desk, id, { title: "ZZ right title", opensOn: TODAY, closesOn: day(20), seen: open })).items[0]).toMatchObject({ closesOn: day(20), responses: 1 });
    const page = await html(SurveyPage, {}, { surveyId: id });
    expect(page).toContain("Somebody has answered, so the title and the first day stay.");
    // One day more is too late where the survey is closed.
    await closeSurvey(desk, id);
    await expect(changeSurvey(desk, id, { title: "ZZ right title", opensOn: TODAY, closesOn: day(30), seen: (await row("cell", id)).version! })).rejects.toMatchObject({ key: "surveyDesk.refuseClosed" });
  });

  it("removes a survey nobody answered, and none that somebody did", async () => {
    const mistaken = await make({ title: "ZZ mistaken" });
    const answered = await make({ title: "ZZ answered", offeringId: of.phy2 });
    await answerSurvey(await as("asked1"), answered, all("COURSE_FEEDBACK", 3));
    await as("cell");
    const page = await html(SurveysPage);
    expect(page.match(/>Remove</g)).toHaveLength(1);
    expect(await removeSurveyAction(FORM_IDLE, formOf({ surveyId: answered }))).toMatchObject({ ok: false, message: "Somebody has answered this survey, so it stays on record. Close it if it should not go on." });
    expect(await removeSurveyAction(FORM_IDLE, formOf({ surveyId: mistaken }))).toMatchObject({ ok: true });
    expect((await myVoice(await as("asked1"))).surveys.map((x) => x.title)).toEqual(["ZZ answered"]);
    await expect(answerSurvey(await as("asked1"), mistaken, all("COURSE_FEEDBACK", 3))).rejects.toMatchObject({ key: "iqac.refuseNotYourSurvey" });
    const written = await make({ title: "ZZ written on" });
    await db.actionTakenReport.create({ data: { schoolId: ids.asking, surveyId: written, text: "ZZ what was done", createdByUserId: people.cell!.userId } });
    await expect(removeSurvey(await as("cell"), written)).rejects.toMatchObject({ key: "surveyDesk.refuseRemoveReport" });
  });

  it("puts a paper answer right while the survey runs, and leaves a closed one alone", async () => {
    const id = await make({ kind: "EMPLOYER", title: "ZZ employers", offeringId: null, questionsJson: JSON.stringify(SURVEY_QUESTIONS.EMPLOYER) });
    const cell = await as("cell");
    for (const [source, v] of [["ZZ Works", 1], ["ZZ Mills", 4], ["ZZ Mills", 4]] as const) await transcribeResponse(cell, id, { answers: all("EMPLOYER", v), source });
    const papers = await paperAnswers(cell, id);
    const works = papers.find((p) => p.source === "ZZ Works")!;
    expect(await html(SurveyPage, {}, { surveyId: id })).toContain("ZZ Works");
    await changePaperAnswer(cell, id, works.id, { source: "ZZ Works Ltd", answers: all("EMPLOYER", 3), seen: works.version });
    await expect(changePaperAnswer(cell, id, works.id, { source: "ZZ Works", answers: all("EMPLOYER", 0), seen: works.version })).rejects.toMatchObject({ key: "surveyDesk.refusePaperChanged" });
    await removePaperAnswer(cell, id, papers.filter((p) => p.source === "ZZ Mills")[0]!.id);
    expect((await paperAnswers(cell, id)).map((p) => [p.source, p.answers.SKILLS]).sort()).toEqual([["ZZ Mills", 4], ["ZZ Works Ltd", 3]]);
    // A respondent's own answer is nobody's to correct.
    const own = await db.surveyResponse.create({ data: { schoolId: ids.asking, surveyId: id, respondentHash: `zz-${STAMP}`, answersJson: JSON.stringify(all("EMPLOYER", 2)) }, select: { id: true } });
    await expect(removePaperAnswer(cell, id, own.id)).rejects.toMatchObject({ key: "iqac.refuseNoItem" });
    // The log says that it was done, and neither whose form it was nor an answer.
    const log = await db.auditLog.findMany({ where: { targetId: id, action: { startsWith: "iqac.survey.paper" } }, select: { action: true, meta: true } });
    expect(log.map((l) => l.action).sort()).toEqual(["iqac.survey.paperChange", "iqac.survey.paperRemove"]);
    expect(JSON.stringify(log)).not.toMatch(/Works|Mills|SKILLS/);
    await closeSurvey(cell, id);
    const last = await db.surveyResponse.findFirstOrThrow({ where: { surveyId: id, source: "ZZ Works Ltd" }, select: { id: true } });
    await expect(transcribeResponse(cell, id, { answers: all("EMPLOYER", 0), source: "ZZ Late" })).rejects.toMatchObject({ key: "surveyDesk.refusePaperClosed" });
    expect(await changePaperAction(FORM_IDLE, formOf({ surveyId: id, responseId: last.id, source: "ZZ Works", seen: "x", ...Object.fromEntries(SURVEY_QUESTIONS.EMPLOYER.map((q) => [`q_${q}`, "0"])) }))).toMatchObject({ ok: false, message: "This survey is closed, so its answers stay as they are." });
    expect(await paperAnswers(cell, id)).toEqual([]);
    const soon = await make({ kind: "EMPLOYER", opensOn: day(1), offeringId: null, questionsJson: JSON.stringify(SURVEY_QUESTIONS.EMPLOYER) });
    await expect(transcribeResponse(cell, soon, { answers: all("EMPLOYER", 0), source: "ZZ Early" })).rejects.toMatchObject({ key: "surveyDesk.refusePaperEarly" });
  });

  it("keeps the only paper answer of a survey that a signed report has counted", async () => {
    const id = await make({ kind: "EMPLOYER", title: "ZZ one employer", offeringId: null, questionsJson: JSON.stringify(SURVEY_QUESTIONS.EMPLOYER) });
    const cell = await as("cell");
    await transcribeResponse(cell, id, { answers: all("EMPLOYER", 4), source: "ZZ Works" });
    const [only] = await paperAnswers(cell, id);
    const paper = await db.collegeFiling.create({ data: { schoolId: ids.asking, kind: "AQAR", year: academicYearOf(day(-1)), status: "FILED", format: "PDF", body: "{}", hash: "zz" }, select: { id: true } });
    await expect(removePaperAnswer(cell, id, only!.id)).rejects.toMatchObject({ key: "surveyDesk.refusePaperHeld" });
    await transcribeResponse(cell, id, { answers: all("EMPLOYER", 4), source: "ZZ Mills" });
    await removePaperAnswer(cell, id, only!.id);
    expect((await paperAnswers(cell, id)).map((p) => p.source)).toEqual(["ZZ Mills"]);
    await db.collegeFiling.delete({ where: { id: paper.id } });
  });

  it("gives a head the department's feedback of every term and a lecturer their own, each with its results", async () => {
    const old = await make({ title: "ZZ last year", offeringId: of.old, opensOn: day(-250), closesOn: day(-240), closedAt: new Date(), salt: "" });
    const few = await make({ title: "ZZ few", offeringId: of.phy2, opensOn: day(-30), closesOn: day(-20), closedAt: new Date(), salt: "" });
    const running = await make({ title: "ZZ running" });
    const others = await make({ title: "ZZ chemistry", offeringId: of.che1, closesOn: day(8) });
    for (const [survey, n] of [[old, 5], [few, 4], [running, 5]] as const) await db.surveyResponse.createMany({ data: Array.from({ length: n }, (_, i) => ({ schoolId: ids.asking, surveyId: survey, respondentHash: `zz-${survey}-${i}`, answersJson: JSON.stringify(all("COURSE_FEEDBACK", i === 0 ? 0 : 4)) })) });
    const read = async (tag: string) => (await courseFeedback(await as(tag))).items.map((x) => [x.title, x.term, x.teacher, x.status, x.responses, x.mean]);
    const physics = [["ZZ running", "ZZ Autumn", "ZZ phyTeacher", "OPEN", 5, null], ["ZZ few", "ZZ Autumn", "ZZ phyTeacher", "CLOSED", 4, null], ["ZZ last year", "ZZ Spring", "ZZ phyTeacher", "CLOSED", 5, 3.2]];
    expect(await read("hod")).toEqual(physics);
    expect(await read("phyTeacher")).toEqual(physics);
    expect((await read("cheTeacher")).map(([title]) => title)).toEqual(["ZZ chemistry"]);
    // The way there: the menu's page opens a survey's own, and the gate lets it.
    for (const [tag, path, page] of [["hod", "/hod/feedback", HeadFeedbackPage], ["phyTeacher", "/faculty/feedback", OwnFeedbackPage]] as const) {
      const ctx = await as(tag);
      const list = await html(page);
      expect(list).toContain(`href="/iqac/surveys/${old}"`);
      expect(list).toContain("3.20 of 4");
      expect(list).toContain("Hidden, fewer than five answers");
      for (const p of [path, `/iqac/surveys/${old}`]) expect([tag, p, await gateRequest(`GET ${p}`, { role: ctx.role, schoolId: ctx.schoolId, duties: [], userId: ctx.user.id, membershipId: ctx.membershipId })]).toEqual([tag, p, "pass"]);
      const results = await html(SurveyPage, {}, { surveyId: old });
      expect(results).toContain("Overall 3.20 of 4");
      expect(results).toContain(`href="${path}"`);
      expect(results).not.toContain("Correct this survey");
      await expect(surveyResults(ctx, others)).rejects.toBeInstanceOf(Error);
    }
    // A draft of what the college did is the desk's until it is published.
    await db.actionTakenReport.create({ data: { schoolId: ids.asking, surveyId: old, text: "ZZ only a draft", createdByUserId: people.cell!.userId } });
    expect((await surveyResults(await as("hod"), old)).atr).toBeNull();
    expect((await surveyResults(await as("cell"), old)).atr).toMatchObject({ text: "ZZ only a draft" });
  });

  it("tells everybody asked once when it opens and once in its last days, whoever has answered", async () => {
    // Two courses, three days before the reminder is due: one notice for both.
    const one = await make({ title: "ZZ one", opensOn: TODAY, closesOn: day(5), openedNoticeAt: null, remindedAt: null });
    const two = await make({ title: "ZZ two", offeringId: of.phy2, opensOn: TODAY, closesOn: day(6), openedNoticeAt: null, remindedAt: null });
    // Before eight nobody is woken, and the surveys are not used up.
    expect(await tellOfSurveys(at(0, "07:59"), scope())).toMatchObject({ opened: 0, people: 0 });
    const runs = await Promise.all([tellOfSurveys(at(0), scope()), tellOfSurveys(at(0), scope())]);
    expect(runs.reduce((n, r) => n + r.opened, 0)).toBe(2);
    expect(await db.notification.count({ where: { schoolId: ids.asking } })).toBeGreaterThanOrEqual(5);
    await db.notification.deleteMany({ where: { schoolId: ids.asking } });
    await answerSurvey(await as("asked1"), one, all("COURSE_FEEDBACK", 4));
    expect(await tellOfSurveys(at(2), scope())).toMatchObject({ opened: 0, reminded: 0 });
    // Two days before the last one: everybody, the one who has answered among them, and none who has left.
    expect(await tellOfSurveys(at(3), scope())).toMatchObject({ opened: 0, reminded: 1, people: 5 });
    expect(await tellOfSurveys(at(3, "11:35"), scope())).toMatchObject({ reminded: 0, people: 0 });
    for (const tag of ["asked1", "asked5"]) expect(await notices(tag)).toMatchObject([{ titleKey: "surveyDesk.tellLast", titleVars: JSON.stringify({ title: "ZZ one" }), url: "/student/voice" }]);
    expect(await notices("asked6")).toEqual([]);
    expect(await notices("phyTeacher")).toEqual([]);
    expect(await tellOfSurveys(at(4), scope())).toMatchObject({ reminded: 1 });
    // The desk reads the days, and nothing of who is silent.
    const shown = await row("cell", two);
    expect(shown.toldAt).toBe(at(0).toISOString());
    expect(shown.remindedAt).toBe(at(4).toISOString());
  });

  it("asks of each kind whom its page is offered to, and says several in one notice", async () => {
    const kinds: [SurveyKind, string[]][] = [["SSS", ["asked1", "asked2", "asked3", "asked4", "asked5"]], ["EXIT", ["asked5"]], ["ALUMNI", ["former"]], ["TEACHER", ["hod", "phyTeacher", "cheTeacher"]], ["PARENT", ["guardian"]], ["EMPLOYER", []], ["COURSE_FEEDBACK", ["asked5"]]];
    const tags = Object.keys(people).filter((x) => people[x]!.schoolId === ids.asking);
    for (const [kind, asked] of kinds) {
      const id = await make({ kind, title: `ZZ ${kind}`, offeringId: kind === "COURSE_FEEDBACK" ? of.che1 : null, openedNoticeAt: null, remindedAt: null, opensOn: TODAY });
      await tellOfSurveys(at(0), scope());
      const told: string[] = [];
      for (const tag of tags) if ((await notices(tag)).length) told.push(tag);
      expect([kind, told.sort()]).toEqual([kind, [...asked].sort()]);
      // Whoever is told finds it on the page the notice opens.
      for (const tag of asked.filter((x) => x !== "guardian")) expect([kind, tag, (await myVoice(await as(tag))).surveys.map((s) => s.id)]).toEqual([kind, tag, [id]]);
      await wipe();
    }
    await make({ title: "ZZ one", opensOn: TODAY, closesOn: day(7), openedNoticeAt: null });
    await make({ title: "ZZ two", offeringId: of.phy2, opensOn: TODAY, closesOn: day(6), openedNoticeAt: null });
    expect(await runJob("surveys:tell", at(0), scope())).toMatchObject({ status: "done", summary: { colleges: 1, opened: 2, reminded: 0, people: 5 } });
    expect(await notices("asked1")).toMatchObject([{ titleKey: "surveyDesk.tellOpenMany", titleVars: JSON.stringify({ n: 2 }), bodyVars: JSON.stringify({ date: `@date:plain:${day(6)}` }) }]);
    // One put off to a later day is told of on that day.
    const off = await make({ title: "ZZ later", opensOn: day(2), openedNoticeAt: null });
    expect(await tellOfSurveys(at(0), scope())).toMatchObject({ opened: 0 });
    expect(await tellOfSurveys(at(2), scope())).toMatchObject({ opened: 1 });
    expect((await row("cell", off)).toldAt).toBe(at(2).toISOString());
  });

  it("tells a teacher whose child studies here of each page by itself, and counts them as one person", async () => {
    const teacher = people.phyTeacher!;
    const link = await db.guardianship.create({ data: { parentUserId: teacher.userId, studentMembershipId: people.asked3!.membershipId, studentSchoolId: ids.asking, status: "ACTIVE" }, select: { id: true } });
    for (const [kind, title, closes] of [["TEACHER", "ZZ teachers", 6], ["TEACHER", "ZZ teachers again", 7], ["PARENT", "ZZ parents", 8]] as const) await make({ kind, title, offeringId: null, opensOn: TODAY, closesOn: day(closes), openedNoticeAt: null, remindedAt: null });
    // The guardian of two others, the head, both teachers.
    expect(await tellOfSurveys(at(0), scope())).toMatchObject({ opened: 3, people: 4 });
    const got = (await notices("phyTeacher")).map((n) => [n.titleKey, n.titleVars, n.url]);
    expect(got).toHaveLength(2);
    expect(got).toEqual(expect.arrayContaining([["surveyDesk.tellOpenMany", JSON.stringify({ n: 2 }), "/faculty/research?survey=open#surveys"], ["surveyDesk.tellOpen", JSON.stringify({ title: "ZZ parents" }), "/parent/voice"]]));
    await db.guardianship.delete({ where: { id: link.id } });
    await wipe();
  });

  it("asks the first-years about ragging each fortnight for three months, and nobody else", async () => {
    const office = await as("askOffice");
    // Three months from the first day, cut into fortnights that touch; the ones that are over are not opened.
    const all3 = raggingFortnights("2026-08-01");
    expect([all3.length, all3[0], all3.at(-1)]).toEqual([7, { opensOn: "2026-08-01", closesOn: "2026-08-14" }, { opensOn: "2026-10-24", closesOn: "2026-10-31" }]);
    const from = day(-20);
    const row = raggingFortnights(from);
    const runs = await Promise.all([openRaggingSurveys(office, { firstDay: from, title: "ZZ two weeks" }), openRaggingSurveys(office, { firstDay: from, title: "ZZ two weeks" })]);
    expect(runs.map((x) => x.opened).sort((a, b) => a - b)).toEqual([0, row.length - 1]);
    const rows = await db.survey.findMany({ where: { schoolId: ids.asking, kind: "RAGGING" }, orderBy: { opensOn: "asc" } });
    expect(rows.map((s) => [s.opensOn, s.closesOn])).toEqual(row.slice(1).map((f) => [f.opensOn, f.closesOn]));
    // A first day whose fortnights cross these, and one whose three months are over.
    await expect(openRaggingSurveys(office, { firstDay: day(-19), title: "ZZ other" })).rejects.toMatchObject({ key: "raggingSurvey.refuseOthers" });
    await expect(openRaggingSurveys(office, { firstDay: day(-120), title: "ZZ other" })).rejects.toMatchObject({ key: "raggingSurvey.refuseOver" });
    // Told are the first-years here, of whom one has left; the second year, a teacher and a former student are not.
    await db.studentProgramme.updateMany({ where: { studentMembershipId: people.asked4!.membershipId }, data: { entryYear: YEAR - 1, yearOfStudy: 2 } });
    await db.survey.update({ where: { id: rows[0]!.id }, data: { opensOn: TODAY } });
    expect(await tellOfSurveys(at(0), scope())).toMatchObject({ opened: 1, people: 4 });
    expect(await notices("asked4")).toEqual([]);
    const second = await myVoice(await as("asked4"));
    expect([second.surveys, second.moreSurveys]).toEqual([[], undefined]);
    await expect(answerSurvey(await as("asked4"), rows[0]!.id, all("RAGGING", 4))).rejects.toMatchObject({ key: "iqac.refuseNotYourSurvey" });
    const mine = await myVoice(await as("asked1"));
    expect([mine.surveys, mine.moreSurveys?.map((s) => [s.id, s.kind, s.questions.length])]).toEqual([[], [[rows[0]!.id, "RAGGING", 5]]]);
    const page = await html(StudentVoicePage as never);
    expect(page).toContain("nobody has ragged, teased or threatened me");
    expect(page).toContain("Nobody can act on one answer");
    await db.studentProgramme.updateMany({ where: { studentMembershipId: people.asked4!.membershipId }, data: { entryYear: YEAR, yearOfStudy: 1 } });
  });

  it("shows the totals of a survey on ragging once five have answered and it is over, and keeps it off the quality desk", async () => {
    const office = await as("askOffice");
    await openRaggingSurveys(office, { firstDay: day(-3), title: "ZZ two weeks" });
    const first = (await db.survey.findFirstOrThrow({ where: { schoolId: ids.asking, kind: "RAGGING" }, orderBy: { opensOn: "asc" } })).id;
    for (const tag of ["asked1", "asked2", "asked3", "asked4"]) await answerSurvey(await as(tag), first, all("RAGGING", tag === "asked1" ? 0 : 4));
    const of4 = async (now?: Date) => (await raggingSurveys(await as("askHead"), now)).items.find((x) => x.id === first)!;
    expect(await of4()).toMatchObject({ status: "OPEN", answers: 4, questions: null });
    expect(await of4(at(12))).toMatchObject({ status: "CLOSED", answers: 4, questions: null });
    await db.survey.update({ where: { id: first }, data: { closedAt: null } });
    await answerSurvey(await as("asked5"), first, all("RAGGING", 4));
    expect(await of4()).toMatchObject({ answers: 5, questions: null });
    const over = await of4(at(12));
    expect(over.questions).toHaveLength(5);
    expect(over.questions![0]).toMatchObject({ code: "RAG_FREE", mean: 3.2, counts: [4, 0, 0, 0, 1] });
    // No name with an answer, and no trace of it on the quality desk, whose figures go to the accreditors.
    const kept = await db.surveyResponse.findMany({ where: { surveyId: first } });
    expect(kept.filter((r) => people.asked1 && JSON.stringify(r).includes(people.asked1.membershipId))).toEqual([]);
    const cell = await as("cell");
    expect((await listSurveys(cell)).items).toEqual([]);
    await expect(surveyResults(cell, first)).rejects.toMatchObject({ key: "iqac.refuseNoItem" });
    await expect(closeSurvey(cell, first)).rejects.toMatchObject({ key: "iqac.refuseNoItem" });
    await expect(removeSurvey(cell, first)).rejects.toMatchObject({ key: "iqac.refuseNoItem" });
    await expect(raggingSurveys(cell)).rejects.toMatchObject({ name: "AccessError" });
    const counted = await gatherFacts(ids.asking, day(-300), day(60), {}, at(12));
    expect([counted.facts.feedbackProcess ?? 0, JSON.stringify(counted.evidence).includes("ZZ two weeks")]).toEqual([0, false]);
    // One with an answer stays, whoever asks and with the later ones; those nobody answered go together.
    await expect(removeRaggingSurvey(office, first, true)).rejects.toMatchObject({ key: "surveyDesk.refuseRemoveAnswered" });
    const second = (await db.survey.findMany({ where: { schoolId: ids.asking, kind: "RAGGING" }, orderBy: { opensOn: "asc" } }))[1]!.id;
    expect((await removeRaggingSurvey(office, second, true)).items.map((x) => x.id)).toEqual([first]);
  });

  it("answers its doors to the desk, the head and the lecturer, and to nobody else", async () => {
    const id = await make({ title: "ZZ by the door" });
    const params = { params: Promise.resolve({ surveyId: id }) };
    const cell = await as("cell");
    const list = (await (await surveysGet(get("/x"))).json()) as { items: { id: string; version: string }[]; notShown: number };
    expect(list.notShown).toBe(0);
    const change = { title: "ZZ put right", opensOn: day(-1), closesOn: day(9), seen: list.items[0]!.version };
    expect((await changePost(json("/x", { title: "ZZ" }), params)).status).toBe(422);
    expect((await changePost(json("/x", change), params)).status).toBe(200);
    const term = { termId: of.now, departmentIds: [of.phy], title: "ZZ term", opensOn: TODAY, closesOn: day(3) };
    expect(await (await termPost(json("/x", term))).json()).toMatchObject({ opened: 1, alreadyOpen: 1, nobodyRegistered: 1 });
    for (const who of ["askHead", "hod", "phyTeacher", "asked1"]) {
      await as(who);
      expect([who, (await changePost(json("/x", change), params)).status, (await removePost(json("/x", {}), params)).status, (await termPost(json("/x", term))).status]).toEqual([who, 403, 403, 403]);
    }
    for (const [who, status] of [["hod", 200], ["phyTeacher", 200], ["cell", 403], ["asked1", 403]] as const) {
      await as(who);
      expect([who, (await feedbackGet(get("/x?page=1"))).status]).toEqual([who, status]);
    }
    // Another college's desk finds nothing here.
    const other = await as("office2");
    await expect(changeSurvey(other, id, change)).rejects.toMatchObject({ key: "iqac.refuseNoItem" });
    await expect(removeSurvey(other, id)).rejects.toMatchObject({ key: "iqac.refuseNoItem" });
    await as("cell");
    expect((await removePost(json("/x", {}), params)).status).toBe(200);
    expect(cell.role).toBe("IQAC");
  });
});

describe("the reports of the two committees, and the portal", () => {
  const at = (key: string, hhmm = "10:00") => new Date(iso(key, hhmm));
  const n = (r: { figures: { code: string; n: number }[] }, code: string) => r.figures.find((f) => f.code === code)?.n;
  let icc = "";
  let caseNo = 0;
  const file = (kind: string, on: string, more: Record<string, unknown> = {}, about?: string) =>
    db.caseFile.create({ data: { schoolId: ids.plain, kind, reference: `ZGS${String(STAMP).slice(-4)}${++caseNo}`, receivedAt: at(on), receivedHow: "PAPER", aboutAnsweredAt: at(on), ...more, ...(about ? { parties: { create: [{ schoolId: ids.plain, part: "COMPLAINED_OF", membershipId: people[about]!.membershipId }] } } : {}) } as never, select: { id: true } });
  const wipe = async () => {
    await db.committeeReport.deleteMany({ where: { schoolId: { in: made.schools } } });
    await db.caseFile.deleteMany({ where: { schoolId: { in: [ids.plain, ids.hosted] } } });
    await db.notification.deleteMany({ where: { schoolId: ids.plain } });
    await db.auditLog.deleteMany({ where: { schoolId: ids.plain, action: "committeeReport.remind" } });
  };

  beforeAll(async () => {
    await person("iccSeat", "plain", "FACULTY");
    await person("iccSeat2", "plain", "HOD");
    icc = (await db.committee.create({ data: { schoolId: ids.plain, kind: "ICC", name: "ZZ Internal committee" }, select: { id: true } })).id;
    for (const tag of ["iccSeat", "iccSeat2"]) await db.committeeMember.create({ data: { schoolId: ids.plain, committeeId: icc, membershipId: people[tag]!.membershipId, name: `ZZ ${tag}`, seat: "TEACHER", joinedOn: "2026-06-01", confirmedAt: new Date("2026-06-01T06:00:00Z"), confirmedByUserId: people.head!.userId, createdAt: new Date("2026-06-01T06:00:00Z") } });
  });
  afterEach(wipe);

  it("cuts a week, a month and a year from the first day", () => {
    expect([reportPeriod("RAGGING_WEEKLY", "2026-08-31"), reportPeriod("RAGGING_MONTHLY", "2026-08-15"), reportPeriod("RAGGING_MONTHLY", "2026-08-01"), reportPeriod("RAGGING_MONTHLY", "2027-01-31"), reportPeriod("ICC_YEARLY", "2025-07-04")]).toEqual([
      { from: "2026-08-31", to: "2026-09-06" },
      { from: "2026-08-15", to: "2026-09-14" },
      { from: "2026-08-01", to: "2026-08-31" },
      { from: "2027-01-31", to: "2027-02-27" },
      { from: "2025-01-01", to: "2025-12-31" },
    ]);
  });

  it("counts a week of ragging without a name, and keeps the counts as they were sent", async () => {
    // One came before the week and is open still, one came in it and was closed in it; one of harassment is no count here.
    await file("RAGGING", day(-30));
    await file("RAGGING", day(-5), { closedAt: at(day(-4)) });
    await file("HARASSMENT", day(-5));
    const seat = await as("seat");
    const week = { kind: "RAGGING_WEEKLY" as const, from: day(-6) };
    const before = await committeeReports(seat, week);
    expect(before.kinds).toEqual(["RAGGING_WEEKLY", "RAGGING_MONTHLY", "RAGGING_YEARLY"]);
    expect([n(before.draft!, "received"), n(before.draft!, "disposed"), n(before.draft!, "open"), n(before.draft!, "surveys")]).toEqual([1, 1, 1, 0]);
    expect([before.draft!.periodTo, before.draft!.asOf, before.draft!.sent]).toEqual([TODAY, TODAY, false]);
    const rounds = n(before.draft!, "rounds")!;
    await saveAntiRaggingRound(await as("office"), round({ at: iso(day(-2), "08:00"), flagged: true, note: "ZZ found" }));
    const desk = await as("seat");
    expect([n((await committeeReports(desk, week)).draft!, "rounds"), n((await committeeReports(desk, week)).draft!, "roundsFlagged")! > 0]).toEqual([rounds + 1, true]);
    // Pressed twice, it is one report; what comes in later changes no sent count.
    const save = { kind: "RAGGING_WEEKLY" as const, periodFrom: day(-6), sentOn: TODAY, sentTo: "ZZ University" };
    const [a, b] = await Promise.all([saveCommitteeReport(desk, save), saveCommitteeReport(desk, save)]);
    expect([a.id === b.id, await db.committeeReport.count({ where: { schoolId: ids.plain } })]).toEqual([true, 1]);
    await file("RAGGING", day(-1));
    const after = await committeeReports(desk, week);
    expect([n(after.items[0]!, "received"), n(after.draft!, "received"), after.draft!.sent]).toEqual([1, 2, true]);
    // The next report begins after this one: none across its days, none ahead, and none sent before its period or tomorrow.
    await expect(saveCommitteeReport(desk, { ...save, periodFrom: day(-2) })).rejects.toMatchObject({ key: "committeeReports.refuseOverlap" });
    await expect(saveCommitteeReport(desk, { ...save, periodFrom: day(1) })).rejects.toMatchObject({ key: "committeeReports.refuseAhead" });
    for (const sentOn of [day(-15), day(1)]) await expect(saveCommitteeReport(desk, { ...save, periodFrom: day(-14), sentOn })).rejects.toMatchObject({ key: "committeeReports.refuseSentOn" });
    // Corrected with what the page read, and not over somebody else's correction; the log keeps the former day and no count.
    await expect(saveCommitteeReport(desk, { ...save, sentTo: "ZZ The Vice-Chancellor" })).rejects.toMatchObject({ key: "committeeReports.refuseThere" });
    const put = await saveCommitteeReport(desk, { ...save, sentOn: day(-1), sentTo: "ZZ The Vice-Chancellor", seen: a.version });
    expect([put.sentOn, n(put, "received")]).toEqual([day(-1), 1]);
    await expect(saveCommitteeReport(desk, { ...save, sentTo: "ZZ Somebody", seen: a.version })).rejects.toMatchObject({ key: "committeeReports.refuseChanged" });
    const log = await db.auditLog.findFirstOrThrow({ where: { schoolId: ids.plain, action: "committeeReport.change" }, select: { meta: true } });
    expect(log.meta).toContain(TODAY);
    expect(log.meta).not.toContain("received");
    await removeCommitteeReport(desk, a.id);
    expect((await committeeReports(desk)).items).toEqual([]);
  });

  it("counts a survey on ragging in the period it closed in", async () => {
    const s = await db.survey.create({ data: { schoolId: ids.plain, kind: "RAGGING", title: "ZZ over", opensOn: day(-20), closesOn: day(-7), questionsJson: "[]", salt: randomUUID(), responses: { create: [0, 1].map((i) => ({ schoolId: ids.plain, respondentHash: `zz-${STAMP}-${i}`, answersJson: "{}" })) } }, select: { id: true } });
    const desk = await as("seat");
    const counts = async (from: string) => { const d = (await committeeReports(desk, { kind: "RAGGING_WEEKLY", from })).draft!; return [n(d, "surveys"), n(d, "surveyAnswers")]; };
    expect([await counts(day(-13)), await counts(day(-6))]).toEqual([[1, 2], [0, 0]]);
    await db.survey.delete({ where: { id: s.id } });
  });

  it("tells a reader who is named in a case nothing of it by a report sent", async () => {
    await file("HARASSMENT", day(-3), {}, "iccSeat2");
    await file("HARASSMENT", day(-2));
    const other = await as("iccSeat");
    const ticket = await ticketForStored(people.iccSeat!.userId, { fileId: `zz-report-${STAMP}.pdf`, mime: "application/pdf", name: "report.pdf", size: 10 } as never);
    const sent = await saveCommitteeReport(other, { kind: "ICC_YEARLY", periodFrom: TODAY, sentOn: TODAY, sentTo: "ZZ District Officer", fileId: ticket });
    const inYear = day(-3).slice(0, 4) === TODAY.slice(0, 4);
    if (inYear) expect(n(sent, "received")).toBe(2);
    expect([sent.hasPaper, sent.periodFrom]).toEqual([true, `${TODAY.slice(0, 4)}-01-01`]);
    // Whoever the case names reads the count they read everywhere, and is offered no paper that says another.
    const named = await as("iccSeat2");
    const seen = (await committeeReports(named)).items[0]!;
    expect([n(seen, "received"), seen.hasPaper]).toEqual([n((await committeeReports(named, { kind: "ICC_YEARLY", from: TODAY })).draft!, "received"), false]);
    if (inYear) expect(n(seen, "received")).toBe(1);
    await expect(committeeReportPaper(named, sent.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // The paper is at this door alone: the common file door refuses it even to whoever sent it.
    expect(await authorizeFileRead(ticket, await as("iccSeat"))).toMatchObject({ allowed: false });
  });

  it("answers its doors to whoever reads the figures, and to nobody else", async () => {
    await as("iccSeat");
    const body = { kind: "ICC_YEARLY", periodFrom: TODAY, sentOn: TODAY, sentTo: "ZZ District Officer" };
    expect((await reportsPost(json("/x", { ...body, sentTo: "" }))).status).toBe(422);
    const made1 = (await (await reportsPost(json("/x", body))).json()) as { id: string };
    const params = { params: Promise.resolve({ reportId: made1.id }) };
    expect(((await (await reportsGet(get("/x"))).json()) as { items: { id: string }[] }).items.map((x) => x.id)).toEqual([made1.id]);
    const sheet = await reportsGet(get(`/x?kind=ICC_YEARLY&from=${TODAY}&as=pdf&language=mr`));
    expect([sheet.status, sheet.headers.get("content-type"), Buffer.from(await sheet.arrayBuffer()).subarray(0, 5).toString()]).toEqual([200, "application/pdf", "%PDF-"]);
    expect((await reportFileGet(get("/x"), params)).status).toBe(404);
    // The anti-ragging committee does not know of the internal committee's, and a teacher and the office of none.
    await as("seat");
    expect(((await (await reportsGet(get("/x"))).json()) as { items: unknown[] }).items).toEqual([]);
    expect([(await reportsPost(json("/x", body))).status, (await reportsGet(get(`/x?kind=ICC_YEARLY&from=${TODAY}`))).status, (await reportRemovePost(json("/x", {}), params)).status]).toEqual([404, 404, 404]);
    for (const tag of ["teacher", "office", "schoolOffice"]) {
      await as(tag);
      expect([tag, (await reportsGet(get("/x"))).status, (await reportsPost(json("/x", body))).status, (await reportRemovePost(json("/x", {}), params)).status]).toEqual([tag, 404, 404, 404]);
      await expect(html(ReportsSentPage as never)).rejects.toThrow();
    }
    await as("head");
    const page = await html(ReportsSentPage as never, { kind: "ICC_YEARLY", from: TODAY });
    expect(page).toContain("ZZ District Officer");
    expect(page).toContain("This period is recorded as sent");
    expect(await html(ReportsSentPage as never, { kind: "RAGGING_WEEKLY", from: day(3) })).toContain("That period has not begun.");
    expect((await reportRemovePost(json("/x", {}), params)).status).toBe(200);
  });

  it("records and corrects a report from the page", async () => {
    await as("head");
    const fields = { kind: "RAGGING_WEEKLY", periodFrom: day(-6), sentOn: TODAY, sentTo: "ZZ University" };
    expect(await committeeReportAction(FORM_IDLE, formOf({ ...fields, sentOn: day(2) }))).toMatchObject({ ok: false, field: "sentOn", values: { sentTo: "ZZ University" } });
    expect(await committeeReportAction(FORM_IDLE, formOf(fields))).toMatchObject({ ok: true, message: "The report is recorded as sent." });
    const r = (await committeeReports(await as("head"))).items[0]!;
    expect(await committeeReportAction(FORM_IDLE, formOf({ ...fields, sentTo: "ZZ Registrar", seen: r.version }))).toMatchObject({ ok: true, message: "Corrected." });
    expect(await removeCommitteeReportAction(FORM_IDLE, formOf({ id: r.id }))).toMatchObject({ ok: true });
    expect(await db.committeeReport.count({ where: { schoolId: ids.plain } })).toBe(0);
  });

  it("says in June that last year's report is not recorded, twice at most, and nothing once it is", async () => {
    const scope = { schoolIds: [ids.plain] };
    const run = (on: string) => remindCommitteeReports(at(on, "08:50"), scope);
    expect(await run("2027-05-31")).toMatchObject({ reminded: 0 });
    // The two members and the head; the office only while the committee never had a member.
    const twice = await Promise.all([run("2027-06-01"), run("2027-06-01")]);
    expect(twice.map((x) => x.reminded).sort()).toEqual([0, 1]);
    expect(await run("2027-06-02")).toMatchObject({ reminded: 0 });
    for (const [tag, times] of [["iccSeat", 1], ["iccSeat2", 1], ["head", 1], ["office", 0], ["seat", 0]] as const) expect([tag, await told(tag, "committeeReports.remindFirst")]).toEqual([tag, times]);
    expect(await runJob("committees:remind", at("2027-06-24", "08:50"), scope)).toMatchObject({ status: "done", summary: { colleges: 1, reminded: 1, people: 3 } });
    expect([await told("head", "committeeReports.remindLast"), (await run("2027-06-30")).reminded]).toEqual([1, 0]);
    // The next year asks afresh; a report recorded is asked for no more; a school is asked nothing.
    await db.committeeReport.create({ data: { schoolId: ids.plain, kind: "ICC_YEARLY", periodFrom: "2027-01-01", periodTo: "2027-12-31", sentOn: "2028-05-01", sentTo: "ZZ", figuresJson: "{}", byUserId: people.head!.userId } });
    expect(await run("2028-06-10")).toMatchObject({ reminded: 0 });
    expect(await run("2029-06-10")).toMatchObject({ reminded: 1 });
    expect(await remindCommitteeReports(at("2027-06-10"), { schoolIds: [ids.school] })).toMatchObject({ colleges: 0 });
  });

  it("keeps the committee's entry on the portal, and says when the officer has left or a member has changed", async () => {
    const empty = (await portalEntry(ids.plain, icc))!;
    expect(empty).toMatchObject({ registeredOn: null, officerName: "", officerLeft: false, membersChangedOn: null });
    const member = await as("iccSeat");
    const entry = { registeredOn: day(-40), officerMembershipId: people.teacher!.membershipId, officerName: "", updatedOn: day(-10), seen: empty.version };
    await expect(savePortalEntry(member, icc, { ...entry, registeredOn: day(1), updatedOn: null })).rejects.toMatchObject({ key: "committeePortal.refuseAhead" });
    for (const updatedOn of [day(-41), day(1)]) await expect(savePortalEntry(member, icc, { ...entry, updatedOn })).rejects.toMatchObject({ key: "committeePortal.refuseUpdated" });
    await expect(savePortalEntry(member, icc, { ...entry, officerMembershipId: people.fresher1!.membershipId })).rejects.toMatchObject({ key: "iqac.refuseNotStaff" });
    const kept = await savePortalEntry(member, icc, entry);
    expect(kept).toMatchObject({ registeredOn: day(-40), officerName: "ZZ teacher", officerLeft: false, membersChangedOn: null });
    // Pressed again it is done; over somebody else's change it is refused; the officer is told once.
    await savePortalEntry(member, icc, entry);
    await expect(savePortalEntry(member, icc, { ...entry, updatedOn: day(-9) })).rejects.toMatchObject({ key: "committeePortal.refuseChanged" });
    expect(await told("teacher", "committeePortal.notifyOfficer")).toBe(1);
    // A member goes after the portal was brought up to date, and the officer leaves the college.
    await db.committeeMember.updateMany({ where: { committeeId: icc, membershipId: people.iccSeat2!.membershipId }, data: { leftAt: at(day(-2)) } });
    await db.membership.update({ where: { id: people.teacher!.membershipId }, data: { leftAt: new Date() } });
    expect(await portalEntry(ids.plain, icc)).toMatchObject({ officerLeft: true, membersChangedOn: day(-2) });
    // On the card, to the office, the head and its members; the anti-ragging committee and a teacher are not shown it.
    await as("office");
    const page = await html(CommitteesPage as never);
    expect(page).toContain("ZZ teacher is no longer at this college.");
    expect(page).toContain("members changed on");
    // A kept officer who has left does not stand in the way of the day.
    expect(await portalEntryAction(FORM_IDLE, formOf({ committeeId: icc, registeredOn: day(-40), updatedOn: day(-1), officerMembershipId: people.teacher!.membershipId, officerName: "", seen: kept.version }))).toMatchObject({ ok: true, message: "Saved." });
    expect(await portalEntry(ids.plain, icc)).toMatchObject({ officerName: "ZZ teacher", membersChangedOn: null });
    expect((await listCommittees(await as("seat"))).items.some((c) => "portal" in c)).toBe(false);
    const params = { params: Promise.resolve({ committeeId: icc }) };
    for (const [tag, status] of [["seat", 403], ["squad", 403], ["fresher1", 403], ["office2", 404]] as const) {
      await as(tag);
      expect([tag, (await portalPost(json("/x", { ...entry, officerMembershipId: null }), params)).status]).toEqual([tag, status]);
    }
    await as("head");
    expect((await portalPost(json("/x", { seen: "x" }), params)).status).toBe(422);
    await db.membership.update({ where: { id: people.teacher!.membershipId }, data: { leftAt: null } });
    await db.committeeMember.updateMany({ where: { committeeId: icc }, data: { leftAt: null } });
  });

  it("enters a complaint that came through the portal as one", async () => {
    await as("iccSeat");
    const typed = { typedName: "ZZ Somebody", typedCode: "", typedPhone: "" };
    const res = await enterCasePost(json("/x", { kind: "HARASSMENT", receivedHow: "PORTAL", receivedAt: iso(day(-1)), text: "ZZ came through the portal of the Government", people: [{ part: "COMPLAINANT", ...typed }, { part: "COMPLAINED_OF", ...typed, typedName: "ZZ Other" }] }));
    expect([res.status, await res.clone().text()]).toEqual([200, expect.any(String)]);
    expect(await db.caseFile.findMany({ where: { schoolId: ids.plain }, select: { receivedHow: true } })).toEqual([{ receivedHow: "PORTAL" }]);
  });

  it("opens the freshers' survey desk to the office, the head and the anti-ragging committee alone", async () => {
    const params = { params: Promise.resolve({ surveyId: "zz-none" }) };
    for (const [tag, status] of [["seat", 200], ["office", 200], ["head", 200], ["teacher", 403], ["squad", 403], ["iccSeat", 403], ["fresher1", 403], ["schoolOffice", 403]] as const) {
      await as(tag);
      expect([tag, (await ragSurveysGet()).status]).toEqual([tag, status]);
      if (status !== 200) {
        expect([tag, (await ragSurveysPost(json("/x", { firstDay: TODAY, title: "ZZ two weeks" }))).status, (await ragSurveyRemovePost(json("/x", {}), params)).status]).toEqual([tag, 403, 403]);
        await expect(html(RaggingSurveysPage as never)).rejects.toThrow();
      }
    }
    await as("seat");
    expect((await ragSurveysPost(json("/x", { firstDay: "2026-02-31", title: "ZZ" }))).status).toBe(422);
    expect((await ragSurveyRemovePost(json("/x", {}), params)).status).toBe(404);
    expect(await openRaggingSurveysAction(FORM_IDLE, formOf({ firstDay: day(-200), title: "ZZ two weeks" }))).toMatchObject({ ok: false, field: "firstDay" });
    expect(await openRaggingSurveysAction(FORM_IDLE, formOf({ firstDay: TODAY, title: "ZZ two weeks" }))).toMatchObject({ ok: true });
    const page = await html(RaggingSurveysPage as never);
    expect(page).toContain("The totals are shown once it has closed");
    expect(await html(AntiRaggingPage as never)).toContain('href="/duties/anti-ragging/surveys"');
    const first = await db.survey.findFirstOrThrow({ where: { schoolId: ids.plain, kind: "RAGGING" }, orderBy: { opensOn: "asc" } });
    expect(await removeRaggingSurveyAction(FORM_IDLE, formOf({ surveyId: first.id, rest: "on" }))).toMatchObject({ ok: true });
    expect(await db.survey.count({ where: { schoolId: ids.plain } })).toBe(0);
  });
});
