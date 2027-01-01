/**
 * Mends of the joined second wave, "people": what is told, kept and shown about people. The note on a round of the
 * anti-ragging squad, the names of those who sat at a hearing, the words an appraisal came back with, a class's kind on a
 * phone installed before, the student council of today and its empty seats, and the papers a head of department opens.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const HOISTED = vi.hoisted(() => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the cases run without row security.
  }
  return { admin };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/" }));

import { inspect } from "node:util";
import { PrismaClient } from "@prisma/client";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import * as c from "@edulink/contracts";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import { createSession, type ActiveContext } from "@/lib/session";
import { ROUTE_HEADER } from "@/lib/route-header";
import * as iqac from "@/lib/iqac";
import { put, type Work } from "@/lib/grievance-steps";
import { satNames } from "@/lib/grievance-bench";
import { authorizeFileRead } from "@/lib/files";
import { tellToGuideInstead } from "@/lib/open-guiding";
import { councilRecord, councilView, saveCouncil } from "@/lib/council-notices";
import { addSingleClass, lecturesFor, lectureSheet } from "@/lib/academics-attendance";
import { academicsCaller } from "@/lib/academics";
import { courseHours } from "@/lib/academics-hours";
import { lecturesToday } from "@/lib/family-college";
import { oneAppraisalSheet } from "@/lib/appraisal-rounds";
import { translator } from "@/lib/i18n/dictionary";
import { FORM_IDLE } from "@/lib/form-state";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { AppraisalSheet } from "@/components/appraisal/sheet";
import CouncilPage from "@/app/(app)/bulletin/council/page";
import SquadPage from "@/app/(app)/hostel/squad/page";
import { saveCouncilAction } from "@/app/(app)/bulletin/council/actions";
import { GET as hostelRounds } from "@/app/api/v1/hostel/squad-rounds/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

// The page is compiled here with the classic JSX call, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(HOISTED.admin ? { datasourceUrl: HOISTED.admin } : undefined);
const STAMP = Date.now();
const TODAY = "2026-12-24";
const MAIL = (who: string) => `zz-gap-mend3-people-${who.toLowerCase()}-${STAMP}@test.invalid`;
const ROLE = { ADMIN: "ADMIN", PRINCIPAL: "PRINCIPAL", IQAC: "IQAC", WARDEN: "WARDEN", HEAD: "HOD", FARHEAD: "HOD", SQUAD: "FACULTY", TEACHER: "FACULTY", ASHA: "STUDENT", BELA: "STUDENT", CHIRAG: "STUDENT" } as const;
type Who = keyof typeof ROLE;
const people = {} as Record<Who, { user: string; membership: string }>;
const users: string[] = [];
const id: Record<string, string> = {};

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test",
  membershipId: people[who].membership,
  schoolId: id.college!,
  role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].user, name: `ZZ ${who}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const as = <T,>(who: Who, work: (who: ActiveContext) => Promise<T>) => forTenant({ schoolIds: [id.college!], userId: people[who].user, joinCode: null, isSuperuser: false }, () => work(ctx(who)));
const at = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T10:00:00+05:30`) });
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const signIn = async (who: Who, route: string) => {
  __resetCookies();
  __setHeaders({ [ROUTE_HEADER]: route });
  await createSession(people[who].user, { schoolId: id.college!, role: ROLE[who] as never });
};
const drawn = (el: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
const left = (who: Who, on: string | null) => owner.membership.update({ where: { id: people[who].membership }, data: { leftAt: on && new Date(`${on}T12:00:00+05:30`) } });

beforeAll(async () => {
  at(TODAY);
  id.college = (await owner.school.create({ data: { name: `ZZ Gap mend3 people ${STAMP}`, slug: `zz-gap-mend3-people-${STAMP}`, code: `ZM3P${String(STAMP).slice(-6)}`, contactEmail: MAIL("college"), timezone: "Asia/Kolkata", kind: "COLLEGE", region: "Maharashtra", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) }, select: { id: true } })).id;
  const schoolId = id.college;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "HOSTEL", "PLACEMENT"].map((module) => ({ schoolId, module })) });
  for (const who of Object.keys(ROLE) as Who[]) {
    const user = (await owner.user.create({ data: { name: `ZZ ${who}`, email: MAIL(who), prefs: "{}", isTestFixture: true, isMinor: false }, select: { id: true } })).id;
    users.push(user);
    people[who] = { user, membership: (await owner.membership.create({ data: { userId: user, schoolId, role: ROLE[who], status: "ACTIVE", joinedAt: new Date("2025-07-01T06:00:00Z"), studentCode: ROLE[who] === "STUDENT" ? `ZZ-${who}` : null }, select: { id: true } })).id };
  }
  const own = (await owner.department.create({ data: { schoolId, code: "ZZA", name: "ZZ Computing", hodMembershipId: people.HEAD.membership }, select: { id: true } })).id;
  await owner.department.create({ data: { schoolId, code: "ZZB", name: "ZZ Mechanical", hodMembershipId: people.FARHEAD.membership } });
  await owner.facultyRecord.create({ data: { schoolId, membershipId: people.TEACHER.membership, departmentId: own, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PHD" } });
  const programmeId = (await owner.programme.create({ data: { schoolId, departmentId: own, code: "ZZBT", name: "ZZ B.Tech.", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  const schemeId = (await owner.scheme.create({ data: { schoolId, programmeId, name: "ZZ 2026", effectiveYear: 2026, passingRules: "{}" }, select: { id: true } })).id;
  await owner.studentProgramme.create({ data: { schoolId, studentMembershipId: people.ASHA.membership, programmeId, schemeId, entryYear: 2026 } });
  id.term = (await owner.academicTerm.create({ data: { schoolId, name: "ZZ Term", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2027-01-31", registrationOpensOn: "2026-06-01", registrationClosesOn: "2026-07-10" }, select: { id: true } })).id;
  const courseId = (await owner.course.create({ data: { schoolId, schemeId, code: "ZZ101", name: "ZZ Optics", semester: 1, creditsL: 3, kind: "CORE", hoursJson: JSON.stringify({ LECTURE: 40, TUTORIAL: 10 }) }, select: { id: true } })).id;
  id.offering = (await owner.courseOffering.create({ data: { schoolId, termId: id.term, courseId, facultyMembershipId: people.TEACHER.membership, lectureHours: 3 }, select: { id: true } })).id;
  await owner.courseRegistration.create({ data: { schoolId, studentMembershipId: people.ASHA.membership, offeringId: id.offering, termId: id.term, kind: "CORE", registeredAt: new Date("2026-07-01T06:00:00Z") } });
}, 120_000);

beforeEach(() => void at(TODAY));

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await owner.session.deleteMany({ where: { userId: { in: users } } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  }
  if (id.college) await owner.school.delete({ where: { id: id.college } });
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("the note on a round of the anti-ragging squad (private1)", () => {
  const NOTE = "ZZ the warden let seniors into Asha's room";
  /** The hostel's answer as the phone of before this part reads it: a note is asked for on every round. */
  const oldRounds = z.object({ items: z.array(z.object({ id: z.string(), hostelId: z.string(), hostelName: z.string(), at: z.string(), members: z.string(), note: z.string(), flagged: z.boolean() })) });
  const rounds = async (who: Who) => {
    await signIn(who, "GET /api/v1/hostel/squad-rounds");
    const answer = await hostelRounds();
    expect(answer.status, who).toBe(200);
    return answer.json();
  };

  it("goes to the office, the principal and its writer; the warden and the quality cell get the round without it, also on a phone of before", async () => {
    const hostelId = (await owner.hostel.create({ data: { schoolId: id.college!, name: "ZZ Hill house", kind: "GIRLS" }, select: { id: true } })).id;
    const round = (by: Who, note: string) => owner.hostelSquadRound.create({ data: { schoolId: id.college!, hostelId, at: new Date("2026-12-23T16:00:00Z"), members: "ZZ Squad", note, flagged: true, loggedByUserId: people[by].user } });
    await round("SQUAD", NOTE);
    await round("WARDEN", "ZZ my own words");
    for (const who of ["ADMIN", "PRINCIPAL"] as const) expect(JSON.stringify(await rounds(who)), who).toContain(NOTE);
    for (const who of ["WARDEN", "IQAC"] as const) {
      const got = await rounds(who);
      expect(JSON.stringify(got), who).not.toContain("seniors into");
      expect(oldRounds.parse(got).items.map((x) => x.flagged), who).toEqual([true, true]);
    }
    expect(JSON.stringify(await rounds("WARDEN"))).toContain("ZZ my own words");
    expect(JSON.stringify(await rounds("IQAC"))).not.toContain("ZZ my own words");
  });

  it("the warden's page draws the round, says who reads its note and does not show it; the office's shows it", async () => {
    const page = async (who: Who) => {
      await signIn(who, "GET /hostel/squad");
      return drawn(await SquadPage({ searchParams: Promise.resolve({}) }));
    };
    const [warden, office] = [await page("WARDEN"), await page("ADMIN")];
    expect(warden).toContain("ZZ Hill house");
    expect(warden).not.toContain("seniors into");
    expect(warden).toContain("The note on a round is read by the office, the principal, the anti-ragging committee and whoever wrote it.");
    expect(office).toContain(NOTE);
    expect(office).not.toContain("The note on a round is read by");
  });
});

