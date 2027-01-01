/**
 * Small things that needed two parts of the second wave together (29 December 2026), at a ZZ college of this file's own:
 * the classes still in the name of a teacher who leaves, the list of the research students a guide has, a paper moved on
 * the date sheet while its invigilators watch another hall, the faculty records by pages, a confirmation that lowers the
 * record, and a refused course registration. A ZZ school stands beside it, where nothing changes.
 *
 * The clock stands on Monday, 1 February 2027, 10:30 in Kolkata; the even term runs from 1 January to 31 May 2027.
 */
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminPeopleSchema, examScheduleSavedSchema, guidedStudentsSchema, teacherHistoriesSchema, teacherHistoryDecidedSchema } from "@edulink/contracts";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { FORM_IDLE } from "@/lib/form-state";
import { saveOffering, saveTimetableSlot } from "@/lib/academics";
import { saveTrack } from "@/lib/academics-tracks";
import { assignInvigilator, saveSchedule, swapInvigilator } from "@/lib/exam-cell";
import { openTeaching } from "@/lib/open-teaching";
import { runDueDepartures } from "@/lib/school-record";
import { recordStaffLeaving } from "@/lib/staff-leaving";
import { saveTeacherHistory } from "@/lib/teacher-history";
import { saveScheduleAction } from "@/app/(app)/exam-cell/actions";
import { registerOnBehalfAction } from "@/app/(app)/admin/academics/actions";
import OfferingsPage from "@/app/(app)/admin/academics/offerings/page";
import FacultyRecordsPage from "@/app/(app)/admin/faculty-records/page";
import PeoplePage from "@/app/(app)/admin/people/page";
import LogisticsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/logistics/page";
import FacultyPage from "@/app/(app)/faculty/page";
import SupervisionPage from "@/app/(app)/faculty/supervision/page";
import { registerAction } from "@/app/(app)/student/academics/actions";
import StudentRegistrationPage from "@/app/(app)/student/registration/page";
import { GET as peopleGet } from "@/app/api/v1/admin/people/route";
import { GET as guidedGet } from "@/app/api/v1/academics/tracks/guided/route";
import { GET as historyGet } from "@/app/api/v1/iqac/faculty-records/history/route";
import { POST as decidePost } from "@/app/api/v1/iqac/faculty-records/history/decide/route";
import { POST as schedulePost } from "@/app/api/v1/exam-cell/sessions/[sessionId]/schedule/route";
import { db, makeCollege, type College } from "./ta-college-exam-cell-fixture";

vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;

const NOW = "2027-02-01T05:00:00Z";
let c: College;
const who: Record<string, ActiveContext> = {};
let term = "";

async function person(key: string, role: string, schoolId = c.id): Promise<ActiveContext> {
  const user = await db.user.create({ data: { name: `ZZ Lists ${key}`, email: `zz-gap-stafflists-${key}-${c.stamp}@test.invalid` }, select: { id: true } });
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2024-07-01T06:00:00Z") }, select: { id: true } });
  const base = c.ctx("ctrl");
  return (who[key] = { ...base, schoolId, role, membershipId: m.id, user: { ...base.user, id: user.id, name: `ZZ Lists ${key}` } } as ActiveContext);
}
const signIn = async (ctx: ActiveContext) => {
  __resetCookies();
  __setHeaders({});
  await createSession(ctx.user.id, { schoolId: ctx.schoolId!, role: ctx.role as never });
};
/** A page as this person gets it, in English, with its tags. */
async function drawn(ctx: ActiveContext, view: () => Promise<React.ReactNode>): Promise<string> {
  await signIn(ctx);
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], await view()));
  let out = "";
  for await (const part of prelude) out += String(part);
  return out.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
}
const course = async (code: string) => (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `${code}${c.suffix}`, name: `ZZ ${code}`, semester: 2, creditsL: 3 }, select: { id: true } })).id;
const notices = (ctx: ActiveContext, titleKey: string) => db.notification.findMany({ where: { userId: ctx.user.id, titleKey }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, url: true } });
/** One person's row as the office's phone reads it. */
const people = async (member: string) => {
  await signIn(who.office!);
  const body = (await (await peopleGet(new Request(`http://localhost/api/v1/admin/people?member=${member}`))).json()) as { data?: unknown };
  return adminPeopleSchema.parse(body.data ?? body).members[0]!;
};

