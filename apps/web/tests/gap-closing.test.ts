/**
 * A sent exam form closes only its own student's attendance (EXTRA-X01; the owner, 22 December 2026: "Only that
 * student"), at a ZZ college of this file's own. The marks a form was decided on stay fixed for that student up to and
 * including the day it was sent; everybody else in the lecture is marked and corrected as if no form had been sent.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { lectureMarkResultSchema, lectureSheetSchema } from "@edulink/contracts";
import type { ActiveContext } from "@/lib/session";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";

vi.mock("next/cache", async (original) => ({ ...(await original<typeof import("next/cache")>()), revalidatePath: () => undefined }));

// The product's code as the app role, so row-level security stands over the locks and the writes; the fixtures as the owner.
const OWNER_URL = process.env.DATABASE_URL;
process.env.DATABASE_URL = process.env.DATABASE_APP_URL;
const { db: appDb } = await import("@/lib/db");
const { createSession, getSession } = await import("@/lib/session");
const { __resetCookies, __setHeaders } = await import("../tests/stubs/next-headers");
const { addDaysToKey, todayKey } = await import("@/lib/dates");
const { attendanceRows, lectureSheet, markLecture } = await import("@/lib/academics-attendance");
const { submitForm } = await import("@/lib/exam-cell");
const academics = await import("@/lib/exam-cell-academics");
const { GET: sheetGet } = await import("@/app/api/v1/academics/lectures/[lectureId]/route");
const { POST: markPost } = await import("@/app/api/v1/academics/lectures/[lectureId]/attendance/route");
const { markLectureAction } = await import("@/app/(app)/faculty/actions");
const { default: LecturePage } = await import("@/app/(app)/faculty/lectures/[lectureId]/page");

// The .tsx pages compile to the classic runtime here.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient({ datasourceUrl: OWNER_URL });
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const DAY = 86_400_000;
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};
const users: string[] = [];
const STUDENTS = ["asha", "bela", "chirag"];
type Status = "PRESENT" | "ABSENT" | "LATE";

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: id.college!, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string) {
  u[who] = (await db.user.create({ data: { name: `ZZ Gap closing ${who}`, email: `zz-gap-closing-${who}-${STAMP}@test.invalid`, isMinor: false }, select: { id: true } })).id;
  users.push(u[who]!);
  m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGC${who}${String(STAMP).slice(-6)}` } : {}) }, select: { id: true } })).id;
}
/** A course of its own with the three students on it, so that no case reads another's lectures. */
async function offer(code: string) {
  id[`${code}Course`] = (await db.course.create({ data: { schoolId: id.college!, schemeId: id.scheme!, code, name: `ZZ ${code}`, semester: 1, creditsL: 3, kind: "CORE" }, select: { id: true } })).id;
  id[code] = (await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term!, courseId: id[`${code}Course`]!, facultyMembershipId: m.faculty, lectureHours: 3 }, select: { id: true } })).id;
  await db.courseRegistration.createMany({ data: STUDENTS.map((s) => ({ schoolId: id.college!, studentMembershipId: m[s]!, offeringId: id[code]!, termId: id.term!, kind: "CORE" })) });
}
let minute = 0;
async function lecture(code: string, daysAgo: number, marks: Record<string, Status> = {}): Promise<string> {
  minute += 1;
  const l = await db.lecture.create({ data: { schoolId: id.college!, offeringId: id[code]!, dateKey: addDaysToKey(TODAY, -daysAgo), startMinute: 900 + minute, endMinute: 950 + minute }, select: { id: true } });
  const rows = Object.entries(marks);
  if (rows.length) await db.lectureAttendance.createMany({ data: rows.map(([who, status]) => ({ schoolId: id.college!, lectureId: l.id, studentMembershipId: m[who]!, status, markedByMembershipId: m.faculty! })) });
  return l.id;
}
/** A regular session of the term, removed with its forms when the case ends. */
async function withSession(status: string, work: (sessionId: string) => Promise<void>) {
  const session = await db.examSession.create({ data: { schoolId: id.college!, name: `ZZ Gap closing ${status} ${(minute += 1)}`, termId: id.term!, status }, select: { id: true } });
  try {
    await work(session.id);
  } finally {
    await db.examSession.delete({ where: { id: session.id } });
  }
}
const form = (sessionId: string, who: string, code: string, status: string, submittedAt: Date | null) =>
  db.examForm.create({ data: { schoolId: id.college!, sessionId, studentMembershipId: m[who]!, coursesJson: JSON.stringify([{ courseId: id[`${code}Course`], kind: "REGULAR" }]), status, submittedAt }, select: { id: true } });