describe("who sat at a hearing stays on record (life1, life2)", () => {
  /** A grievance committee of typed names, and a hearing at which the first of them sat. */
  async function heard(names: string[], sat: number) {
    const committeeId = (await owner.committee.create({ data: { schoolId: id.college!, kind: "GRIEVANCE", name: "ZZ Grievance" }, select: { id: true } })).id;
    const members: string[] = [];
    for (const name of names) members.push((await owner.committeeMember.create({ data: { schoolId: id.college!, committeeId, name, seat: "EXPERT", role: "" }, select: { id: true } })).id);
    const grievanceId = (await owner.grievance.create({ data: { schoolId: id.college!, byMembershipId: people.ASHA.membership, kind: "FEES", text: "ZZ", dueOn: "2027-01-10" }, select: { id: true } })).id;
    if (sat) await owner.grievanceStep.create({ data: { schoolId: id.college!, grievanceId, code: "HEARING", at: new Date(), membersJson: JSON.stringify(members.slice(0, sat)), byUserId: people.ADMIN.user } });
    return { committeeId, members, grievanceId };
  }
  const namesAt = async (grievanceId: string) => [...(await satNames(id.college!, await owner.grievanceStep.findMany({ where: { grievanceId }, select: { membersJson: true } }), owner as never)).values()].sort();
  const rename = async (committeeId: string, memberId: string, name: string) => {
    const m = (await as("ADMIN", (x) => iqac.listCommittees(x)) as z.infer<typeof c.committeesSchema>).items.find((x) => x.id === committeeId)!.members.find((x) => x.memberId === memberId)!;
    return refusal(as("ADMIN", (x) => iqac.changeCommitteeMember(x, committeeId, memberId, { name, seat: "EXPERT", role: "Advocate", joinedOn: null, termEndsOn: null, version: m.version! })));
  };

  it("a grievance committee whose member stands in a hearing is not removed, confirmed or not; one that nobody sat for is", async () => {
    const it = await heard(["ZZ Chair", "ZZ Outside member"], 2);
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, it.committeeId)))).toBe("iqac.refuseCommitteeOnRecord");
    expect(await namesAt(it.grievanceId)).toEqual(["ZZ Chair", "ZZ Outside member"]);
    const idle = await heard(["ZZ Nobody"], 0);
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, idle.committeeId)))).toBe("taken");
  });

  it("a member named in a hearing keeps the name, and one who is not is spelt right; the seat and the words change for both", async () => {
    const it = await heard(["ZZ Outside member", "ZZ Mispelt"], 1);
    expect(await rename(it.committeeId, it.members[0]!, "ZZ Somebody else")).toBe("iqac.refuseRenameSat");
    expect(await namesAt(it.grievanceId)).toEqual(["ZZ Outside member"]);
    expect(await rename(it.committeeId, it.members[0]!, "")).toBe("taken");
    expect(await rename(it.committeeId, it.members[1]!, "ZZ Misspelt")).toBe("taken");
  });

  it("the list form keeps that name as well: a colleague named in a hearing is not given another one there", async () => {
    const it = await heard(["ZZ Typed"], 0);
    const linked = async (sat: boolean) => {
      const memberId = (await owner.committeeMember.create({ data: { schoolId: id.college!, committeeId: it.committeeId, membershipId: people.TEACHER.membership, name: "ZZ TEACHER", seat: "MEMBER", role: "" }, select: { id: true } })).id;
      if (sat) await owner.grievanceStep.create({ data: { schoolId: id.college!, grievanceId: it.grievanceId, code: "HEARING", at: new Date(), membersJson: JSON.stringify([memberId]), byUserId: people.ADMIN.user } });
      const list = (name: string) => refusal(as("ADMIN", (x) => iqac.changeCommittee(x, it.committeeId, c.committeeChangeSchema.parse({ name: "ZZ Grievance", members: [{ name: "ZZ Typed", role: "" }, { name, role: "", membershipId: people.TEACHER.membership }] }))));
      return { memberId, list };
    };
    const sat = await linked(true);
    expect(await sat.list("ZZ Somebody else")).toBe("iqac.refuseRenameSat");
    expect(await sat.list("zz  teacher")).toBe("taken");
    expect((await namesAt(it.grievanceId)).map((n) => n.toLowerCase().replace(/\s+/g, " "))).toEqual(["zz teacher"]);
  });

  it("a hearing written while its member is taken off is refused, and names nobody who is gone", async () => {
    const it = await heard(["ZZ Taken off"], 0);
    const step = async (it: Awaited<ReturnType<typeof heard>>) => as("ADMIN", (x) => db.$tenantTransaction(async (tx) => put({ tx, g: { id: it.grievanceId }, now: new Date() } as unknown as Work, { schoolId: id.college!, userId: x.user.id, role: "ADMIN", membershipId: x.membershipId! }, { code: "HEARING", note: "", members: it.members })));
    const both = await Promise.all([refusal(as("ADMIN", (x) => iqac.removeCommitteeMember(x, it.committeeId, it.members[0]!))), refusal(step(it))]);
    // Whichever comes first, the other is told.
    expect([["taken", "iqac.refuseMemberChanged"], ["iqac.refuseTakeOffSat", "taken"]]).toContainEqual(both);
    expect((await namesAt(it.grievanceId)).length).toBe(await owner.grievanceStep.count({ where: { grievanceId: it.grievanceId } }));
    // The member went after the list of who may sit was read, and before the hearing was written.
    const late = await heard(["ZZ Went before"], 0);
    await as("ADMIN", (x) => iqac.removeCommitteeMember(x, late.committeeId, late.members[0]!));
    expect(await refusal(step(late))).toBe("iqac.refuseMemberChanged");
  });
});