let school = "";
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  c = await makeCollege("StaffLists", { students: 5 });
  for (const [key, role] of [["office", "ADMIN"], ["office2", "ADMIN"], ["rao", "FACULTY"], ["next", "FACULTY"], ["guide", "FACULTY"], ["neha", "FACULTY"], ["ravi", "FACULTY"]] as const) await person(key, role);
  term = (await db.academicTerm.create({ data: { schoolId: c.id, name: "ZZ Even", academicYear: "2026-27", startsOn: "2027-01-01", endsOn: "2027-05-31", registrationOpensOn: "2026-12-20", registrationClosesOn: "2027-01-10" }, select: { id: true } })).id;
  school = (await db.school.create({ data: { name: `ZZ Gap stafflists school ${c.stamp}`, slug: `zz-gap-stafflists-${c.stamp}`, code: `ZGSL${c.suffix}`, contactEmail: `zz-gap-stafflists-${c.stamp}@test.invalid`, timezone: "Asia/Kolkata", kind: "SCHOOL", isTestFixture: true }, select: { id: true } })).id;
}, 120_000);
beforeEach(() => void vi.setSystemTime(new Date(NOW)));
afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  if (school) {
    await db.auditLog.deleteMany({ where: { schoolId: school } });
    await db.school.delete({ where: { id: school } });
  }
  if (c) await c.drop();
  await db.$disconnect();
}, 120_000);

