/**
 * An activity put right, and what more it says (24 December 2026): the quality desk's register, a head's own page and
 * the NSS and NCC units, until the report that counts the activity is with the principal; the earlier years of a unit;
 * a faculty programme of fewer than five days; an agreement that activities name; and two lists that stopped without a
 * word. Every college and person here is this file's own and is removed at the end by its id.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { React?: typeof React }).React = React;
const who = vi.hoisted(() => ({ ctx: null as never }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireUser: async () => who.ctx, requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

// The question a button asks is not in the drawn page: here it is written beside the button.
vi.mock("@/components/ui/confirm-submit", () => ({ ConfirmSubmit: ({ confirm, children }: { confirm: string; children: React.ReactNode }) => React.createElement("button", { type: "submit", "data-asks": confirm }, children) }));

import { activityChangeSchema, activitySaveSchema, corpsActivityChangeSchema, corpsActivitySaveSchema, researchItemUpdateSchema } from "@edulink/contracts";
import { moreOf, staffOfForm } from "@/lib/activity-form";
import { caseYear } from "@/lib/cases/yearly";
import * as corps from "@/lib/corps";
import { db } from "@/lib/db";
import { FORM_IDLE } from "@/lib/form-state";
import * as iqac from "@/lib/iqac";
import { gatherFacts, naacFacts } from "@/lib/iqac-facts";
import { buildFiling } from "@/lib/iqac-filings";
import { lockRegister } from "@/lib/research-items";
import { CorpsPage } from "@/components/stream-records/corps-page";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const t = translator("en");
const STAMP = Date.now();
const TAG = randomUUID().slice(0, 8).toUpperCase();
const schools: string[] = [];
const users: string[] = [];

type Person = { userId: string; membershipId: string; schoolId: string; role: string };
async function college(label: string, kind = "COLLEGE"): Promise<string> {
  const n = schools.length;
  const { id } = await db.school.create({ data: { name: `ZZ Gap events ${label} ${STAMP}`, slug: `zz-gap-events-${n}-${TAG.toLowerCase()}`, code: `ZV${n}${TAG}`, contactEmail: `zz-gapevents-school${n}-${TAG}@test.invalid`, timezone: "Asia/Kolkata", kind }, select: { id: true } });
  schools.push(id);
  if (kind === "COLLEGE") await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: id, module })) });
  return id;
}
async function person(schoolId: string, name: string, role: string, leftAt: Date | null = null): Promise<Person> {
  const user = await db.user.create({ data: { name: `ZZ ${name}`, email: `zz-gapevents-${users.length}-${TAG}@test.invalid` }, select: { id: true } });
  users.push(user.id);
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z"), leftAt, ...(role === "STUDENT" ? { studentCode: `ZV${users.length}${TAG}` } : {}) }, select: { id: true } });
  return { userId: user.id, membershipId: m.id, schoolId, role };
}
const as = (p: Person): ActiveContext =>
  ({ sessionId: "test-session", membershipId: p.membershipId, schoolId: p.schoolId, role: p.role, user: { id: p.userId, name: "ZZ Events", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", locale: "en", channels: { push: true, email: true } } } }) as unknown as ActiveContext;
const draw = (node: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)))
    .replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const logged = async (schoolId: string, action: string) => (await db.auditLog.findMany({ where: { schoolId, action }, orderBy: { createdAt: "asc" }, select: { targetId: true, actorUserId: true, meta: true } })).map((l) => ({ ...l, meta: JSON.parse(l.meta ?? "{}") as Record<string, unknown> }));
const refused = (work: Promise<unknown>) => work.then(() => ({ key: "saved" }), (e: unknown) => ({ key: (e as { key?: string }).key ?? String(e), status: (e as { status?: number }).status, vars: (e as { vars?: unknown }).vars, field: (e as { field?: string }).field }));

type Item = Awaited<ReturnType<typeof iqac.listActivities>>["items"][number];
/** An activity as it stands, as a correction sends it whole. */
const again = (a: Item, change: Record<string, unknown> = {}) => {
  const { detail = {}, people = [] } = a;
  const parts = Object.fromEntries(people.flatMap((p) => (p.part ? [[p.membershipId, p.part]] : [])));
  return activityChangeSchema.parse({ kind: a.kind, title: a.title, at: a.at, participants: a.participants, participantMembershipIds: people.map((p) => p.membershipId), theme: a.theme, hours: a.hours, mark: a.mark, awareness: a.awareness, agreementId: a.agreementId, endsOn: a.endsOn, detail: { ...detail, parts }, version: a.version, ...change });
};
const say = (change: Record<string, unknown>) => activitySaveSchema.parse({ kind: "EXTENSION", title: "ZZ Something", at: "2026-08-10", participants: 0, participantMembershipIds: [], theme: null, departmentId: null, fileId: null, ...change });
const one = async (p: Person, title: string) => (await iqac.listActivities(as(p))).items.find((a) => a.title === title)!;
const paper = (schoolId: string, kind: "AQAR" | "SSR" | "NBA_SAR", year: number, status: string, cycleId: string | null = null) => db.collegeFiling.create({ data: { schoolId, kind, year, status, cycleId, format: "MARKDOWN", body: "ZZ", hash: "zz" }, select: { id: true } }).then((r) => r.id);
/** The hour a college's activities were written down: the database's own clock sets it, which the clock held still above does not move, and a report closes only what was written before it. */
const writtenDown = (schoolId: string, iso: string) => db.activity.updateMany({ where: { schoolId }, data: { createdAt: new Date(iso) } });

let school = "";
let desk: Person;
let head: Person;
let principal: Person;
let asha: Person;
let ravi: Person;
const depts: string[] = [];

