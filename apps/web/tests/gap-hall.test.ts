/**
 * EXAM-22, who sat in an examination hall and with which answer book: marked on the hall's own sheet by whoever watches
 * it or by the controller, closed, corrected, shown beside the marks and printed as a packing slip; and the seating,
 * which is not made again under a mark and keeps two papers that overlap in time off one another's seats.
 * EXAM-24, a case of unfair means: its number, its dated steps, decided by somebody other than whoever reported it, an
 * appeal, what the student reads of it and what nobody else does, and its words gone after five years.
 * ZZ colleges of this suite's own (tag "GapHall"), removed afterwards.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { examDutiesSchema, examHallSaveSchema, examHallSchema, examMarksSheetSchema, examSquadDeskSchema, myUnfairMeansSchema, unfairCaseSchema, unfairWriteSchema, type ExamHall } from "@edulink/contracts";
import { decideMalpracticeAction, myUnfairAction, saveScheduleAction, reopenHallAction, reportMalpracticeAction, saveBooksAction, saveHallAction, unfairHoldAction, unfairStepAction, unfairStrikeAction } from "@/app/(app)/exam-cell/actions";
import { squadVisitAction } from "@/app/(app)/duties/actions";
import SquadPage from "@/app/(app)/duties/exam-squad/page";
import LogisticsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/logistics/page";
import CasePage from "@/app/(app)/exam-cell/unfair-means/[malpracticeId]/page";
import StudentExamsPage from "@/app/(app)/student/exams/page";
import MarksPage from "@/app/(app)/exam-cell/sessions/[sessionId]/marks/page";
import SeatingPage from "@/app/(app)/exam-cell/sessions/[sessionId]/seating/[scheduleId]/page";
import DutiesPage from "@/app/(app)/faculty/exams/page";
import HallPage from "@/app/(app)/faculty/exams/halls/[examRoomId]/page";
import { GET as hallGet, POST as hallPost } from "@/app/api/v1/exam-cell/rooms/[examRoomId]/attendance/route";
import { GET as sheetGet } from "@/app/api/v1/exam-cell/rooms/[examRoomId]/sheet/route";
import { GET as fileGet } from "@/app/api/v1/exam-cell/malpractice/[malpracticeId]/file/route";
import { GET as caseGet, POST as casePost } from "@/app/api/v1/exam-cell/malpractice/[malpracticeId]/steps/route";
import { GET as mineGet, POST as minePost } from "@/app/api/v1/exam-cell/mine/unfair-means/route";
import { ENDPOINTS } from "@/lib/api-catalog";
import { emptyOldUnfairCases, oldUnfairCases } from "@/lib/cases/purge";
import { examSquadDesk, recordSquadVisit } from "@/lib/duty-desks";
import { assignInvigilator, buildSeating, saveRemuneration, saveSchedule, sessionView, swapInvigilator } from "@/lib/exam-cell";
import { decideMalpractice, myUnfairMeans, reportMalpractice, unfairCase, unfairFile, writeMyUnfair, writeUnfair } from "@/lib/exam-unfair";
import { personExport } from "@/lib/person-export";
import { listAudit } from "@/lib/safety";
import { readStoredFile } from "@/lib/storage";
import { assignPaper, myDuties, myExams, ordersToTakeBack, saveAllocation, takeLatePaperBack } from "@/lib/exam-cell-after";
import { hallKey, hallSides } from "@/lib/exam-cell-rules";
import { hallView, paperHalls, saveBooks, saveHall, seatOne } from "@/lib/exam-hall";
import { marksSheet } from "@/lib/exam-cell-marks";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

vi.stubGlobal("React", React);
const t = translator("en");
const DAY = "2026-12-01T05:00:00Z"; // 10:30 in the college
const at = (iso: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

let c: College;
let other: College;
/** Two members of the faculty and a head of department, as invigilators. */
const staff: Record<"neha" | "ravi" | "hod", ActiveContext> = {} as never;

beforeAll(async () => {
  [c, other] = await Promise.all([makeCollege("GapHall", { students: 4 }), makeCollege("GapHallB", { students: 1 })]);
  for (const [who, role] of [["neha", "FACULTY"], ["ravi", "FACULTY"], ["hod", "HOD"]] as const) {
    const u = await db.user.create({ data: { name: `ZZ Hall ${who}`, email: `zz-gap-hall-${who}-${c.stamp}@test.invalid` }, select: { id: true } });
    const m = await db.membership.create({ data: { userId: u.id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } });
    staff[who] = { ...c.ctx("ctrl"), role, membershipId: m.id, user: { ...c.ctx("ctrl").user, id: u.id, name: `ZZ Hall ${who}` } } as ActiveContext;
  }
}, 120_000);
afterEach(() => void vi.useRealTimers());
afterAll(async () => {
  __resetCookies();
  for (const x of [c, other]) if (x) await x.drop();
  await db.$disconnect();
}, 120_000);

const signIn = async (ctx: ActiveContext) => {
  __resetCookies();
  __setHeaders({});
  await createSession(ctx.user.id, { schoolId: ctx.schoolId!, role: ctx.role as never });
};
type Paper = { session: string; schedule: string; room: string };
let n = 0;
/** A session in its sittings with one paper of the first course, one hall of ten seats watched by Neha, and everybody seated. */
async function paper(o: { students?: string[]; day?: string; status?: string; seated?: boolean } = {}): Promise<Paper> {
  n += 1;
  const session = await c.session(`ZZ Hall ${n}`, { status: o.status, students: o.students });
  const schedule = await onSheet(session, c.c1, o.day ?? DAY, 180, `ZHA${n}`);
  const room = await hall(session, schedule, "ZZ Hall A", 10);
  await db.invigilation.create({ data: { schoolId: c.id, sessionId: session, examRoomId: room, staffMembershipId: staff.neha.membershipId! } });
  if (o.seated !== false) await buildSeating(c.ctx("ctrl"), session, schedule);
  return { session, schedule, room };
}
const onSheet = async (sessionId: string, courseId: string, when: string, durationMin: number, courseCode: string) => (await db.examSchedule.create({ data: { schoolId: c.id, sessionId, courseId, courseCode, courseName: "ZZ Mechanics", at: new Date(when), durationMin }, select: { id: true } })).id;
const hall = async (sessionId: string, scheduleId: string, name: string, capacity: number) => (await db.examRoom.create({ data: { schoolId: c.id, sessionId, scheduleId, name, capacity }, select: { id: true } })).id;
type Want = [seatNo: number, present: boolean | null, book?: string | null, supplements?: string[]];
const save = (who: ActiveContext, view: ExamHall, act: "SAVE" | "CLOSE" | "REOPEN", marks: Want[] = [], more: object = {}) =>
  saveHall(who, view.examRoomId, examHallSaveSchema.parse({ act, marks: marks.map(([seatNo, present, answerBook = null, supplements = []]) => { const s = view.seats.find((x) => x.seatNo === seatNo)!; return { seatId: s.seatId, present, answerBook, supplements, seen: s.markedAt }; }), ...more }));
