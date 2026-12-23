/**
 * Who is counted as a teacher, and as a mentor, in an accreditation figure:
 *
 *   NAAC-04  Whoever was on the staff at any time in a year counts; the paper names those who served part of it with
 *            their dates, and the college takes off whom it does not count, out of every teacher figure of that year.
 *   NAAC-15  The mentors are those of the year whose students they are divided into.
 *
 * Two scratch ZZ colleges of this suite's own, removed after by the ids collected here. Every year read is over.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { TEACHERS_COUNTED_KIND, type TeachersCountedView } from "@edulink/contracts";
import { saveTeachersCountedAction } from "@/app/(app)/iqac/documents/council-actions";
import { TeachersCounted } from "@/components/iqac/teachers-counted";
import { prerenderToNodeStream } from "react-dom/static";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n";
import { neverReadWhy } from "@/lib/assistant/doors";
import { ENDPOINTS } from "@/lib/api-catalog";
import { councilDocument } from "@/lib/council-filings";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { gatherFacts, nirfFacts } from "@/lib/iqac-facts";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { evaluate } from "@/lib/iqac-rules";
import { actionKey } from "@/lib/safety-labels";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const schools: string[] = [];
const users: string[] = [];
const at = (day: string) => new Date(`${day}T12:00:00.000Z`);
const id = () => `zzgpe${randomUUID().replaceAll("-", "")}`;
type Row = { user: string; membership: string; role: string };

async function college(name: string, streams: string[]): Promise<string> {
  const n = schools.length + 1;
  const s = await db.school.create({ data: { name: `ZZ Gap people ${name} ${STAMP}`, slug: `zz-gap-people-${n}-${STAMP}`, code: `ZGE${n}${TAIL}`, contactEmail: `zz-gap-people-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
async function people(schoolId: string, role: string, count: number, name: string, leftOn?: string): Promise<Row[]> {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id(), role }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ ${name} ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role, status: "ACTIVE", leftAt: leftOn ? at(leftOn) : null })) });
  return rows;
}
async function teachers(schoolId: string, count: number, name: string, o: { joinedOn?: string | null; leftOn?: string; qualification?: string } = {}): Promise<Row[]> {
  const rows = await people(schoolId, "FACULTY", count, name, o.leftOn);
  await db.facultyRecord.createMany({ data: rows.map((r) => ({ schoolId, membershipId: r.membership, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: o.qualification ?? "PG", joinedOn: o.joinedOn === undefined ? "2015-07-01" : o.joinedOn })) });
  return rows;
}
async function students(schoolId: string, count: number, name: string, admitted: string): Promise<Row[]> {
  const rows = await people(schoolId, "STUDENT", count, name);
  await db.pupilRecord.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, admissionDate: new Date(`${admitted}T00:00:00.000Z`) })) });
  return rows;
}
async function signIn(who: Row): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(who.user, { schoolId: c.staff, role: who.role as never });
  return (await getSession()) as unknown as ActiveContext;
}
const route = () => import("@/app/api/v1/iqac/teachers-counted/route");
const door = async (year?: number) => (await route()).GET(new Request(`http://localhost/api/v1/iqac/teachers-counted${year ? `?year=${year}` : ""}`));
const save = async (year: number, items: { membershipId: string; reason: string | null }[]) => (await route()).POST(new Request("http://localhost/api/v1/iqac/teachers-counted", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ year, items }) }));
const view = async (r: Response) => { const b = (await r.json()) as { data?: TeachersCountedView } & TeachersCountedView; return b.data ?? b; };
const sections = (body: string) => (JSON.parse(body) as FilingDocument).sections;

const PART = "Teachers counted who served part of a year";
const c = { staff: "", mentor: "" };
const who: Record<"iqac" | "principal" | "faculty", Row> = {} as never;
let stays: Row[], left: Row, came: Row, undated: Row;
const five = () => gatherFacts(c.staff, "2021-06-01", "2026-05-31", { SANCTIONED_POSTS: { value: 45 } });

beforeAll(async () => {
  // NAAC-04: 45 approved posts and 40 teachers in each of five years, ten of whom left after them. Beside the forty, in
  // 2025-26, one came on 1 December 2025 and one left on 10 March 2026.
  c.staff = await college("Staff", ["PHARMACY"]);
  await db.academicTerm.create({ data: { schoolId: c.staff, name: "ZZ Odd 2025", academicYear: "2025-26", startsOn: "2025-07-15", endsOn: "2025-12-10", registrationOpensOn: "2025-07-15", registrationClosesOn: "2025-07-30" } });
  stays = await teachers(c.staff, 28, "stays");
  [undated] = await teachers(c.staff, 1, "undated", { joinedOn: null }) as [Row];
  // On the staff before the session begins on 15 July: the whole year, though not since 1 June.
  await teachers(c.staff, 1, "before the session", { joinedOn: "2015-07-10" });
  await teachers(c.staff, 10, "gone", { leftOn: "2026-11-15" });
  [came] = await teachers(c.staff, 1, "came late", { joinedOn: "2025-12-01", qualification: "PHD" }) as [Row];
  [left] = await teachers(c.staff, 1, "left early", { joinedOn: "2025-06-20", leftOn: "2026-03-10" }) as [Row];
  [who.iqac] = await people(c.staff, "IQAC", 1, "coordinator") as [Row];
  [who.principal] = await people(c.staff, "PRINCIPAL", 1, "principal") as [Row];
  who.faculty = stays[0]!;

  // NAAC-15: 400 students and 20 mentors in 2025-26; fifteen other teachers were mentors in earlier years.
  c.mentor = await college("Mentor", []);
  await students(c.mentor, 400, "student", "2025-07-05");
  const terms = await Promise.all([["2023-07-10", "2023-12-10"], ["2025-07-10", "2025-12-10"], ["2026-01-05", "2026-05-20"]].map(([startsOn, endsOn]) => db.academicTerm.create({ data: { schoolId: c.mentor, name: `ZZ term ${startsOn}`, academicYear: startsOn! < "2024" ? "2023-24" : "2025-26", startsOn: startsOn!, endsOn: endsOn!, registrationOpensOn: startsOn!, registrationClosesOn: endsOn! }, select: { id: true } })));
  const now = await teachers(c.mentor, 20, "mentor now");
  const then = await teachers(c.mentor, 15, "mentor then");
  // One of the twenty was made head of department for the second semester: another place, the same person.
  const head = id();
  await db.membership.create({ data: { id: head, userId: now[0]!.user, schoolId: c.mentor, role: "HOD", status: "ACTIVE" } });
  await db.mentoringGroup.createMany({ data: [
    ...then.map((m) => ({ schoolId: c.mentor, facultyMembershipId: m.membership, termId: terms[0]!.id, name: "ZZ then" })),
    ...now.map((m) => ({ schoolId: c.mentor, facultyMembershipId: m.membership, termId: terms[1]!.id, name: "ZZ odd" })),
    ...now.map((m, i) => ({ schoolId: c.mentor, facultyMembershipId: i === 0 ? head : m.membership, termId: terms[2]!.id, name: "ZZ even" })),
  ] });
}, 240_000);

afterAll(async () => {
  __resetCookies();
  if (users.length) await db.session.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

describe("NAAC-04: whoever was on the staff at any time in the year counts, and is named", () => {
  it("NAAC-04: the ten who left after the five years count in each of them: 200 of 225 posts, before the two of part of a year", async () => {
    const g = await five();
    expect(g.byYear.map((y) => y.teachers)).toEqual([40, 40, 40, 40, 42]);
    expect(Math.round(evaluate("FULLTIME_VS_SANCTIONED_PCT", { ...g.facts, fullTimeTeachers: 40 }).value! * 10) / 10).toBe(88.9);
  });
  it("NAAC-04: the yearly report names the two with the day joined and the day left, and nobody of the whole year", async () => {
    const part = sections((await buildFiling(c.staff, "AQAR", 2025, null)).body).find((s) => s.heading === PART);
    expect(part?.table?.head).toEqual(["Academic year", "Name", "Joined", "Left in the year"]);
    expect(part?.table?.rows).toEqual([["2025-26", "ZZ came late 1", "2025-12-01", "No"], ["2025-26", "ZZ left early 1", "2025-06-20", "2026-03-10"]]);
    // A year nobody served part of has no such list.
    expect(sections((await buildFiling(c.staff, "AQAR", 2024, null)).body).some((s) => s.heading === PART)).toBe(false);
  });
  it("NAAC-04: the first letter to the council and the ranking's data name them too", async () => {
    for (const kind of ["IIQA", "NIRF"] as const) {
      const { body } = await buildFiling(c.staff, kind, 2025, null);
      expect(body).toContain(`${PART}: ZZ left early 1`);
      expect(body).toContain("Joined: 2025-06-20; Left in the year: 2026-03-10");
      expect(body).not.toContain("ZZ stays 1");
    }
  });
});

describe("NAAC-04: the college takes off whom it does not count", () => {
  it("NAAC-04: the desk reads the year's teachers, those of part of it first; a teacher and a year ahead are refused", async () => {
    await signIn(who.iqac);
    const v = await view(await door(2025));
    expect([v.year, v.canEdit, v.counted, v.items.length]).toEqual([2025, true, 42, 42]);
    expect(v.items.filter((i) => i.partOfYear).map((i) => [i.name, i.joinedOn, i.leftOn])).toEqual([["ZZ came late 1", "2025-12-01", null], ["ZZ left early 1", "2025-06-20", "2026-03-10"]]);
    expect(v.items.slice(0, 2).every((i) => i.partOfYear)).toBe(true);
    // One with no joining day is counted and not said to have come late; one who left after the year has no leaving day in it.
    expect(v.items.find((i) => i.membershipId === undated.membership)).toMatchObject({ partOfYear: false, joinedOn: null, leftOn: null });
    expect((await door(2099)).status).toBe(422);
    expect((await save(2025, [{ membershipId: who.iqac.membership, reason: "PART_OF_YEAR" }])).status).toBe(422);
    expect((await save(2025, [{ membershipId: left.membership, reason: "ILL" }])).status).toBe(422);
    await signIn(who.principal);
    expect((await view(await door(2025))).canEdit).toBe(false);
    expect((await save(2025, [{ membershipId: left.membership, reason: "PART_OF_YEAR" }])).status).toBe(403);
    await signIn(who.faculty);
    expect((await door(2025)).status).toBe(403);
    expect(await db.filingWorksheet.count({ where: { schoolId: c.staff } })).toBe(0);
  });

  it("NAAC-04: a teacher taken off leaves every teacher figure of that year and no other, and comes back when counted again", async () => {
    const support = (m: Row, kind: string) => ({ schoolId: c.staff, kind, title: `ZZ ${kind}`, year: 2025, facultyMembershipId: m.membership, amountLakhs: 0.2 });
    await db.researchItem.createMany({ data: [support(came, "CONFERENCE"), support(came, "AWARD"), support(stays[1]!, "AWARD")] });
    await db.activity.create({ data: { schoolId: c.staff, kind: "FDP", title: "ZZ training", at: "2026-01-10", participants: 1, participantIdsJson: JSON.stringify([came.membership]) } });
    const read = async () => {
      const g = await gatherFacts(c.staff, "2025-06-01", "2026-05-31", {});
      const n = await nirfFacts(c.staff, g, new Date("2026-05-31T23:59:59Z"));
      const f = g.facts;
      return { teachers: f.fullTimeTeachers, latest: f.teachersLatest, doctors: f.phdNetTeachers, supported: f.teachersSupported, awarded: f.teachersAwarded, trained: f.staffInFdp, staff: f.staffTotal, nirf: n.faculty, nirfDoctors: Math.round(n.phdPct! * 42) / 100 };
    };
    const before = await read();
    expect(before).toEqual({ teachers: 42, latest: 42, doctors: 1, supported: 1, awarded: 2, trained: 1, staff: 44, nirf: 42, nirfDoctors: 1 });
    const filed = await buildFiling(c.staff, "AQAR", 2025, null);

    // An estimate already worked out is worked out again with the save.
    await signIn(who.iqac);
    const cycle = await db.accreditationCycle.create({ data: { schoolId: c.staff, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2021-06-01", windowTo: "2026-05-31", status: "OPEN" }, select: { id: true } });
    const saved = await view(await save(2025, [{ membershipId: came.membership, reason: "PART_OF_YEAR" }]));
    expect([saved.counted, saved.items.length, saved.items.find((i) => i.membershipId === came.membership)!.reason]).toEqual([41, 42, "PART_OF_YEAR"]);
    expect(await db.metricScore.count({ where: { cycleId: cycle.id } })).toBeGreaterThan(0);

    expect(await read()).toEqual({ teachers: 41, latest: 41, doctors: 0, supported: 0, awarded: 1, trained: 0, staff: 43, nirf: 41, nirfDoctors: 0 });
    expect((await five()).byYear.map((y) => y.teachers)).toEqual([40, 40, 40, 40, 41]);
    expect((await buildFiling(c.staff, "IIQA", 2025, null)).figures.fullTimeTeachers).toBe(41);
    expect((await buildFiling(c.staff, "NIRF", 2025, null)).figures.faculty).toBe(41);
    const aqar = await buildFiling(c.staff, "AQAR", 2025, null);
    expect(aqar.body).not.toEqual(filed.body);
    expect(aqar.body).not.toContain("ZZ came late 1");
    expect(sections(aqar.body).find((s) => s.heading === "Who is counted")!.rows).toContainEqual(["Teachers the college took off this count", "1"]);
    // The councils' returns go on naming the teachers of the year.
    expect(JSON.stringify((await councilDocument(c.staff, "PCI_INSPECTION", 2025, null, { snapshot: "live" })).document)).toContain("ZZ came late 1");

    // Made head of department since: the same person, still taken off.
    const head = id();
    await db.membership.create({ data: { id: head, userId: came.user, schoolId: c.staff, role: "HOD", status: "ACTIVE" } });
    await db.facultyRecord.create({ data: { schoolId: c.staff, membershipId: head, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", joinedOn: "2025-12-01" } });
    // An award kept under the new place is theirs too.
    const award = await db.researchItem.create({ data: support({ ...came, membership: head }, "AWARD"), select: { id: true } });
    expect(await read()).toMatchObject({ teachers: 41, awarded: 1 });
    await db.researchItem.delete({ where: { id: award.id } });
    await db.membership.delete({ where: { id: head } });

    const back = await view(await save(2025, [{ membershipId: came.membership, reason: null }]));
    expect(back.counted).toBe(42);
    expect(await read()).toEqual(before);
    const logged = await db.auditLog.findMany({ where: { schoolId: c.staff, action: "iqac.teachersCounted.save" }, orderBy: { createdAt: "asc" }, select: { targetId: true, meta: true } });
    expect(logged.map((l) => l.targetId)).toEqual([`${TEACHERS_COUNTED_KIND}:2025`, `${TEACHERS_COUNTED_KIND}:2025`]);
    expect(logged[0]!.meta).toContain(`${came.membership} PART_OF_YEAR`);
    expect(actionKey("iqac.teachersCounted.save")).toBe("audit.iqacTeachersCountedSave");
  });

  it("NAAC-04: two saves at once both stand, and a teacher the save does not name stays as they were", async () => {
    await signIn(who.iqac);
    const both = await Promise.all([save(2024, [{ membershipId: stays[2]!.membership, reason: "ON_LEAVE_ALL_YEAR" }]), save(2024, [{ membershipId: stays[3]!.membership, reason: "NOT_FULL_TIME" }])]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await view(await door(2024))).items.filter((i) => i.reason).map((i) => i.reason).sort()).toEqual(["NOT_FULL_TIME", "ON_LEAVE_ALL_YEAR"]);
  });

  it("NAAC-04: the page lists them with their dates, and its form saves only what the reader changed", async () => {
    const ctx = await signIn(who.iqac);
    const page = async (locale: "en" | "hi" | "mr", asked?: string) => {
      const card = await TeachersCounted({ ctx, t: translator(locale), locale, back: "/iqac/documents", asked });
      const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale, href: dictionaryAsset(locale).href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, card)));
      let html = "";
      for await (const chunk of prelude) html += String(chunk);
      return html.replaceAll("<!-- -->", "");
    };
    const html = await page("en", "2025");
    expect(html).toContain("2025-26. Counted: 42. Taken off: 0.");
    expect(html).toMatch(/ZZ left early 1 · Assistant professor/);
    expect(html).toContain("Joined on 20 Jun 2025 · Left on 10 Mar 2026");
    expect(await page("hi", "2025")).toContain("वर्ष के कुछ भाग में सेवा");
    expect(await page("en", "2099")).toContain("That academic year has not begun yet.");

    const f = new FormData();
    f.set("year", "2025");
    for (const m of [came, left, stays[4]!]) for (const k of ["was", "reason"]) f.set(`${k}.${m.membership}`, "");
    expect(await saveTeachersCountedAction(FORM_IDLE, f)).toMatchObject({ ok: false, message: "Nothing was changed on the list." });
    f.set(`reason.${left.membership}`, "PART_OF_YEAR");
    // Somebody else took another teacher off while this page was open: that stands.
    await save(2025, [{ membershipId: stays[4]!.membership, reason: "LISTED_ELSEWHERE" }]);
    expect(await saveTeachersCountedAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    expect((await view(await door(2025))).items.filter((i) => i.reason).map((i) => [i.membershipId, i.reason])).toEqual([[left.membership, "PART_OF_YEAR"], [stays[4]!.membership, "LISTED_ELSEWHERE"]]);
  });

  it("NAAC-04: a page refreshed under an open form draws a teacher somebody else took off afresh, so that the next save does not count them again", async () => {
    const ctx = await signIn(who.iqac);
    const keysOf = async () => {
      const keys = new Map<string, string | null>();
      const walk = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(walk);
        if (!React.isValidElement<{ item?: { membershipId: string }; children?: unknown }>(n)) return;
        if (n.props.item) keys.set(n.props.item.membershipId, n.key);
        walk(n.props.children);
      };
      walk(await TeachersCounted({ ctx, t: translator("en"), locale: "en", back: "/iqac/documents", asked: "2023" }));
      return keys;
    };
    const before = await keysOf();
    await save(2023, [{ membershipId: stays[5]!.membership, reason: "ON_LEAVE_ALL_YEAR" }]);
    const after = await keysOf();
    expect(before.size).toBe(40);
    expect(after.get(stays[5]!.membership)).not.toBe(before.get(stays[5]!.membership));
    expect(after.get(stays[6]!.membership)).toBe(before.get(stays[6]!.membership));
  });

  it("NAAC-04: the assistant is never handed the list", () => {
    expect(neverReadWhy(ENDPOINTS.find((e) => e.method === "GET" && e.path === "/api/v1/iqac/teachers-counted")!)).toMatch(/never handed to the model/);
  });
});

describe("NAAC-15: the mentors of the year whose students they are divided into", () => {
  const ratio = async (from: string, to: string) => { const g = await gatherFacts(c.mentor, from, to, {}); return { mentors: g.facts.mentors, value: evaluate("MENTOR_RATIO", g.facts).value, reason: g.reasons.mentors }; };
  it("NAAC-15: 400 students and this year's 20 mentors are 20 students to a mentor, not 11.4 to the 35 of every year", async () => {
    expect(await ratio("2021-06-01", "2026-05-31")).toMatchObject({ mentors: 20, value: 20 });
  });
  it("NAAC-15: a mentor the college took off the year's teachers is no mentor of it", async () => {
    const mine = await db.mentoringGroup.findFirstOrThrow({ where: { schoolId: c.mentor, name: "ZZ odd" }, select: { facultyMembershipId: true } });
    const row = await db.filingWorksheet.create({ data: { schoolId: c.mentor, kind: TEACHERS_COUNTED_KIND, year: 2025, itemsJson: JSON.stringify({ [mine.facultyMembershipId]: "NOT_FULL_TIME" }) }, select: { id: true } });
    expect((await ratio("2025-06-01", "2026-05-31")).mentors).toBe(19);
    await db.filingWorksheet.delete({ where: { id: row.id } });
  });
  it("NAAC-15: a year with no mentoring group is not recorded, though other years have them", async () => {
    expect(await ratio("2024-06-01", "2025-05-31")).toEqual({ mentors: null, value: null, reason: "module:ACADEMICS" });
    const aqar = sections((await buildFiling(c.mentor, "AQAR", 2024, null)).body).flatMap((s) => s.table?.rows ?? []).filter((r) => /mentor/i.test(String(r[1])));
    expect(aqar.length).toBeGreaterThan(0);
    expect(aqar.every((r) => r[4] === "Not recorded in the platform")).toBe(true);
  });
});