beforeAll(async () => {
  school = await college("Main");
  desk = await person(school, "Coordinator", "IQAC");
  head = await person(school, "Head", "HOD");
  principal = await person(school, "Principal", "PRINCIPAL");
  asha = await person(school, "Asha Rao", "FACULTY");
  ravi = await person(school, "Ravi Nair", "FACULTY");
  for (const code of ["MECH", "CIVIL"]) depts.push((await db.department.create({ data: { schoolId: school, code, name: `ZZ ${code}`, ...(code === "MECH" ? { hodMembershipId: head.membershipId } : {}) }, select: { id: true } })).id);
  await db.departmentFaculty.create({ data: { schoolId: school, membershipId: asha.membershipId, departmentId: depts[0]! } });
  await db.departmentFaculty.create({ data: { schoolId: school, membershipId: ravi.membershipId, departmentId: depts[1]! } });
}, 120_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));
});
afterAll(async () => {
  vi.useRealTimers();
  for (const id of schools) await db.school.delete({ where: { id } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

/* The register -------------------------------------------------------------- */

describe("an activity on the register is put right", () => {
  const heads = async () => (await gatherFacts(school, "2026-06-01", "2027-05-31", {})).facts.extensionParticipants;

  it("a camp of 60 typed as 600 is corrected to 60: the figure follows, everything it did not say stays, and the log names only what changed", async () => {
    await iqac.addActivity(as(desk), say({ title: "ZZ Blood camp", participants: 600, participantMembershipIds: [asha.membershipId], endsOn: "2026-08-12", detail: { organiser: "ZZ Rotary", place: "ZZ Hall", budgetPaise: 1234550, men: 20, women: 40, outcome: "ZZ 48 units", themes: ["GENDER"], goals: [3, 5], held: "CONDUCTED", parts: { [asha.membershipId]: "ORGANISER", [ravi.membershipId]: "SPEAKER" } } }));
    expect(await heads()).toBe(600);
    const a = await one(desk, "ZZ Blood camp");
    expect(a).toMatchObject({ endsOn: "2026-08-12", closedBy: null, detail: { organiser: "ZZ Rotary", budgetPaise: 1234550, men: 20, women: 40, goals: [3, 5] }, people: [{ name: "ZZ Asha Rao", part: "ORGANISER" }] });
    const file = `${randomUUID()}.pdf`;
    await db.activity.update({ where: { id: a.id }, data: { fileId: file } });
    const { version } = await one(desk, "ZZ Blood camp");
    await iqac.updateActivity(as(desk), a.id, again(a, { participants: 60, version }));
    expect(await heads()).toBe(60);
    expect(await one(desk, "ZZ Blood camp")).toMatchObject({ participants: 60, fileId: file, endsOn: "2026-08-12", detail: a.detail, people: a.people });
    const lines = (await logged(school, "iqac.activity.change")).filter((l) => l.targetId === a.id);
    expect(lines).toEqual([{ targetId: a.id, actorUserId: desk.userId, meta: { kind: "EXTENSION", at: "2026-08-10", fields: ["participants"] } }]);
  });

  it("two who correct it at once: one is written, the other is told that it changed; one removed meanwhile is told so too", async () => {
    await iqac.addActivity(as(desk), say({ title: "ZZ Two at once" }));
    const a = await one(desk, "ZZ Two at once");
    const both = await Promise.all([1, 2].map((n) => refused(iqac.updateActivity(as(desk), a.id, again(a, { participants: n })))));
    expect(both.map((r) => r.key).sort()).toEqual(["iqac.activityDetail.refuseChanged", "saved"]);
    expect((await logged(school, "iqac.activity.change")).filter((l) => l.targetId === a.id)).toHaveLength(1);
    await iqac.removeActivity(as(desk), a.id);
    expect(await refused(iqac.updateActivity(as(desk), a.id, again(a)))).toMatchObject({ key: "iqac.refuseNoItem" });
  });

  it("the last day is not before the first, and the men and women are no more than all; a head count left at 0 is the two together", async () => {
    const add = (change: Record<string, unknown>) => refused(iqac.addActivity(as(desk), say(change)));
    expect(await add({ endsOn: "2026-08-09" })).toMatchObject({ key: "iqac.activityDetail.refuseEnds", status: 422, field: "endsOn" });
    expect(await add({ participants: 10, detail: { men: 6, women: 5 } })).toMatchObject({ key: "iqac.activityDetail.refuseHeads", status: 422, field: "men" });
    expect(await add({ title: "ZZ Added up", detail: { men: 6, women: 5 } })).toEqual({ key: "saved" });
    const a = await one(desk, "ZZ Added up");
    expect(a.participants).toBe(11);
    expect(await refused(iqac.updateActivity(as(desk), a.id, again(a, { participants: 10 })))).toMatchObject({ key: "iqac.activityDetail.refuseHeads" });
  });

  it("a head count that was the people named follows them when one is taken off; one that was typed stays", async () => {
    const both = [asha.membershipId, ravi.membershipId];
    await iqac.addActivity(as(desk), say({ title: "ZZ Named alone", participantMembershipIds: both }));
    await iqac.addActivity(as(desk), say({ title: "ZZ Typed", participants: 40, participantMembershipIds: both }));
    for (const [title, n] of [["ZZ Named alone", 1], ["ZZ Typed", 40]] as const) {
      const a = await one(desk, title);
      await iqac.updateActivity(as(desk), a.id, again(a, { participantMembershipIds: [asha.membershipId], detail: {} }));
      expect(await one(desk, title), title).toMatchObject({ participants: n, staffParticipants: 1 });
    }
  });

  it("a head corrects the department's own, and whoever another department named stays on it; another department's is not theirs", async () => {
    const make = (title: string, departmentId: string) => iqac.addActivity(as(desk), say({ title, departmentId, participantMembershipIds: [ravi.membershipId] }));
    await make("ZZ Of Mech", depts[0]!);
    await make("ZZ Of Civil", depts[1]!);
    const mine = await one(head, "ZZ Of Mech");
    await iqac.updateActivity(as(head), mine.id, again(mine, { participantMembershipIds: [ravi.membershipId, asha.membershipId], detail: { parts: { [ravi.membershipId]: "SPEAKER" } } }));
    expect((await one(desk, "ZZ Of Mech")).people).toEqual([{ membershipId: ravi.membershipId, name: "ZZ Ravi Nair", part: "SPEAKER" }, { membershipId: asha.membershipId, name: "ZZ Asha Rao", part: null }]);
    expect((await iqac.listActivities(as(head))).items.map((a) => a.title)).not.toContain("ZZ Of Civil");
    const theirs = await one(desk, "ZZ Of Civil");
    expect(await refused(iqac.updateActivity(as(head), theirs.id, again(theirs)))).toMatchObject({ key: "iqac.refuseNoItem" });
    const outsider = await person(await college("Neighbour"), "Neighbour", "IQAC");
    expect(await refused(iqac.updateActivity(as(outsider), mine.id, again(mine)))).toMatchObject({ key: "iqac.refuseNoItem" });
    for (const p of [principal, asha]) expect((await refused(iqac.updateActivity(as(p), theirs.id, again(theirs)))).key, p.role).toMatch(/^(access|iqac)\.(?!refuseNoItem)/);
  });

  it("the door corrects it for the desk alone, and a school of classes 1 to 12 has none", async () => {
    await iqac.addActivity(as(desk), say({ title: "ZZ By the door" }));
    const a = await one(desk, "ZZ By the door");
    const { POST } = await import("@/app/api/v1/iqac/activities/[activityId]/route");
    const press = async (p: Person) => {
      __resetCookies();
      __setHeaders({});
      await createSession(p.userId, { schoolId: p.schoolId, role: p.role as never });
      who.ctx = as(p) as never;
      return POST(new Request("http://localhost/api", { method: "POST", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify(again(a, { title: "ZZ Through the door" })) }), { params: Promise.resolve({ activityId: a.id }) });
    };
    vi.useRealTimers();
    expect((await press(principal)).status).toBe(403);
    expect((await press(await person(await college("Classes", "SCHOOL"), "School office", "ADMIN"))).status).toBeGreaterThanOrEqual(403);
    expect((await one(desk, "ZZ By the door")).id).toBe(a.id);
    const done = await press(desk);
    expect(done.status).toBe(200);
    expect(((await done.json()) as { items: Item[] }).items.find((x) => x.id === a.id)!.title).toBe("ZZ Through the door");
  });
});

/* Closed by a report --------------------------------------------------------- */

describe("a report that counts the activity closes it", () => {
  let place = "";
  let cell: Person;
  beforeAll(async () => {
    place = await college("Reports");
    cell = await person(place, "Cell", "IQAC");
  });

  it("the yearly report with the principal, signed or filed closes its own year: no correction, no removal, and nothing moved into it; returned, it opens", async () => {
    await iqac.addActivity(as(cell), say({ title: "ZZ Last of the year", at: "2026-05-31" }));
    await iqac.addActivity(as(cell), say({ title: "ZZ First of the next", at: "2026-06-01" }));
    const report = await paper(place, "AQAR", 2025, "DRAFT");
    for (const status of ["DRAFT", "RETURNED", "AWAITING_SIGNOFF", "SIGNED_OFF", "FILED"]) {
      await db.collegeFiling.update({ where: { id: report }, data: { status } });
      const shut = !["DRAFT", "RETURNED"].includes(status);
      const [last, first] = [await one(cell, "ZZ Last of the year"), await one(cell, "ZZ First of the next")];
      expect([last.closedBy, first.closedBy], status).toEqual([shut ? "YEARLY_REPORT" : null, null]);
      const no = { key: `iqac.activityDetail.${({ AWAITING_SIGNOFF: "refuseSent", SIGNED_OFF: "refuseSigned" } as Record<string, string>)[status] ?? "refuseFiled"}`, status: 409, vars: { year: "2025-26" } };
      const change = refused(iqac.updateActivity(as(cell), last.id, again(last, { participants: last.participants + 1 })));
      expect(await change, status).toEqual(shut ? { ...no, field: undefined } : { key: "saved" });
      expect(await refused(iqac.updateActivity(as(cell), first.id, again(first, { participants: first.participants + 1 }))), status).toEqual({ key: "saved" });
      if (!shut) continue;
      expect(await refused(iqac.removeActivity(as(cell), last.id)), status).toMatchObject(no);
      const now = await one(cell, "ZZ First of the next");
      expect(await refused(iqac.updateActivity(as(cell), now.id, again(now, { at: "2026-05-30" }))), `${status}: moved in`).toMatchObject(no);
    }
    expect(await db.activity.count({ where: { schoolId: place, title: "ZZ Last of the year" } })).toBe(1);
  });

  it("a self-study closes the days of its own years alone, and a report of another kind closes none", async () => {
    const other = await college("Self-study");
    const quality = await person(other, "Quality", "IQAC");
    const cycle = await db.accreditationCycle.create({ data: { schoolId: other, framework: "NAAC_RAF", institutionType: "AFFILIATED_UG", windowFrom: "2021-06-01", windowTo: "2026-05-31" }, select: { id: true } });
    for (const [title, at] of [["ZZ Before", "2021-05-31"], ["ZZ Within", "2021-06-01"], ["ZZ After", "2026-06-01"]] as const) await iqac.addActivity(as(quality), say({ title, at }));
    await paper(other, "SSR", 2025, "SIGNED_OFF", cycle.id);
    await paper(other, "NBA_SAR", 2026, "FILED");
    const { items } = await iqac.listActivities(as(quality));
    expect(Object.fromEntries(items.map((a) => [a.title, a.closedBy]))).toEqual({ "ZZ Before": null, "ZZ Within": "SELF_STUDY", "ZZ After": null });
    expect(await refused(iqac.removeActivity(as(quality), items.find((a) => a.title === "ZZ Within")!.id))).toMatchObject({ key: "iqac.activityDetail.refuseSelfStudySigned", status: 409 });
    expect(await refused(iqac.removeActivity(as(quality), items.find((a) => a.title === "ZZ After")!.id))).toEqual({ key: "saved" });
  });
});

it("an activity added after the report was made, its year typed wrong, is not one the report counted: it is moved to its own year, or taken off", async () => {
  const s = await college("Late");
  const cell = await person(s, "Late", "IQAC");
  await iqac.addActivity(as(cell), say({ title: "ZZ Counted", at: "2025-08-10" }));
  await paper(s, "AQAR", 2025, "FILED");
  for (const title of ["ZZ Wrong year", "ZZ Not held"]) await iqac.addActivity(as(cell), say({ title, at: "2025-08-10" }));
  const at = async (title: string) => (await one(cell, title)).closedBy;
  expect([await at("ZZ Counted"), await at("ZZ Wrong year")]).toEqual(["YEARLY_REPORT", null]);
  const wrong = await one(cell, "ZZ Wrong year");
  await iqac.updateActivity(as(cell), wrong.id, again(wrong, { at: "2026-08-10" }));
  expect((await one(cell, "ZZ Wrong year")).at).toBe("2026-08-10");
  await iqac.removeActivity(as(cell), (await one(cell, "ZZ Not held")).id);
  const counted = await one(cell, "ZZ Counted");
  expect(await refused(iqac.updateActivity(as(cell), counted.id, again(counted, { at: "2026-08-10" })))).toMatchObject({ key: "iqac.activityDetail.refuseFiled" });
});

/* A faculty programme's days --------------------------------------------------- */

it("a faculty development programme of five days is counted, one of four is not, and one with no last day is counted as before; the figure and the register say so", async () => {
  const s = await college("Training");
  const cell = await person(s, "Trainer", "IQAC");
  const staff: Person[] = [];
  for (const n of [1, 2, 3, 4]) staff.push(await person(s, `Teacher ${n}`, "FACULTY"));
  const fdp = (n: number, endsOn: string | null) => iqac.addActivity(as(cell), say({ kind: "FDP", title: `ZZ Programme ${n}`, at: "2026-07-06", endsOn, participantMembershipIds: [staff[n - 1]!.membershipId] }));
  const figure = async () => {
    const g = await gatherFacts(s, "2026-06-01", "2027-05-31", {});
    return { trained: g.evidence.staffInFdp!.map((e) => e.label.replace(/ \(.*/, "")), why: g.reasons.staffInFdp };
  };
  await fdp(1, "2026-07-10");
  await fdp(3, null);
  expect(await figure()).toMatchObject({ trained: expect.arrayContaining(["ZZ Programme 1", "ZZ Programme 3"]) });
  expect(JSON.stringify((await figure()).why ?? null)).not.toContain("trainings");
  const before = (await gatherFacts(s, "2026-06-01", "2027-05-31", {})).facts.staffInFdp;
  await fdp(2, "2026-07-09");
  await fdp(4, "2026-07-06");
  const after = await figure();
  expect(after.trained.sort()).toEqual(["ZZ Programme 1", "ZZ Programme 3"]);
  expect(JSON.stringify(after.why)).toContain("trainings:2");
  expect((await gatherFacts(s, "2026-06-01", "2027-05-31", {})).facts.staffInFdp).toBe(before);
  expect((await iqac.listActivities(as(cell))).trainingsNotCounted).toBe(2);
  // The four days corrected to five: counted.
  const short = await one(cell, "ZZ Programme 2");
  await iqac.updateActivity(as(cell), short.id, again(short, { endsOn: "2026-07-10" }));
  expect((await figure()).trained).toContain("ZZ Programme 2");
});

/* The units ----------------------------------------------------------------- */

describe("the NSS and NCC units", () => {
  let unit = "";
  let officer: Person;
  const v: Record<string, Person> = {};
  const save = (change: Record<string, unknown>) => corpsActivitySaveSchema.parse({ title: "ZZ Day", at: "2026-09-05", hours: 4, camp: false, participantMembershipIds: [], ...change });
  const row = async (title: string, year?: number) => (await corps.corpsDesk(as(officer), "NSS", year)).activities.find((a) => a.title === title)!;
  const fix = (a: Awaited<ReturnType<typeof row>>, change: Record<string, unknown>) => corpsActivityChangeSchema.parse({ title: a.title, at: a.at, hours: a.hours, camp: a.camp, nationalDay: a.nationalDay, participantMembershipIds: a.participantIds, endsOn: a.endsOn, detail: a.detail, version: a.version, ...change });
  beforeAll(async () => {
    unit = await college("Unit");
    officer = await person(unit, "Officer", "ADMIN");
    const dept = (await db.department.create({ data: { schoolId: unit, code: "ARTS", name: "ZZ Arts" }, select: { id: true } })).id;
    const programmeId = (await db.programme.create({ data: { schoolId: unit, departmentId: dept, code: "BA", name: "ZZ BA", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
    const schemeId = (await db.scheme.create({ data: { schoolId: unit, programmeId, name: "ZZ BA", effectiveYear: 2024 }, select: { id: true } })).id;
    for (const [name, enrolledOn, leftOn] of [["Stayed", "2025-07-01", null], ["Left later", "2025-07-01", "2026-08-01"], ["Left then", "2025-07-01", "2026-02-01"], ["New", "2026-07-01", null]] as const) {
      const p = (v[name] = await person(unit, name, "STUDENT"));
      await db.studentProgramme.create({ data: { schoolId: unit, studentMembershipId: p.membershipId, programmeId, schemeId, entryYear: 2025, semester: 3 } });
      await db.corpsEnrolment.create({ data: { schoolId: unit, corps: "NSS", studentMembershipId: p.membershipId, unit: "ZZ Unit", enrolledOn, leftOn } });
    }
  }, 60_000);

  it("120 hours typed for 12 are corrected, and each student's hours follow; who was not enrolled that day is refused; two lines of one activity stay refused", async () => {
    await corps.addCorpsActivity(as(officer), "NSS", save({ title: "ZZ River clean-up", hours: 120, participantMembershipIds: [v.Stayed!.membershipId], detail: { partner: "ZZ Village" } }));
    await corps.addCorpsActivity(as(officer), "NSS", save({ title: "ZZ Tree day", participantMembershipIds: [v.Stayed!.membershipId] }));
    const a = await row("ZZ River clean-up");
    await corps.updateCorpsActivity(as(officer), "NSS", a.id, fix(a, { hours: 12, endsOn: "2026-09-06" }));
    const d = await corps.corpsDesk(as(officer), "NSS");
    expect(d.enrolled.find((e) => e.studentMembershipId === v.Stayed!.membershipId)!.hours).toBe(16);
    const now = await row("ZZ River clean-up");
    expect(now).toMatchObject({ hours: 12, endsOn: "2026-09-06", detail: { partner: "ZZ Village" } });
    expect((await logged(unit, "duties.corps.change")).map((l) => l.meta)).toEqual([{ corps: "NSS", at: "2026-09-05", fields: ["endsOn", "hours"] }]);
    const no = (change: Record<string, unknown>) => refused(corps.updateCorpsActivity(as(officer), "NSS", now.id, fix(now, change)));
    expect(await no({ participantMembershipIds: [v["Left then"]!.membershipId] })).toMatchObject({ key: "duties.corps.refuseNotEnrolledOn" });
    expect(await no({ title: " zz tree  day" })).toMatchObject({ key: "duties.corps.refuseSameActivity", status: 409 });
    expect(await no({ endsOn: "2026-12-25" })).toMatchObject({ key: "duties.corps.refuseEndsFuture", field: "endsOn" });
    expect(await no({ version: a.version, hours: 13 })).toMatchObject({ key: "iqac.activityDetail.refuseChanged", status: 409 });
    expect(await refused(corps.updateCorpsActivity(as(officer), "NCC", now.id, fix(now, {})))).toMatchObject({ key: "iqac.refuseNoItem" });
    expect((await refused(corps.updateCorpsActivity(as(await person(unit, "No duty", "FACULTY")), "NSS", now.id, fix(now, {})))).key).not.toBe("saved");
    // Men and women with nobody ticked: the unit's page and the register say one number.
    await corps.addCorpsActivity(as(officer), "NSS", save({ title: "ZZ Rally", detail: { men: 10, women: 12 } }));
    expect((await row("ZZ Rally")).participants).toBe(22);
    expect((await iqac.listActivities(as(officer))).items.find((x) => x.title === "ZZ Rally")!.participants).toBe(22);
    // The register keeps the unit's activity off its own form.
    const onRegister = (await iqac.listActivities(as(officer))).items.find((x) => x.id === now.id)!;
    expect(onRegister.people, "no student is named there").toBeUndefined();
    expect(await refused(iqac.updateActivity(as(officer), now.id, again(onRegister, { participantMembershipIds: [] })))).toMatchObject({ key: "iqac.refuseUnitActivity" });
  });

  it("a year that is over is opened: its activities, its hours, and who was in the unit then", async () => {
    const at = "2026-01-10";
    const all = ["Stayed", "Left later", "Left then"].map((n) => v[n]!.membershipId);
    await corps.addCorpsActivity(as(officer), "NSS", save({ title: "ZZ Winter camp", at, endsOn: "2026-01-16", hours: 56, camp: true, participantMembershipIds: all }));
    const now = await corps.corpsDesk(as(officer), "NSS");
    expect(now).toMatchObject({ year: 2026, current: true, years: [2026, 2025] });
    expect(now.activities.map((a) => a.title)).not.toContain("ZZ Winter camp");
    const then = await corps.corpsDesk(as(officer), "NSS", 2025);
    expect(then).toMatchObject({ year: 2025, current: false });
    expect(then.activities.map((a) => a.title)).toEqual(["ZZ Winter camp"]);
    expect(then.enrolled.map((e) => [e.name, e.hours])).toEqual([["ZZ Left later", 56], ["ZZ Stayed", 56]]);
    expect(then.left?.map((e) => e.name)).toEqual(["ZZ Left then"]);
    expect(await refused(corps.corpsDesk(as(officer), "NSS", 2027))).toMatchObject({ key: "iqac.countedRefuseYear" });
    // Somebody named on it who has since left the unit stays named when only the hours are put right.
    const camp = await row("ZZ Winter camp", 2025);
    await corps.updateCorpsActivity(as(officer), "NSS", camp.id, fix(camp, { hours: 50 }));
    expect((await row("ZZ Winter camp", 2025)).participantIds!.slice().sort()).toEqual(all.slice().sort());
  });

  it("the unit's page: the year, the form filled in, no enrolling in a year that is over, and a closed activity says why", async () => {
    who.ctx = as(officer) as never;
    const { CorpsPage } = await import("@/components/stream-records/corps-page");
    const page = async (q: Record<string, string>) => draw(await CorpsPage({ corps: "NSS", searchParams: Promise.resolve(q) }));
    const camp = await row("ZZ Winter camp", 2025);
    const now = await page({});
    expect(now).toContain('id="enrol-form"');
    expect(now).toContain('<option value="2025">2025-26</option>');
    const edit = await page({ year: "2025", activity: camp.id });
    expect(edit).toContain(t("iqac.activityDetail.changeTitle", { title: "ZZ Winter camp" }));
    expect(edit).toContain(`name="version" value="${camp.version}"`);
    expect(edit).toContain(`checked="" value="${v["Left then"]!.membershipId}"`);
    expect(edit).not.toContain('id="enrol-form"');
    expect(edit).toContain(t("duties.corps.statEnrolledPast"));
    await paper(unit, "AQAR", 2025, "FILED");
    const shut = await page({ year: "2025", activity: camp.id });
    expect(shut).toContain(t("iqac.activityDetail.closed.YEARLY_REPORT"));
    expect(shut).not.toContain('name="activityId"');
    expect(await refused(corps.updateCorpsActivity(as(officer), "NSS", camp.id, fix(camp, { hours: 9 })))).toMatchObject({ key: "iqac.activityDetail.refuseFiled" });
    expect(await refused(corps.removeCorpsActivity(as(officer), "NSS", camp.id))).toMatchObject({ key: "iqac.activityDetail.refuseFiled" });
  });

  it("the officer's form writes the correction, and what is refused stays as it was typed", async () => {
    who.ctx = as(officer) as never;
    const { changeCorpsActivityAction } = await import("@/app/(app)/duties/actions");
    const a = await row("ZZ Tree day");
    const form = new FormData();
    for (const [k, x] of Object.entries({ corps: "NSS", year: "2026", activityId: a.id, version: a.version!, title: a.title, at: a.at, hours: "6,5", participant: v.Stayed!.membershipId, place: "ZZ Hill", budget: "1,250.50", goal: "15" })) form.append(k, x);
    form.set("hours", "six");
    expect(await changeCorpsActivityAction(FORM_IDLE, form)).toMatchObject({ ok: false, field: "hours", message: t("duties.corps.refuseHours"), values: { hours: "six", place: "ZZ Hill" } });
    form.set("hours", "6,5");
    expect(await changeCorpsActivityAction(FORM_IDLE, form)).toMatchObject({ ok: true, message: t("iqac.activityDetail.changed") });
    expect(await row("ZZ Tree day")).toMatchObject({ hours: 6.5, detail: { place: "ZZ Hill", budgetPaise: 125050, goals: [15] } });
  });
});

/* Lists and agreements -------------------------------------------------------- */

it("an agreement that activities name is not removed, and it is said how many name it; freed by a correction, it goes", async () => {
  const s = await college("Agreements");
  const cell = await person(s, "Keeper", "IQAC");
  const { id } = await db.researchItem.create({ data: { schoolId: s, kind: "MOU", title: "ZZ With a company", year: 2025 }, select: { id: true } });
  for (const title of ["ZZ Visit", "ZZ Talk"]) await iqac.addActivity(as(cell), say({ kind: "COLLABORATION", title, agreementId: id }));
  expect(await refused(iqac.removeResearchItem(as(cell), id))).toMatchObject({ key: "iqac.activityDetail.refuseAgreementUsed", status: 409, vars: { n: 2 } });
  for (const title of ["ZZ Visit", "ZZ Talk"]) {
    const a = await one(cell, title);
    expect(a.agreementId).toBe(id);
    await iqac.updateActivity(as(cell), a.id, again(a, { agreementId: null }));
  }
  expect(await refused(iqac.removeResearchItem(as(cell), id))).toEqual({ key: "saved" });
});

it("the register says how many older activities it does not show, and shows them by their year; the documents come page by page", async () => {
  const s = await college("Long");
  const cell = await person(s, "Lister", "IQAC");
  await db.activity.createMany({ data: Array.from({ length: 503 }, (_, i) => ({ schoolId: s, kind: "EXTENSION", title: `ZZ ${i}`, at: i < 3 ? "2019-07-01" : "2026-08-01" })) });
  const all = await iqac.listActivities(as(cell));
  expect([all.items.length, all.notShown, all.years]).toEqual([50, 453, [2026, 2019]]);
  expect(all.paging).toEqual({ page: 1, pages: 11, from: 1, to: 50, total: 503 });
  const old = await iqac.listActivities(as(cell), 2019);
  expect([old.items.length, old.notShown]).toEqual([3, 0]);
  await db.iqacFile.createMany({ data: Array.from({ length: 205 }, (_, i) => ({ schoolId: s, fileId: `${randomUUID()}.pdf`, title: `ZZ Paper ${i}`, purpose: "ACTIVITY", uploadedByUserId: cell.userId, createdAt: new Date(Date.UTC(2026, 7, 1, 0, 0, i)) })) });
  const [first, second] = [await iqac.listEvidence(as(cell)), await iqac.listEvidence(as(cell), 2)];
  expect([first.items.length, first.notShown, second.items.length, second.notShown]).toEqual([200, 5, 5, 0]);
  expect(second.items.at(-1)!.title).toBe("ZZ Paper 0");
});

/* The pages and the forms ------------------------------------------------------ */

describe("the register's page", () => {
  const page = async (p: Person, q: Record<string, string> = {}) => {
    who.ctx = as(p) as never;
    const { default: Page } = p.role === "HOD" ? await import("@/app/(app)/hod/research/page") : await import("@/app/(app)/iqac/registers/page");
    const { TeacherResearch } = await import("@/components/iqac/teacher-research");
    const node = await Page({ searchParams: Promise.resolve(q) });
    return draw(p.role === "HOD" ? await TeacherResearch((node as React.ReactElement<Parameters<typeof TeacherResearch>[0]>).props) : node);
  };

  it("shows the document and what was said, opens the form filled in, and asks before anything is removed", async () => {
    const a = await one(desk, "ZZ Blood camp");
    await db.researchItem.create({ data: { schoolId: school, kind: "PUBLICATION", title: "ZZ Paper of the desk", year: 2026 } });
    const list = await page(desk);
    expect(list).toContain(`href="/api/files/${a.fileId}"`);
    expect(list).toContain("ZZ Rotary");
    expect(list).toContain("ZZ Asha Rao (Organiser)");
    expect(list).toContain("₹12,345.50");
    expect(list).toContain(`activity=${a.id}#activity-form`);
    expect(list).toContain(`data-asks="${t("deskParity.researchRemoveConfirm", { title: "ZZ Paper of the desk" })}"`);
    const edit = await page(desk, { activity: a.id });
    expect(edit).toContain(`name="version" value="${a.version}"`);
    expect(edit).toContain('value="12345.5"');
    expect(edit).toContain(`name="part:${asha.membershipId}"`);
    expect(await page(principal, { activity: a.id }), "the head reads").not.toContain('name="version"');
  });

  it("a head of department corrects on their own page", async () => {
    const mine = await one(head, "ZZ Of Mech");
    const html = await page(head, { activity: mine.id });
    expect(html).toContain(`name="version" value="${mine.version}"`);
    expect(html).toContain('name="back" value="/hod/research"');
  });

  it("the form: a person taken off, one added with a part, the document kept, and the money in paise", async () => {
    const form = new FormData();
    for (const id of ["a", "b"]) form.append("named", id);
    form.append("part:a", "OFF");
    form.append("part:b", "CHAIR");
    form.append("staff", "c");
    form.append("part", "SPEAKER");
    expect(staffOfForm(form)).toEqual({ ids: ["b", "c"], parts: { b: "CHAIR", c: "SPEAKER" } });
    form.append("budget", "12,345.50");
    expect(moreOf(form).detail.budgetPaise).toBe(1234550);
    form.set("budget", "a lakh");
    expect(() => moreOf(form)).toThrow(expect.objectContaining({ field: "budget" }));
    who.ctx = as(desk) as never;
    const a = await one(desk, "ZZ Blood camp");
    const { updateActivityAction } = await import("@/app/(app)/iqac/actions");
    const send = new FormData();
    for (const [k, x] of Object.entries({ back: "/iqac/registers", activityId: a.id, version: a.version!, kind: a.kind, title: a.title, at: a.at, participants: "60", named: asha.membershipId, [`part:${asha.membershipId}`]: "OFF", place: "ZZ Ground" })) send.append(k, x);
    expect(await updateActivityAction({ idle: true, ok: false }, send)).toMatchObject({ ok: true });
    expect(await one(desk, "ZZ Blood camp")).toMatchObject({ fileId: a.fileId, people: [], endsOn: null, detail: { place: "ZZ Ground" } });
    const lines = (await logged(school, "iqac.activity.change")).length;
    expect(await updateActivityAction({ idle: true, ok: false }, send), "the same form pressed again").toMatchObject({ ok: true });
    expect(await logged(school, "iqac.activity.change"), "and writes nothing").toHaveLength(lines);
    send.set("place", "ZZ Elsewhere");
    expect(await updateActivityAction({ idle: true, ok: false }, send), "an old page with another change").toMatchObject({ ok: false, message: t("iqac.activityDetail.refuseChanged") });
  });
});

/* What the readers of the second part found (24 December 2026) ------------------ */

describe("a programme attended elsewhere is not one the college conducted", () => {
  const GONE = ["WORKSHOP", "IPR_WORKSHOP", "EXTENSION", "CAREER_GUIDANCE", "CAPACITY_BUILDING", "AUDIT_GREEN"] as const;
  const add = (cell: Person, kind: string, title: string, held: string | null, more: Record<string, unknown> = {}) =>
    iqac.addActivity(as(cell), say({ kind, title, at: "2025-09-10", participants: 30, theme: kind === "CAPACITY_BUILDING" ? "ICT" : null, detail: held ? { held } : {}, ...more }));

  it.each([["2025-06-01", "2026-05-31", "AQAR"], ["2021-06-01", "2026-05-31", "SSR"]] as const)("from %s to %s its workshops, extension work, guidance, skills and audits are left out and named; what says nothing counts", async (from, to, kind) => {
    const s = await college(`Elsewhere ${kind}`);
    const cell = await person(s, "Elsewhere", "IQAC");
    await db.accreditationCycle.create({ data: { schoolId: s, framework: "AFFILIATED_2023", institutionType: "AFFILIATED_UG", windowFrom: "2021-06-01", windowTo: "2026-05-31" } });
    for (const k of GONE) await add(cell, k, `ZZ ${k} elsewhere`, "ATTENDED");
    const counted = async () => {
      const { facts, reasons } = await gatherFacts(s, from, to, {});
      return { facts: Object.fromEntries(["workshops", "iprWorkshops", "extensionProgrammes", "extensionParticipants", "careerGuidanceParticipants", "capacityThemes", "auditOptions"].map((k) => [k, facts[k]])), reasons };
    };
    const none = await counted();
    expect(none.facts).toEqual({ workshops: 0, iprWorkshops: 0, extensionProgrammes: 0, extensionParticipants: 0, careerGuidanceParticipants: 0, capacityThemes: 0, auditOptions: 0 });
    expect(none.reasons).toMatchObject({ workshops: "attended:2", iprWorkshops: "attended:1", extensionProgrammes: "attended:1", careerGuidanceParticipants: "attended:1", capacityThemes: "attended:1", auditOptions: "attended:1" });
    await add(cell, "WORKSHOP", "ZZ Ours", "CONDUCTED");
    for (const k of GONE) await add(cell, k, `ZZ ${k} unsaid`, null);
    expect((await counted()).facts).toEqual({ workshops: 3, iprWorkshops: 1, extensionProgrammes: 1, extensionParticipants: 30, careerGuidanceParticipants: 30, capacityThemes: 1, auditOptions: 1 });
    const { body } = await buildFiling(s, kind, 2025, null);
    expect(body).toContain("Programmes marked as attended elsewhere, not the college's own and not counted");
  });

  it("who took part is counted wherever it was: a faculty programme elsewhere, a match away; the older list's self-study asks for events the college organised", async () => {
    const s = await college("Away");
    const cell = await person(s, "Away", "IQAC");
    const teacher = await person(s, "Away teacher", "FACULTY");
    await add(cell, "FDP", "ZZ Refresher", "ATTENDED", { endsOn: "2025-09-20", participantMembershipIds: [teacher.membershipId] });
    await add(cell, "SPORTS", "ZZ Zonal match", "ATTENDED");
    await add(cell, "CULTURAL", "ZZ Annual day", "CONDUCTED");
    const g = await gatherFacts(s, "2025-06-01", "2026-05-31", {});
    expect(g.facts.staffInFdp).toBeGreaterThan(0);
    expect(g.facts.eventKinds, "the institution conducts").toBe(1);
    expect(naacFacts("AFFILIATED_2023", g).facts.sportsCulturalEvents, "in which students took part").toBe(2);
    expect(naacFacts("AFFILIATED_UG", g, true).facts.sportsCulturalEvents, "the yearly report asks nothing of who held it").toBe(2);
    const older = naacFacts("AFFILIATED_UG", g);
    expect([older.facts.sportsCulturalEvents, older.reasons.sportsCulturalEvents, older.evidence.sportsCulturalEvents!.length]).toEqual([1, "attended:1", 1]);
    expect(Object.keys(older.facts)).not.toContain("sportsCulturalHeld");
  });
});

it("the committees' yearly figures count the awareness programmes the college held, not one attended elsewhere", async () => {
  const s = await college("Awareness");
  const [cell, top] = [await person(s, "Aware", "IQAC"), await person(s, "Aware head", "PRINCIPAL")];
  for (const [title, held] of [["ZZ Ours", "CONDUCTED"], ["ZZ Unsaid", null], ["ZZ Elsewhere", "ATTENDED"]] as const) await iqac.addActivity(as(cell), say({ kind: "WORKSHOP", title, awareness: "HARASSMENT", detail: held ? { held } : {} }));
  expect((await caseYear(as(top), 2026)).kinds.find((k) => k.kind === "HARASSMENT")!.workshops).toBe(2);
});

it("a wrong activity of a signed report is corrected once the report is made again", async () => {
  const s = await college("Again");
  const cell = await person(s, "Maker", "IQAC");
  await iqac.addActivity(as(cell), say({ title: "ZZ Of 4", at: "2025-08-10", participants: 40 }));
  await paper(s, "AQAR", 2025, "SIGNED_OFF");
  await paper(s, "AQAR", 2025, "DRAFT");
  const a = await one(cell, "ZZ Of 4");
  expect(await refused(iqac.updateActivity(as(cell), a.id, again(a, { participants: 4 })))).toEqual({ key: "saved" });
  expect(await refused(iqac.removeActivity(as(cell), a.id))).toEqual({ key: "saved" });
});

it("a signed report lets go of its days once it is made again, and closes them again when that one is sent; the register says what to do", async () => {
  const s = await college("Signed");
  const cell = await person(s, "Signer", "IQAC");
  await iqac.addActivity(as(cell), say({ title: "ZZ Workshop of 4", at: "2025-08-10", participants: 40 }));
  await writtenDown(s, "2026-06-20T06:00:00Z");
  const at = (iso: string) => ({ generatedAt: new Date(iso) });
  const old = await paper(s, "AQAR", 2025, "SIGNED_OFF");
  await db.collegeFiling.update({ where: { id: old }, data: { ...at("2027-01-02T06:00:00Z"), signedOffAt: new Date("2027-01-03T06:00:00Z") } });
  const now = () => one(cell, "ZZ Workshop of 4");
  const mend = async (participants: number) => refused(iqac.updateActivity(as(cell), (await now()).id, again(await now(), { participants })));
  expect(await now()).toMatchObject({ closedBy: "YEARLY_REPORT", closedAs: "SIGNED" });
  expect(await mend(4)).toMatchObject({ key: "iqac.activityDetail.refuseSigned", status: 409, vars: { year: "2025-26" } });
  const fresh = await paper(s, "AQAR", 2025, "DRAFT");
  await db.collegeFiling.update({ where: { id: fresh }, data: at("2027-01-04T06:00:00Z") });
  expect(await mend(4)).toEqual({ key: "saved" });
  await db.collegeFiling.update({ where: { id: fresh }, data: { status: "AWAITING_SIGNOFF" } });
  expect(await now()).toMatchObject({ closedAs: "PRINCIPAL" });
  expect(await mend(5)).toMatchObject({ key: "iqac.activityDetail.refuseSent" });
  // One that is filed closes for good, whatever is made after it.
  await db.collegeFiling.update({ where: { id: old }, data: { status: "FILED" } });
  await db.collegeFiling.update({ where: { id: fresh }, data: { status: "DRAFT" } });
  expect(await now()).toMatchObject({ closedAs: "FILED" });
  expect(await mend(5)).toMatchObject({ key: "iqac.activityDetail.refuseFiled" });
});

describe("the last day of an agreement and the activities under it", () => {
  let s = "";
  let cell: Person;
  let mou = "";
  const end = (endsOn: string | null, more: object = {}) => refused(iqac.updateResearchItem(as(cell), mou, researchItemUpdateSchema.parse({ endsOn, ...more })));
  const functional = async () => (await gatherFacts(s, "2025-06-01", "2026-05-31", {})).facts.mous;
  beforeAll(async () => {
    s = await college("Ended");
    cell = await person(s, "Ender", "IQAC");
    mou = (await db.researchItem.create({ data: { schoolId: s, kind: "MOU", title: "ZZ With a mill", year: 2023, createdAt: new Date("2024-01-10T06:00:00Z") }, select: { id: true } })).id;
    await iqac.addActivity(as(cell), say({ kind: "COLLABORATION", title: "ZZ Joint work", at: "2025-08-10", agreementId: mou }));
    await iqac.addActivity(as(cell), say({ kind: "COLLABORATION", title: "ZZ Later work", at: "2025-09-10", agreementId: mou }));
    await writtenDown(s, "2026-06-20T06:00:00Z");
  });

  it("is not put before one of them, which is named; a year after them is refused too", async () => {
    expect(await end("2024-12-31")).toMatchObject({ key: "papers.refuseAgreementDays", status: 409, vars: { title: "ZZ Joint work", date: "10/08/2025" }, field: "endsOn" });
    expect(await end("2025-08-20")).toMatchObject({ key: "papers.refuseAgreementDays", vars: { title: "ZZ Later work" } });
    expect(await end(null, { year: 2026 })).toMatchObject({ key: "papers.refuseAgreementDays", field: "year" });
    expect(await functional()).toBe(1);
    expect(await end("2025-09-10")).toEqual({ key: "saved" });
  });

  it("is not changed once a report that counts the work under it is filed", async () => {
    const report = await paper(s, "AQAR", 2025, "FILED");
    await db.collegeFiling.update({ where: { id: report }, data: { generatedAt: new Date("2027-01-02T06:00:00Z") } });
    expect(await end("2024-12-31")).toMatchObject({ key: "papers.refuseFiledYearly", vars: { year: "2025-26" } });
    expect(await functional()).toBe(1);
  });

  it("one that ends after the years of the filed reports is still given its last day, or a later one, which changes nothing they hold", async () => {
    const id = (await db.researchItem.create({ data: { schoolId: s, kind: "MOU", title: "ZZ Runs on", year: 2025, createdAt: new Date("2026-07-01T06:00:00Z") }, select: { id: true } })).id;
    await iqac.addActivity(as(cell), say({ kind: "COLLABORATION", title: "ZZ Of its first year", at: "2025-12-10", agreementId: id }));
    await writtenDown(s, "2026-07-02T06:00:00Z");
    const last = (endsOn: string | null, more: object = {}) => refused(iqac.updateResearchItem(as(cell), id, researchItemUpdateSchema.parse({ endsOn, ...more })));
    const before = await functional();
    // The report filed for 2025-26 (the case above) runs to 31 May 2026.
    expect(await last("2026-12-01")).toEqual({ key: "saved" });
    expect(await last("2029-05-31")).toEqual({ key: "saved" });
    expect(await last(null)).toEqual({ key: "saved" });
    expect(await functional()).toBe(before);
    expect(await last("2026-05-30")).toMatchObject({ key: "papers.refuseFiledYearly", vars: { year: "2025-26" } });
    expect(await last("2026-12-01", { title: "ZZ Runs on, renamed" })).toMatchObject({ key: "papers.refuseFiledYearly" });
  });

  it("an activity entered while the agreement is being ended waits, and is refused under one that has ended", async () => {
    const other = (await db.researchItem.create({ data: { schoolId: s, kind: "MOU", title: "ZZ Ending now", year: 2023 }, select: { id: true } })).id;
    let entered: Promise<{ key: string }> = Promise.resolve({ key: "" });
    await db.$transaction(async (raw) => {
      const tx = raw as never;
      await lockRegister(tx, s);
      entered = refused(iqac.addActivity(as(cell), say({ kind: "COLLABORATION", title: "ZZ Too late", at: "2026-08-10", agreementId: other })));
      await new Promise((r) => setTimeout(r, 1500));
      await raw.researchItem.update({ where: { id: other }, data: { endsOn: "2026-06-30" } });
    }, { timeout: 20_000 });
    expect(await entered).toMatchObject({ key: "iqac.refuseAgreementDay" });
  }, 40_000);
});

it("a head count nobody typed follows the men and women when they are corrected, on the register as on the unit's page", async () => {
  const s = await college("Counted");
  const cell = await person(s, "Counter", "IQAC");
  const fix = async (title: string, change: Record<string, unknown>) => {
    const a = await one(cell, title);
    return refused(iqac.updateActivity(as(cell), a.id, again(a, change)));
  };
  await iqac.addActivity(as(cell), say({ title: "ZZ Rally", detail: { men: 20, women: 40 } }));
  expect(await fix("ZZ Rally", { detail: { men: 20, women: 30 } })).toEqual({ key: "saved" });
  expect((await one(cell, "ZZ Rally")).participants).toBe(50);
  expect(await fix("ZZ Rally", { detail: { men: 40, women: 30 } })).toEqual({ key: "saved" });
  expect((await one(cell, "ZZ Rally")).participants).toBe(70);
  // One that was typed is the desk's own, and so is one that is sent anew.
  expect(await fix("ZZ Rally", { participants: 90, detail: { men: 40, women: 30 } })).toEqual({ key: "saved" });
  expect(await fix("ZZ Rally", { detail: { men: 10, women: 30 } })).toEqual({ key: "saved" });
  expect((await one(cell, "ZZ Rally")).participants).toBe(90);
});

describe("what the hint and the refusal say of the men and women", () => {
  it("the register's speak of the names chosen, the unit's page of the students ticked", async () => {
    expect(t("iqac.activityDetail.headsHint")).toContain("by the head count or by the names chosen");
    expect(t("iqac.activityDetail.refuseHeads")).toContain("the names chosen");
    for (const key of ["iqac.activityDetail.headsHintUnit", "iqac.activityDetail.refuseHeadsUnit"] as const) {
      expect(t(key)).toContain("ticked");
      expect(t(key)).not.toContain("head count");
    }
    const s = await college("Ticked");
    const officer = await person(s, "Ticker", "ADMIN");
    const student = await person(s, "Ticked", "STUDENT");
    await db.corpsEnrolment.create({ data: { schoolId: s, corps: "NSS", studentMembershipId: student.membershipId, unit: "ZZ Unit", enrolledOn: "2026-07-01" } });
    const page = async () => {
      who.ctx = as(officer) as never;
      return draw(await CorpsPage({ corps: "NSS", searchParams: Promise.resolve({}) }));
    };
    expect(await page()).toContain(t("iqac.activityDetail.headsHintUnit"));
    expect(await page()).not.toContain(t("iqac.activityDetail.headsHint"));
  });

  it("the unit's refusal is its own", async () => {
    const s = await college("Over");
    const officer = await person(s, "Over", "ADMIN");
    const student = await person(s, "Volunteer", "STUDENT");
    await db.corpsEnrolment.create({ data: { schoolId: s, corps: "NSS", studentMembershipId: student.membershipId, unit: "ZZ Unit", enrolledOn: "2026-07-01" } });
    const save = corpsActivitySaveSchema.parse({ title: "ZZ Walk", at: "2026-09-05", hours: 4, camp: false, participantMembershipIds: [student.membershipId], detail: { men: 20, women: 30 } });
    expect(await refused(corps.addCorpsActivity(as(officer), "NSS", save))).toMatchObject({ key: "iqac.activityDetail.refuseHeadsUnit", field: "men" });
  });

  it("the self-study has one name in Marathi, and the filed report's refusal names all that it refuses", () => {
    const [hi, mr] = [translator("hi"), translator("mr")];
    for (const key of ["iqac.activityDetail.closed.SELF_STUDY", "iqac.activityDetail.refuseSelfStudy"] as const) {
      expect(mr(key)).toContain("स्व-अभ्यास अहवाल");
      expect(mr(key)).not.toContain("स्वयं-अध्ययन");
    }
    for (const [say, last, gone] of [[t, "last day", "not removed"], [hi, "अंतिम दिन", "हटाई नहीं जा सकती"], [mr, "शेवटचा दिवस", "काढता येणार नाही"]] as const) for (const part of [last, gone]) expect(say("papers.refuseFiledYearly", { year: "2025-26" })).toContain(part);
  });
});