describe("A20: the classes still in the name of a teacher who leaves", () => {
  const TITLE = "people.teachingLeftTitle";
  let offers: string[] = [];
  const periods: string[] = [];
  let batch = "";

  beforeAll(async () => {
    const rao = who.rao!.membershipId!;
    const [a, b, k, locked] = [await course("ZLA"), await course("ZLB"), await course("ZLK"), await course("ZLZ")];
    const klass = await db.class.create({ data: { schoolId: c.id, name: "ZZ SY", joinCode: `ZL${c.suffix}` }, select: { id: true } });
    const divisionId = (await db.division.create({ data: { schoolId: c.id, classId: klass.id, programmeId: c.programmeId, yearOfStudy: 2, academicYear: "2026-27" }, select: { id: true } })).id;
    batch = (await db.labBatch.create({ data: { schoolId: c.id, divisionId, name: "B1" }, select: { id: true } })).id;
    for (let i = 0; i < 3; i += 1) periods.push((await db.timetablePeriod.create({ data: { schoolId: c.id, name: `ZZ ${i}`, startMinute: 540 + i * 60, endMinute: 595 + i * 60, position: i }, select: { id: true } })).id);
    const offer = async (courseId: string, teacher: string, more: object = {}) => (await db.courseOffering.create({ data: { schoolId: c.id, termId: term, courseId, facultyMembershipId: teacher, lectureHours: 3, ...more }, select: { id: true } })).id;
    offers = [await offer(a, rao), await offer(b, rao), await offer(k, who.next!.membershipId!, { divisionId })];
    // The laboratory batch meets twice a week, and is one batch.
    await db.offeringSlot.createMany({ data: [1, 2].map((weekday) => ({ schoolId: c.id, offeringId: offers[2]!, weekday, periodId: periods[0]!, kind: "LAB", labBatchId: batch, facultyMembershipId: rao })) });
    // A course whose marks are locked, and the two of the term that is over: nobody can take them over, or need to.
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: await offer(locked, rao), termId: term, outOf: 30, totalsJson: "[]", lockedByUserId: c.user.ctrl! } });
    await db.courseOffering.updateMany({ where: { id: { in: [c.o1, c.o2] } }, data: { facultyMembershipId: rao } });
  }, 60_000);

  it("Prof. Rao's two courses and one laboratory batch are told to the office once, and stand on the people page until another is named", async () => {
    const rao = who.rao!.membershipId!;
    expect((await people(rao)).teaching).toEqual({ courses: 2, batches: 1, hours: 0 });
    expect(await recordStaffLeaving(who.office!, rao, { lastDay: "2027-01-31", reason: "RESIGNED" })).toMatchObject({ ok: true, leftOn: "2027-01-31" });
    for (const office of ["office", "office2"]) {
      expect(await notices(who[office]!, TITLE)).toEqual([{ title: "ZZ Lists rao has left: name another teacher for their classes", body: "Still in their name: courses 2, laboratory batches 1, other weekly hours 0. Name another teacher for each. Classes already held stay under the name of ZZ Lists rao.", url: `/admin/academics/offerings?termId=${term}` }]);
    }
    expect(JSON.parse((await db.auditLog.findFirstOrThrow({ where: { targetId: rao, action: "staff.leave" } })).meta!)).toMatchObject({ teachingToName: { courses: 2, batches: 1, hours: 0 } });
    const row = () => drawn(who.office!, () => PeoplePage({ searchParams: Promise.resolve({ member: rao, status: "left" }) } as never));
    let html = await row();
    expect(html).toContain("Classes still in their name: courses 2, laboratory batches 1, other weekly hours 0.");
    expect(html).toContain(`href="/admin/academics/offerings?termId=${term}"`);
    expect(html).toContain(`href="/admin/academics/timetable?termId=${term}"`);
    // Where another teacher is named, the two courses are marked.
    const list = await drawn(who.office!, () => OfferingsPage({ searchParams: Promise.resolve({ termId: term }) }));
    expect(list.split("has left the college")).toHaveLength(4);

    for (const [i, code] of ["ZLA", "ZLB"].entries()) {
      const { id: courseId } = await db.course.findFirstOrThrow({ where: { schoolId: c.id, code: `${code}${c.suffix}` }, select: { id: true } });
      await saveOffering(who.office!, { id: offers[i], termId: term, courseId, divisionId: null, facultyMembershipId: who.next!.membershipId!, lectureHours: 3, tutorialHours: 0, practicalHours: 0, roomId: null, capacity: null } as never);
      expect((await people(rao)).teaching).toEqual({ courses: 1 - i, batches: 1, hours: 0 });
    }
    html = await row();
    expect(html).not.toContain("/admin/academics/offerings?termId=");
    for (const weekday of [1, 2]) await saveTimetableSlot(who.office!, { offeringId: offers[2]!, weekday, periodId: periods[0]!, kind: "LAB", roomId: null, labBatchId: batch, facultyMembershipId: null });
    expect((await people(rao)).teaching).toBeUndefined();
    expect(await row()).not.toContain("Classes still in their name");
    expect(await notices(who.office!, TITLE)).toHaveLength(1);
  }, 120_000);

  it("a term counts through its last day, and an hour of the whole class is counted by itself", async () => {
    const next = who.next!.membershipId!;
    await db.offeringSlot.create({ data: { schoolId: c.id, offeringId: offers[0]!, weekday: 3, periodId: periods[1]!, kind: "LECTURE", facultyMembershipId: who.guide!.membershipId! } });
    const counts = async (m: string) => (await openTeaching(c.id, [m])).get(m);
    vi.setSystemTime(new Date("2027-05-31T18:00:00Z"));
    expect(await counts(next)).toMatchObject({ courses: 3, batches: 0, hours: 0, coursesTermId: term, hoursTermId: null });
    expect(await counts(who.guide!.membershipId!)).toMatchObject({ courses: 0, batches: 0, hours: 1, hoursTermId: term });
    vi.setSystemTime(new Date("2027-05-31T18:30:00Z"));
    expect(await counts(next)).toBeUndefined();
  });

  it("with the academics module off nothing is counted, as the pages where another teacher is named are closed", async () => {
    const teacher = who.guide!.membershipId!;
    expect((await people(teacher)).teaching).toEqual({ courses: 0, batches: 0, hours: 1 });
    await db.schoolModule.deleteMany({ where: { schoolId: c.id, module: "ACADEMICS" } });
    try {
      expect((await people(teacher)).teaching).toBeUndefined();
    } finally {
      await db.schoolModule.create({ data: { schoolId: c.id, module: "ACADEMICS" } });
    }
  });

  it("a day kept for later tells the office when the leaving is written, and once", async () => {
    const next = who.next!.membershipId!;
    expect(await recordStaffLeaving(who.office!, next, { lastDay: "2027-02-03", reason: "RETIRED" })).toMatchObject({ scheduledFor: "2027-02-03" });
    expect(await drawn(who.office!, () => PeoplePage({ searchParams: Promise.resolve({ member: next }) } as never))).toContain("Classes still in their name: courses 3,");
    const told = async () => (await notices(who.office2!, TITLE)).filter((n) => n.title.startsWith("ZZ Lists next"));
    expect(await told()).toEqual([]);
    vi.setSystemTime(new Date("2027-02-04T05:00:00Z"));
    for (let i = 0; i < 2; i += 1) await runDueDepartures(new Date("2027-02-04T05:00:00Z"), { schoolIds: [c.id] });
    expect(await told()).toHaveLength(1);
  }, 60_000);

  it("a school's teacher leaves as before: no count and no notice", async () => {
    const office = await person("schooloffice", "ADMIN", school);
    const teacher = await person("schoolteacher", "TEACHER", school);
    expect(await recordStaffLeaving(office, teacher.membershipId!, { lastDay: "2027-01-31", reason: "RESIGNED" })).toMatchObject({ ok: true });
    expect(await notices(office, TITLE)).toEqual([]);
    expect((await db.auditLog.findFirstOrThrow({ where: { schoolId: school, action: "staff.leave" } })).meta).not.toContain("teaching");
  });
});