describe("why an appraisal came back is its person's alone (private3)", () => {
  it("the head and the principal are told that it came back, not the words; its person reads them", async () => {
    const REASON = "ZZ your head tells me you were ill in October, name the days";
    const roundId = (await owner.appraisalRound.create({ data: { schoolId: id.college!, year: 2026, form: "UGC_TEACHER", opensOn: "2026-12-01", closesOn: "2027-01-31" }, select: { id: true } })).id;
    const sheet = async (who: Who) => (await owner.appraisalSheet.create({ data: { schoolId: id.college!, roundId, membershipId: people[who].membership, stage: "SELF", returnedReason: REASON }, select: { id: true } })).id;
    const teacher = await sheet("TEACHER");
    const read = async (who: Who, one: string) => c.appraisalSheetSchema.parse(await as(who, (x) => oneAppraisalSheet(x, one)));
    for (const who of ["PRINCIPAL", "HEAD"] as const) {
      const v = await read(who, teacher);
      expect([v.returnedReason, v.returned], who).toEqual([null, true]);
      const page = drawn(React.createElement(AppraisalSheet, { t: translator("en", "COLLEGE"), locale: "en", v, own: false, desk: who === "HEAD" ? "HEAD" : "REVIEWER" }));
      expect(page, who).toContain("This was sent back to its person and has not been sent again.");
      expect(page, who).not.toContain("October");
    }
    expect(await read("TEACHER", teacher)).toMatchObject({ returnedReason: REASON, returned: true });
  });
});