const noticesOf = (who: ActiveContext) => db.notification.count({ where: { userId: who.user.id, titleKey: "examCell.notifyHallOpen" } });
const page = async (p: Promise<React.ReactElement>) => renderToStaticMarkup(await p).replace(/<!-- -->/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
const req = (url: string, body?: unknown) => new Request(`http://localhost${url}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify(body) });

describe("two papers in one hall", () => {
  const p = (id: string, start: string, durationMin: number, halls = ["H"]) => ({ id, at: new Date(`2026-12-01T${start}:00Z`), durationMin, rooms: halls.map((name) => ({ name })) });
  const sides = (papers: ReturnType<typeof p>[], seated?: Map<string, 0 | 1>) => papers.map((x) => hallSides(papers, seated).get(hallKey(x.id, "H")));

  it("papers that overlap for a part of the time take different sides; one that starts as the other ends has the hall to itself", () => {
    expect(sides([p("a", "10:00", 180), p("b", "11:00", 60)])).toEqual([0, 1]);
    expect(sides([p("a", "10:00", 180), p("b", "13:00", 60)])).toEqual([0, 0]);
    expect(sides([p("a", "10:00", 180), p("b", "10:00", 60), p("c", "12:59", 60)])).toEqual([0, 1, 1]);
    expect(sides([p("a", "10:00", 180), p("b", "10:00", 180), p("c", "11:00", 60)])).toEqual([0, 1, null]);
    // The first and the third do not meet; the second meets both.
    expect(sides([p("a", "09:00", 120), p("b", "10:00", 120), p("c", "11:00", 120)])).toEqual([0, 1, 0]);
    expect(sides([p("a", "10:00", 180, ["H"]), p("b", "11:00", 60, ["H", "K"])])).toEqual([0, 1]);
  });

  it("a paper seated already keeps its side, whichever comes first on the date sheet", () => {
    expect(sides([p("a", "10:00", 180), p("b", "11:00", 60)], new Map([[hallKey("b", "H"), 0]]))).toEqual([1, 0]);
  });

  it("10:00 to 13:00 and 11:00 to 12:00 never put two students on one chair", async () => {
    const session = await c.session("ZZ Overlap");
    const [long, short] = [await onSheet(session, c.c1, "2026-12-01T04:30:00Z", 180, "ZHL"), await onSheet(session, c.c2, "2026-12-01T05:30:00Z", 60, "ZHS")];
    for (const x of [long, short]) await hall(session, x, "ZZ Hall 1", 8);
    expect(await buildSeating(c.ctx("ctrl"), session)).toMatchObject({ count: 0 });
    const chairs = await db.seating.findMany({ where: { schedule: { sessionId: session } }, select: { seatNo: true, scheduleId: true }, orderBy: { seatNo: "asc" } });
    expect([long, short].map((id) => chairs.filter((x) => x.scheduleId === id).map((x) => x.seatNo))).toEqual([[1, 3, 5, 7], [2, 4, 6, 8]]);
    // Seated again alone, the longer paper stays off the chairs of the shorter.
    await buildSeating(c.ctx("ctrl"), session, long);
    expect((await db.seating.findMany({ where: { scheduleId: long }, orderBy: { seatNo: "asc" } })).map((x) => x.seatNo)).toEqual([1, 3, 5, 7]);
  });
});

describe("a hall marked, closed and corrected", () => {
  it("an invigilator marks who sat with their books, closes the hall, and the marks sheet says who was absent", async () => {
    const x = await paper();
    at("2026-12-01T08:40:00Z");
    let v = examHallSchema.parse(await hallView(staff.neha, x.room));
    expect(v).toMatchObject({ state: "OPEN", canMark: true, canReopen: false, present: 0, absent: 0, unmarked: 4, timeZone: "Asia/Kolkata" });
    expect(v.seats.map((s) => s.seatNo)).toEqual([1, 3, 5, 7]);
    expect(await save(staff.neha, v, "SAVE", [[1, true, "A 1001", ["S41", "S42"]], [3, false]])).toMatchObject({ ok: true, count: 2 });
    // The same press again writes nothing, though the page it came from is old.
    expect(await save(staff.neha, v, "SAVE", [[1, true, "A 1001", ["S41", "S42"]], [3, false]])).toMatchObject({ count: 0 });
    expect((await refusalOf(save(staff.neha, v, "CLOSE"))).vars).toEqual({ count: 2 });
    v = await hallView(staff.neha, x.room);
    expect(await save(staff.neha, v, "CLOSE", [[5, true, "1002"]], { restPresent: true })).toMatchObject({ count: 2 });
    v = await hallView(staff.neha, x.room);
    expect(v).toMatchObject({ state: "CLOSED", canMark: false, closedBy: "ZZ Hall neha", present: 3, absent: 1, unmarked: 0, noBook: 1 });
    // The second press of the close: nothing more, and no second line in the log.
    expect(await save(staff.neha, v, "CLOSE")).toMatchObject({ count: 0 });
    const log = await db.auditLog.findMany({ where: { schoolId: c.id, targetId: x.room }, select: { action: true, meta: true } });
    expect(log.map((l) => l.action).sort()).toEqual(["exam.hall.close", "exam.hall.mark", "exam.hall.mark"]);
    expect(JSON.stringify(log)).not.toMatch(/ZZ TACEC s|1001|S41/);

    // The marks sheet says it, blocks nothing, and is red where a mark says otherwise.
    const sheet = examMarksSheetSchema.parse(await marksSheet(c.ctx("ctrl"), x.session, c.c1));
    expect(sheet.rows.map((r) => r.hall)).toEqual([{ present: true, answerBook: "A 1001" }, { present: false, answerBook: null }, { present: true, answerBook: "1002" }, { present: true, answerBook: null }]);
    expect(sheet.canEnter).toBe(true);
    await c.mark(x.session, c.c1, c.students[1]!, 40_000);
    await signIn(c.ctx("ctrl"));
    const marks = await page(MarksPage({ params: Promise.resolve({ sessionId: x.session }), searchParams: Promise.resolve({ course: c.c1 }) }));
    expect(marks).toContain("Absent in the hall");
    expect(marks).toContain("Present in the hall, answer book A 1001");
    expect(marks).toMatch(/bg-danger[^>]*>Absent in the hall/);
    // Another course of the session was not marked in a hall: nothing is said there.
    expect((await marksSheet(c.ctx("ctrl"), x.session, c.c2)).rows.every((r) => r.hall === undefined)).toBe(true);
  }, 60_000);

  it("a closed hall is the controller's to correct and to open again, and its invigilators are told once", async () => {
    const x = await paper();
    at("2026-12-02T04:00:00Z");
    await save(staff.neha, await hallView(staff.neha, x.room), "CLOSE", [], { restPresent: true });
    expect(await refusalOf(save(staff.neha, await hallView(staff.neha, x.room), "SAVE", [[1, false]]))).toMatchObject({ key: "examCell.refuseHallClosed", status: 409 });
    const seen = await hallView(c.ctx("ctrl"), x.room);
    expect(seen).toMatchObject({ state: "CLOSED", canMark: true, canReopen: true });
    await save(c.ctx("ctrl"), seen, "SAVE", [[1, false]]);
    // A seat is not left unmarked in a closed hall.
    expect((await refusalOf(save(c.ctx("ctrl"), await hallView(c.ctx("ctrl"), x.room), "SAVE", [[1, null]]))).key).toBe("examCell.refuseHallUnmarked");
    expect(await hallView(staff.neha, x.room)).toMatchObject({ absent: 1, closedAt: expect.any(String) });
    expect((await refusalOf(save(staff.neha, seen, "REOPEN", [], { reason: "ZZ a book turned up" }))).key).toMatch(/^access\./);
    expect(examHallSaveSchema.safeParse({ act: "REOPEN" }).success).toBe(false);
    const before = await noticesOf(staff.neha);
    for (let i = 0; i < 2; i += 1) await save(c.ctx("ctrl"), seen, "REOPEN", [], { reason: "ZZ a book turned up" });
    expect(await noticesOf(staff.neha)).toBe(before + 1);
    expect(await db.auditLog.findMany({ where: { targetId: x.room, action: "exam.hall.reopen" }, select: { meta: true } })).toHaveLength(1);
    const open = await hallView(staff.neha, x.room);
    expect(open).toMatchObject({ state: "OPEN", canMark: true, closedAt: null, closedBy: null });
    await save(staff.neha, open, "SAVE", [[1, null]]);
    expect((await hallView(staff.neha, x.room)).unmarked).toBe(1);
  }, 60_000);

  it("a seat that somebody else marked meanwhile is not written over, and of two at one moment one is told so", async () => {
    const x = await paper();
    await db.invigilation.create({ data: { schoolId: c.id, sessionId: x.session, examRoomId: x.room, staffMembershipId: staff.hod.membershipId! } });
    at("2026-12-01T08:00:00Z");
    const old = await hallView(staff.neha, x.room);
    const both = await Promise.allSettled([save(staff.neha, old, "SAVE", [[1, true, "7001"]]), save(staff.hod, old, "SAVE", [[1, false]])]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((both.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ key: "examCell.refuseHallOther", status: 409, vars: { seats: "1" } });
    // Another seat of the same old page goes in.
    expect(await save(staff.hod, old, "SAVE", [[3, true, "7002"]])).toMatchObject({ count: 1 });
  }, 60_000);

  it("a number is of somebody present, and one given twice is named, not refused", async () => {
    const x = await paper();
    at("2026-12-01T08:00:00Z");
    let v = await hallView(staff.neha, x.room);
    expect(await refusalOf(save(staff.neha, v, "SAVE", [[3, false, "7001"]]))).toMatchObject({ key: "examCell.refuseBookNotPresent", status: 422, vars: { seat: 3 } });
    expect((await refusalOf(save(staff.neha, v, "SAVE", [[3, true, null, ["S1"]]]))).key).toBe("examCell.refuseSupplementAlone");
    expect((await refusalOf(save(staff.neha, v, "SAVE", [[3, true, "७००१"]]))).key).toBe("examCell.refuseBookNumber");
    // A supplement's number is of another series than an answer book's.
    await save(staff.neha, v, "SAVE", [[1, true, "ab 9", ["55"]], [3, true, "AB9"], [5, true, "55"]]);
    v = await hallView(staff.neha, x.room);
    const place = (seatNo: number) => ({ courseCode: v.courseCode, roomName: "ZZ Hall A", seatNo });
    expect(v.seats.map((s) => s.sameBook)).toEqual([place(3), place(1), null, null]);
  }, 60_000);

  it("nothing is marked before the paper's day, before the sittings begin, in an empty hall or after the results", async () => {
    const early = await paper({ day: "2026-12-01T18:45:00Z" }); // 00:15 on the 2nd, in the college
    at("2026-12-01T18:20:00Z"); // 23:50 on the 1st
    const v = await hallView(staff.neha, early.room);
    expect(v).toMatchObject({ state: "NOT_YET", canMark: false });
    expect(await refusalOf(save(staff.neha, v, "SAVE", [[1, true]]))).toMatchObject({ key: "examCell.refuseHallNotYet", vars: { date: "02/12/2026" } });
    at("2026-12-01T18:31:00Z");
    expect((await hallView(staff.neha, early.room)).canMark).toBe(true);
    const forms = await paper({ status: "FORMS" });
    expect((await refusalOf(save(c.ctx("ctrl"), await hallView(c.ctx("ctrl"), forms.room), "SAVE", [[1, true]]))).key).toBe("examCell.refuseHallNotBegun");
    const empty = await paper({ seated: false });
    expect((await refusalOf(save(staff.neha, await hallView(staff.neha, empty.room), "CLOSE"))).key).toBe("examCell.refuseHallEmpty");
    await save(staff.neha, await hallView(staff.neha, early.room), "CLOSE", [], { restPresent: true });
    await db.examSession.update({ where: { id: early.session }, data: { status: "PUBLISHED" } });
    const out = await hallView(c.ctx("ctrl"), early.room);
    expect(out).toMatchObject({ state: "LOCKED", canMark: false, canReopen: false });
    for (const act of ["SAVE", "CLOSE", "REOPEN"] as const) expect((await refusalOf(save(c.ctx("ctrl"), out, act, act === "REOPEN" ? [] : [[1, false]], { reason: "ZZ reason" }))).key).toBe("examCell.refuseSessionLocked");
  }, 60_000);
});

describe("whose the hall is", () => {
  it("nobody opens a hall they do not watch, but the cell's readers, who do not mark", async () => {
    const x = await paper();
    at("2026-12-01T08:00:00Z");
    for (const who of [staff.ravi, staff.hod, other.ctx("ctrl")]) {
      expect(await refusalOf(hallView(who, x.room))).toMatchObject({ key: "access.thatContentNoLongerExists" });
      expect(await refusalOf(saveHall(who, x.room, { act: "SAVE", marks: [], restPresent: true }))).toMatchObject({ key: "access.thatContentNoLongerExists" });
    }
    expect((await refusalOf(hallView(c.ctx("s1"), x.room))).key).toBe("access.wrongRoleForThisAction");
    const read = await hallView(c.ctx("principal"), x.room);
    expect(read.canMark).toBe(false);
    expect((await refusalOf(save(c.ctx("principal"), read, "SAVE", [[1, true]]))).key).toBe("access.wrongRoleForThisAction");
    // Swapped: the hall goes with the duty.
    const duty = await db.invigilation.findFirstOrThrow({ where: { examRoomId: x.room }, select: { id: true } });
    await swapInvigilator(c.ctx("ctrl"), duty.id, { staffMembershipId: staff.ravi.membershipId!, note: "ZZ on leave" });
    expect((await refusalOf(hallView(staff.neha, x.room))).key).toBe("access.thatContentNoLongerExists");
    expect((await hallView(staff.ravi, x.room)).canMark).toBe(true);
    await db.schoolModule.deleteMany({ where: { schoolId: c.id, module: "EXAMS" } });
    try {
      expect((await refusalOf(hallView(staff.ravi, x.room))).key).toMatch(/odule/);
    } finally {
      await db.schoolModule.create({ data: { schoolId: c.id, module: "EXAMS" } });
    }
  }, 60_000);

  it("one who has left is offered no duty and is given none, and can still be paid for what they did", async () => {
    const x = await paper({ seated: false });
    const [ctrl, neha, ravi] = [c.ctx("ctrl"), staff.neha.membershipId!, staff.ravi.membershipId!];
    const listed = async () => (await sessionView(ctrl, x.session)).staff.filter((m) => [neha, ravi].includes(m.membershipId)).map((m) => [m.name, m.left ?? false]).sort();
    expect(await listed()).toEqual([["ZZ Hall neha", false], ["ZZ Hall ravi", false]]);
    await db.membership.updateMany({ where: { id: { in: [neha, ravi] } }, data: { leftAt: new Date("2026-11-20T00:00:00Z") } });
    try {
      // Neha watched a hall at this session; Ravi did nothing at it.
      expect(await listed()).toEqual([["ZZ Hall neha", true]]);
      // Whoever moderated or marked stands in no row of the session: Ravi, who left after it was made, may have, and can be paid.
      const made = (await db.examSession.findUniqueOrThrow({ where: { id: x.session }, select: { createdAt: true } })).createdAt;
      const raviLeft = (leftAt: Date) => db.membership.update({ where: { id: ravi }, data: { leftAt } });
      await raviLeft(made);
      expect(await listed()).toEqual([["ZZ Hall neha", true], ["ZZ Hall ravi", true]]);
      await raviLeft(new Date(made.getTime() - 86_400_000));
      expect(await listed()).toEqual([["ZZ Hall neha", true]]);
      const duty = await db.invigilation.findFirstOrThrow({ where: { examRoomId: x.room }, select: { id: true } });
      const refused = { key: "examCell.refuseStaff" };
      expect(await refusalOf(assignInvigilator(ctrl, x.session, { examRoomId: x.room, staffMembershipId: ravi }))).toMatchObject(refused);
      expect(await refusalOf(swapInvigilator(ctrl, duty.id, { staffMembershipId: ravi, note: "ZZ on leave" }))).toMatchObject(refused);
      // A college that sets its own papers.
      await db.school.update({ where: { id: c.id }, data: { kind: "AUTONOMOUS_COLLEGE" } });
      expect(await refusalOf(assignPaper(ctrl, x.session, { scheduleId: x.schedule, setterMembershipId: ravi }))).toMatchObject(refused);
      expect(await refusalOf(saveAllocation(ctrl, x.session, { scheduleId: x.schedule, assessorMembershipId: ravi, bundle: "ZZ1", count: 5 }))).toMatchObject(refused);
      await saveRemuneration(ctrl, x.session, { staffMembershipId: neha, kind: "INVIGILATOR", count: 1, ratePaise: 10_000 });
      expect((await sessionView(ctrl, x.session)).remuneration).toMatchObject([{ name: "ZZ Hall neha", amountPaise: 10_000, duties: 1 }]);
      await signIn(ctrl);
      const html = await page(LogisticsPage({ params: Promise.resolve({ sessionId: x.session }), searchParams: Promise.resolve({}) }));
      const lists = [...html.matchAll(/<select name="staffMembershipId"[^>]*>(.*?)<\/select>/g)].map((m) => m[1]!);
      expect(lists.map((l) => l.includes("ZZ Hall neha (no longer at the college)"))).toEqual([false, false, true]);
      expect(lists.map((l) => l.includes("ZZ Hall neha"))).toEqual([false, false, true]);
      expect(html).not.toContain("ZZ Hall ravi");
    } finally {
      await db.school.update({ where: { id: c.id }, data: { kind: "COLLEGE" } });
      await db.membership.updateMany({ where: { id: { in: [neha, ravi] } }, data: { leftAt: null } });
    }
  }, 60_000);

  it("the doors answer the same, and the student's own page says nothing of it", async () => {
    const x = await paper();
    at("2026-12-01T08:00:00Z");
    const params = { params: Promise.resolve({ examRoomId: x.room }) };
    const url = `/api/v1/exam-cell/rooms/${x.room}/attendance`;
    await signIn(staff.neha);
    const v = examHallSchema.parse(await (await hallGet(req(url), params)).json());
    expect((await hallPost(req(url, {}), params)).status).toBe(422);
    const sent = await hallPost(req(url, { act: "SAVE", marks: [{ seatId: v.seats[0]!.seatId, present: true, answerBook: " ZB88001 ", seen: null }] }), params);
    expect([sent.status, await sent.json()]).toEqual([200, { ok: true, id: x.room, count: 1 }]);
    expect((await hallView(staff.neha, x.room)).seats[0]).toMatchObject({ present: true, answerBook: "ZB88001" });
    expect((await sheetGet(req(`/api/v1/exam-cell/rooms/${x.room}/sheet`), params)).headers.get("content-type")).toBe("application/pdf");
    expect((await sheetGet(req(`/api/v1/exam-cell/rooms/${x.room}/sheet?slip=1`), params)).status).toBe(409);
    await signIn(staff.ravi);
    expect((await hallGet(req(url), params)).status).toBe(404);
    expect((await sheetGet(req(`/api/v1/exam-cell/rooms/${x.room}/sheet`), params)).status).toBe(404);
    await signIn(c.ctx("s1"));
    expect((await hallGet(req(url), params)).status).toBe(403);
    // In capitals, which no row's id has.
    expect(JSON.stringify(await myExams(c.ctx("s1")))).not.toContain("ZB88001");
    expect(ENDPOINTS.find((e) => e.path.endsWith("/hall-tickets/{ticketId}/pdf"))!.summary).not.toMatch(/with the photo/);
  }, 60_000);
});

describe("the seats under a mark", () => {
  it("a paper marked in a hall is not seated again; the others are, one by one, and a student left out is given a seat", async () => {
    const x = await paper({ students: c.students.slice(0, 3) });
    const second = await onSheet(x.session, c.c2, "2026-12-03T05:00:00Z", 180, `ZHB${n}`);
    await hall(x.session, second, "ZZ Hall A", 10);
    at("2026-12-01T08:00:00Z");
    await save(staff.neha, await hallView(staff.neha, x.room), "SAVE", [[1, true, "9001"]]);
    expect(await refusalOf(buildSeating(c.ctx("ctrl"), x.session, x.schedule))).toMatchObject({ key: "examCell.refuseSeatingMarked", status: 409 });
    expect((await refusalOf(buildSeating(c.ctx("ctrl"), x.session))).key).toBe("examCell.refuseSeatingMarkedSome");
    expect((await hallView(staff.neha, x.room)).seats[0]).toMatchObject({ present: true, answerBook: "9001" });
    expect(await buildSeating(c.ctx("ctrl"), x.session, second)).toMatchObject({ count: 0 });

    const late = c.students[3]!;
    expect((await refusalOf(seatOne(c.ctx("ctrl"), x.schedule, { examRoomId: x.room, studentMembershipId: late }))).key).toBe("examCell.refuseNotSitting");
    await db.examForm.create({ data: { schoolId: c.id, sessionId: x.session, studentMembershipId: late, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "REGULAR" }]), eligibilityJson: "{}", eligible: true, noDues: true, status: "APPROVED" } });
    const one = () => seatOne(c.ctx("ctrl"), x.schedule, { examRoomId: x.room, studentMembershipId: late });
    await Promise.all([one(), one()]);
    expect((await hallView(staff.neha, x.room)).seats.map((s) => s.seatNo)).toEqual([1, 3, 5, 7]);
    await expect(seatOne(staff.neha, x.schedule, { examRoomId: x.room, studentMembershipId: late })).rejects.toThrow();
    // Every mark taken back: the paper may be seated again.
    await save(staff.neha, await hallView(staff.neha, x.room), "SAVE", [[1, null]]);
    expect(await buildSeating(c.ctx("ctrl"), x.session, x.schedule)).toMatchObject({ count: 0 });
  }, 60_000);

  it("a seating asked for while a hall is being marked waits for the mark, and is then refused", async () => {
    const x = await paper();
    let asked: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${x.session} FOR UPDATE`;
      asked = refusalOf(buildSeating(c.ctx("ctrl"), x.session, x.schedule));
      await new Promise((r) => setTimeout(r, 1500));
      await tx.seating.updateMany({ where: { examRoomId: x.room, seatNo: 1 }, data: { present: true, answerBook: "9100" } });
    }, { timeout: 20_000 });
    expect(await asked).toMatchObject({ key: "examCell.refuseSeatingMarked" });
    expect(await db.seating.count({ where: { examRoomId: x.room, answerBook: "9100" } })).toBe(1);
  }, 60_000);

  it("a paper moved onto another's time loses the chairs it shares with it, and the cell is told so", async () => {
    const x = await paper({ students: c.students.slice(0, 3) });
    const second = await onSheet(x.session, c.c2, "2026-12-03T05:00:00Z", 180, `ZHB${n}`);
    await hall(x.session, second, "ZZ Hall A", 10);
    await buildSeating(c.ctx("ctrl"), x.session, second);
    const seated = async () => [await db.seating.count({ where: { scheduleId: x.schedule } }), await db.seating.count({ where: { scheduleId: second } })];
    const move = (day: string, hour: string) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ sessionId: x.session, courseId: c.c2, at: `${day}T${hour}`, durationMin: "180" })) form.set(k, v);
      return saveScheduleAction(FORM_IDLE, form);
    };
    await signIn(c.ctx("ctrl"));
    expect(await move("2026-12-04", "10:30")).toMatchObject({ ok: true, message: t("examCell.scheduleSaved") });
    // As the other one ends, at half past one: the hall is this paper's alone.
    expect(await move("2026-12-01", "13:30")).toMatchObject({ ok: true, message: t("examCell.scheduleSaved") });
    expect(await seated()).toEqual([3, 3]);
    expect(await move("2026-12-01", "13:29")).toMatchObject({ ok: true, message: t("examCell.scheduleSavedUnseated") });
    expect(await seated()).toEqual([3, 0]);
    const logged = await db.auditLog.findFirstOrThrow({ where: { targetId: second, action: "exam.schedule.save" }, orderBy: { createdAt: "desc" } });
    expect(logged.meta).toContain('"seatsCleared":3');
    // Seated again they take the other side, and may then be moved within that time.
    await buildSeating(c.ctx("ctrl"), x.session, second);
    expect(await move("2026-12-01", "11:00")).toMatchObject({ ok: true, message: t("examCell.scheduleSaved") });
    expect(await seated()).toEqual([3, 3]);
  }, 60_000);

  it("a paper marked or closed in a hall keeps its day, its time and its length; saved as they are they go through", async () => {
    const x = await paper({ students: c.students.slice(0, 2) });
    const to = (day: string, durationMin = 180) => saveSchedule(c.ctx("ctrl"), x.session, { courseId: c.c1, at: day, durationMin });
    const kept = { key: "examCell.refuseScheduleMarked", status: 409, vars: { course: `ZCA${c.suffix}` } };
    at("2026-12-01T08:00:00Z");
    await save(staff.neha, await hallView(staff.neha, x.room), "SAVE", [[1, true, "9002"]]);
    expect(await refusalOf(to("2026-12-02T05:00:00Z"))).toMatchObject(kept);
    expect(await refusalOf(to(DAY, 120))).toMatchObject(kept);
    expect(await to(DAY)).toMatchObject({ ok: true });
    expect(await db.seating.count({ where: { scheduleId: x.schedule } })).toBe(2);
    await save(staff.neha, await hallView(staff.neha, x.room), "SAVE", [[1, null]]);
    expect(await to("2026-12-02T05:00:00Z")).toMatchObject({ ok: true });
    // An empty hall that was closed is a paper that was sat.
    await db.examRoom.update({ where: { id: x.room }, data: { closedAt: new Date() } });
    expect(await refusalOf(to(DAY))).toMatchObject(kept);
  }, 60_000);

  it("a new day asked for while a hall is being marked waits for the mark, and is then refused", async () => {
    const x = await paper();
    let asked: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${x.session} FOR UPDATE`;
      asked = refusalOf(saveSchedule(c.ctx("ctrl"), x.session, { courseId: c.c1, at: "2026-12-02T05:00:00Z", durationMin: 180 }));
      await new Promise((r) => setTimeout(r, 1500));
      await tx.seating.updateMany({ where: { examRoomId: x.room, seatNo: 1 }, data: { present: true, answerBook: "9101" } });
    }, { timeout: 20_000 });
    expect(await asked).toMatchObject({ key: "examCell.refuseScheduleMarked" });
    expect((await db.examSchedule.findUniqueOrThrow({ where: { id: x.schedule } })).at).toEqual(new Date(DAY));
  }, 60_000);

  it("a full hall gives no seat, and a closed one neither", async () => {
    const x = await paper({ students: c.students.slice(0, 2) });
    await db.examRoom.update({ where: { id: x.room }, data: { capacity: 4 } });
    const late = c.students[2]!;
    await db.examForm.create({ data: { schoolId: c.id, sessionId: x.session, studentMembershipId: late, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "REGULAR" }]), eligibilityJson: "{}", eligible: true, noDues: true, status: "APPROVED" } });
    expect((await refusalOf(seatOne(c.ctx("ctrl"), x.schedule, { examRoomId: x.room, studentMembershipId: late }))).key).toBe("examCell.refuseHallFull");
    at("2026-12-01T08:00:00Z");
    await save(staff.neha, await hallView(staff.neha, x.room), "CLOSE", [], { restPresent: true });
    expect((await refusalOf(seatOne(c.ctx("ctrl"), x.schedule, { examRoomId: x.room, studentMembershipId: late }))).key).toBe("examCell.refuseHallClosed");
  }, 60_000);

  it("a paper put on a form by the university's order stays there once the hall has marked its seat", async () => {
    const x = await paper({ students: c.students.slice(0, 1) });
    await db.examForm.updateMany({ where: { sessionId: x.session }, data: { coursesJson: JSON.stringify([{ courseId: c.c1, kind: "BACKLOG", order: { number: "ZZ/1", day: "2026-11-01" } }, { courseId: c.c2, kind: "REGULAR" }]) } });
    expect((await ordersToTakeBack(c.ctx("ctrl"), x.session)).size).toBe(1);
    at("2026-12-01T08:00:00Z");
    await save(staff.neha, await hallView(staff.neha, x.room), "SAVE", [[1, false]]);
    expect((await ordersToTakeBack(c.ctx("ctrl"), x.session)).size).toBe(0);
    expect((await refusalOf(takeLatePaperBack(c.ctx("ctrl"), x.session, { studentMembershipId: c.students[0]!, courseId: c.c1 }))).key).toBe("examCell.refuseLateBackSat");
    expect(await db.seating.count({ where: { examRoomId: x.room } })).toBe(1);
  }, 60_000);
});

describe("what each person sees", () => {
  it("the invigilator finds the hall from the duties, marks it on the page, and prints the slip once it is closed", async () => {
    const x = await paper();
    at("2026-12-01T08:00:00Z");
    expect(examDutiesSchema.parse(await myDuties(staff.neha)).invigilation.find((i) => i.examRoomId === x.room)).toMatchObject({ hallClosed: false });
    await signIn(staff.neha);
    expect(await page(DutiesPage({ searchParams: Promise.resolve({}) }))).toContain(`href="/faculty/exams/halls/${x.room}"`);
    const open = () => page(HallPage({ params: Promise.resolve({ examRoomId: x.room }) }));
    let html = await open();
    expect(html).toContain("Present: 0 · Absent: 0 · Not marked: 4");
    for (const button of ["Save", "Save, and mark the rest present", "Save and close the hall"]) expect(html).toContain(`>${button}</button>`);
    expect(html).not.toContain("Packing slip");

    const v = await hallView(staff.neha, x.room);
    const form = (act: string, typed: Record<number, { mark?: string; book?: string; more?: string }>) => {
      const f = new FormData();
      f.set("examRoomId", x.room);
      f.set("back", `/faculty/exams/halls/${x.room}`);
      f.set("act", act);
      for (const s of v.seats) {
        const box = typed[s.seatNo] ?? {};
        f.append("seat", s.seatId);
        f.set(`was_${s.seatId}`, JSON.stringify({ mark: "", book: "", more: "", seen: null }));
        f.set(`mark_${s.seatId}`, box.mark ?? "");
        f.set(`book_${s.seatId}`, box.book ?? "");
        f.set(`more_${s.seatId}`, box.more ?? "");
      }
      return f;
    };
    // A number with nothing chosen beside it: that student is present.
    expect(await saveHallAction({ ok: false, idle: true } as never, form("SAVE", { 1: { book: "3001", more: "S1, S2" } }))).toMatchObject({ ok: true, message: "Seats saved: 1." });
    // The same old page, another seat: the first is left alone.
    expect(await saveHallAction({ ok: false } as never, form("SAVE", { 3: { mark: "A" } }))).toMatchObject({ ok: true, message: "Seats saved: 1." });
    expect(await saveHallAction({ ok: false } as never, form("CLOSE", {}))).toMatchObject({ ok: false, message: t("examCell.refuseHallUnmarked", { count: 2 }) });
    expect(await saveHallAction({ ok: false } as never, form("SAVE", { 5: { mark: "A", book: "9" } }))).toMatchObject({ ok: false, field: `book_${v.seats[2]!.seatId}` });
    await saveHallAction({ ok: false } as never, form("REST", {}));
    expect(await saveHallAction({ ok: false } as never, form("CLOSE", {}))).toMatchObject({ ok: true, message: "The hall is closed." });
    html = await open();
    expect(html).toContain("Present: 3 · Absent: 1 · Not marked: 0");
    expect(html).toContain("Present with no answer book number: 2");
    expect(html).toContain("by ZZ Hall neha.");
    expect(html).toContain("Present · 3001 · S1 · S2");
    expect(html).toContain("sheet?slip=1");
    expect(html).not.toContain("<select");

    const params = { params: Promise.resolve({ examRoomId: x.room }) };
    const slip = await sheetGet(req(`/api/v1/exam-cell/rooms/${x.room}/sheet?slip=1`), params);
    expect([slip.status, slip.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect(slip.headers.get("content-disposition")).toContain("packing-slip-");
    const words = await textOf(new Uint8Array(await slip.arrayBuffer()));
    expect(words).toContain("Packing slip");
    expect(words).toContain("3001");
    expect(words).toContain("S1, S2");
    expect(words).toContain("Absent: 1");
    expect(words).not.toContain("ZZ TACEC s");
    const sheet = await textOf(new Uint8Array(await (await sheetGet(req(`/api/v1/exam-cell/rooms/${x.room}/sheet`), params)).arrayBuffer()));
    expect(sheet).toContain("3001 + S1, S2");
    expect(sheet).toMatch(/Present: 3\s+Absent: 1/);

    // The controller opens it again from the page.
    await signIn(c.ctx("ctrl"));
    expect(await open()).toContain("Open the hall again");
    const again = new FormData();
    again.set("examRoomId", x.room);
    again.set("reason", "ZZ one book turned up");
    expect(await reopenHallAction({ ok: false } as never, again)).toMatchObject({ ok: true, message: "The hall is open again." });
  }, 120_000);

  it("one number is the seat number on the ticket, the sheet, the slip and the hall's list: the university's where it gave one", async () => {
    const x = await paper({ students: c.students.slice(0, 3) });
    const forms = await db.examForm.findMany({ where: { sessionId: x.session }, select: { id: true, studentMembershipId: true } });
    const own = (s: string) => `ZZHT${n}N${c.students.indexOf(s) + 1}`;
    // The first and the third have the university's number, the second the college's own alone.
    for (const f of forms) await db.hallTicket.create({ data: { schoolId: c.id, sessionId: x.session, formId: f.id, studentMembershipId: f.studentMembershipId, number: own(f.studentMembershipId), code: `zz-hall-${c.stamp}-${n}-${own(f.studentMembershipId)}`, universitySeatNo: f.studentMembershipId === c.students[1] ? null : `UNI77${c.students.indexOf(f.studentMembershipId) + 1}`, issuedByUserId: c.user.ctrl! } });
    at("2026-12-01T08:00:00Z");
    const v = await hallView(staff.neha, x.room);
    const seat = (i: number) => v.seats.find((s) => s.name === `ZZ TACEC s${i}`)!;
    expect([1, 2, 3].map((i) => seat(i).ticket)).toEqual(["UNI771", own(c.students[1]!), "UNI773"]);
    await save(staff.neha, v, "CLOSE", [[seat(1).seatNo, true, "3001"], [seat(2).seatNo, true, "3002"], [seat(3).seatNo, false]]);
    await signIn(staff.neha);
    const params = { params: Promise.resolve({ examRoomId: x.room }) };
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    for (const slip of ["", "?slip=1"]) {
      const pdf = await (await sheetGet(req(`/api/v1/exam-cell/rooms/${x.room}/sheet${slip}`), params)).arrayBuffer();
      const words = await textOf(new Uint8Array(pdf.slice(0)));
      // The seat stands at its column's right edge, and the number begins the next: they are not read as one.
      const drawn = (await (await (await getDocument({ data: new Uint8Array(pdf) }).promise).getPage(1)).getTextContent()).items.flatMap((i) => ("str" in i && i.str.trim() ? [{ word: i.str, from: i.transform[4] as number, to: (i.transform[4] as number) + i.width }] : []));
      const at = drawn.findIndex((i) => i.word === "Seat");
      expect(drawn[at + 1]!.word).toBe("Seat number");
      expect(drawn[at + 1]!.from - drawn[at]!.to).toBeGreaterThan(6);
      expect(words).toContain("Seat number");
      for (const number of ["UNI771", own(c.students[1]!), "UNI773"]) expect(words).toContain(number);
      expect(words).not.toContain(own(c.students[0]!));
      expect(words).not.toContain(own(c.students[2]!));
    }
    // The slip has no names: whoever types the marks finds its number on their sheet.
    expect((await marksSheet(c.ctx("ctrl"), x.session, c.c1)).rows.map((r) => r.ticket).sort()).toEqual(["UNI771", "UNI773", own(c.students[1]!)]);
    // A case names the student by the number that the hall's papers have.
    const cases = await Promise.all([0, 1].map(async (i) => (await reportMalpractice(c.ctx("ctrl"), x.session, { scheduleId: x.schedule, studentMembershipId: c.students[i]!, note: "ZZ a chit under the answer book" })).id!));
    expect(await Promise.all(cases.map(async (id) => (await unfairCase(c.ctx("ctrl"), id)).hallTicket))).toEqual(["UNI771", own(c.students[1]!)]);
    await signIn(c.ctx("ctrl"));
    expect(await page(SeatingPage({ params: Promise.resolve({ sessionId: x.session, scheduleId: x.schedule }), searchParams: Promise.resolve({}) } as never))).toContain("UNI771");
  }, 60_000);

  it("the seating page counts each hall and keeps the paper's blank answer books", async () => {
    const x = await paper({ students: c.students.slice(0, 3) });
    at("2026-12-01T08:00:00Z");
    await save(staff.neha, await hallView(staff.neha, x.room), "SAVE", [[1, true, "3001", ["S1"]], [3, false]]);
    await db.examForm.create({ data: { schoolId: c.id, sessionId: x.session, studentMembershipId: c.students[3]!, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "REGULAR" }]), eligibilityJson: "{}", eligible: true, noDues: true, status: "APPROVED" } });
    await signIn(c.ctx("ctrl"));
    const open = () => page(SeatingPage({ params: Promise.resolve({ sessionId: x.session, scheduleId: x.schedule }) }));
    let html = await open();
    expect(html).toContain("Present: 1 · Absent: 1 · Not marked: 1");
    expect(html).toContain("Give a seat");
    expect(html).toContain("Not entered yet.");
    expect(html).toContain("Numbers typed in the halls: answer books 1, supplements 1.");
    const books = (seen: string, received: string) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ scheduleId: x.schedule, back: "/exam-cell", seen, received, used: "28", spoilt: "2", left: "18" })) f.set(k, v);
      return saveBooksAction({ ok: false } as never, f);
    };
    expect(await books("", "-1")).toMatchObject({ ok: false });
    expect(await books("", "50")).toMatchObject({ ok: true, message: "Answer books saved." });
    html = await open();
    expect(html).toContain("Received: 50 · Used: 28 · Spoilt: 2 · Left: 18");
    expect(html).toContain("Used, spoilt and left come to 48, but 50 were received.");
    // The same figures again are the same; others from an old page are not written over it.
    expect(await books("", "50")).toMatchObject({ ok: true });
    expect(await books("", "48")).toMatchObject({ ok: false, message: t("examCell.refuseBooksOther") });
    at("2026-12-01T09:00:00Z");
    const { books: had } = await paperHalls(c.ctx("ctrl"), x.schedule);
    await saveBooks(c.ctx("ctrl"), x.schedule, { received: 48, used: 28, spoilt: 2, left: 18 }, had!.at);
    expect(await open()).not.toContain("were received");
    await expect(saveBooks(c.ctx("principal"), x.schedule, { received: 1, used: 1, spoilt: 0, left: 0 }, null)).rejects.toThrow();
    await db.examSession.update({ where: { id: x.session }, data: { status: "PUBLISHED" } });
    expect((await refusalOf(saveBooks(c.ctx("ctrl"), x.schedule, { received: 1, used: 1, spoilt: 0, left: 0 }, null))).key).toBe("examCell.refuseSessionLocked");
    expect((await paperHalls(c.ctx("ctrl"), x.schedule)).canWrite).toBe(false);
  }, 120_000);
});

describe("a case of unfair means", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const kept: string[] = [];
  afterAll(async () => {
    const { deleteStoredFile } = await import("@/lib/storage");
    for (const id of kept) await deleteStoredFile(id);
    await db.uploadTicket.deleteMany({ where: { fileId: { in: kept } } });
  });
  const form = (fields: Record<string, string>, file = false) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    if (file) f.set("file", new File([new Uint8Array(PNG)], "zz-paper.png", { type: "image/png" }));
    return f;
  };
  const act = async (who: ActiveContext, action: (p: never, f: FormData) => Promise<unknown>, fields: Record<string, string>, file = false) => {
    await signIn(who);
    return action({ ok: false } as never, form(fields, file));
  };
  const report = async (who: ActiveContext, x: Paper, student: string, more: object = {}) => (await reportMalpractice(who, x.session, { scheduleId: x.schedule, studentMembershipId: student, note: "ZZ a chit under the answer book", ...more })).id!;
  const step = (who: ActiveContext, id: string, kind: string, onDay: string, text = `ZZ ${kind}`, more: object = {}) => writeUnfair(who, id, unfairWriteSchema.parse({ act: "STEP", kind, onDay, text, ...more }));
  const told = (who: string, titleKey: string) => db.notification.count({ where: { userId: c.user[who]!, titleKey } });
  const open = async (who: ActiveContext, id: string) => (await signIn(who), page(CasePage({ params: Promise.resolve({ malpracticeId: id }) })));
  const student = async (who: ActiveContext) => (await signIn(who), page(StudentExamsPage({ searchParams: Promise.resolve({}) })));

  it("goes from the report to the appeal in dated steps, and the student reads their own and answers", async () => {
    const x = await paper();
    const [ctrl, ctrl2, head, s1] = [c.ctx("ctrl"), c.ctx("ctrl2"), c.ctx("principal"), c.ctx("s1")];
    at("2026-12-01T09:00:00Z");
    // One press opens the case on its own page.
    await expect(act(ctrl, reportMalpracticeAction, { sessionId: x.session, scheduleId: x.schedule, studentMembershipId: c.students[0]!, offenceCode: "CHIT", note: "ZZ a chit under the answer book" })).rejects.toThrow(/NEXT_REDIRECT/);
    const { id } = await db.malpractice.findFirstOrThrow({ where: { sessionId: x.session }, select: { id: true } });
    const number = (await unfairCase(ctrl, id)).number;
    expect(number).toMatch(/^UM\/2026\/\d{3}$/);
    // The same press again is the same case.
    expect(await report(ctrl, x, c.students[0]!, { offenceCode: "CHIT" })).toBe(id);
    expect(await db.malpractice.count({ where: { sessionId: x.session } })).toBe(1);
    // A report is nobody's to read before it is put to the student.
    expect((await myUnfairMeans(s1)).items).toEqual([]);
    expect(await student(s1)).not.toContain("A case of unfair means");
    expect((await refusalOf(writeMyUnfair(s1, { malpracticeId: id, act: "REPLY", text: "ZZ early" }))).status).toBe(undefined);

    // Two days on: what was taken, with its photograph, and the notice.
    at("2026-12-03T09:00:00Z");
    expect(await act(ctrl2, unfairStepAction, { malpracticeId: id, kind: "SEIZED", onDay: "2026-12-01", text: "ZZ one chit", members: "" }, true)).toMatchObject({ ok: true, message: "The step is saved." });
    kept.push(...(await db.malpracticeStep.findMany({ where: { malpracticeId: id, fileId: { not: null } }, select: { fileId: true } })).map((s) => s.fileId!));
    expect(kept.length).toBe(1);
    const before = await told("s1", "examCell.notifyUnfairStudent");
    await step(ctrl2, id, "NOTICE", "2026-12-03", "ZZ say what the chit was");
    await step(ctrl2, id, "NOTICE", "2026-12-03", "ZZ say what the chit was");
    expect(await told("s1", "examCell.notifyUnfairStudent")).toBe(before + 1);
    expect(await act(ctrl2, unfairStepAction, { malpracticeId: id, kind: "HEARING", onDay: "2026-12-07", text: "ZZ at 11 in the exam cell", members: "ZZ Prof Kulkarni, Chair\nZZ Dean" })).toMatchObject({ ok: true });
    await step(ctrl2, id, "OTHER", "2026-12-03", "ZZ the other student was asked as well");

    // The student: the report, the notice, the hearing; nobody named, nor the exam cell's note.
    let html = await student(s1);
    for (const words of ["A case of unfair means", number, "A chit or written notes", "ZZ a chit under the answer book", "Notice to the student · 03/12/2026", "Hearing · 07/12/2026", "ZZ at 11 in the exam cell", "Your reply", "Open the paper"]) expect(html, words).toContain(words);
    const mine = myUnfairMeansSchema.parse(await (await mineGet()).json());
    expect(mine.items).toHaveLength(1);
    for (const never of ["Kulkarni", "ZZ Dean", "the other student", "ZZ TACEC ctrl"]) expect(JSON.stringify(mine) + html, never).not.toContain(never);
    const seized = mine.items[0]!.steps.find((s) => s.kind === "SEIZED")!;
    const file = await fileGet(req(`/api/v1/exam-cell/malpractice/${id}/file?step=${seized.id}`), { params: Promise.resolve({ malpracticeId: id }) });
    expect([file.status, file.headers.get("content-type"), file.headers.get("cache-control")]).toEqual([200, "image/png", "no-store"]);
    expect((await minePost(req("/api/v1/exam-cell/mine/unfair-means", { malpracticeId: id, act: "REPLY", text: "ZZ it was my timetable" }))).status).toBe(200);
    expect((await minePost(req("/api/v1/exam-cell/mine/unfair-means", { malpracticeId: id, act: "REPLY", text: "ZZ it was my timetable" }))).status).toBe(200);
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, kind: "REPLY" } })).toBe(1);

    // Whoever reported it cannot decide it, on the page or at the door; the principal does.
    at("2026-12-08T09:00:00Z");
    html = await open(ctrl, id);
    expect(html).toContain("You reported this case");
    expect(html).toContain("Days since the report: 7");
    expect(html).toContain("Sitting: ZZ Prof Kulkarni (Chair), ZZ Dean");
    expect(html).not.toContain("Not on record");
    expect((await refusalOf(decideMalpractice(ctrl, id, { decision: "NO_ACTION", note: "ZZ mine" }))).key).toBe("examCell.refuseUnfairOwn");
    html = await open(head, id);
    expect(html).toContain("Decide the case");
    expect(await act(head, decideMalpracticeAction, { malpracticeId: id, decision: "CANCEL_PAPER", onDay: "2026-12-08", note: "ZZ the paper is cancelled" })).toMatchObject({ ok: true });
    expect(await db.malpractice.findUnique({ where: { id }, select: { decision: true, decidedByUserId: true } })).toEqual({ decision: "CANCEL_PAPER", decidedByUserId: c.user.principal });

    // The student appeals once, and another person decides it.
    expect(await student(s1)).toContain("Your appeal");
    expect(await act(s1, myUnfairAction, { malpracticeId: id, act: "APPEAL", text: "ZZ please look again" })).toMatchObject({ ok: true, message: "Your appeal is sent." });
    expect((await refusalOf(writeMyUnfair(s1, { malpracticeId: id, act: "APPEAL", text: "ZZ and again" }))).key).toBe("examCell.refuseAppealRunning");
    expect((await refusalOf(decideMalpractice(ctrl2, id, { decision: "WARNING", note: "ZZ lowered", again: true }))).key).toBe("examCell.refuseAppealWaits");
    at("2026-12-10T09:00:00Z");
    expect(await open(ctrl2, id)).toContain("Decide the appeal");
    await decideMalpractice(ctrl2, id, { decision: "WARNING", note: "ZZ lowered", onAppeal: true });
    const v = unfairCaseSchema.parse(await unfairCase(ctrl2, id));
    expect(v).toMatchObject({ decision: "WARNING", decidedOn: "2026-12-10", appealOpen: false, days: 7, missing: [], keptUntil: "2031-12-10" });
    expect(v.steps.map((s) => s.kind)).toEqual(["SEIZED", "NOTICE", "HEARING", "OTHER", "REPLY", "DECISION", "APPEAL", "APPEAL_DECISION"]);
    expect((await myUnfairMeans(s1)).items[0]).toMatchObject({ decision: "WARNING", mayAppeal: false, mayReply: false });

    // The log says that a step was entered, never its words.
    const log = JSON.stringify(await db.auditLog.findMany({ where: { targetId: id }, select: { action: true, meta: true } }));
    expect(log).toContain("exam.malpractice.step");
    expect(log).not.toMatch(/ZZ (a chit|say|it was|at 11|the paper|please|lowered)/);
    // The file the student takes home holds it.
    expect(JSON.stringify(await personExport({ ...s1, role: "STUDENT" }))).toContain("ZZ it was my timetable");
  }, 120_000);

  it("is read by nobody else: the office, another student, a guardian, another college, the assistant", async () => {
    const x = await paper();
    at("2026-12-02T09:00:00Z");
    const id = await report(c.ctx("ctrl"), x, c.students[0]!, { note: "ZZ-SECRET a phone in the sock" });
    await step(c.ctx("ctrl2"), id, "NOTICE", "2026-12-02", "ZZ-SECRET say why");
    const stepId = (await db.malpracticeStep.findFirstOrThrow({ where: { malpracticeId: id } })).id;
    const params = { params: Promise.resolve({ malpracticeId: id }) };
    const mk = async (who: string, role: string) => {
      const u = await db.user.create({ data: { name: `ZZ Hall ${who}`, email: `zz-gap-hall-${who}-${c.stamp}@test.invalid` }, select: { id: true } });
      const m = await db.membership.create({ data: { userId: u.id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } });
      return { ...c.ctx("ctrl"), role, membershipId: m.id, user: { ...c.ctx("ctrl").user, id: u.id } } as ActiveContext;
    };
    const admin = await mk("office", "ADMIN");
    const parent = await mk("parent", "PARENT");
    await db.user.update({ where: { id: c.user.s1! }, data: { isMinor: true } });
    await db.guardianship.create({ data: { parentUserId: parent.user.id, studentMembershipId: c.students[0]!, studentSchoolId: c.id, relation: "PARENT", status: "ACTIVE" } });
    for (const who of [admin, parent, c.ctx("s2"), staff.neha, staff.hod]) {
      await signIn(who);
      const got = [await caseGet(req("/x"), params), await casePost(req("/x", { act: "HOLD", hold: "COURT" }), params), await fileGet(req(`/x?step=${stepId}`), params)];
      for (const r of got) {
        expect([403, 404], `${who.role} ${r.status}`).toContain(r.status);
        expect(await r.text()).not.toContain("ZZ-SECRET");
      }
      const own = await mineGet();
      expect(await own.text(), who.role!).not.toContain("ZZ-SECRET");
      expect(own.status).toBe(who.role === "STUDENT" ? 200 : 403);
    }
    expect((await refusalOf(unfairCase(admin, id))).key).toBe("access.wrongRoleForThisAction");
    // The office sees that there is a case and how it stands; the controller's list leads to it.
    const row = (await sessionView(admin, x.session)).malpractice[0]!;
    expect(row).toMatchObject({ note: "", decision: null, days: 0 });
    await signIn(admin);
    const logistics = () => page(LogisticsPage({ params: Promise.resolve({ sessionId: x.session }), searchParams: Promise.resolve({}) }));
    expect(await logistics()).not.toMatch(/ZZ-SECRET|unfair-means\//);
    await signIn(c.ctx("ctrl"));
    expect(await logistics()).toContain(`/exam-cell/unfair-means/${id}`);
    // The guardian's own reading of the exams says nothing of it.
    expect(JSON.stringify(await myExams({ ...parent, membershipId: null, schoolId: null } as never, c.students[0]!))).not.toMatch(/ZZ-SECRET|unfair/i);
    expect(JSON.stringify(await personExport({ ...parent, role: "PARENT", membershipId: null, schoolId: null }, c.students[0]!))).not.toMatch(/ZZ-SECRET|unfairMeans/);
    expect((await refusalOf(unfairCase(other.ctx("ctrl"), id))).key).toBe("access.thatContentNoLongerExists");
    expect((await refusalOf(unfairFile(other.ctx("s1"), id, stepId))).key).toBe("access.thatContentNoLongerExists");
    const { NEVER_DOORS } = await import("@/lib/assistant/doors");
    for (const d of ["malpractice/{malpracticeId}/steps", "malpractice/{malpracticeId}/file", "mine/unfair-means"]) expect(NEVER_DOORS.some((n) => n.path.test(`/api/v1/exam-cell/${d}`)), d).toBe(true);
  }, 120_000);

  it("is never decided by whoever reported it, though they stand under another role or a joined account", async () => {
    const x = await paper();
    at("2026-12-02T09:00:00Z");
    const own = await report(c.ctx("dual", "EXAM_CONTROLLER"), x, c.students[0]!);
    expect((await refusalOf(decideMalpractice(c.ctx("dual", "PRINCIPAL"), own, { decision: "WARNING", note: "ZZ mine" }))).key).toBe("examCell.refuseUnfairOwn");
    // The account that reported it was since joined into the principal's.
    const joined = await db.user.create({ data: { name: "ZZ Hall joined", email: `zz-gap-hall-joined-${c.stamp}@test.invalid`, mergedIntoUserId: c.user.principal! }, select: { id: true } });
    const id = (await db.malpractice.create({ data: { schoolId: c.id, sessionId: x.session, scheduleId: x.schedule, studentMembershipId: c.students[1]!, note: "ZZ copied", reportedByUserId: joined.id }, select: { id: true } })).id;
    expect((await refusalOf(decideMalpractice(c.ctx("principal"), id, { decision: "WARNING", note: "ZZ mine" }))).key).toBe("examCell.refuseUnfairOwn");
    expect((await unfairCase(c.ctx("principal"), id)).mayDecide).toBe(false);
    // Two others at once: one decision stands, and the student is told once.
    const before = await told("s2", "examCell.notifyMalpractice");
    const both = await Promise.allSettled([decideMalpractice(c.ctx("ctrl"), id, { decision: "WARNING", note: "ZZ one" }), decideMalpractice(c.ctx("ctrl2"), id, { decision: "DEBAR_NEXT", note: "ZZ two" })]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, kind: "DECISION" } })).toBe(1);
    expect(await told("s2", "examCell.notifyMalpractice")).toBe(before + 1);
  }, 60_000);

  it("a wrong step is struck out with its reason, a decision and the student's words never are", async () => {
    const x = await paper();
    at("2026-12-04T09:00:00Z");
    const [ctrl, ctrl2] = [c.ctx("ctrl"), c.ctx("ctrl2")];
    const id = await report(ctrl, x, c.students[0]!);
    // The report is put right by whoever wrote it, until the student has a notice.
    expect((await refusalOf(writeUnfair(ctrl2, id, unfairWriteSchema.parse({ act: "REPORT", offenceCode: "CHIT", note: "ZZ other words" })))).key).toBe("examCell.refuseUnfairNote");
    await writeUnfair(ctrl2, id, unfairWriteSchema.parse({ act: "REPORT", offenceCode: "DEVICE" }));
    await writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "REPORT", offenceCode: "DEVICE", note: "ZZ a phone, not a chit" }));
    // Days: none before the paper, none to come but a hearing's.
    expect(await refusalOf(step(ctrl, id, "NOTICE", "2026-11-30"))).toMatchObject({ key: "examCell.refuseUnfairDay", vars: { date: "01/12/2026" } });
    expect((await refusalOf(step(ctrl, id, "NOTICE", "2026-12-05"))).key).toBe("examCell.refuseUnfairDayToCome");
    await step(ctrl, id, "NOTICE", "2026-12-04");
    expect((await refusalOf(writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "REPORT", offenceCode: "CHIT" })))).key).toBe("examCell.refuseUnfairReport");
    await writeMyUnfair(c.ctx("s1"), { malpracticeId: id, act: "REPLY", text: "ZZ it was off" });
    const ofKind = async (kind: string) => (await db.malpracticeStep.findFirstOrThrow({ where: { malpracticeId: id, kind } })).id;
    expect((await refusalOf(writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: await ofKind("REPLY"), reason: "ZZ no" })))).key).toBe("examCell.refuseStrikeStudent");
    await step(ctrl, id, "SEIZED", "2026-12-04", "ZZ a watch");
    expect(await act(ctrl, unfairStrikeAction, { malpracticeId: id, stepId: await ofKind("SEIZED"), reason: "ZZ another student's watch" })).toMatchObject({ ok: true });
    expect(await open(ctrl2, id)).toContain("Struck out on 04/12/2026 by ZZ TACEC ctrl: ZZ another student's watch");
    expect(JSON.stringify(await myUnfairMeans(c.ctx("s1")))).not.toContain("ZZ a watch");
    // The notice struck out after the student has answered it: their own words stay theirs to read, and the report stays as they read it.
    await writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: await ofKind("NOTICE"), reason: "ZZ the wrong day" }));
    expect((await myUnfairMeans(c.ctx("s1"))).items.find((i) => i.id === id)).toMatchObject({ note: "ZZ a phone, not a chit", mayReply: true, steps: [{ kind: "REPLY", text: "ZZ it was off" }] });
    expect((await refusalOf(writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "REPORT", note: "ZZ other words" })))).key).toBe("examCell.refuseUnfairReport");
    await step(ctrl, id, "NOTICE", "2026-12-04", "ZZ the notice again");
    // Decided without a hearing: allowed, and said.
    expect(await open(ctrl2, id)).toContain("Not on record: Hearing.");
    at("2026-12-05T09:00:00Z");
    await decideMalpractice(ctrl2, id, { decision: "DEBAR_NEXT", note: "ZZ slip of the hand" });
    expect((await refusalOf(writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: await ofKind("DECISION"), reason: "ZZ no" })))).key).toBe("examCell.refuseStrikeDecision");
    expect((await refusalOf(writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: (await db.malpracticeStep.findFirstOrThrow({ where: { malpracticeId: id, kind: "NOTICE", struckAt: null } })).id, reason: "ZZ no" })))).key).toBe("examCell.refuseStrikeDecided");
    expect((await refusalOf(decideMalpractice(ctrl2, id, { decision: "WARNING", note: "ZZ meant this" }))).key).toBe("examCell.refuseDecided");
    await decideMalpractice(ctrl2, id, { decision: "WARNING", note: "ZZ meant this", again: true });
    expect((await unfairCase(ctrl, id)).steps.filter((s) => s.kind === "DECISION").map((s) => s.decision)).toEqual(["DEBAR_NEXT", "WARNING"]);
    // Results published before a decision: the page says what is to be done.
    await db.resultRun.create({ data: { schoolId: c.id, sessionId: x.session, number: 1, status: "PUBLISHED", computedAt: new Date("2026-12-04T10:00:00Z"), publishedAt: new Date("2026-12-04T11:00:00Z"), computedByUserId: c.user.ctrl! } });
    expect(await open(ctrl2, id)).toContain("compute the results again");
  }, 90_000);

  it("one case stands undecided for a paper, and each has a number of its own that is never given again", async () => {
    const x = await paper();
    at("2026-12-02T09:00:00Z");
    const two = await Promise.allSettled([report(c.ctx("ctrl"), x, c.students[0]!, { note: "ZZ from one" }), report(c.ctx("ctrl2"), x, c.students[0]!, { note: "ZZ from two" })]);
    expect(two.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const more = await Promise.all(c.students.slice(1).map((s) => report(c.ctx("ctrl"), x, s)));
    const numbers = (await db.malpractice.findMany({ where: { schoolId: c.id, number: { not: null } }, select: { number: true } })).map((r) => r.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(more.length).toBe(3);
    // One from before there were numbers gets its own when it is opened, of the year it was reported in, and keeps it.
    const old = (await db.malpractice.create({ data: { schoolId: c.id, sessionId: x.session, scheduleId: x.schedule, studentMembershipId: c.students[0]!, note: "ZZ old", reportedByUserId: c.user.ctrl!, createdAt: new Date("2025-12-31T19:00:00Z"), decision: "WARNING", decisionNote: "ZZ old words", decidedByUserId: c.user.ctrl2!, decidedAt: new Date("2026-01-04T05:00:00Z") }, select: { id: true } })).id;
    // 19:00 in Greenwich is the first of January in the college.
    const v = await unfairCase(c.ctx("principal"), old);
    expect(v.number).toMatch(/^UM\/2026\//);
    expect(numbers).not.toContain(v.number);
    expect(v.steps).toMatchObject([{ kind: "DECISION", onDay: "2026-01-04", text: "ZZ old words" }]);
    expect((await unfairCase(c.ctx("principal"), old)).number).toBe(v.number);

    // Another decision in its place: the first keeps its own day and words, and the days run to it.
    await decideMalpractice(c.ctx("principal"), old, { decision: "NO_ACTION", note: "ZZ new words", again: true });
    const after = await unfairCase(c.ctx("principal"), old);
    expect(after.steps.map((s) => [s.kind, s.onDay, s.decision, s.text, s.by])).toEqual([["DECISION", "2026-01-04", "WARNING", "ZZ old words", "ZZ TACEC ctrl2"], ["DECISION", "2026-12-02", "NO_ACTION", "ZZ new words", "ZZ TACEC principal"]]);
    expect(after).toMatchObject({ decision: "NO_ACTION", decidedOn: "2026-12-02", days: 3 });
    // The old words were not written for the student, and stand beside no other decision in the session's list.
    const theirs = JSON.stringify((await myUnfairMeans(c.ctx("s1"))).items.find((i) => i.id === old));
    expect(theirs).toContain("ZZ new words");
    expect(theirs).not.toContain("ZZ old words");
    expect((await sessionView(c.ctx("ctrl"), x.session)).malpractice.find((m) => m.id === old)).toMatchObject({ decision: "NO_ACTION", decisionNote: null });
  }, 60_000);

  it("the squad's visit opens a case for each student it names in one press; where it names nobody the controller does", async () => {
    const x = await paper();
    at("2026-12-01T06:00:00Z");
    await db.membership.update({ where: { id: staff.ravi.membershipId! }, data: { dutiesJson: JSON.stringify(["EXAM_SQUAD"]) } });
    const squad = { ...staff.ravi, duties: ["EXAM_SQUAD"] } as ActiveContext;
    const visit = { scheduleId: x.schedule, examRoomId: x.room, members: "ZZ Ravi", flagged: true, note: "ZZ chits in the third row" };
    const desk = examSquadDeskSchema.parse(await examSquadDesk(squad));
    expect(desk.papers.find((p) => p.scheduleId === x.schedule)!.halls[0]!.seats).toHaveLength(4);
    // A name that is not in the hall takes the visit back with it.
    expect((await refusalOf(recordSquadVisit(squad, { ...visit, studentMembershipIds: [other.students[0]!] }))).key).toBe("duties.examSquad.refuseNotInHall");
    expect((await refusalOf(recordSquadVisit(squad, { ...visit, flagged: false, studentMembershipIds: [c.students[0]!] }))).key).toBe("duties.examSquad.refuseNamedClear");
    expect(await db.examSquadVisit.count({ where: { scheduleId: x.schedule } })).toBe(0);
    await recordSquadVisit(squad, { ...visit, studentMembershipIds: [c.students[0]!, c.students[1]!, c.students[0]!] });
    const cases = await db.malpractice.findMany({ where: { sessionId: x.session }, select: { id: true, number: true, note: true, reportedByUserId: true, squadVisitId: true } });
    expect(cases).toHaveLength(2);
    expect(cases.every((m) => m.number && m.note === visit.note && m.reportedByUserId === squad.user.id && m.squadVisitId)).toBe(true);
    // The controller did not report it, and decides it.
    expect(await unfairCase(c.ctx("ctrl"), cases[0]!.id)).toMatchObject({ bySquad: true, reportedBy: "ZZ Hall ravi", mayDecide: true });

    // The visit's note is now the report of two cases: the office and the rest of the squad read that there are cases, not the note.
    const noteFor = async (who: ActiveContext) => (await examSquadDesk(who)).visits.find((v) => v.scheduleId === x.schedule);
    await db.membership.update({ where: { id: staff.neha.membershipId! }, data: { dutiesJson: JSON.stringify(["EXAM_SQUAD"]) } });
    for (const who of [{ ...c.ctx("principal"), role: "ADMIN" } as ActiveContext, { ...staff.neha, duties: ["EXAM_SQUAD"] } as ActiveContext]) expect(await noteFor(who)).toMatchObject({ note: "", cases: 2, flagged: true });
    for (const who of [squad, c.ctx("ctrl"), c.ctx("principal")]) expect((await noteFor(who))!.note).toBe(visit.note);
    await db.membership.update({ where: { id: staff.neha.membershipId! }, data: { dutiesJson: "[]" } });

    // A visit that named nobody: the controller chooses among the hall's seats, once.
    await recordSquadVisit(squad, { ...visit, note: "ZZ a voice from the back" });
    await signIn(c.ctx("ctrl"));
    const html = await page(SquadPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Student it was found on");
    expect(html).toContain("Cases opened: 2");
    const { id: visitId } = await db.examSquadVisit.findFirstOrThrow({ where: { scheduleId: x.schedule, note: "ZZ a voice from the back" }, select: { id: true } });
    const press = () => act(c.ctx("ctrl"), reportMalpracticeAction, { squadVisitId: visitId, sessionId: x.session, scheduleId: x.schedule, studentMembershipId: c.students[2]!, note: "" });
    await expect(press()).rejects.toThrow(/NEXT_REDIRECT/);
    await expect(press()).rejects.toThrow(/NEXT_REDIRECT/);
    const made = await db.malpractice.findMany({ where: { squadVisitId: visitId }, select: { note: true, reportedByUserId: true } });
    expect(made).toEqual([{ note: "ZZ a voice from the back", reportedByUserId: squad.user.id }]);
    // The squad reads how a case stands and no word of it.
    expect((await examSquadDesk(squad)).cases.filter((k) => cases.some((m) => m.id === k.id)).every((k) => !("note" in k) && !k.decided)).toBe(true);
    await db.membership.update({ where: { id: staff.ravi.membershipId! }, data: { dutiesJson: "[]" } });
  }, 90_000);

  it("five years after the last decision its words, steps and papers go, and its number and decision stay", async () => {
    const x = await paper();
    at("2026-12-02T09:00:00Z");
    const [gone, asked, appealed, undecided] = [await report(c.ctx("ctrl"), x, c.students[0]!), await report(c.ctx("ctrl"), x, c.students[1]!), await report(c.ctx("ctrl"), x, c.students[2]!), await report(c.ctx("ctrl"), x, c.students[3]!)];
    await act(c.ctx("ctrl2"), unfairStepAction, { malpracticeId: gone, kind: "SEIZED", onDay: "2026-12-02", text: "ZZ a chit", members: "" }, true);
    const fileId = (await db.malpracticeStep.findFirstOrThrow({ where: { malpracticeId: gone } })).fileId!;
    kept.push(fileId);
    expect(await readStoredFile(fileId)).not.toBeNull();
    for (const id of [gone, asked, appealed]) await decideMalpractice(c.ctx("ctrl2"), id, { decision: "CANCEL_PAPER", note: "ZZ cancelled" });
    expect(await act(c.ctx("ctrl2"), unfairHoldAction, { malpracticeId: asked, hold: "COURT" })).toMatchObject({ ok: true });
    await writeMyUnfair(c.ctx("s3"), { malpracticeId: appealed, act: "APPEAL", text: "ZZ look again" });
    const number = (await unfairCase(c.ctx("ctrl"), gone)).number;
    vi.useRealTimers();
    const of = { schoolIds: [c.id] };
    const mine = async () => (await db.malpractice.findMany({ where: { id: { in: [gone, asked, appealed, undecided] }, note: "" }, select: { id: true } })).map((r) => r.id);
    // The last day of the five years, in the college, and the day after.
    await emptyOldUnfairCases(new Date("2031-12-02T18:00:00Z"), 5, of);
    expect(await mine()).toEqual([]);
    const night = new Date("2031-12-02T19:00:00Z");
    expect(await oldUnfairCases(night, 5, of)).toBeGreaterThan(0);
    expect((await emptyOldUnfairCases(night, 5, of)).failed).toBe(0);
    expect(await mine()).toEqual([gone]);
    expect(await db.malpractice.findUnique({ where: { id: gone }, select: { number: true, decision: true, decisionNote: true, note: true } })).toEqual({ number, decision: "CANCEL_PAPER", decisionNote: null, note: "" });
    expect(await db.malpracticeStep.count({ where: { malpracticeId: gone } })).toBe(0);
    expect(await db.auditLog.count({ where: { targetId: gone } })).toBe(0);
    expect(await readStoredFile(fileId)).toBeNull();
    expect((await emptyOldUnfairCases(night, 5, of)).cases).toBe(0);
    const html = await open(c.ctx("ctrl2"), gone);
    expect(html).toContain("were deleted when its years were over");
    expect(html).not.toContain("Enter a step");
    expect((await refusalOf(writeUnfair(c.ctx("ctrl2"), gone, unfairWriteSchema.parse({ act: "STEP", kind: "OTHER", onDay: "2026-12-03", text: "ZZ late" })))).key).toBe("examCell.refuseUnfairEmptied");
  }, 90_000);

  it("a visit naming a student whose case is open is entered on that case once, and its words stand nowhere else", async () => {
    const x = await paper();
    const [ctrl, s1] = [c.ctx("ctrl"), c.ctx("s1")];
    at("2026-12-01T06:00:00Z");
    const id = await report(ctrl, x, c.students[0]!, { note: "ZZ first report" });
    for (const who of ["ravi", "neha"] as const) await db.membership.update({ where: { id: staff[who].membershipId! }, data: { dutiesJson: JSON.stringify(["EXAM_SQUAD"]) } });
    const [ravi, neha] = [staff.ravi, staff.neha].map((who) => ({ ...who, duties: ["EXAM_SQUAD"] }) as ActiveContext) as [ActiveContext, ActiveContext];
    const admin = { ...c.ctx("principal"), role: "ADMIN" } as ActiveContext;
    const words = "ZZ notes on the thigh";
    const visit = { scheduleId: x.schedule, examRoomId: x.room, members: "ZZ Ravi", flagged: true, note: words, studentMembershipIds: [c.students[0]!] };
    const before = await told("ctrl", "duties.examSquad.notifyFlagged");
    const first = await recordSquadVisit(ravi, visit);
    at("2026-12-01T06:00:20Z");
    expect((await recordSquadVisit(ravi, visit)).id, "the same visit sent twice").toBe(first.id);
    expect(await told("ctrl", "duties.examSquad.notifyFlagged")).toBe(before + 1);
    expect(await db.notification.findFirst({ where: { userId: c.user.ctrl!, titleKey: "duties.examSquad.notifyFlagged" }, orderBy: { createdAt: "desc" }, select: { url: true } })).toEqual({ url: `/exam-cell/unfair-means/${id}` });
    expect(await db.malpractice.count({ where: { sessionId: x.session } })).toBe(1);
    expect(await db.malpracticeStep.findMany({ where: { malpracticeId: id }, select: { kind: true, onDay: true, text: true, byUserId: true } })).toEqual([{ kind: "OTHER", onDay: "2026-12-01", text: words, byUserId: ravi.user.id }]);
    // Who reads the case reads it there, under its number; for everybody else the desk says where it stands, without one.
    const { number } = await unfairCase(ctrl, id);
    for (const [who, numbers] of [[admin, []], [neha, []], [ravi, []], [ctrl, [number]], [c.ctx("principal"), [number]]] as const) {
      const desk = examSquadDeskSchema.parse(await examSquadDesk(who));
      expect(JSON.stringify(desk), who.role!).not.toContain(words);
      expect(desk.visits.find((v) => v.id === first.id), who.role!).toMatchObject({ note: "", cases: 0, onCase: { numbers } });
    }
    const squadPage = async (who: ActiveContext) => (await signIn(who), page(SquadPage({ searchParams: Promise.resolve({}) })));
    expect(await squadPage(ravi)).toContain(t("duties.examSquad.visitOnCase"));
    expect(await squadPage(ctrl)).toContain(t("duties.examSquad.visitOnCaseNumber", { numbers: number }));
    expect(await open(ctrl, id)).toContain(words);
    await step(ctrl, id, "NOTICE", "2026-12-01");
    expect(JSON.stringify(await myUnfairMeans(s1)), "the exam cell's own").not.toContain(words);

    // One with an open case and one without, in one visit: a new case with the report, and a step on the open one.
    at("2026-12-01T06:20:00Z");
    const both = await recordSquadVisit(ravi, { ...visit, note: "ZZ two of them", studentMembershipIds: [c.students[0]!, c.students[1]!] });
    expect(await db.malpractice.findMany({ where: { squadVisitId: both.id }, select: { studentMembershipId: true, note: true } })).toEqual([{ studentMembershipId: c.students[1]!, note: "ZZ two of them" }]);
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, text: "ZZ two of them" } })).toBe(1);
    for (const who of [admin, neha]) expect(JSON.stringify(await examSquadDesk(who))).not.toContain("ZZ two of them");

    // The same words on the same student later in the paper are a second visit, not the first sent again.
    at("2026-12-01T06:30:00Z");
    const later = await recordSquadVisit(ravi, visit);
    expect(later.id, "a second visit in the same words").not.toBe(first.id);
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, text: words } })).toBe(2);

    // A visit that named nobody, and the controller finds it was the same student: entered on the open case, one press or two.
    at("2026-12-01T06:40:00Z");
    const nobody = await recordSquadVisit(ravi, { ...visit, note: "ZZ a voice again", studentMembershipIds: [] });
    const from = () => reportMalpractice(ctrl, x.session, { scheduleId: x.schedule, studentMembershipId: c.students[0]!, note: "", squadVisitId: nobody.id });
    expect((await from()).id).toBe(id);
    expect((await from()).id).toBe(id);
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, text: "ZZ a voice again", byUserId: ravi.user.id } })).toBe(1);
    expect((await examSquadDesk(ctrl)).visits.find((v) => v.id === nobody.id)).not.toHaveProperty("seats");
    for (const who of ["ravi", "neha"] as const) await db.membership.update({ where: { id: staff[who].membershipId! }, data: { dutiesJson: "[]" } });

    // After its years nothing of the words is left.
    await decideMalpractice(c.ctx("ctrl2"), id, { decision: "WARNING", note: "ZZ warned" });
    vi.useRealTimers();
    await emptyOldUnfairCases(new Date("2031-12-03T19:00:00Z"), 5, { schoolIds: [c.id] });
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id } })).toBe(0);
    expect((await db.examSquadVisit.findMany({ where: { id: { in: [first.id, nobody.id] } }, select: { note: true } })).map((v) => v.note)).toEqual(["", ""]);
  }, 120_000);

  it("a visit struck off the wrong student's case is offered again, and opens the right one's in its words", async () => {
    const x = await paper();
    const ctrl = c.ctx("ctrl");
    at("2026-12-01T06:00:00Z");
    const id = await report(ctrl, x, c.students[0]!);
    await db.membership.update({ where: { id: staff.ravi.membershipId! }, data: { dutiesJson: JSON.stringify(["EXAM_SQUAD"]) } });
    const squad = { ...staff.ravi, duties: ["EXAM_SQUAD"] } as ActiveContext;
    const seen = async (visitId: string) => (await examSquadDesk(ctrl)).visits.find((v) => v.id === visitId)!;
    const visit = async (iso: string, note: string) => {
      at(iso);
      const made = await recordSquadVisit(squad, { scheduleId: x.schedule, examRoomId: x.room, members: "ZZ Ravi", flagged: true, note, studentMembershipIds: [c.students[0]!] });
      expect(await seen(made.id)).toMatchObject({ onCase: { numbers: [expect.any(String)] } });
      expect(await seen(made.id)).not.toHaveProperty("seats");
      const step = await db.malpracticeStep.findFirstOrThrow({ where: { malpracticeId: id, kind: "OTHER", text: note }, select: { id: true } });
      await writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: step.id, reason: "ZZ it was the next seat", otherStudent: true }));
      expect(await seen(made.id)).not.toHaveProperty("onCase");
      expect((await seen(made.id)).seats).toHaveLength(4);
      return made.id;
    };
    const from = async (visitId: string, student: string) => (await reportMalpractice(ctrl, x.session, { scheduleId: x.schedule, studentMembershipId: student, note: "", squadVisitId: visitId })).id!;
    const first = await visit("2026-12-01T06:10:00Z", "ZZ a book under the seat");
    const right = await from(first, c.students[1]!);
    expect(right).not.toBe(id);
    expect(await from(first, c.students[1]!), "pressed twice").toBe(right);
    expect(await db.malpractice.findUniqueOrThrow({ where: { id: right }, select: { note: true, studentMembershipId: true, reportedByUserId: true } })).toEqual({ note: "ZZ a book under the seat", studentMembershipId: c.students[1], reportedByUserId: squad.user.id });
    expect(await seen(first)).toMatchObject({ cases: 1 });
    // Struck off by mistake: entered on the same student's case again, and once.
    const second = await visit("2026-12-01T06:40:00Z", "ZZ a phone in the sleeve");
    for (let press = 0; press < 2; press += 1) expect(await from(second, c.students[0]!)).toBe(id);
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, text: "ZZ a phone in the sleeve", struckAt: null } })).toBe(1);
    expect(await seen(second)).toHaveProperty("onCase");
    await db.membership.update({ where: { id: staff.ravi.membershipId! }, data: { dutiesJson: "[]" } });
  }, 120_000);

  it("a visit that is refused keeps what was typed, and says what is wrong at its box", async () => {
    const x = await paper();
    at("2026-12-01T06:00:00Z");
    await db.membership.update({ where: { id: staff.ravi.membershipId! }, data: { dutiesJson: JSON.stringify(["EXAM_SQUAD"]) } });
    const typed = { hall: `${x.schedule}|${x.room}`, members: "ZZ Ravi, ZZ Neha", flagged: "on", note: "" };
    expect(await act(staff.ravi, squadVisitAction as never, typed)).toMatchObject({ ok: false, field: "note", message: t("duties.examSquad.refuseNeedNote"), values: { hall: typed.hall, members: typed.members } });
    expect(await db.examSquadVisit.count({ where: { scheduleId: x.schedule } })).toBe(0);
    expect(await act(staff.ravi, squadVisitAction as never, { ...typed, note: "ZZ chits under a seat" })).toMatchObject({ ok: true, message: t("duties.examSquad.visitSaved") });
    expect(await db.examSquadVisit.count({ where: { scheduleId: x.schedule } })).toBe(1);
    await db.membership.update({ where: { id: staff.ravi.membershipId! }, data: { dutiesJson: "[]" } });
  }, 60_000);

  it("a student whose accounts were joined keeps their own words, and the case, as theirs", async () => {
    const x = await paper();
    at("2026-12-02T09:00:00Z");
    const [ctrl, s1] = [c.ctx("ctrl"), c.ctx("s1")];
    const id = await report(ctrl, x, c.students[0]!);
    await step(ctrl, id, "NOTICE", "2026-12-02");
    await writeMyUnfair(s1, { malpracticeId: id, act: "REPLY", text: "ZZ my own words" });
    // What the joining leaves: the membership on the kept account, the old one's id on what it wrote (account-merge.ts).
    const old = await db.user.create({ data: { name: "ZZ Hall before", email: `zz-gap-hall-before-${c.stamp}@test.invalid`, mergedIntoUserId: c.user.s1! }, select: { id: true } });
    await db.malpracticeStep.updateMany({ where: { malpracticeId: id, kind: "REPLY" }, data: { byUserId: old.id } });
    const reply = (await unfairCase(ctrl, id)).steps.find((s) => s.kind === "REPLY")!;
    expect(reply.mayStrike, "the student's own words may be struck").toBe(false);
    expect((await refusalOf(writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: reply.id, reason: "ZZ no" })))).key).toBe("examCell.refuseStrikeStudent");
    await writeMyUnfair(s1, { malpracticeId: id, act: "REPLY", text: "ZZ my own words" });
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, kind: "REPLY" } }), "the same words sent again").toBe(1);
    const notice = await db.malpracticeStep.findFirstOrThrow({ where: { malpracticeId: id, kind: "NOTICE" }, select: { id: true } });
    await writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: notice.id, reason: "ZZ the wrong day" }));
    expect((await myUnfairMeans(s1)).items.find((i) => i.id === id), "the case after the notice is struck").toMatchObject({ mayReply: true, steps: [{ kind: "REPLY" }] });

    // Whoever decided under the old account and presses again is one person too.
    await decideMalpractice(c.ctx("ctrl2"), id, { decision: "WARNING", note: "ZZ warned" });
    const oldCtrl = await db.user.create({ data: { name: "ZZ Hall before ctrl", email: `zz-gap-hall-beforectrl-${c.stamp}@test.invalid`, mergedIntoUserId: c.user.ctrl2! }, select: { id: true } });
    await db.malpractice.update({ where: { id }, data: { decidedByUserId: oldCtrl.id } });
    await decideMalpractice(c.ctx("ctrl2"), id, { decision: "WARNING", note: "ZZ warned" });
    expect(await db.malpracticeStep.count({ where: { malpracticeId: id, kind: "DECISION" } })).toBe(1);
  }, 90_000);

  it("the office's log says nothing of a case; the principal's does", async () => {
    const x = await paper();
    at("2026-12-02T09:00:00Z");
    const ctrl = c.ctx("ctrl");
    const id = await report(ctrl, x, c.students[0]!, { offenceCode: "IMPERSONATION" });
    await step(ctrl, id, "NOTICE", "2026-12-02");
    await writeMyUnfair(c.ctx("s1"), { malpracticeId: id, act: "REPLY", text: "ZZ a reply" });
    await writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "HOLD", hold: "POLICE" }));
    const u = await db.user.create({ data: { name: "ZZ Hall log office", email: `zz-gap-hall-logoffice-${c.stamp}@test.invalid` }, select: { id: true } });
    const m = await db.membership.create({ data: { userId: u.id, schoolId: c.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
    const admin = { ...ctrl, role: "ADMIN", membershipId: m.id, user: { ...ctrl.user, id: u.id } } as ActiveContext;
    const log = async (who: ActiveContext) => (await signIn(who), (await listAudit(who, { take: 500 })).filter((r) => r.targetId === id).map((r) => `${r.action} by ${r.actorName} ${JSON.stringify(r.meta)}`));
    expect(await log(admin), "the office's safety centre").toEqual([]);
    expect(await log(c.ctx("principal"))).toHaveLength(4);

    // Nor what the student is accused of, on the session's page or its door: that there is a case, and how it stands.
    const row = async (who: ActiveContext) => (await sessionView(who, x.session)).malpractice.map((m) => [m.studentName, m.note, m.offenceCode, m.decision]);
    expect(await row(admin)).toEqual([["ZZ TACEC s1", "", null, null]]);
    expect((await row(ctrl))[0]![2]).toBe("IMPERSONATION");
    await signIn(admin);
    // The form's own list of offences is the controller's alone.
    const html = await page(LogisticsPage({ params: Promise.resolve({ sessionId: x.session }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Waits for a decision");
    expect(html).not.toContain("Somebody else sat the paper");
  }, 90_000);

  it("a case nobody but its reporter could decide is taken, says so, and the office is told once", async () => {
    const small = await makeCollege("GapHallC", { students: 2 });
    try {
      const office = await db.user.create({ data: { name: "ZZ Hall small office", email: `zz-gap-hall-smalloffice-${small.stamp}@test.invalid` }, select: { id: true } });
      await db.membership.create({ data: { userId: office.id, schoolId: small.id, role: "ADMIN", status: "ACTIVE" } });
      const away = (ids: string[], leftAt: Date | null) => db.membership.updateMany({ where: { id: { in: ids } }, data: { leftAt } });
      const others = [small.member["ctrl:EXAM_CONTROLLER"]!, small.member["ctrl2:EXAM_CONTROLLER"]!, small.member["principal:PRINCIPAL"]!];
      await away(others, new Date("2026-11-01T00:00:00Z"));
      at("2026-12-01T06:00:00Z");
      const session = await small.session("ZZ Small");
      const schedule = (await db.examSchedule.create({ data: { schoolId: small.id, sessionId: session, courseId: small.c1, courseCode: "ZHC", courseName: "ZZ Mechanics", at: new Date(DAY), durationMin: 180 }, select: { id: true } })).id;
      const asked = () => db.notification.findMany({ where: { userId: office.id }, select: { titleKey: true, title: true, body: true, url: true } });
      // One person with both posts reports it.
      const dual = small.ctx("dual", "EXAM_CONTROLLER");
      const press = () => reportMalpractice(dual, session, { scheduleId: schedule, studentMembershipId: small.students[0]!, note: "ZZ a chit" });
      const made = await press();
      expect(made).toMatchObject({ ok: true, nobodyDecides: true });
      expect(await press()).toMatchObject({ id: made.id, nobodyDecides: true });
      const told = await asked();
      expect(told).toMatchObject([{ titleKey: "examCell.notifyUnfairNobody", url: "/admin/people" }]);
      expect(JSON.stringify(told)).not.toContain("ZZ TACEC s1");
      const nobody = t("examCell.refuseUnfairNobody");
      for (const role of ["EXAM_CONTROLLER", "PRINCIPAL"]) {
        expect((await refusalOf(decideMalpractice(small.ctx("dual", role), made.id!, { decision: "WARNING", note: "ZZ mine" }))).key).toBe("examCell.refuseUnfairNobody");
        await signIn(small.ctx("dual", role));
        const html = await page(CasePage({ params: Promise.resolve({ malpracticeId: made.id! }) }));
        expect(html, role).toContain(nobody);
        expect(html, role).not.toContain(t("examCell.refuseUnfairOwn"));
      }
      // A second controller comes: the case has somebody, and the reporter is sent to them.
      await away([small.member["ctrl2:EXAM_CONTROLLER"]!], null);
      expect(await unfairCase(dual, made.id!)).toMatchObject({ mayDecide: false, nobodyDecides: false });
      expect((await refusalOf(decideMalpractice(dual, made.id!, { decision: "WARNING", note: "ZZ mine" }))).key).toBe("examCell.refuseUnfairOwn");
      expect(await reportMalpractice(dual, session, { scheduleId: schedule, studentMembershipId: small.students[1]!, note: "ZZ another" })).not.toHaveProperty("nobodyDecides");
      expect(await asked()).toHaveLength(1);
      await decideMalpractice(small.ctx("ctrl2"), made.id!, { decision: "WARNING", note: "ZZ warned" });

      // The squad's visit at a college with a principal and no controller is told to the principal; with neither, the office is asked.
      const both = [small.member["dual:EXAM_CONTROLLER"]!, small.member["dual:PRINCIPAL"]!];
      await away([...both, small.member["ctrl2:EXAM_CONTROLLER"]!], new Date("2026-11-01T00:00:00Z"));
      await away([small.member["principal:PRINCIPAL"]!], null);
      const room = (await db.examRoom.create({ data: { schoolId: small.id, sessionId: session, scheduleId: schedule, name: "ZZ Hall", capacity: 10 }, select: { id: true } })).id;
      await buildSeating(small.ctx("ctrl2"), session, schedule);
      const member = await db.membership.create({ data: { userId: small.user.ctrl!, schoolId: small.id, role: "FACULTY", status: "ACTIVE", dutiesJson: JSON.stringify(["EXAM_SQUAD"]) }, select: { id: true } });
      const squad = { ...small.ctx("ctrl"), role: "FACULTY", membershipId: member.id, duties: ["EXAM_SQUAD"] } as ActiveContext;
      const visit = { scheduleId: schedule, examRoomId: room, members: "ZZ Ravi", flagged: true, note: "ZZ a chit", studentMembershipIds: [small.students[0]!] };
      await recordSquadVisit(squad, visit);
      expect(await db.notification.count({ where: { userId: small.user.principal!, titleKey: "duties.examSquad.notifyFlagged" } })).toBe(1);
      expect(await asked()).toHaveLength(1);
      await db.malpractice.updateMany({ where: { schoolId: small.id }, data: { decision: "WARNING", decidedAt: new Date() } });
      await away([small.member["principal:PRINCIPAL"]!], new Date("2026-11-01T00:00:00Z"));
      await recordSquadVisit(squad, { ...visit, note: "ZZ a chit again" });
      expect(await asked()).toHaveLength(2);
    } finally {
      await small.drop();
    }
  }, 120_000);

  it("a hearing taken back is said to be off, not to be read and answered", async () => {
    const x = await paper();
    at("2026-12-02T09:00:00Z");
    const [ctrl, s2] = [c.ctx("ctrl"), c.ctx("s2")];
    const id = await report(ctrl, x, c.students[1]!);
    const last = async () => (await db.notification.findMany({ where: { userId: c.user.s2! }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { titleKey: true, bodyKey: true, title: true, body: true } })).at(-1);
    const count = () => told("s2", "examCell.notifyUnfairStudent");
    const before = await count();
    await step(ctrl, id, "HEARING", "2026-12-07", "ZZ at 11");
    const strike = async (onDay: string) => writeUnfair(ctrl, id, unfairWriteSchema.parse({ act: "STRIKE", stepId: (await db.malpracticeStep.findFirstOrThrow({ where: { malpracticeId: id, kind: "HEARING", onDay } })).id, reason: "ZZ the wrong day" }));
    await strike("2026-12-07");
    expect((await myUnfairMeans(s2)).items.filter((i) => i.id === id)).toEqual([]);
    expect(await count(), "told to open My exams to read it and to reply, twice").toBe(before + 1);
    expect(await told("s2", "examCell.notifyUnfairHearingOff")).toBe(1);
    expect((await last())!.body).toBe(t("examCell.notifyUnfairHearingOffBody"));
    // One whose day is past was held or missed: nobody is told not to come for it.
    await step(ctrl, id, "HEARING", "2026-12-01", "ZZ yesterday");
    await strike("2026-12-01");
    expect(await told("s2", "examCell.notifyUnfairHearingOff")).toBe(2);
    expect((await last())!.body).not.toContain("Do not come");
  }, 60_000);

  it("its words are the exam cell's in every language: a hearing beside a notice, one word for a seat, one name for the cell", () => {
    const hearing = { en: /hearing/, hi: /सुनवाई/, mr: /सुनावणी/ } as const;
    for (const code of ["en", "hi", "mr"] as const) {
      const say = translator(code);
      for (const key of ["examCell.unfairReportHint", "examCell.unfairFixHint"] as const) expect(say(key), `${code} ${key}`).toMatch(hearing[code]);
    }
    const [en, mr, hi] = [translator("en"), translator("mr"), translator("hi")];
    // The desk sends the seats from the paper's day, so the sentence cannot say that nobody has one.
    expect(en("duties.examSquad.noSeats")).toMatch(/from the day of its paper/);
    for (const said of [mr("examCell.unfairHallLine", { room: "A", seat: 5 }), mr("duties.examSquad.seatOf", { seat: 5, name: "ZZ" }), mr("duties.examSquad.noSeats"), mr("duties.examSquad.refuseNotInHall")]) expect(said).not.toMatch(/आसन/);
    expect(mr("duties.examSquad.seatOf", { seat: 5, name: "ZZ" })).toContain(mr("examCell.seatNo", { seat: 5 }));
    for (const said of [hi("duties.examSquad.casesBody"), hi("duties.examSquad.noPapersBody"), hi("examCell.refuseFormAttendAgain", { courses: "ZZ" })]) expect(said).not.toContain("प्रकोष्ठ");
  });
});

/** The words of a PDF, page after page. */
async function textOf(bytes: Uint8Array): Promise<string> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: bytes }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i += 1) pages.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" "));
  return pages.join("\n").replace(/ {2,}/g, " ");
}