describe("A08: a guide sees the research students they guide", () => {
  const track = (n: number, more: object = {}) => db.studentTrack.create({ data: { schoolId: c.id, studentMembershipId: c.students[n]!, programmeId: c.programmeId, kind: "HONOURS_RESEARCH", name: "ZZ Fluid Flow", fromSemester: 7, creditsTenths: 200, guideMembershipId: who.guide!.membershipId!, createdByUserId: who.office!.user.id, createdAt: new Date("2026-07-20T20:00:00Z"), ...more } });
  const door = async (ctx: ActiveContext) => (await signIn(ctx), guidedGet());
  const listOf = async (ctx: ActiveContext) => guidedStudentsSchema.parse(((x: { data?: unknown }) => x.data ?? x)(await (await door(ctx)).json())).students;

  it("with the day, the semester and the stage; not one who left it, another's, or a minor", async () => {
    await db.studentProgramme.updateMany({ where: { studentMembershipId: { in: c.students } }, data: { yearOfStudy: 4, semester: 7 } });
    await track(0);
    await track(1, { status: "FINISHED", finishedOn: "2027-01-30" });
    await track(2, { status: "LEFT" });
    await track(3, { guideMembershipId: who.neha!.membershipId! });
    const rows = await listOf(who.guide!);
    // The office put them on it at half past one at night in India: the 21st there.
    expect(rows).toEqual([
      expect.objectContaining({ studentName: "ZZ TACEC s1", name: "ZZ Fluid Flow", registeredOn: "2026-07-21", semester: 7, status: "ACTIVE", finishedOn: null, left: false }),
      expect.objectContaining({ studentName: "ZZ TACEC s2", status: "FINISHED", finishedOn: "2027-01-30" }),
    ]);
    expect(JSON.stringify(rows), "no credit and no mark").not.toMatch(/credit|earned|percent/i);
    expect(await listOf(who.ravi!)).toEqual([]);
    expect((await door(who.office!)).status).toBe(403);
    expect((await door(c.ctx("s1"))).status).toBe(403);
  });

  it("on the supervision page with the placement module on, and there and on the home with it off", async () => {
    const page = (ctx: ActiveContext) => drawn(ctx, () => SupervisionPage({ searchParams: Promise.resolve({}) }));
    const line = /ZZ TACEC s1<\/span>.{0,200}ZZ Fluid Flow · On it since 21\/07\/2026 · Now in semester 7/;
    expect(await page(who.guide!)).toMatch(line);
    expect(await page(who.ravi!)).not.toContain("Research students you guide");
    const home = () => drawn(who.guide!, () => FacultyPage({ searchParams: Promise.resolve({}) }));
    expect(await home()).toMatch(line);
    await db.schoolModule.create({ data: { schoolId: c.id, module: "PLACEMENT" } });
    expect(await page(who.guide!)).toMatch(/Research students you guide: 2/);
    expect(await page(who.guide!)).toMatch(line);
    expect(await home()).not.toContain("Research students you guide");
    await db.membership.update({ where: { id: c.students[0]! }, data: { leftAt: new Date("2027-01-31T06:00:00Z") } });
    expect(await page(who.guide!)).toMatch(/ZZ TACEC s1<\/span>.{0,300}has left the college/);
    await db.membership.update({ where: { id: c.students[0]! }, data: { leftAt: null } });
  }, 60_000);

  it("the notice to a guide opens that page", async () => {
    await db.programme.update({ where: { id: c.programmeId }, data: { durationYears: 4 } });
    await saveTrack(who.office!, { studentMembershipId: c.students[4]!, kind: "HONOURS_RESEARCH", name: "ZZ Waves", fromSemester: 7, creditsTenths: 200, guideMembershipId: who.guide!.membershipId!, averagePercent: 80 } as never);
    expect((await notices(who.guide!, "academics.notifyTrackGuideTitle")).map((n) => n.url)).toEqual(["/faculty/supervision"]);
    expect((await listOf(who.guide!))[0]).toMatchObject({ name: "ZZ Waves", semester: 7 });
  });
});