describe("a class's kind on a phone installed before (upgrade1)", () => {
  /** The words of the version before this part (e2f8c91f, packages/contracts/src/v1/academics.ts): read strictly. */
  const OLD = z.object({ kind: z.enum(["LECTURE", "LAB", "TUTORIAL"]), classKind: z.enum(["LECTURE", "LAB", "TUTORIAL", "MOOT_COURT", "TRAINING_DAY"]).optional() });

  it("the teacher's day, the class's sheet and the student's day are read by the old words, and by the new ones each class has its own name", async () => {
    const kinds = ["SEMINAR", "TUTORIAL_TEST", "FIELD_VISIT", "TUTORIAL"] as const;
    const made: string[] = [];
    for (const [i, classKind] of kinds.entries()) made.push((await as("TEACHER", (x) => addSingleClass(x, c.singleClassSaveSchema.parse({ offeringId: id.offering, dateKey: TODAY, startMinute: 700 + i * 60, endMinute: 750 + i * 60, classKind })))).id);
    const day = c.lecturesSchema.parse(await as("TEACHER", async (x) => lecturesFor(await academicsCaller(x, ["FACULTY"]), TODAY)));
    const sheets = [];
    for (const one of made) sheets.push(c.lectureSheetSchema.parse(await as("TEACHER", (x) => lectureSheet(x, one))).lecture);
    const student = await as("ASHA", () => lecturesToday({ schoolId: id.college!, userId: people.ASHA.user, membershipId: people.ASHA.membership, timeZone: "Asia/Kolkata" }));
    for (const rows of [day.lectures, sheets, student]) {
      expect(z.array(OLD).safeParse(rows).error?.issues ?? []).toEqual([]);
      expect(rows.map((l) => l.kind)).toEqual(["TUTORIAL", "TUTORIAL", "TUTORIAL", "TUTORIAL"]);
      expect(rows.map((l) => c.exactKindOf(l))).toEqual(kinds);
    }
    // The two that the old phone knows stay where it reads them, and a word of a later server is read as the kind beside it.
    expect([c.exactKindOf({ kind: "TUTORIAL", classKind: "MOOT_COURT" }), c.exactKindOf({ kind: "TUTORIAL", exactKind: "ZZ_LATER" })]).toEqual(["MOOT_COURT", "TUTORIAL"]);
    // Of the hours prescribed, every kind of its own counts with the tutorials: 4 classes of 50 minutes.
    const hours = await as("TEACHER", (x) => courseHours(x, { offeringId: id.offering }));
    expect(hours.rows[0]!.parts.find((p) => p.kind === "TUTORIAL")).toMatchObject({ held: 0, toCome: 3.3 });
  });
});