let batch = 0;
const input = (marks: Record<string, Status>) => ({ clientId: `zz-closing-${STAMP}-${(batch += 1)}`, entries: Object.entries(marks).map(([who, status]) => ({ studentMembershipId: m[who]!, status })) });
const stands = async (lectureId: string) => {
  const rows = await db.lectureAttendance.findMany({ where: { lectureId }, select: { studentMembershipId: true, status: true } });
  return Object.fromEntries(rows.map((r) => [STUDENTS.find((s) => m[s] === r.studentMembershipId)!, r.status]));
};
const figure = async (who: string, code: string) => {
  const r = (await attendanceRows(id.college!, id.term!, { studentMembershipId: m[who]! })).find((x) => x.offeringId === id[code])!;
  return [r.attended, r.held, r.percent];
};
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const page = async (lectureId: string) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await LecturePage({ params: Promise.resolve({ lectureId }), searchParams: Promise.resolve({}) }))));

beforeAll(async () => {
  id.college = (await db.school.create({ data: { name: `ZZ Gap closing college ${STAMP}`, slug: `zz-gap-closing-${STAMP}`, code: `ZGC${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-closing-${STAMP}@test.invalid`, kind: "COLLEGE", timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS"].map((module) => ({ schoolId: id.college!, module })) });
  await person("faculty", "FACULTY");
  for (const s of STUDENTS) await person(s, "STUDENT");
  id.term = (await db.academicTerm.create({ data: { schoolId: id.college, name: "ZZ Now", academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -60), endsOn: addDaysToKey(TODAY, 40), registrationOpensOn: addDaysToKey(TODAY, -60), registrationClosesOn: addDaysToKey(TODAY, -50) }, select: { id: true } })).id;
  id.dept = (await db.department.create({ data: { schoolId: id.college, code: "SCI", name: "ZZ Science", condoneFloorPercent: 65 }, select: { id: true } })).id;
  id.programme = (await db.programme.create({ data: { schoolId: id.college, departmentId: id.dept, code: "BSC", name: "ZZ BSc", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } })).id;
  id.scheme = (await db.scheme.create({ data: { schoolId: id.college, programmeId: id.programme, name: "ZZ BSc 2026", effectiveYear: 2026, passingRules: JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 1, maxTermCredits: 30 }) }, select: { id: true } })).id;
  for (const s of STUDENTS) await db.studentProgramme.create({ data: { schoolId: id.college, studentMembershipId: m[s]!, programmeId: id.programme, schemeId: id.scheme, entryYear: 2026 } });
  await as("faculty", "FACULTY");
}, 120000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (id.college) await db.school.delete({ where: { id: id.college } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
  process.env.DATABASE_URL = OWNER_URL;
}, 120000);

describe("EXTRA-X01: a sent exam form closes only its own student's marks", () => {
  it("runs as the app role, not the owner", async () => {
    const [app] = await appDb.$queryRaw<{ u: string }[]>`SELECT current_user::text AS u`;
    const [owner] = await db.$queryRaw<{ u: string }[]>`SELECT current_user::text AS u`;
    expect(app!.u).not.toBe(owner!.u);
  });

  it("Asha, 14 of 19, is marked present at 3 pm on the day a classmate sent a form: 15 of 20 is 75 and her form is taken", async () => {
    await offer("PHY");
    for (let n = 0; n < 19; n += 1) await lecture("PHY", n + 1, { asha: n < 14 ? "PRESENT" : "ABSENT", bela: "PRESENT" });
    expect(await figure("asha", "PHY")).toEqual([14, 19, 73.7]);
    const three = await lecture("PHY", 0);
    await withSession("FORMS", async (session) => {
      await form(session, "bela", "PHY", "SUBMITTED", new Date());
      const hers = await form(session, "asha", "PHY", "DRAFT", null);
      // The teacher saves the whole register, as the page and the phone send it.
      const r = await markLecture(await as("faculty", "FACULTY"), three, input({ asha: "PRESENT", bela: "PRESENT", chirag: "ABSENT" })).catch((e: { key?: string }) => e.key);
      expect(r).toMatchObject({ present: 1, absent: 1, closedKept: 1 });
      expect(await figure("asha", "PHY")).toEqual([15, 20, 75]);
      // Bela's figure is the one her form was decided on: the lecture is not held for her.
      expect(await figure("bela", "PHY")).toEqual([19, 19, 100]);
      expect(await submitForm(await as("asha", "STUDENT"), hers.id)).toMatchObject({ ok: true });
      const kept = await db.examForm.findUniqueOrThrow({ where: { id: hers.id }, select: { status: true, eligibilityJson: true } });
      expect(kept.status).toBe("SUBMITTED");
      expect(JSON.parse(kept.eligibilityJson).courses).toMatchObject([{ percent: 75 }]);
    });
  });

  it("a whole register from an older phone is kept for the others, and the one whose form is in stays as it was, which the answer says", async () => {
    await offer("CHE");
    const marked = await lecture("CHE", 3, { asha: "ABSENT", bela: "ABSENT", chirag: "PRESENT" });
    const never = await lecture("CHE", 3);
    await withSession("FORMS", async (session) => {
      await form(session, "bela", "CHE", "SUBMITTED", new Date(Date.now() - 2 * DAY));
      await as("faculty", "FACULTY");
      const post = async (lectureId: string, body: unknown) => {
        const res = await markPost(new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ lectureId }) });
        return { status: res.status, body: (await res.json()) as Record<string, unknown> };
      };
      const all = input({ asha: "PRESENT", bela: "PRESENT", chirag: "PRESENT" });
      const first = await post(marked, all);
      expect(first.status).toBe(200);
      expect(lectureMarkResultSchema.parse(first.body)).toMatchObject({ present: 2, absent: 1, closedKept: 1 });
      expect(await stands(marked)).toEqual({ asha: "PRESENT", bela: "ABSENT", chirag: "PRESENT" });
      // The same batch again (its answer lost on the way) still says so.
      expect((await post(marked, all)).body).toMatchObject({ replay: true, closedKept: 1 });
      // Never marked before: held for the two, not for her.
      expect((await post(never, input({ asha: "PRESENT", bela: "ABSENT", chirag: "LATE" }))).body).toMatchObject({ present: 1, absent: 0, late: 1, closedKept: 1 });
      expect(await stands(never)).toEqual({ asha: "PRESENT", chirag: "LATE" });
      expect(await figure("bela", "CHE")).toEqual([0, 1, 0]);
      // Nothing left out: the answer says nothing of a closing.
      expect((await post(never, input({ asha: "LATE" }))).body.closedKept).toBeUndefined();
      // Her alone: refused, as before.
      expect((await post(marked, input({ bela: "PRESENT" }))).status).toBe(409);
      expect(await stands(marked)).toMatchObject({ bela: "ABSENT" });
      // The change on the log names the student changed and the one left as she was.
      const log = await db.auditLog.findFirstOrThrow({ where: { schoolId: id.college, action: "academics.lecture.mark", targetId: marked }, orderBy: { createdAt: "asc" }, select: { meta: true } });
      const meta = (typeof log.meta === "string" ? JSON.parse(log.meta) : log.meta) as { entries: number; changes: unknown; closed: string[] };
      expect(meta).toMatchObject({ entries: 2, changes: [{ student: m.asha, from: "ABSENT", to: "PRESENT" }], closed: [m.bela] });
    });
  });

  it("the register shows who is closed, with the day; a lecture after that day is open to all, and with every form in it offers no Save", async () => {
    await offer("MAT");
    const before = await lecture("MAT", 4, { bela: "PRESENT" });
    const sameDay = await lecture("MAT", 2);
    const after = await lecture("MAT", 1);
    await withSession("CONDUCT", async (session) => {
      await form(session, "bela", "MAT", "APPROVED", new Date(Date.now() - 2 * DAY));
      const ctx = await as("faculty", "FACULTY");
      const closedOn = (s: { entries: { studentMembershipId: string; closed?: { sentOn: string | null } }[] }) => Object.fromEntries(s.entries.filter((e) => e.closed).map((e) => [STUDENTS.find((x) => m[x] === e.studentMembershipId)!, e.closed!.sentOn]));
      const day = addDaysToKey(TODAY, -2);
      const door = lectureSheetSchema.parse(await (await sheetGet(new Request("http://localhost/x"), { params: Promise.resolve({ lectureId: before }) })).json());
      expect(door).toMatchObject({ canMark: true, frozen: false });
      expect(closedOn(door)).toEqual({ bela: day });
      expect(closedOn(await lectureSheet(ctx, sameDay))).toEqual({ bela: day });
      expect(closedOn(await lectureSheet(ctx, after))).toEqual({});
      const html = await page(before);
      expect(text(html)).toContain("Closed: exam form sent on");
      expect(html).not.toContain(`mark:${m.bela}`);
      expect(html).toContain(`mark:${m.asha}`);
      expect(text(html)).toContain("Save");
      // A later lecture is marked for her too, and leaves the form's own figure alone.
      expect(await markLecture(ctx, after, input({ asha: "PRESENT", bela: "ABSENT", chirag: "PRESENT" }))).toMatchObject({ present: 2, absent: 1 });
      const hers = await form(session, "asha", "MAT", "REFUSED", new Date(Date.now() - 2 * DAY));
      await form(session, "chirag", "MAT", "SUBMITTED", new Date(Date.now() - 2 * DAY));
      // A refused form is hers to send again, so her marks are open until she does.
      expect(closedOn(await lectureSheet(ctx, before))).toEqual({ bela: day, chirag: day });
      await db.examForm.update({ where: { id: hers.id }, data: { status: "SUBMITTED" } });
      expect(await lectureSheet(ctx, before)).toMatchObject({ canMark: false, frozen: true });
      expect(text(await page(before))).toContain("Every student here has already sent their exam form.");
    });
  });

  it("the web page's Save says when a form arrived meanwhile", async () => {
    await offer("BIO");
    const l = await lecture("BIO", 0);
    await withSession("FORMS", async (session) => {
      await form(session, "bela", "BIO", "SUBMITTED", new Date());
      await as("faculty", "FACULTY");
      const data = new FormData();
      data.set("lectureId", l);
      data.set("clientId", `zz-closing-web-${STAMP}`);
      for (const s of ["asha", "bela"]) {
        data.append("student", m[s]!);
        data.set(`mark:${m[s]}`, "PRESENT");
      }
      // Answered in place since 29 December 2026, and what was left out stays on the page.
      expect(await markLectureAction(FORM_IDLE, data)).toMatchObject({ ok: true, note: translator("en")("academics.lectureMarkedClosed") });
      expect(await stands(l)).toEqual({ asha: "PRESENT" });
    });
  });

  it("a wrong mark is put right while the form is refused, and the form is sent again on the marks as they then stand", async () => {
    await offer("ZOO");
    for (const status of ["PRESENT", "PRESENT", "ABSENT"] as const) await lecture("ZOO", 5, { asha: status });
    const wrong = await lecture("ZOO", 4, { asha: "ABSENT" });
    await withSession("FORMS", async (session) => {
      const hers = await form(session, "asha", "ZOO", "REFUSED", new Date(Date.now() - 2 * DAY));
      await expect(submitForm(await as("asha", "STUDENT"), hers.id)).rejects.toMatchObject({ key: "examCell.refuseNotEligible" });
      const put = await markLecture(await as("faculty", "FACULTY"), wrong, input({ asha: "PRESENT" }));
      expect(put).toMatchObject({ present: 1, absent: 0 });
      expect(put.closedKept).toBeUndefined();
      await submitForm(await as("asha", "STUDENT"), hers.id);
      expect((await db.examForm.findUniqueOrThrow({ where: { id: hers.id }, select: { status: true } })).status).toBe("SUBMITTED");
      // Sent again, it closes her marks as before.
      await expect(markLecture(await as("faculty", "FACULTY"), wrong, input({ asha: "ABSENT" }))).rejects.toMatchObject({ key: "academics.refuseAttendanceFrozen" });
      expect(await figure("asha", "ZOO")).toEqual([3, 4, 75]);
    });
  });

  it("a register is written in one order however it was sent, so that two saves of one lecture never hold each other up", async () => {
    await offer("GER");
    const l = await lecture("GER", 0);
    const ids = STUDENTS.map((who) => m[who]!).sort();
    await markLecture(await as("faculty", "FACULTY"), l, { clientId: `zz-closing-order-${STAMP}`, entries: [...ids].reverse().map((studentMembershipId) => ({ studentMembershipId, status: "PRESENT" as const })) });
    const rows = await db.$queryRaw<{ student: string }[]>`SELECT "studentMembershipId" AS student FROM "LectureAttendance" WHERE "lectureId" = ${l} ORDER BY ctid`;
    expect(rows.map((r) => r.student)).toEqual(ids);
  });

  it.each([["DRAFT", "GEO"], ["REFUSED", "BOT"]])("a %s form sent while the teacher saves is decided on the marks as saved: the save waits for the form, and the form for the save", async (stage, code) => {
    await offer(code);
    const l = await lecture(code, 0);
    const sentBefore = stage === "DRAFT" ? null : new Date(Date.now() - 2 * DAY);
    await withSession("FORMS", async (session) => {
      const hers = await form(session, "asha", code, stage, sentBefore);
      // The form goes first: it is held open mid-send, and the teacher's save must not pass it.
      const faculty = await as("faculty", "FACULTY");
      let saved = false;
      let save: Promise<unknown> = Promise.resolve();
      await db.$transaction(async (tx) => {
        await tx.examForm.update({ where: { id: hers.id }, data: { status: "SUBMITTED", submittedAt: new Date() } });
        save = markLecture(faculty, l, input({ asha: "ABSENT", chirag: "PRESENT" })).then((r) => { saved = true; return r; });
        await new Promise((r) => setTimeout(r, 1500));
        expect(saved).toBe(false);
      }, { timeout: 20000 });
      expect(await save).toMatchObject({ present: 1, absent: 0, closedKept: 1 });
      expect(await stands(l)).toEqual({ chirag: "PRESENT" });

      // The save goes first, landing between the form's reading of the attendance and its sending: read again.
      await db.examForm.update({ where: { id: hers.id }, data: { status: stage, submittedAt: sentBefore } });
      const real = academics.eligibilityOf;
      const spy = vi.spyOn(academics, "eligibilityOf").mockImplementationOnce(async (...a) => {
        const read = await real(...a);
        await db.lectureAttendance.create({ data: { schoolId: id.college!, lectureId: l, studentMembershipId: m.asha!, status: "ABSENT", markedByMembershipId: m.faculty! } });
        return read;
      });
      try {
        await expect(submitForm(await as("asha", "STUDENT"), hers.id)).rejects.toMatchObject({ key: "examCell.refuseNotEligible" });
        expect(spy).toHaveBeenCalledTimes(2);
      } finally {
        spy.mockRestore();
      }
      expect((await db.examForm.findUniqueOrThrow({ where: { id: hers.id }, select: { status: true } })).status).toBe(stage);
    });
  });
});