describe("A22: a paper moved onto its invigilators' other duty", () => {
  const TITLE = "examCell.notifyDutyClash";
  const ctrl = () => c.ctx("ctrl");
  let n = 0;
  /** A session with papers of the two courses at 10:00 and 14:00 on 2 March 2027, a hall each, and Neha on both. */
  async function sitting(day = "2027-03-02") {
    n += 1;
    const session = await c.session(`ZZ Lists ${n}`);
    const paper = async (courseId: string, at: string, hall: string) => {
      const { id } = await saveSchedule(ctrl(), session, { courseId, at, durationMin: 180 });
      return { schedule: id!, room: (await db.examRoom.create({ data: { schoolId: c.id, sessionId: session, scheduleId: id!, name: hall, capacity: 10 }, select: { id: true } })).id };
    };
    const [one, two] = [await paper(c.c1, `${day}T04:30:00Z`, "ZZ Hall A"), await paper(c.c2, `${day}T08:30:00Z`, "ZZ Hall B")];
    for (const x of [one, two]) await assignInvigilator(ctrl(), session, { examRoomId: x.room, staffMembershipId: who.neha!.membershipId! });
    const move = (at: string, courseId = c.c2) => saveSchedule(ctrl(), session, { courseId, at: `${day}T${at}:00Z`, durationMin: 180 });
    return { session, one, two, move };
  }
  const page = (session: string) => drawn(ctrl(), () => LogisticsPage({ params: Promise.resolve({ sessionId: session }), searchParams: Promise.resolve({}) }));
  const told = async (session: string) => (await db.notification.findMany({ where: { schoolId: c.id, titleKey: TITLE, url: { contains: session } }, select: { userId: true, body: true } }));

  it("10:00 and 14:00, the second moved to 11:00: saved, named on the page until it is put right, and the cell told", async () => {
    const x = await sitting();
    await signIn(ctrl());
    const form = new FormData();
    for (const [k, v] of Object.entries({ sessionId: x.session, courseId: c.c2, at: "2027-03-02T11:00", durationMin: "180" })) form.set(k, v);
    const said = await saveScheduleAction(FORM_IDLE, form);
    expect(said).toMatchObject({ ok: true, message: "Paper on the date sheet.", note: expect.stringContaining("At the new time these people watch another hall as well: ZZ Lists neha.") });
    expect((await db.examSchedule.findUniqueOrThrow({ where: { id: x.two.schedule } })).at).toEqual(new Date("2027-03-02T05:30:00Z"));
    const rows = await told(x.session);
    expect(rows.map((r) => r.userId).sort()).toEqual([c.user.ctrl!, c.user.ctrl2!, c.user.dual!].sort());
    expect(rows[0]!.body).toContain("Invigilators with another hall at the same time: 1.");
    expect(await page(x.session)).toMatch(/On two duties at once.*ZZ Lists neha: ZCA\w+, ZZ Hall A, 02\/03\/2027, 10:00\s?AM, and ZCB\w+, ZZ Hall B, 02\/03\/2027, 11:00\s?AM/);
    // The same press again moves nothing and tells nobody.
    expect(await x.move("05:30")).not.toHaveProperty("clashes");
    expect(await told(x.session)).toHaveLength(3);
    const duty = await db.invigilation.findFirstOrThrow({ where: { examRoomId: x.two.room }, select: { id: true } });
    await swapInvigilator(ctrl(), duty.id, { staffMembershipId: who.ravi!.membershipId!, note: "ZZ two at once" });
    expect(await page(x.session)).not.toContain("On two duties at once");
  }, 60_000);

  it("moved to begin as the other ends there is no clash; a minute earlier there is, by the door too", async () => {
    const x = await sitting("2027-03-04");
    expect(await x.move("07:30")).not.toHaveProperty("clashes");
    await signIn(ctrl());
    const answer = await schedulePost(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ courseId: c.c2, at: "2027-03-04T07:29:00Z", durationMin: 180 }) }), { params: Promise.resolve({ sessionId: x.session }) });
    expect(answer.status).toBe(200);
    const body = (await answer.json()) as { data?: unknown };
    expect(examScheduleSavedSchema.parse(body.data ?? body).clashes).toEqual([{ membershipId: who.neha!.membershipId, name: "ZZ Lists neha", courseCode: `ZCB${c.suffix}`, hall: "ZZ Hall B", at: "2027-03-04T07:29:00.000Z", otherCourseCode: `ZCA${c.suffix}`, otherHall: "ZZ Hall A", otherAt: "2027-03-04T04:30:00.000Z" }]);
  }, 60_000);

  it("a duty of another session counts; a longer paper can clash too; two duties that are done do not", async () => {
    const [x, y] = [await sitting("2027-03-09"), await sitting("2027-03-10")];
    const moved = await saveSchedule(ctrl(), y.session, { courseId: c.c2, at: "2027-03-09T08:30:00Z", durationMin: 60 });
    expect(moved.clashes?.map((k) => k.otherHall)).toEqual(["ZZ Hall B"]);
    await db.invigilation.updateMany({ where: { examRoomId: { in: [x.two.room, y.two.room] } }, data: { status: "DONE" } });
    expect(await page(x.session)).not.toContain("On two duties at once");
    // The morning paper made to last until five past two.
    const longer = await saveSchedule(ctrl(), x.session, { courseId: c.c1, at: "2027-03-09T04:30:00Z", durationMin: 245 });
    expect(longer.clashes).toHaveLength(2);
  }, 60_000);
});