describe("the council of today (upgrade2, life7, life8)", () => {
  const save = (who: Who, more: Record<string, unknown>) => as("ADMIN", (x) => saveCouncil(x, c.studentCouncilSaveSchema.parse({ name: "ZZ Another", members: [{ code: `ZZ-${who}`, role: "President" }], ...more })));
  const undated = async () => {
    await owner.committee.deleteMany({ where: { schoolId: id.college!, kind: "STUDENT_COUNCIL" } });
    await owner.committee.create({ data: { schoolId: id.college!, kind: "STUDENT_COUNCIL", name: "ZZ Sitting", createdAt: new Date("2026-08-10T06:00:00Z"), membersJson: JSON.stringify([{ name: "ZZ ASHA", role: "President", membershipId: people.ASHA.membership }]) } });
  };
  const mayPost = async (who: Who) => (await as(who, councilView)).canPost;
  // The database stamps a row by its own clock, not by the day this file pretends.
  const enteredOn = (name: string, day: string) => owner.committee.updateMany({ where: { schoolId: id.college!, kind: "STUDENT_COUNCIL", name }, data: { createdAt: new Date(`${day}T06:00:00Z`) } });

  it("a council without a year keeps its place when a past or a coming one is put on record, and yields once one has begun after it was entered", async () => {
    await undated();
    expect((await save("BELA", { termFrom: "2025-08-01", termTo: "2026-05-31" })).replaced).toBeUndefined();
    expect((await save("CHIRAG", { termFrom: "2027-08-01", termTo: "2028-05-31" })).replaced).toBeUndefined();
    await enteredOn("ZZ Another", TODAY);
    expect(await as("ASHA", councilView)).toMatchObject({ council: { name: "ZZ Sitting" }, canPost: true });
    expect([await mayPost("BELA"), await mayPost("CHIRAG")]).toEqual([false, false]);
    // The coming one begins, and its year ends: the old council does not come back in the gap.
    at("2027-08-02");
    expect([await mayPost("ASHA"), await mayPost("CHIRAG")]).toEqual([false, true]);
    at("2028-06-15");
    expect(await as("ASHA", councilView)).toMatchObject({ council: null, canPost: false });
  });

  it("a council without a year does not come back when the year of the one that took its place ends; last year's, put on record only now, takes no place", async () => {
    await undated();
    // This year's council began before the old one was entered: the college puts it on record late.
    at("2026-10-15");
    expect((await save("BELA", { name: "ZZ This year", termFrom: "2026-08-01", termTo: "2027-05-31" })).replaced).toBe("ZZ Sitting");
    await enteredOn("ZZ This year", "2026-10-15");
    expect([await mayPost("ASHA"), await mayPost("BELA")]).toEqual([false, true]);
    at("2027-06-15");
    expect(await as("ASHA", councilView)).toMatchObject({ council: null, canPost: false });
    // Last year's still ran on the day the old one was entered, but the two never stood on record together while it did.
    at(TODAY);
    await undated();
    expect((await save("CHIRAG", { name: "ZZ Last year", termFrom: "2025-08-01", termTo: "2026-08-31" })).replaced).toBeUndefined();
    await enteredOn("ZZ Last year", TODAY);
    expect([await mayPost("ASHA"), await mayPost("CHIRAG")]).toEqual([true, false]);
  });

  it("the office is told, and it stays on the page, when the council it saves takes the place of the one that sat", async () => {
    await undated();
    await signIn("ADMIN", "POST /bulletin/council");
    const form = new FormData();
    for (const [k, v] of Object.entries({ seats: "1", name: "ZZ New", termFrom: "2026-12-01", termTo: "2027-05-31", seat_NONE: "ZZ-BELA, President", postRows: "0" })) form.set(k, v);
    const done = await saveCouncilAction(FORM_IDLE, form);
    expect(done).toMatchObject({ ok: true, message: "The council is saved." });
    expect((done as { note?: string }).note).toContain('The council "ZZ Sitting" was entered without a year, and because of the council you saved it is no longer today\'s');
  });

  it("a seat whose student has left is named as empty, the council of today leaves them out, and the office still reads them as left", async () => {
    await undated();
    await owner.committee.updateMany({ where: { schoolId: id.college!, kind: "STUDENT_COUNCIL" }, data: { termFrom: "2026-08-01", termTo: "2027-05-31", membersJson: JSON.stringify([{ name: "ZZ ASHA", role: "", membershipId: people.ASHA.membership, seat: "SPORTS" }, { name: "ZZ BELA", role: "", membershipId: people.BELA.membership, seat: "NSS" }, { name: "ZZ Typed", role: "", membershipId: null, seat: "NCC" }]) } });
    const years = async () => (await as("ADMIN", councilRecord)).years[0]!;
    expect((await years()).emptySeats).not.toContain("SPORTS");
    await left("ASHA", "2026-10-19");
    try {
      const year = await years();
      expect(year.emptySeats).toContain("SPORTS");
      expect(year.emptySeats).not.toEqual(expect.arrayContaining(["NSS"]));
      expect(year.emptySeats).not.toContain("NCC");
      expect(year.members.map((m) => [m.name, m.left])).toEqual([["ZZ ASHA", true], ["ZZ BELA", false], ["ZZ Typed", false]]);
      expect((await as("BELA", councilView)).council).toMatchObject({ members: [{ name: "ZZ BELA" }], others: [{ name: "ZZ Typed" }] });
      await signIn("BELA", "GET /bulletin/council");
      expect(drawn(await CouncilPage({ searchParams: Promise.resolve({}) }))).not.toContain("ZZ ASHA");
    } finally {
      await left("ASHA", null);
    }
  });

  it("a student who left sits on no other body after that day", async () => {
    const committeeId = (await owner.committee.create({ data: { schoolId: id.college!, kind: "LIBRARY", name: "ZZ Library" }, select: { id: true } })).id;
    await owner.committeeMember.create({ data: { schoolId: id.college!, committeeId, membershipId: people.CHIRAG.membership, name: "ZZ CHIRAG", seat: "STUDENT", role: "", joinedOn: "2026-07-01" } });
    const day = async () => (await as("ADMIN", councilRecord)).otherBodies.find((b) => b.name === "ZZ CHIRAG")!.to;
    expect(await day()).toBeNull();
    await left("CHIRAG", "2026-10-19");
    try {
      expect(await day()).toBe("2026-10-19");
    } finally {
      await left("CHIRAG", null);
    }
  });
});

describe("a project's report and a certificate of field work are for the student's own head (files)", () => {
  it("the head of another department does not open them, unless they guide the project", async () => {
    const schoolId = id.college!;
    const file = (what: string) => `zz-mend3-${what}-${STAMP}`;
    const project = (what: string, guide: Who) => owner.project.create({ data: { schoolId, title: "ZZ Project", guideMembershipId: people[guide].membership, studentMembershipIds: JSON.stringify([people.ASHA.membership]), reportFileId: file(what), createdByUserId: people.ADMIN.user } });
    await project("report", "TEACHER");
    await project("guided", "FARHEAD");
    const agencyId = (await owner.fieldAgency.create({ data: { schoolId, name: "ZZ Agency" }, select: { id: true } })).id;
    await owner.fieldPlacement.create({ data: { schoolId, offeringId: id.offering!, studentMembershipId: people.ASHA.membership, agencyId, teacherMembershipId: people.TEACHER.membership, fromKey: "2026-07-01", toKey: "2026-11-30", certificateFileId: file("agency"), createdByUserId: people.ADMIN.user } });
    const opens = (what: string, who: Who) => as(who, async (x) => (await authorizeFileRead(file(what), x)).allowed);
    for (const what of ["report", "agency"]) expect([await opens(what, "HEAD"), await opens(what, "FARHEAD"), await opens(what, "TEACHER"), await opens(what, "PRINCIPAL"), await opens(what, "ASHA"), await opens(what, "BELA")], what).toEqual([true, false, true, true, true, false]);
    expect(await opens("guided", "FARHEAD")).toBe(true);
  });
});

describe("a notice that fails when a teacher leaves (files)", () => {
  it("is logged by the error's name, not with what the database was asked", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      // The database refuses a query it cannot read, and its error carries the whole query.
      await as("ADMIN", (x) => tellToGuideInstead(x.schoolId!, { zz: "ZZ words of the query" } as unknown as string));
      const lines = said.mock.calls.map((l) => inspect(l)).filter((l) => l.includes("[open-guiding]"));
      expect(lines).toEqual([expect.stringContaining("'PrismaClientValidationError'")]);
      expect(lines[0]).not.toContain("ZZ words");
    } finally {
      said.mockRestore();
    }
  });
});