describe("A03 and A04: the faculty records by pages, and a confirmation that lowers the record", () => {
  const HISTORY = "http://localhost/api/v1/iqac/faculty-records/history";
  /** Sixty teachers, "ZZ Paged 01" to "ZZ Paged 60", after everybody else by name but the few of the fixture that begin with a later letter. */
  const paged: string[] = [];
  let inOrder: { id: string; name: string }[] = [];
  const read = async (ctx: ActiveContext, query = "") => {
    await signIn(ctx);
    const answer = await historyGet(new Request(`${HISTORY}${query}`));
    const body = (await answer.json()) as { data?: unknown };
    return { status: answer.status, raw: (body.data ?? body) as Record<string, unknown> };
  };
  const list = async (ctx: ActiveContext, query = "") => teacherHistoriesSchema.parse((await read(ctx, query)).raw);
  const page = (ctx: ActiveContext, query: object = {}) => drawn(ctx, () => FacultyRecordsPage({ searchParams: Promise.resolve(query) } as never));
  const cards = (html: string) => [...html.matchAll(/data-testid="faculty-(\w+)"/g)].map((m) => m[1]!);
  const decide = async (ctx: ActiveContext, row: { id: string; version: string }, confirm = true) => {
    await signIn(ctx);
    const answer = await decidePost(new Request(`${HISTORY}/decide`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ what: "DEGREE", id: row.id, version: row.version, confirm, reason: confirm ? "" : "Another year on the paper" }) }));
    const body = (await answer.json()) as { data?: unknown };
    return { status: answer.status, raw: body.data ?? body };
  };
  const degree = (level: "PHD" | "PG" | "UG", title: string) => ({ degree: { level, title, subject: "Physics", university: "ZZ University", year: 2014, division: null } });

  beforeAll(async () => {
    await db.schoolModule.upsert({ where: { schoolId_module: { schoolId: c.id, module: "IQAC" } }, create: { schoolId: c.id, module: "IQAC" }, update: {} });
    await person("principal", "PRINCIPAL");
    await person("cell", "IQAC");
    for (let i = 1; i <= 60; i += 1) {
      const user = await db.user.create({ data: { name: `ZZ Paged ${String(i).padStart(2, "0")}`, email: `zz-gap-stafflists-p${i}-${c.stamp}@test.invalid` }, select: { id: true } });
      paged.push((await db.membership.create({ data: { userId: user.id, schoolId: c.id, role: "FACULTY", status: "ACTIVE", joinedAt: new Date("2024-07-01T06:00:00Z") }, select: { id: true } })).id);
    }
    for (const n of [10, 55]) await db.teacherDegree.create({ data: { schoolId: c.id, membershipId: paged[n - 1]!, level: "PG", title: "M.Sc.", subject: "Physics", university: "ZZ University", year: 2010 } });
    inOrder = (await list(who.office!)).items.map((i) => ({ id: i.membershipId, name: i.name }));
  }, 120_000);

  it("the door: without a page everybody, as before; with one twenty-five by name, the number of pages and what waits in the whole college", async () => {
    const whole = await read(who.office!);
    expect(Object.keys(whole.raw)).toEqual(["items"]);
    expect(inOrder.length).toBeGreaterThan(60);
    const pages = Math.ceil(inOrder.length / 25);
    const got: string[] = [];
    for (let n = 1; n <= pages; n += 1) {
      const p = await list(who.office!, `?page=${n}`);
      expect(p).toMatchObject({ waiting: 2, paging: { page: n, pages, total: inOrder.length } });
      got.push(...p.items.map((i) => i.membershipId));
    }
    expect(got).toEqual(inOrder.map((i) => i.id));
    expect((await list(who.office!, "?page=99")).paging!.page).toBe(pages);
    expect((await read(who.office!, "?page=0")).status).toBe(422);
    expect((await list(who.office!, "?waiting=1")).items.map((i) => i.name)).toEqual(["ZZ Paged 10", "ZZ Paged 55"]);
    // The quality cell confirms nothing, so nothing waits for it; a teacher asking for a page reads their own alone.
    expect(await list(who.cell!, "?waiting=1")).toMatchObject({ items: [], waiting: 0 });
    expect((await list(who.neha!, "?page=2")).items.map((i) => i.name)).toEqual(["ZZ Lists neha"]);
    expect((await read(who.neha!, `?page=1&membershipId=${paged[0]}`)).status).toBe(403);
  }, 60_000);

  it("the page: twenty-five cards, the filter kept from page to page, and a link to a teacher opens the page of their card", async () => {
    const first = await page(who.office!);
    expect(cards(first)).toEqual(inOrder.slice(0, 25).map((i) => i.id));
    expect(first).toContain('href="/admin/faculty-records?page=2"');
    const narrowed = await page(who.office!, { q: "paged", show: "incomplete", page: "3" });
    expect(cards(narrowed)).toEqual(paged.slice(50));
    expect(narrowed).toContain('href="/admin/faculty-records?q=paged&show=incomplete&page=2"');
    expect(cards(await page(who.office!, { show: "waiting" }))).toEqual([paged[9], paged[54]]);
    expect(await page(who.cell!, { show: "waiting" })).not.toContain("With entries to confirm");
    expect(await page(who.office!, { q: "nobody at all" })).toContain("No teacher is found.");
    // A link names the last of them, and no page.
    expect(cards(await page(who.office!, { teacher: paged[59] }))).toContain(paged[59]);
    expect(cards(first)).not.toContain(paged[59]);
    await saveTeacherHistory({ ...who.neha! }, degree("PG", "M.Sc.") as never);
    const url = (await db.notification.findFirstOrThrow({ where: { userId: who.office!.user.id, titleKey: "teacherHistory.notifyOffice" }, orderBy: { createdAt: "desc" } })).url!;
    const link = new URL(url, "http://localhost");
    expect([link.pathname, link.hash]).toEqual(["/admin/faculty-records", `#faculty-${who.neha!.membershipId}`]);
    expect(cards(await page(who.office!, Object.fromEntries(link.searchParams)))).toContain(who.neha!.membershipId);
  }, 60_000);

  it("the principal's own entry waits for the office and not for the principal", async () => {
    await db.teacherDegree.create({ data: { schoolId: c.id, membershipId: who.principal!.membershipId!, level: "PG", title: "M.A.", subject: "History", university: "ZZ University", year: 2001 } });
    const [office, own] = [await list(who.office!, "?waiting=1"), await list(who.principal!, "?waiting=1")];
    expect(office.waiting! - own.waiting!).toBe(1);
    expect(own.items.map((i) => i.membershipId)).not.toContain(who.principal!.membershipId);
    // Somebody who has left has nothing that waits.
    await db.membership.update({ where: { id: paged[54]! }, data: { leftAt: new Date("2027-01-31T06:00:00Z") } });
    expect((await list(who.office!, "?waiting=1")).waiting).toBe(office.waiting! - 1);
    await db.membership.update({ where: { id: paged[54]! }, data: { leftAt: null } });
  }, 60_000);

  it("the office typed a Ph.D., only the M.Sc. is confirmed so far: the door says what the record said and what it says now", async () => {
    const teacher = paged[9]!;
    await db.facultyRecord.create({ data: { schoolId: c.id, membershipId: teacher, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", experienceBeforeYears: 4 } });
    const waiting = async () => (await list(who.office!, `?membershipId=${teacher}`)).items[0]!.degrees.find((d) => d.title === "M.Sc.")!;
    const row = await waiting();
    const first = await decide(who.principal!, row);
    expect(first.status).toBe(200);
    expect(teacherHistoryDecidedSchema.parse(first.raw).less).toEqual({ was: { highestQualification: "PHD", experienceBeforeYears: 4 }, now: { highestQualification: "PG", experienceBeforeYears: 4 } });
    // The same press again, and a sending back, say nothing of the kind.
    expect(teacherHistoryDecidedSchema.parse((await decide(who.office!, row)).raw).less).toBeNull();
    expect(teacherHistoryDecidedSchema.parse((await decide(who.office!, await waiting(), false)).raw).less).toBeNull();
    // An installed phone reads the answer by the old shape.
    expect(teacherHistoriesSchema.parse(first.raw).items[0]!.membershipId).toBe(teacher);
  }, 60_000);
});

describe("A10: a refused course registration keeps what was ticked", () => {
  const offer: Record<string, string> = {};
  let spring = "";
  let track = "";
  let needsFirst = "";
  const student = (n: number) => c.ctx(`s${n}` as "s1");
  const sent = (picked: string[], more: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("termId", spring);
    for (const id of picked) form.set(`course-${id}`, "1");
    for (const [k, v] of Object.entries(more)) form.set(k, v);
    return form;
  };
  const taken = async (n: number) => (await db.courseRegistration.findMany({ where: { studentMembershipId: c.students[n - 1]!, termId: spring, status: "REGISTERED" }, select: { offeringId: true } })).map((r) => r.offeringId).sort();

  beforeAll(async () => {
    spring = (await db.academicTerm.create({ data: { schoolId: c.id, name: "ZZ Spring", academicYear: "2026-27", startsOn: "2027-01-15", endsOn: "2027-05-31", registrationOpensOn: "2027-01-20", registrationClosesOn: "2027-02-20" }, select: { id: true } })).id;
    const first = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZRF${c.suffix}`, name: "ZZ First", semester: 1, kind: "ELECTIVE", creditsL: 3 }, select: { id: true } })).id;
    const make = async (key: string, creditsL: number, kind = "ELECTIVE", more: object = {}, offering: object = {}) => {
      const { id } = await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZR${key}${c.suffix}`, name: `ZZ ${key}`, semester: 2, kind, creditsL, ...more }, select: { id: true } });
      return (offer[key] = (await db.courseOffering.create({ data: { schoolId: c.id, termId: spring, courseId: id, ...offering }, select: { id: true } })).id);
    };
    await make("K", 4, "CORE");
    await make("FULL", 3, "ELECTIVE", {}, { capacity: 1 });
    await make("FREE", 3);
    await make("BIG", 25);
    needsFirst = await make("NEXT", 3, "ELECTIVE", { neededCourseId: first });
    await db.studentProgramme.updateMany({ where: { studentMembershipId: { in: c.students } }, data: { semester: 2, yearOfStudy: 1 } });
    track = (await db.studentTrack.create({ data: { schoolId: c.id, studentMembershipId: c.students[0]!, kind: "MINOR", name: "ZZ Data", fromSemester: 1, creditsTenths: 180, programmeId: c.programmeId, createdByUserId: who.office!.user.id }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: c.id, studentMembershipId: c.students[1]!, offeringId: offer.FULL!, termId: spring, kind: "ELECTIVE", byUserId: who.office!.user.id } });
  }, 60_000);

  it("the student's page has a box for each course, and a full course is refused at that course with the rest as it was sent", async () => {
    const html = await drawn(student(1), () => StudentRegistrationPage({ searchParams: Promise.resolve({}) }));
    for (const id of Object.values(offer)) expect(html).toContain(`name="course-${id}"`);
    const form = sent([offer.FULL!, offer.FREE!], { tracksShown: "1", [`track-${offer.FREE}`]: track, [`track-${offer.FULL}`]: "" });
    await signIn(student(1));
    const said = await registerAction(FORM_IDLE, form);
    expect(said).toMatchObject({ ok: false, field: `course-${offer.FULL}`, message: `ZRFULL${c.suffix} is full.`, values: { [`course-${offer.FREE}`]: "1", [`track-${offer.FREE}`]: track } });
    expect(await taken(1)).toEqual([]);
    // Unticked, the rest is saved.
    form.delete(`course-${offer.FULL}`);
    expect(await registerAction(said, form)).toMatchObject({ ok: true, message: expect.stringMatching(/./) });
    expect(await taken(1)).toEqual([offer.K, offer.FREE].sort());
    expect(await db.courseRegistration.findFirstOrThrow({ where: { studentMembershipId: c.students[0]!, offeringId: offer.FREE! } })).toMatchObject({ trackId: track });
  }, 60_000);

  it("too many credits is about the whole list, so it stands by the button; a track of another student at that course's own choice", async () => {
    await signIn(student(3));
    const over = await registerAction(FORM_IDLE, sent([offer.BIG!, offer.FREE!]));
    expect(over).toMatchObject({ ok: false, message: "That is 32 credits; your scheme allows 30 a term.", values: { [`course-${offer.BIG}`]: "1", [`course-${offer.FREE}`]: "1" } });
    expect(over.field ?? "").not.toMatch(/^course-/);
    expect(await registerAction(FORM_IDLE, sent([offer.FREE!], { tracksShown: "1", [`track-${offer.FREE}`]: track }))).toMatchObject({ ok: false, field: `track-${offer.FREE}` });
    expect(await taken(3)).toEqual([]);
  }, 60_000);

  it("the office for a student: a course that asks for another first is refused at it, the box that says it was passed is kept, and with it the course is taken", async () => {
    await signIn(who.office!);
    const whose = { studentMembershipId: c.students[3]! };
    const refused = await registerOnBehalfAction(FORM_IDLE, sent([needsFirst], whose));
    expect(refused).toMatchObject({ ok: false, field: `course-${needsFirst}`, message: expect.stringContaining("tick the box that says so and register again") });
    const full = await registerOnBehalfAction(FORM_IDLE, sent([needsFirst, offer.FULL!], { ...whose, neededPassed: "1" }));
    expect(full).toMatchObject({ ok: false, field: `course-${offer.FULL}`, values: { neededPassed: "1", [`course-${needsFirst}`]: "1" } });
    expect(await taken(4)).toEqual([]);
    expect(await registerOnBehalfAction(FORM_IDLE, sent([needsFirst], { ...whose, neededPassed: "1" }))).toMatchObject({ ok: true });
    expect(await taken(4)).toEqual([offer.K, needsFirst].sort());
  }, 60_000);
});
