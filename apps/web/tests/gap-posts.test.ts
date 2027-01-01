/**
 * The register of a college's sanctioned posts (STAFF-01, 26 December 2026): what an order sanctioned, who holds it, and
 * since when it is vacant and why; the figures the accreditation, the national survey and the Commission's sheet take
 * from it; the month in which a principal's or a registrar's post is filled; the tenth that may be on contract.
 *
 * Scratch ZZ colleges and one ZZ school of this suite's own, removed afterwards by the ids collected here. The clock
 * stands at 26 December 2026, so that the days left do not move with the day the suite runs.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import * as c from "@edulink/contracts";
import { ENDPOINTS } from "@/lib/api-catalog";
import { STAFF as DOORS } from "@/lib/api-catalog/staff";
import * as rounds from "@/lib/appraisal-rounds";
import { claimsOf, partGrade, scoreOf } from "@/lib/appraisal-score";
import { neverReadWhy } from "@/lib/assistant/doors";
import { buildFiling } from "@/lib/iqac-filings";
import { gatherFacts } from "@/lib/iqac-facts";
import * as lib from "@/lib/staff-posts";
import { removeWelfare, saveWelfare, staffWelfare } from "@/lib/staff-welfare";
import { writeStaffLeaving } from "@/lib/staff-leaving";
import { ToastProvider } from "@/components/ui/toast";
import { DICTIONARIES, translator } from "@/lib/i18n/dictionary";
import { gateRequest } from "@/lib/role-gate";
import { FORM_IDLE } from "@/lib/form-state";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), notFound: () => { throw new Error("NOT FOUND PAGE"); }, usePathname: () => "/", useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => who.ctx }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const NOW = new Date("2026-12-26T06:00:00.000Z");
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgpo${randomUUID().replaceAll("-", "")}`;
let n = 0;

async function college(name: string, more: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap posts ${name} ${STAMP}`, slug: `zz-gap-posts-${n}-${STAMP}`, code: `ZGPO${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-posts-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, ...more }, select: { id: true } });
  schools.push(s.id);
  return s.id;
}
type Person = ActiveContext & { membershipId: string };
async function person(schoolId: string, role: string, name = `ZZ Gap posts ${role}`, more: { gender?: string; appointment?: string } = {}): Promise<Person> {
  const user = id();
  await db.user.create({ data: { id: user, name, email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  const m = await db.membership.create({ data: { userId: user, schoolId, role, status: "ACTIVE", joinedAt: new Date("2015-07-01T06:00:00Z") }, select: { id: true } });
  if (more.gender) await db.staffRecord.create({ data: { schoolId, membershipId: m.id, gender: more.gender } });
  if (more.appointment) await db.facultyRecord.create({ data: { schoolId, membershipId: m.id, designation: "ASSISTANT_PROFESSOR", highestQualification: "PHD", appointment: more.appointment, joinedOn: "2015-07-01" } });
  return { sessionId: "zz", membershipId: m.id, schoolId, role, user: { id: user, name, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperAdmin: false } } as unknown as Person;
}
const POST = { staffKind: "TEACHING", designation: "ASSISTANT_PROFESSOR", orderDay: "2015-06-01" };
let codes = 0;
const enter = (ctx: ActiveContext, more: Record<string, unknown> = {}) => lib.savePost(ctx, c.postSaveSchema.parse({ code: `P${++codes}`, ...POST, ...more }));
const one = async (ctx: ActiveContext, more: Record<string, unknown> = {}) => (await enter(ctx, more)).post;
const facts = (p: c.StaffPostOne) => ({ id: p.id, version: p.version, code: p.code, staffKind: p.staffKind, designation: p.designation, orderDay: p.orderDay });
const change = (ctx: ActiveContext, p: c.StaffPostOne, more: Record<string, unknown>) => lib.savePost(ctx, c.postSaveSchema.parse({ ...facts(p), ...more }));
const step = (ctx: ActiveContext, p: { id: string; version: string }, body: Record<string, unknown>) => lib.changeHolder(ctx, p.id, c.postHolderSchema.parse({ version: p.version, ...body }));
const rule = (key: string, more: Record<string, unknown> = {}) => expect.objectContaining({ key, ...more });
const cells = (csv: string) => csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((l) => l.split(","));
const get = (path: string) => new Request(`http://localhost/api/v1/staff/posts${path}`);
const send = (path: string, body: unknown) => new Request(`http://localhost/api/v1/staff/posts${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (postId: string) => ({ params: Promise.resolve({ postId }) });
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(ToastProvider, null, node)).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const page = async (as: ActiveContext, query: Record<string, string> = {}) => {
  who.ctx = as;
  const { default: Page } = await import("@/app/(app)/admin/posts/page");
  return draw(await Page({ searchParams: Promise.resolve(query) }));
};
const onePage = async (as: ActiveContext, postId: string) => {
  who.ctx = as;
  const { default: Page } = await import("@/app/(app)/admin/posts/[postId]/page");
  return draw(await Page({ ...params(postId), searchParams: Promise.resolve({}) }));
};
const editPage = async (as: ActiveContext, postId: string) => {
  who.ctx = as;
  const { default: Page } = await import("@/app/(app)/admin/posts/[postId]/edit/page");
  return draw(await Page(params(postId)));
};
const categoryPage = async (as: ActiveContext, query: Record<string, string> = {}) => {
  who.ctx = as;
  const { default: Page } = await import("@/app/(app)/admin/posts/by-category/page");
  return draw(await Page({ searchParams: Promise.resolve(query) }));
};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterAll(async () => {
  vi.useRealTimers();
  if (users.length) await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  if (schools.length) {
    await db.staffPost.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

describe("the gap's own example: a professor's post in Physics, the order of 2015, vacant since June 2025 by retirement", () => {
  let school = "";
  let office: Person;
  let head: Person;
  let iqac: Person;
  let physics = "";
  beforeAll(async () => {
    school = await college("Example");
    [office, head, iqac] = [await person(school, "ADMIN"), await person(school, "PRINCIPAL"), await person(school, "IQAC")];
    physics = (await db.department.create({ data: { schoolId: school, code: "PHY", name: "ZZ Physics" }, select: { id: true } })).id;
  }, 60_000);

  it("is entered with its order, its category, its funding, the day and the reason, and stands on the page", async () => {
    const p = await one(office, { code: "PHY/3", designation: "PROFESSOR", departmentId: physics, subject: "Optics", category: "SC", funding: "GRANT_IN_AID", orderNumber: "GR 2015/112", orderDay: "2015-06-01", vacantSince: "2025-06-01", vacantReason: "RETIRED" });
    expect(p).toMatchObject({ code: "PHY/3", state: "VACANT", vacantSince: "2025-06-01", vacantReason: "RETIRED", departmentName: "ZZ Physics", funding: "GRANT_IN_AID", category: "SC", categoryKept: false, canRemove: true, key: false, fillBy: null });
    const html = await page(iqac);
    expect(html).toContain("Professor, PHY/3");
    expect(html).toContain("Vacant since 01/06/2025 · Retired");
    expect(html).toContain("ZZ Physics · Optics · Order GR 2015/112");
    expect(await db.auditLog.count({ where: { schoolId: school, action: "posts.add", targetId: p.id } })).toBe(1);
  });

  it("the office alone writes; the principal and the quality coordinator read; a teacher and the accounts office do not", async () => {
    const list = await lib.staffPosts(office);
    expect([list.canWrite, (await lib.staffPosts(head)).canWrite, (await lib.staffPosts(iqac)).canWrite]).toEqual([true, false, false]);
    for (const as of [head, iqac]) await expect(enter(as)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const p = list.posts[0]!;
    for (const as of [head, iqac]) {
      await expect(lib.removePost(as, p.id, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(step(as, { id: p.id, version: "x" }, { step: "TAKE_BACK" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await onePage(as, p.id)).not.toContain("<form");
    }
    for (const role of ["FACULTY", "HOD", "ACCOUNTS", "STUDENT"]) await expect(lib.staffPosts(await person(school, role))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await page(iqac)).not.toContain("Add a post");
    expect(await page(office)).toContain("Add a post");
  });

  it("ten like posts of one order are entered together, numbered, and the whole entry is refused where one number is taken", async () => {
    expect((await enter(office, { code: "PHY/A", count: 10, category: "OPEN" })).added).toBe(10);
    expect((await lib.staffPosts(office, { q: "phy/a" })).posts.map((p) => p.code)).toEqual(Array.from({ length: 10 }, (_, i) => `PHY/A-${i + 1}`));
    await one(office, { code: "PHY/B-2" });
    await expect(enter(office, { code: "PHY/B", count: 3 })).rejects.toEqual(rule("posts.refuseCode", { field: "code" }));
    expect(await db.staffPost.count({ where: { schoolId: school, code: { startsWith: "PHY/B" } } })).toBe(1);
  });

  it("refuses a day to come, a department of another college, a rank that is none, and a post abolished before its order", async () => {
    const other = await college("Elsewhere");
    const theirs = (await db.department.create({ data: { schoolId: other, code: "X", name: "ZZ Theirs" }, select: { id: true } })).id;
    await expect(enter(office, { departmentId: theirs })).rejects.toEqual(rule("posts.refuseDepartment"));
    for (const field of ["orderDay", "vacantSince"]) await expect(enter(office, { [field]: "2026-12-27" })).rejects.toEqual(rule("posts.refuseFuture", { field }));
    await expect(enter(office, { abolishedOn: "2014-01-01" })).rejects.toEqual(rule("posts.refuseAbolishedOrder"));
    expect(c.postSaveSchema.safeParse({ code: "Q", ...POST, designation: "VISITING_FACULTY" }).success).toBe(false);
    // Another college's office finds no such post.
    const p = (await lib.staffPosts(office)).posts[0]!;
    await expect(lib.oneStaffPost(await person(other, "ADMIN"), p.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("who holds a post", () => {
  let school = "";
  let office: Person;
  let asha: Person;
  let bharat: Person;
  beforeAll(async () => {
    school = await college("Holders");
    office = await person(school, "ADMIN");
    asha = await person(school, "FACULTY", "ZZ Asha Post");
    bharat = await person(school, "FACULTY", "ZZ Bharat Post");
  }, 60_000);

  it("a holder leaves it, another takes it, and each earlier day reads as it was", async () => {
    let p = await one(office, { code: "H1", holderMembershipId: asha.membershipId, heldSince: "2020-07-01" });
    expect(p).toMatchObject({ state: "HELD", holderName: "ZZ Asha Post", canRemove: false });
    p = await step(office, p, { step: "VACATE", until: "2026-05-31", reason: "PROMOTED" });
    expect(p).toMatchObject({ state: "VACANT", vacantSince: "2026-06-01", vacantReason: "PROMOTED", holderName: null, holdersBefore: [{ name: "ZZ Asha Post", from: "2020-07-01", until: "2026-05-31" }] });
    await expect(step(office, p, { step: "FILL", membershipId: bharat.membershipId, since: "2026-05-31" })).rejects.toEqual(rule("posts.refuseOverlap", { vars: { date: "31/05/2026" } }));
    await expect(step(office, p, { step: "FILL", membershipId: bharat.membershipId, since: null })).rejects.toEqual(rule("posts.refuseSinceNeeded"));
    p = await step(office, p, { step: "FILL", membershipId: bharat.membershipId, since: "2026-09-01" });
    expect(p).toMatchObject({ state: "HELD", holderName: "ZZ Bharat Post", vacantSince: null, vacantReason: null });
    const filled = async (day: string) => (await lib.staffPosts(office, { day })).teaching;
    expect([await filled("2020-06-30"), await filled("2026-05-31"), await filled("2026-06-01"), await filled("2026-09-01"), await filled("2015-05-31")]).toEqual([
      { sanctioned: 1, filled: 0, vacant: 1 }, { sanctioned: 1, filled: 1, vacant: 0 }, { sanctioned: 1, filled: 0, vacant: 1 }, { sanctioned: 1, filled: 1, vacant: 0 }, { sanctioned: 0, filled: 0, vacant: 0 },
    ]);
    // Taken back twice: nobody took it, then Asha never left it.
    p = await step(office, p, { step: "TAKE_BACK" });
    expect(p).toMatchObject({ state: "VACANT", vacantSince: "2026-06-01" });
    p = await step(office, p, { step: "TAKE_BACK" });
    expect(p).toMatchObject({ state: "HELD", holderName: "ZZ Asha Post", heldSince: "2020-07-01", holdersBefore: [] });
  });

  it("one person holds one post, on whichever of their places here it hangs; somebody who left is neither offered nor taken", async () => {
    const second = await one(office, { code: "H2" });
    await expect(step(office, second, { step: "FILL", membershipId: asha.membershipId, since: "2026-07-01" })).rejects.toEqual(rule("posts.refuseHoldsPost", { vars: { code: "H1" } }));
    const alsoHod = await db.membership.create({ data: { userId: asha.user.id, schoolId: school, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    await expect(step(office, second, { step: "FILL", membershipId: alsoHod.id, since: "2026-07-01" })).rejects.toEqual(rule("posts.refuseHoldsPost"));
    const gone = await person(school, "FACULTY", "ZZ Gone Post");
    await db.membership.update({ where: { id: gone.membershipId }, data: { leftAt: new Date("2026-01-31T12:00:00Z") } });
    const student = await person(school, "STUDENT", "ZZ Student Post");
    for (const m of [gone, student]) await expect(step(office, second, { step: "FILL", membershipId: m.membershipId, since: "2026-07-01" })).rejects.toEqual(rule("posts.refusePerson"));
    const offered = (await lib.postChoices(office)).people.map((x) => x.name);
    expect(offered).toContain("ZZ Bharat Post");
    for (const name of ["ZZ Asha Post", "ZZ Gone Post", "ZZ Student Post"]) expect(offered).not.toContain(name);
  });

  it("two offices at once: one post for two people, and one person for two posts, are each written once", async () => {
    const [a, b] = [await one(office, { code: "T1" }), await one(office, { code: "T2" })];
    const [x, y] = [await person(school, "FACULTY", "ZZ X Post"), await person(school, "FACULTY", "ZZ Y Post")];
    const won = (rs: PromiseSettledResult<unknown>[]) => rs.filter((r) => r.status === "fulfilled").length;
    expect(won(await Promise.allSettled([x, y].map((m) => step(office, a, { step: "FILL", membershipId: m.membershipId, since: "2026-08-01" }))))).toBe(1);
    const free = (await lib.oneStaffPost(office, a.id)).holderName === "ZZ X Post" ? y : x;
    const third = await one(office, { code: "T3" });
    expect(won(await Promise.allSettled([b, third].map((p) => step(office, p, { step: "FILL", membershipId: free.membershipId, since: "2026-08-01" }))))).toBe(1);
    expect(await db.staffPost.count({ where: { schoolId: school, holderMembershipId: free.membershipId } })).toBe(1);
  });

  it("a form drawn before somebody else's change is refused, and the same press again changes nothing", async () => {
    const p = await one(office, { code: "V1" });
    const now = (await change(office, p, { subject: "Optics" })).post;
    await expect(change(office, p, { subject: "Heat" })).rejects.toEqual(rule("posts.refuseChanged"));
    expect((await change(office, p, { subject: "Optics" })).post.version).toBe(now.version);
    expect(await db.auditLog.count({ where: { schoolId: school, action: "posts.change", targetId: p.id } })).toBe(1);
  });

  it("an entry nobody used is removed and a second press changes nothing; one that was held stays and is abolished instead", async () => {
    const wrong = await one(office, { code: "R1" });
    expect(await lib.removePost(office, wrong.id, wrong.version)).toEqual({ removed: true });
    expect(await lib.removePost(office, wrong.id, wrong.version)).toEqual({ removed: false });
    const m = await person(school, "SUPPORT", "ZZ Clerk Post");
    let p = await one(office, { code: "R2", staffKind: "OTHER", designation: "Junior clerk", staffGroup: "C", holderMembershipId: m.membershipId, heldSince: "2019-01-01" });
    await expect(change(office, p, { staffGroup: "C", abolishedOn: "2026-04-01" })).rejects.toEqual(rule("posts.refuseAbolishHeld"));
    p = await step(office, p, { step: "VACATE", until: "2026-03-31", reason: "RETIRED" });
    await expect(lib.removePost(office, p.id, p.version)).rejects.toEqual(rule("posts.refuseRemoveHeld"));
    await expect(change(office, p, { staffGroup: "C", abolishedOn: "2026-03-31" })).rejects.toEqual(rule("posts.refuseAbolishBefore"));
    p = (await change(office, p, { staffGroup: "C", abolishedOn: "2026-04-01" })).post;
    expect(p.state).toBe("ABOLISHED");
    await expect(step(office, p, { step: "TAKE_BACK" })).rejects.toEqual(rule("posts.refuseAbolished"));
    const others = async (day: string) => (await lib.staffPosts(office, { day })).other.sanctioned;
    expect([await others("2026-03-31"), await others("2026-04-01")]).toEqual([1, 0]);
    // Out of the list until it is asked for.
    expect((await lib.staffPosts(office, { q: "R2" })).found).toBe(0);
    expect((await lib.staffPosts(office, { q: "R2", state: "ABOLISHED" })).found).toBe(1);
  });
});

describe("somebody leaves the college", () => {
  it("their post is vacant from the next day with the reason, and the office is told once, the principal too of a key post", async () => {
    const school = await college("Leaving");
    const [office, head] = [await person(school, "ADMIN"), await person(school, "PRINCIPAL")];
    const [teacher, registrar, free] = [await person(school, "FACULTY", "ZZ Teacher Post"), await person(school, "SUPPORT", "ZZ Registrar Post"), await person(school, "FACULTY", "ZZ Free Post")];
    const a = await one(office, { code: "L1", holderMembershipId: teacher.membershipId, heldSince: "2018-07-01" });
    const b = await one(office, { code: "REG", staffKind: "OTHER", designation: "Registrar", staffGroup: "A", holderMembershipId: registrar.membershipId, heldSince: "2018-07-01" });
    const leave = (m: Person, reason: "RETIRED" | "DIED_IN_SERVICE") => writeStaffLeaving({ schoolId: school, membershipId: m.membershipId, lastDay: "2026-11-30", reason, actorUserId: office.user.id });
    for (const [m, why] of [[teacher, "RETIRED"], [registrar, "DIED_IN_SERVICE"], [free, "RETIRED"]] as const) expect(await leave(m, why)).toMatchObject({ ok: true });
    expect(await lib.oneStaffPost(office, a.id)).toMatchObject({ state: "VACANT", vacantSince: "2026-12-01", vacantReason: "RETIRED", holdersBefore: [{ name: "ZZ Teacher Post", from: "2018-07-01", until: "2026-11-30" }] });
    expect(await lib.oneStaffPost(office, b.id)).toMatchObject({ vacantReason: "DIED", key: true, fillBy: "2027-01-01", daysLeft: 6 });
    const told = async (m: Person) => (await db.notification.findMany({ where: { userId: m.user.id, schoolId: school, titleKey: "posts.notifTitle" }, select: { title: true, body: true }, orderBy: { title: "asc" } })).map((x) => `${x.title}: ${x.body}`);
    expect(await told(office)).toEqual(["The post L1 is vacant: Its holder's service at the college has ended. It is vacant since 01/12/2026.", "The post REG is vacant: Its holder's service at the college has ended. It is vacant since 01/12/2026 and is to be filled by 01/01/2027."]);
    expect(await told(head)).toHaveLength(1);
    // Whoever left cannot be put back by taking the vacancy back.
    await expect(step(office, await lib.oneStaffPost(office, a.id), { step: "TAKE_BACK" })).rejects.toEqual(rule("posts.refusePerson"));
    const html = await page(office);
    expect(html).toContain("To be filled within a month");
    expect(html).toContain("Fill by 01/01/2027");
    expect(html).toContain("6 days left");
  });

  it("whoever ends one of two places here is on the staff still and keeps the post; it is vacant when the last one ends", async () => {
    const school = await college("Two places");
    const [office, head] = [await person(school, "ADMIN"), await person(school, "HOD", "ZZ Head and teacher", { gender: "F" })];
    const faculty = await db.membership.create({ data: { userId: head.user.id, schoolId: school, role: "FACULTY", status: "ACTIVE", joinedAt: new Date("2015-07-01T06:00:00Z") }, select: { id: true } });
    const p = await one(office, { code: "TP1", holderMembershipId: head.membershipId, heldSince: "2018-07-01" });
    const leave = (membershipId: string) => writeStaffLeaving({ schoolId: school, membershipId, lastDay: "2026-11-30", reason: "RESIGNED", actorUserId: office.user.id });
    expect(await leave(head.membershipId)).toMatchObject({ ok: true });
    expect(await lib.oneStaffPost(office, p.id)).toMatchObject({ state: "HELD", holderName: "ZZ Head and teacher", heldSince: "2018-07-01", holdersBefore: [] });
    expect(await db.notification.count({ where: { userId: office.user.id, titleKey: "posts.notifTitle" } })).toBe(0);
    // Their gender is on the record of the other place, and is counted from there.
    expect((await lib.postsByCategory(office)).rows[0]).toMatchObject({ filled: 1, women: 1, genderNotOnRecord: 0 });
    expect(await leave(faculty.id)).toMatchObject({ ok: true });
    expect(await lib.oneStaffPost(office, p.id)).toMatchObject({ state: "VACANT", vacantSince: "2026-12-01", vacantReason: "RESIGNED", holdersBefore: [{ name: "ZZ Head and teacher", from: "2018-07-01", until: "2026-11-30" }] });
  });

  it("the month ends on the same day of the next one, or that month's last day; a principal's teaching post is one of the two", async () => {
    expect(["2026-01-31", "2026-12-15", "2028-01-31"].map(lib.monthAfter)).toEqual(["2026-02-28", "2027-01-15", "2028-02-29"]);
    const office = await person(await college("Key"), "ADMIN");
    await one(office, { code: "K1", designation: "PRINCIPAL", vacantSince: "2026-11-20" });
    await one(office, { code: "K2", staffKind: "OTHER", designation: "Deputy registrar", vacantSince: "2026-11-20" });
    await one(office, { code: "K3", staffKind: "OTHER", designation: "कुलसचिव" });
    const { keyVacant } = await lib.staffPosts(office);
    expect(keyVacant.map((p) => [p.code, p.fillBy, p.daysLeft])).toEqual([["K3", null, null], ["K1", "2026-12-20", -6]]);
    const html = await page(office);
    expect(html).toContain("6 days late");
    expect(html).toContain("The day it fell vacant is not on record");
  });
});

describe("the figures others take from the register", () => {
  it("one teacher on contract in ten posts is a tenth and no more; two are over; an ad hoc teacher is said beside", async () => {
    const school = await college("Contract");
    const office = await person(school, "ADMIN");
    await person(school, "FACULTY", "ZZ C1", { appointment: "CONTRACT" });
    await person(school, "FACULTY", "ZZ A1", { appointment: "ADHOC" });
    expect((await lib.staffPosts(office)).contract).toEqual({ contract: 1, adhoc: 1, posts: 0, limit: 10, percent: null, over: false });
    expect(await page(office)).toContain("Their share cannot be worked out until the teaching posts are entered.");
    await enter(office, { code: "C", count: 10 });
    expect((await lib.staffPosts(office)).contract).toMatchObject({ percent: 10, over: false });
    await person(school, "FACULTY", "ZZ C2", { appointment: "CONTRACT" });
    expect((await lib.staffPosts(office)).contract).toMatchObject({ contract: 2, percent: 20, over: true });
    const html = await page(office);
    expect(html).toContain("Teachers on contract: 2 against 10 sanctioned teaching posts, 20%. At most 10% is allowed");
    expect(html).toContain("Over the limit");
    expect(html).toContain("Ad hoc teachers are not counted among them: 1 on that day.");
  });

  it("the accreditation counts each year's teaching posts on its last day; the typed number stands only where there are none", async () => {
    const school = await college("Accreditation");
    const office = await person(school, "ADMIN");
    const typed = { SANCTIONED_POSTS: { value: 99 } };
    const read = async (from: number, to: number) => (await gatherFacts(school, `${from}-06-01`, `${to + 1}-05-31`, typed)).facts.sanctionedPosts;
    const before = await read(2024, 2025);
    expect(before).toBe(99);
    // A clerk's post is no teaching post.
    await one(office, { code: "N1", staffKind: "OTHER", designation: "Clerk" });
    expect(await read(2024, 2025)).toBe(99);
    await enter(office, { code: "S", count: 2 });
    expect(await read(2024, 2025)).toBe(2);
    // Sanctioned in the second year alone: 2 and 4 are 3 on the average.
    await enter(office, { code: "U", count: 2, orderDay: "2025-10-01" });
    expect(await read(2024, 2025)).toBe(3);
    expect(await read(2025, 2025)).toBe(4);
  });

  it("a year that had teachers and has no post on the register is not a year of 0 posts: the typed number stands", async () => {
    const school = await college("Newest orders");
    const office = await person(school, "ADMIN");
    await person(school, "FACULTY", "ZZ Here since 2015", { appointment: "REGULAR" });
    // Only the order of October 2025 is entered. Averaged with a 0 for 2024-25, four posts would be two.
    await enter(office, { code: "N", count: 4, orderDay: "2025-10-01" });
    const read = async (from: number, to: number) => (await gatherFacts(school, `${from}-06-01`, `${to + 1}-05-31`, { SANCTIONED_POSTS: { value: 99 } })).facts.sanctionedPosts;
    expect([await read(2024, 2025), await read(2025, 2025)]).toEqual([99, 4]);
  });

  it("the national survey's sheet gives the posts by rank and by group, and says so where the register is empty", async () => {
    const school = await college("Survey");
    const office = await person(school, "ADMIN");
    const lines = async () => cells((await buildFiling(school, "AISHE", 2025, null)).body as string).filter((l) => l[0] === "Sanctioned posts");
    expect((await lines()).map((l) => l.join(","))).toEqual([expect.stringContaining("has none sanctioned by the day of the survey")]);
    const m = await person(school, "FACULTY", "ZZ Survey Post");
    await enter(office, { code: "S", count: 3 });
    await one(office, { code: "P", designation: "PROFESSOR", holderMembershipId: m.membershipId, heldSince: "2016-01-01" });
    await one(office, { code: "C", staffKind: "OTHER", designation: "Clerk", staffGroup: "C" });
    await one(office, { code: "D", staffKind: "OTHER", designation: "Peon" });
    expect((await lines()).slice(0, 5).map((l) => [l[1], l.at(-1)])).toEqual([["Professor", "1 / 1 / 0"], ["Assistant professor", "3 / 0 / 3"], ["All teaching posts", "4 / 1 / 3"], [expect.stringContaining("Non-teaching"), "1 / 0 / 1"], [expect.stringContaining("Non-teaching"), "1 / 0 / 1"]]);
    expect((await buildFiling(school, "AISHE", 2025, null)).body).not.toContain("disaster management, sanctioned posts");
  });

  it("a report with the principal, signed or filed keeps the posts it counted; one entered since is free", async () => {
    const school = await college("Filed");
    const office = await person(school, "ADMIN");
    const p = await one(office, { code: "F1" });
    await db.staffPost.update({ where: { id: p.id }, data: { createdAt: new Date("2026-07-10T06:00:00Z") } });
    await db.collegeFiling.create({ data: { schoolId: school, kind: "AQAR", year: 2025, format: "CSV", body: "", hash: "zz", status: "FILED", generatedAt: new Date("2026-11-20T06:00:00Z") } });
    expect((await lib.oneStaffPost(office, p.id)).canRemove).toBe(false);
    await expect(lib.removePost(office, p.id, p.version)).rejects.toEqual(rule("posts.refuseFiled", { vars: { year: expect.anything() } }));
    await expect(change(office, p, { orderDay: "2026-07-01" })).rejects.toEqual(rule("posts.refuseFiled"));
    // Its words, and its holder, are no number of the report.
    expect((await change(office, p, { subject: "Optics" })).post.subject).toBe("Optics");
    const later = await one(office, { code: "F2" });
    await db.staffPost.update({ where: { id: later.id }, data: { createdAt: new Date("2026-12-20T06:00:00Z") } });
    expect(await lib.removePost(office, later.id, later.version)).toEqual({ removed: true });
  });
});

describe("a post's category is the post's, and no page gives it beside a name", () => {
  let school = "";
  let office: Person;
  let head: Person;
  let iqac: Person;
  let post: c.StaffPostOne;
  beforeAll(async () => {
    school = await college("Category");
    [office, head, iqac] = [await person(school, "ADMIN"), await person(school, "PRINCIPAL"), await person(school, "IQAC")];
    const [f, m, u] = [await person(school, "FACULTY", "ZZ Sunita Post", { gender: "F" }), await person(school, "FACULTY", "ZZ Mohan Post", { gender: "M" }), await person(school, "FACULTY", "ZZ Unsaid Post")];
    post = await one(office, { code: "G1", category: "ST", holderMembershipId: f.membershipId, heldSince: "2020-07-01" });
    await one(office, { code: "G2", category: "OPEN", holderMembershipId: m.membershipId, heldSince: "2020-07-01" });
    await one(office, { code: "G3", category: "OPEN", holderMembershipId: u.membershipId, heldSince: "2020-07-01" });
    await one(office, { code: "G4", category: "ST", vacantSince: "2026-01-01", vacantReason: "TRANSFERRED" });
    await one(office, { code: "G5" });
  }, 60_000);

  it("the counts by rank and category say men and women, what is not on record, and why posts are vacant", async () => {
    const by = await lib.postsByCategory(head);
    expect(by.rows).toEqual([
      { designation: "ASSISTANT_PROFESSOR", category: "OPEN", sanctioned: 2, filled: 2, vacant: 0, men: 1, women: 0, transgender: 0, genderNotOnRecord: 1 },
      { designation: "ASSISTANT_PROFESSOR", category: "ST", sanctioned: 2, filled: 1, vacant: 1, men: 0, women: 1, transgender: 0, genderNotOnRecord: 0 },
      { designation: "ASSISTANT_PROFESSOR", category: null, sanctioned: 1, filled: 0, vacant: 1, men: 0, women: 0, transgender: 0, genderNotOnRecord: 0 },
    ]);
    expect(by.vacantReasons).toEqual([{ reason: "", posts: 1 }, { reason: "TRANSFERRED", posts: 1 }]);
    const html = await categoryPage(office);
    expect(html).toContain("Transferred: 1");
    for (const name of ["Sunita", "Mohan", "Unsaid"]) expect(html).not.toContain(name);
    expect(cells((await lib.postsSheet(office, { sheet: "categories" })).csv).at(-1)).toEqual(["Total", "", "5", "3", "1", "1", "0", "1", "2"]);
  });

  it("the quality coordinator is refused them, on the page, the door and the spreadsheet, and is told why", async () => {
    await expect(lib.postsByCategory(iqac)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(lib.postsSheet(iqac, { sheet: "categories" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const html = await page(iqac);
    expect(html).toContain("in a small group they would point at one person");
    expect(html).not.toContain("/admin/posts/by-category");
    expect(await page(head)).toContain("/admin/posts/by-category");
  });

  it("a held post says that its category is on record and not which, on every page, answer and sheet that names the holder", async () => {
    expect(await lib.oneStaffPost(office, post.id)).toMatchObject({ category: null, categoryKept: true, holderName: "ZZ Sunita Post" });
    const html = await onePage(office, post.id);
    expect(html).toContain("ZZ Sunita Post");
    expect(html).toContain("It is not shown beside a person's name.");
    // The form that puts the category right names nobody.
    const form = await editPage(office, post.id);
    expect(form).toContain('<option value="ST" selected="">');
    expect(form).not.toContain("Sunita");
    const [headers] = cells((await lib.postsSheet(iqac, { sheet: "posts" })).csv);
    expect(headers).not.toContain("Category the post is reserved for");
    expect(JSON.stringify(await lib.staffPosts(office))).not.toMatch(/"category"|"ST"/);
    // Nor does it come back once the holder is gone and is named among the earlier ones.
    const gone = await step(office, await lib.oneStaffPost(office, post.id), { step: "VACATE", until: "2026-12-01", reason: "OTHER" });
    expect(gone).toMatchObject({ category: null, categoryKept: true });
  });

  it("a change that leaves the category out keeps it", async () => {
    const p = await lib.oneStaffPost(office, post.id);
    await change(office, p, { subject: "Heat" });
    expect((await lib.postFacts(office, post.id)).category).toBe("ST");
  });
});

describe("the pages, the forms and the doors", () => {
  let school = "";
  let office: Person;
  beforeAll(async () => {
    school = await college("Doors");
    office = await person(school, "ADMIN");
  }, 60_000);

  it("an empty register says that the typed number stands", async () => {
    const html = await page(office);
    expect(html).toContain("No post is on the register yet");
    expect(html).toContain("the accreditation figure is the number the quality coordinator typed");
  });

  it("the form enters a post, answers a refusal beside its box with what was typed, and enters several", async () => {
    who.ctx = office;
    const { savePostAction, holderAction } = await import("@/app/(app)/admin/posts/actions");
    const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
    const typed = { staffKind: "OTHER", otherName: "Registrar", code: "W1", staffGroup: "A", holding: "VACANT", vacantSince: "2026-12-20", vacantReason: "RESIGNED", count: "1" };
    expect(await savePostAction(FORM_IDLE, form(typed))).toMatchObject({ message: "1 post is on the register." });
    const again = await savePostAction(FORM_IDLE, form(typed));
    expect(again).toMatchObject({ field: "code", values: { otherName: "Registrar" } });
    expect(JSON.stringify(again)).toContain("A post with this number is on the register already.");
    expect(JSON.stringify(await savePostAction(FORM_IDLE, form({ ...typed, otherName: "", code: "W3" })))).toContain('"field":"otherName"');
    expect(JSON.stringify(await savePostAction(FORM_IDLE, form({ ...typed, code: "W2", count: "3" })))).toContain("3 posts are on the register.");
    const p = (await lib.staffPosts(office, { q: "W1" })).posts[0]!;
    const { version } = await lib.oneStaffPost(office, p.id);
    const filled = await holderAction(FORM_IDLE, form({ postId: p.id, version, step: "FILL", membershipId: office.membershipId, since: "2026-12-21" }));
    expect(filled).toMatchObject({ message: "The post is filled." });
    expect(await onePage(office, p.id)).toContain("The holder leaves the post");
  });

  it("the doors answer in their own shape, refuse a day to come and an empty body, and are in the catalog", async () => {
    who.ctx = office;
    const doors = { list: await import("@/app/api/v1/staff/posts/route"), by: await import("@/app/api/v1/staff/posts/by-category/route"), one: await import("@/app/api/v1/staff/posts/[postId]/route"), holder: await import("@/app/api/v1/staff/posts/[postId]/holder/route"), remove: await import("@/app/api/v1/staff/posts/[postId]/remove/route"), sheet: await import("@/app/api/v1/staff/posts/export/route") };
    const json = async (r: Response) => { const j = (await r.json()) as { data?: unknown }; return j.data ?? j; };
    const made = c.staffPostOneSchema.parse(await json(await doors.list.POST(send("", { code: "API", ...POST }))));
    expect(c.staffPostsSchema.parse(await json(await doors.list.GET(get("?q=API")))).found).toBe(1);
    expect((await doors.list.GET(get("?day=2026-12-27"))).status).toBe(422);
    expect((await doors.list.POST(send("", {}))).status).toBe(422);
    expect((await doors.by.GET(get("/by-category"))).status).toBe(200);
    expect((await doors.one.GET(get(`/${made.id}`), params(made.id))).status).toBe(200);
    expect((await doors.one.GET(get("/x"), params("czzstaffpostnone00000001"))).status).toBe(404);
    expect((await doors.holder.POST(send(`/${made.id}/holder`, {}), params(made.id))).status).toBe(422);
    const sheet = await doors.sheet.GET(get("/export?sheet=posts"));
    expect(sheet.headers.get("content-type")).toContain("text/csv");
    expect((await doors.remove.POST(send(`/${made.id}/remove`, { version: made.version }), params(made.id))).status).toBe(200);
    expect(DOORS.filter((d) => d.path.startsWith("/api/v1/staff/posts")).map((d) => [d.method, d.path, d.kinds])).toHaveLength(7);
    expect(DOORS.filter((d) => d.path.startsWith("/api/v1/staff/posts")).every((d) => d.kinds === c.COLLEGE_KINDS)).toBe(true);
  });

  it("more than a page of posts is paged, and an address typed by hand is read box by box", async () => {
    await enter(office, { code: "PG", count: 60 });
    const first = await lib.staffPosts(office, { q: "PG-" });
    expect([first.found, first.posts.length, first.posts[0]!.code]).toEqual([60, 50, "PG-1"]);
    expect((await lib.staffPosts(office, { q: "PG-", page: 9 })).page).toBe(2);
    expect(await page(office, { q: "PG-", page: "2", state: "nonsense", day: "2026-13-45" })).toContain("PG-60");
  });

  it("a school has none: the page is not found, every door answers 404, and a teacher who leaves is recorded as before", async () => {
    const day = await college("School", { kind: "SCHOOL" });
    const admin = await person(day, "ADMIN");
    await expect(page(admin)).rejects.toThrow("NOT FOUND PAGE");
    await expect(lib.staffPosts(admin)).rejects.toMatchObject({ key: "collegeOffice.refuseNotCollege" });
    for (const e of DOORS.filter((d) => d.path.startsWith("/api/v1/staff/posts"))) await expect(gateRequest(`${e.method} ${e.path.replace("{postId}", "czzstaffpostnone00000001")}`, { role: "ADMIN", schoolId: day }), `${e.method} ${e.path}`).rejects.toMatchObject({ code: "NOT_FOUND" });
    const teacher = await person(day, "TEACHER");
    expect(await writeStaffLeaving({ schoolId: day, membershipId: teacher.membershipId, lastDay: "2026-11-30", reason: "RETIRED", actorUserId: admin.user.id })).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { schoolId: day, titleKey: "posts.notifTitle" } })).toBe(0);
  });

  it("each coded word has a sentence in the three languages", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const words = DICTIONARIES[locale].posts as unknown as Record<string, Record<string, string>>;
      for (const [group, list] of Object.entries(c.POST_WORDS)) expect(Object.keys(words[group]!).sort(), `${locale} ${group}`).toEqual([...list].sort());
    }
  });
});

/* -------------------------------------------------------------------------- */
/* The yearly appraisal (STAFF-04)                                             */
/* -------------------------------------------------------------------------- */

const modules = (schoolId: string) => db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId, module })) });
const save = (ctx: ActiveContext, more: Record<string, unknown> = {}) => rounds.saveRound(ctx, c.appraisalRoundSaveSchema.parse({ form: "UGC_TEACHER", year: 2026, opensOn: "2026-12-01", closesOn: "2027-01-31", ...more }));
const mine = async (ctx: ActiveContext, at = 0) => (await rounds.myAppraisalSheets(ctx)).sheets[at]!;
const own = async (ctx: ActiveContext, step: "SAVE" | "SEND" | "TAKE_BACK", more: Record<string, unknown> = {}) => {
  const s = await mine(ctx);
  return rounds.stepMine(ctx, c.appraisalMineSchema.parse({ sheetId: s.id, version: s.version, step, ...more }));
};
const on = async (ctx: ActiveContext, sheetId: string, step: string, more: Record<string, unknown> = {}) => rounds.stepSheet(ctx, sheetId, c.appraisalStepSchema.parse({ step, version: (await rounds.oneAppraisalSheet(ctx, sheetId)).version, ...more }));
const did = (code: string, ...texts: string[]) => texts.map((text) => ({ code, text }));
const told = (p: Person, what: string) => db.notification.count({ where: { userId: p.user.id, titleKey: `appraisalRound.notif${what}Title` } });
const sheetPage = async (as: ActiveContext, desk: "principal" | "hod", sheetId: string) => {
  who.ctx = as;
  const { default: Page } = desk === "hod" ? await import("@/app/(app)/hod/appraisals/[sheetId]/page") : await import("@/app/(app)/principal/appraisals/[sheetId]/page");
  return draw(await Page({ params: Promise.resolve({ sheetId }) }));
};
const minePage = async (as: ActiveContext) => {
  who.ctx = as;
  const { default: Page } = await import("@/app/account/appraisal/page");
  return draw(await Page());
};
const roundsPage = async (as: ActiveContext, query: Record<string, string> = {}) => {
  who.ctx = as;
  const { default: Page } = await import("@/app/(app)/principal/appraisals/page");
  return draw(await Page({ searchParams: Promise.resolve(query) }));
};

/** A department with its head, and a course of it that a teacher takes on Mondays from 7 September to 7 December 2026: fourteen classes. */
async function department(schoolId: string, head: Person | null) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${++n}`, name: `ZZ Physics ${n}`, hodMembershipId: head?.membershipId ?? null }, select: { id: true } })).id;
  return departmentId;
}
const MONDAYS = ["2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"];
async function teaches(schoolId: string, departmentId: string, teacher: Person, code: string) {
  const programmeId = (await db.programme.create({ data: { schoolId, departmentId, code: `P${code}`, name: `ZZ B.Sc. ${code}`, level: "UG", durationYears: 3, intake: 60, regulator: "UGC" }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId, name: `ZZ ${code} 2026`, effectiveYear: 2026 }, select: { id: true } })).id;
  const courseId = (await db.course.create({ data: { schoolId, schemeId, code, name: `ZZ ${code}`, semester: 1 }, select: { id: true } })).id;
  const term = (await db.academicTerm.findFirst({ where: { schoolId }, select: { id: true } })) ?? (await db.academicTerm.create({ data: { schoolId, name: "ZZ Odd 2026", academicYear: "2026-27", startsOn: "2026-09-07", endsOn: "2026-12-12", registrationOpensOn: "2026-09-01", registrationClosesOn: "2026-09-10" }, select: { id: true } }));
  const period = (await db.timetablePeriod.findFirst({ where: { schoolId }, select: { id: true } })) ?? (await db.timetablePeriod.create({ data: { schoolId, name: "1", startMinute: 600, endMinute: 660, position: 1 }, select: { id: true } }));
  const offeringId = (await db.courseOffering.create({ data: { schoolId, termId: term.id, courseId, facultyMembershipId: teacher.membershipId, lectureHours: 1 }, select: { id: true } })).id;
  const slotId = (await db.offeringSlot.create({ data: { schoolId, offeringId, weekday: 1, periodId: period.id }, select: { id: true } })).id;
  return { offeringId, slotId };
}
/** A class of the day's list; `marked`: its attendance was taken. */
async function lecture(schoolId: string, at: { offeringId: string; slotId: string }, dateKey: string, student: Person, more: { marked?: boolean; substitute?: Person; cancelled?: boolean } = {}) {
  const l = await db.lecture.create({ data: { schoolId, ...at, dateKey, startMinute: 600, endMinute: 660, substituteMembershipId: more.substitute?.membershipId ?? null, cancelledAt: more.cancelled ? new Date() : null }, select: { id: true } });
  if (more.marked !== false && !more.cancelled) await db.lectureAttendance.create({ data: { schoolId, lectureId: l.id, studentMembershipId: student.membershipId, status: "PRESENT", markedByMembershipId: student.membershipId } });
}
async function feedback(schoolId: string, offeringId: string, marks: number[], more: Record<string, unknown> = {}) {
  const s = await db.survey.create({ data: { schoolId, kind: "COURSE_FEEDBACK", title: "ZZ feedback", offeringId, opensOn: "2026-12-01", closesOn: "2026-12-10", closedAt: new Date("2026-12-11T00:00:00Z"), questionsJson: JSON.stringify(["Q01"]), salt: "zz", ...more }, select: { id: true } });
  await db.surveyResponse.createMany({ data: marks.map((v, i) => ({ schoolId, surveyId: s.id, respondentHash: `zz-${i}`, answersJson: JSON.stringify({ Q01: v }) })) });
}

describe("what a sheet comes to, by each paper's own limits", () => {
  const none = { due: 0, held: 0 };
  const teacher = (held: number, activities: number, due = 100) => scoreOf("UGC_TEACHER", { hours: { due, held }, attendance: none, feedback: null }, { ACTIVITIES: activities });
  it("the Commission's Table 1: 80 and 70 in a hundred of the classes, three activities and one", () => {
    expect([teacher(80, 1), teacher(79, 3), teacher(70, 1), teacher(69, 7), teacher(100, 0)].map((s) => s.grade)).toEqual(["GOOD", "SATISFACTORY", "SATISFACTORY", "NOT_SATISFACTORY", "NOT_SATISFACTORY"]);
    expect([3, 2, 1, 0].map((got) => partGrade("UGC_TEACHER", { code: "ACTIVITIES", got, of: 3 }))).toEqual(["GOOD", "SATISFACTORY", "SATISFACTORY", "NOT_SATISFACTORY"]);
    // Without a class on record there is no grade, and not the worst one.
    expect(teacher(0, 3, 0)).toEqual({ parts: [{ code: "ACTIVITIES", got: 3, of: 3 }], feedback: null });
    // Papers count as one activity of the seven, however many, on the register or typed.
    expect(claimsOf("UGC_TEACHER", { papers: 4, figures: null, activities: [...did("PUBLICATION", "a", "b"), ...did("EXAMINATION", "c", "d")] })).toEqual({ ACTIVITIES: 3 });
  });

  it("the technical council's Annexure IV: its own sample teacher, and each line held to its most", () => {
    // Its sample: 157 classes held of 164 are 23.93 of 25.
    const s = scoreOf("AICTE_TEACHER", { hours: { due: 164, held: 157 }, attendance: none, feedback: { averageHundredths: 360, answers: 40 } }, { DEPARTMENT: 7, INSTITUTE: 1, SOCIETY: 3, ACR: 9 });
    expect(s.parts).toEqual([{ code: "TEACHING", got: 23.93, of: 25 }, { code: "FEEDBACK", got: 22.5, of: 25 }, { code: "DEPARTMENT", got: 20, of: 20 }, { code: "INSTITUTE", got: 5, of: 10 }, { code: "SOCIETY", got: 10, of: 10 }, { code: "ACR", got: 9, of: 10 }]);
    expect([s.total, s.outOf]).toEqual([90.43, 100]);
    // No students' average: the total is out of 75 and not a hundred with 0 in it.
    expect(scoreOf("AICTE_TEACHER", { hours: { due: 164, held: 157 }, attendance: none, feedback: null }, { DEPARTMENT: 7, INSTITUTE: 1, SOCIETY: 3, ACR: 9 })).toMatchObject({ total: 67.93, outOf: 75 });
  });

  it("the librarian's Table 4: attendance, and two of the other lines with the check of the books among them", () => {
    const lib4 = (held: number, m: Record<string, number>) => scoreOf("LIBRARIAN", { hours: none, attendance: { due: 200, held }, feedback: null }, m);
    const good = { SEMINAR_NATIONAL: 1, SEMINAR_STATE: 1, SEMINAR_INSTITUTION: 0, DATABASE_PERCENT: 100, MISSING_PERCENT: 0.4, ACTIVITIES: 2 };
    expect(lib4(180, good).grade).toBe("GOOD");
    expect(lib4(179, good).grade).toBe("SATISFACTORY");
    expect(lib4(159, good).grade).toBe("NOT_SATISFACTORY");
    // Never checked, or one book in a hundred missing: whatever else is good, it is not enough.
    const unchecked = { SEMINAR_NATIONAL: 1, SEMINAR_STATE: 1, SEMINAR_INSTITUTION: 0, DATABASE_PERCENT: 100, ACTIVITIES: 2 };
    expect([lib4(200, unchecked).grade, lib4(200, { ...good, MISSING_PERCENT: 1 }).grade, lib4(200, { ...good, MISSING_PERCENT: 0.99 }).grade]).toEqual(["NOT_SATISFACTORY", "NOT_SATISFACTORY", "GOOD"]);
    // The check alone is one line of the two.
    expect(lib4(200, { MISSING_PERCENT: 0, ACTIVITIES: 0 }).grade).toBe("NOT_SATISFACTORY");
    expect(lib4(200, { MISSING_PERCENT: 0, ACTIVITIES: 1 }).grade).toBe("GOOD");
    const seminars = (...rows: Record<string, number>[]) => rows.map((m) => partGrade("LIBRARIAN", lib4(200, m).parts.find((p) => p.code === "SEMINARS")!));
    expect(seminars({ SEMINAR_NATIONAL: 1, SEMINAR_INSTITUTION: 1 }, { SEMINAR_NATIONAL: 1 }, { SEMINAR_STATE: 1, SEMINAR_INSTITUTION: 1 }, { SEMINAR_INSTITUTION: 4 }, { SEMINAR_INSTITUTION: 3 }, { SEMINAR_STATE: 1 })).toEqual(["GOOD", "SATISFACTORY", "SATISFACTORY", "SATISFACTORY", "NOT_SATISFACTORY", "NOT_SATISFACTORY"]);
    const books = (...rows: Record<string, number>[]) => rows.map((m) => partGrade("LIBRARIAN", lib4(200, m).parts.find((p) => p.code === "DATABASE")!));
    expect(books({ DATABASE_PERCENT: 99 }, { DATABASE_PERCENT: 98.9 }, { CATALOGUE_PERCENT: 90 }, {})).toEqual(["SATISFACTORY", "NOT_SATISFACTORY", "SATISFACTORY", "NOT_SATISFACTORY"]);
  });
});

describe("the gap's own example: a teacher's year goes from them to their head of department and to the principal", () => {
  let school = "";
  let principal: Person;
  let head: Person;
  let otherHead: Person;
  let teacher: Person;
  let colleague: Person;
  let visiting: Person;
  let librarian: Person;
  let student: Person;
  let office: Person;
  let iqac: Person;
  let sheet = "";
  beforeAll(async () => {
    school = await college("Appraisal");
    await modules(school);
    principal = await person(school, "PRINCIPAL", "ZZ Principal");
    head = await person(school, "HOD", "ZZ Head");
    otherHead = await person(school, "HOD", "ZZ Other head");
    teacher = await person(school, "FACULTY", "ZZ Teacher");
    colleague = await person(school, "FACULTY", "ZZ Colleague");
    visiting = await person(school, "FACULTY", "ZZ Visiting", { appointment: "VISITING" });
    librarian = await person(school, "LIBRARIAN", "ZZ Librarian");
    [student, office, iqac] = [await person(school, "STUDENT"), await person(school, "ADMIN"), await person(school, "IQAC")];
    const physics = await department(school, head);
    await department(school, otherHead);
    for (const p of [teacher, colleague]) await db.departmentFaculty.create({ data: { schoolId: school, departmentId: physics, membershipId: p.membershipId } });
    const at = await teaches(school, physics, teacher, "PHY101");
    const theirs = await teaches(school, physics, colleague, "PHY102");
    // Fourteen Mondays: ten taken, one cancelled, one taken by a colleague, one on a day of leave, one whose list nobody opened.
    for (const day of MONDAYS.slice(0, 10)) await lecture(school, at, day, student);
    await lecture(school, at, MONDAYS[10]!, student, { cancelled: true });
    await lecture(school, at, MONDAYS[11]!, student, { substitute: colleague });
    await db.leaveRequest.create({ data: { schoolId: school, teacherMembershipId: teacher.membershipId, fromDateKey: MONDAYS[12]!, toDateKey: "2026-12-01", kind: "SICK", reason: "ZZ private illness", status: "APPROVED" } });
    // And one of the colleague's that the teacher took, which is the colleague's.
    await lecture(school, theirs, MONDAYS[0]!, student, { substitute: teacher });
    await db.researchItem.create({ data: { schoolId: school, kind: "PUBLICATION", title: "ZZ Paper on optics", year: 2026, facultyMembershipId: teacher.membershipId } });
    await db.researchItem.create({ data: { schoolId: school, kind: "PUBLICATION", title: "ZZ Paper taken back", year: 2026, facultyMembershipId: teacher.membershipId, retractedOn: "2026-11-01" } });
    await feedback(school, at.offeringId, [4, 4, 3, 3, 4]);
  }, 60_000);

  it("the principal opens it: every full-time teacher gets one sheet and is told once, whatever is pressed twice", async () => {
    for (const p of [head, teacher, office, iqac]) await expect(save(p)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(save(principal, { year: 2027 })).rejects.toEqual(rule("appraisalRound.refuseYear"));
    const [a, b] = await Promise.all([save(principal), save(principal)]);
    expect([a.id === b.id, [a.opened, b.opened].sort(), [a.people, b.people].sort()]).toEqual([true, [false, true], [0, 4]]);
    const r = (await rounds.appraisalRounds(principal)).rounds[0]!;
    expect(r.people.map((p) => p.name)).toEqual(["ZZ Colleague", "ZZ Head", "ZZ Other head", "ZZ Teacher"]);
    expect([r.due, r.canRemove, r.late]).toEqual([{ SELF: 4, HEAD: 0, REVIEWER: 0, DONE: 0 }, true, false]);
    expect([await told(teacher, "Opened"), await told(visiting, "Opened"), await told(principal, "Opened")]).toEqual([1, 0, 0]);
    // The teachers of a year are on one form; the librarians' stands beside it.
    await expect(save(principal, { form: "AICTE_TEACHER" })).rejects.toEqual(rule("appraisalRound.refuseOtherForm"));
    expect((await rounds.appraisalRounds(principal)).mayOpen).toEqual(["LIBRARIAN"]);
    expect((await rounds.myAppraisalSheets(visiting)).sheets).toEqual([]);
  });

  it("the classes, the leave, the paper and the students' average are filled in from the records", async () => {
    const s = await mine(teacher);
    sheet = s.id;
    // Of fourteen, the day of leave is left out; ten of thirteen were taken.
    expect(s.teaching).toEqual([{ name: "PHY101 ZZ PHY101", due: 13, held: 10 }]);
    // 30 November and 1 December: two days, and no word of what the leave was.
    expect(s.leaveHalfDays).toBe(4);
    expect(JSON.stringify(s)).not.toMatch(/SICK|illness/);
    expect(s.papers).toEqual([{ title: "ZZ Paper on optics", year: 2026 }]);
    expect(s.feedback).toEqual({ averageHundredths: 360, answers: 5 });
    expect([s.live, s.countedTo]).toEqual([true, "2026-12-25"]);
    const html = await minePage(teacher);
    expect(html).toContain("Appraisal for 2026-27");
    expect(html).toContain("76.9%");
    expect(html).toContain("Students' average: 3.60 out of 4. Answers: 5.");
    expect(html).toContain("Working days on approved leave: 2");
  });

  it("a draft is the person's alone; sent, it is with the head, who is told, and the figures stay as they were sent", async () => {
    await own(teacher, "SAVE", { activities: did("EXAMINATION", "Set two papers"), words: "ZZ my own words" });
    for (const [p, desk] of [[head, "hod"], [principal, "principal"]] as const) {
      const v = await rounds.oneAppraisalSheet(p, sheet);
      expect([v.words, v.activities, v.teaching, v.papers, v.leaveHalfDays, v.score.parts, v.can]).toEqual(["", [], [], [], 0, [], []]);
      expect(await sheetPage(p, desk, sheet)).not.toContain("ZZ my own words");
    }
    const sent = await own(teacher, "SEND", { activities: [...did("EXAMINATION", "Set two papers"), ...did("SEMINARS", "Spoke at Pune", "Spoke at Nashik")], words: "ZZ my own words" });
    expect([sent.stage, sent.score.grade, sent.partsHidden, sent.can]).toEqual(["HEAD", "SATISFACTORY", true, ["TAKE_BACK_OWN"]]);
    expect([await told(head, "Waiting"), await told(principal, "Waiting"), await told(otherHead, "Waiting")]).toEqual([1, 0, 0]);
    // A class marked afterwards changes nothing that was sent.
    await db.lecture.updateMany({ where: { schoolId: school, dateKey: MONDAYS[10]! }, data: { cancelledAt: null } });
    expect((await rounds.oneAppraisalSheet(head, sheet)).teaching).toEqual([{ name: "PHY101 ZZ PHY101", due: 13, held: 10 }]);
    // Fetched back while nobody has written on it, and sent again.
    expect((await own(teacher, "TAKE_BACK")).stage).toBe("SELF");
    expect((await mine(teacher)).words).toBe("ZZ my own words");
    await own(teacher, "SEND", { activities: [...did("EXAMINATION", "Set two papers"), ...did("SEMINARS", "Spoke at Pune", "Spoke at Nashik")], words: "ZZ my own words" });
  });

  it("nobody else reads it: another head, a colleague, a librarian, the office and the quality cell are told that it is not there", async () => {
    for (const p of [otherHead, colleague, librarian]) await expect(rounds.oneAppraisalSheet(p, sheet)).rejects.toMatchObject({ code: "NOT_FOUND" });
    for (const p of [office, iqac, student]) await expect(rounds.oneAppraisalSheet(p, sheet)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await rounds.departmentAppraisals(otherHead)).rounds).toEqual([]);
    expect((await rounds.departmentAppraisals(head)).rounds[0]!.people.map((p) => p.name).sort()).toEqual(["ZZ Colleague", "ZZ Teacher"]);
  });

  it("the head accepts no more than was named, two at once write one step, and the person reads it only once the principal has finished", async () => {
    await expect(on(head, sheet, "ACCEPT", { marks: { ACTIVITIES: 5 } })).rejects.toEqual(rule("appraisalRound.refuseCount", { vars: { most: 4 }, field: "ACTIVITIES" }));
    await expect(on(head, sheet, "ACCEPT", {})).rejects.toEqual(rule("appraisalRound.refuseCount"));
    await expect(on(principal, sheet, "ACCEPT", { marks: { ACTIVITIES: 4 } })).rejects.toEqual(rule("appraisalRound.refuseStage"));
    const { version } = await rounds.oneAppraisalSheet(head, sheet);
    const accept = () => rounds.stepSheet(head, sheet, { step: "ACCEPT", version, marks: { ACTIVITIES: 2 }, words: "ZZ the head's words" });
    const both = await Promise.allSettled([accept(), accept()]);
    expect(both.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(both.find((x) => x.status === "rejected")).toMatchObject({ reason: rule("appraisalRound.refuseChanged") });
    expect(await told(principal, "Waiting")).toBe(1);
    const seen = await mine(teacher);
    // What the head accepted moves nothing the person reads before the end, or they would read it from the result.
    expect([seen.head, seen.reviewer, seen.partsHidden, seen.score.parts.find((p) => p.code === "ACTIVITIES")!.got, seen.can]).toEqual([null, null, true, 4, []]);
    // Nor is it in what the answer would fill a form with.
    expect(seen.marksFrom).toEqual({ ACTIVITIES: 4 });
    expect(await minePage(teacher)).not.toContain("ZZ the head's words");
    await expect(own(teacher, "TAKE_BACK")).rejects.toEqual(rule("appraisalRound.refuseTakeBackOwn"));
    // The head takes their part back, puts it right, and gives it again.
    expect((await on(head, sheet, "TAKE_BACK")).head!.words).toBe("ZZ the head's words");
    await on(head, sheet, "ACCEPT", { marks: { ACTIVITIES: 3 }, words: "ZZ the head's words" });
  });

  it("the principal finishes it: the person is told, and reads both parts and the college's own result", async () => {
    const before = await rounds.oneAppraisalSheet(principal, sheet);
    expect([before.head!.words, before.head!.name, before.marksFrom]).toEqual(["ZZ the head's words", "ZZ Head", { ACTIVITIES: 3 }]);
    const done = await on(principal, sheet, "ACCEPT", { marks: { ACTIVITIES: 3 }, words: "ZZ the principal's words" });
    expect([done.stage, done.can]).toEqual(["DONE", ["TAKE_BACK"]]);
    const seen = await mine(teacher);
    expect([seen.head!.words, seen.reviewer!.words, seen.score.grade]).toEqual(["ZZ the head's words", "ZZ the principal's words", "SATISFACTORY"]);
    const html = await minePage(teacher);
    expect(html).toContain("ZZ the principal's words");
    expect(html).toContain("The college's own working by the form's rules. It is not a promotion score.");
    expect(html).toContain("Overall: Satisfactory");
    expect(await told(teacher, "Done")).toBe(1);
    expect((await rounds.appraisalRounds(principal)).rounds[0]!.due).toEqual({ SELF: 3, HEAD: 0, REVIEWER: 0, DONE: 1 });
    // A round somebody has written in is not removed.
    await expect(rounds.stepRound(principal, (await rounds.appraisalRounds(principal)).rounds[0]!.id, "REMOVE")).rejects.toEqual(rule("appraisalRound.refuseRemove"));
    // Neither the log nor a notice says what is in it.
    const [log, notices] = [await db.auditLog.findMany({ where: { schoolId: school, targetType: { in: ["AppraisalSheet", "AppraisalRound"] } } }), await db.notification.findMany({ where: { schoolId: school } })];
    expect(log.length).toBeGreaterThan(5);
    expect(JSON.stringify([log, notices])).not.toMatch(/ZZ my own words|the head's words|principal's words|SATISFACTORY|optics/);
  });

  it("a head of department's own goes to the principal, and comes back with a reason that clears what was written", async () => {
    const s = await mine(head);
    expect((await own(head, "SEND", { activities: did("ADMINISTRATION", "Headed the department") })).stage).toBe("REVIEWER");
    // Their own is never theirs to settle.
    await expect(rounds.stepSheet(head, s.id, { step: "ACCEPT", version: "x", marks: {}, words: "" })).rejects.toMatchObject({ key: "appraisal.notYourself" });
    const back = await on(principal, s.id, "RETURN", { reason: "ZZ name the committee" });
    expect([back.stage, back.words, back.can]).toEqual(["SELF", "", []]);
    expect(await told(head, "Returned")).toBe(1);
    const again = await mine(head);
    expect([again.returnedReason, again.activities, again.can]).toEqual(["ZZ name the committee", did("ADMINISTRATION", "Headed the department"), ["SAVE", "SEND"]]);
    // No class of theirs is on the timetable: no grade is made of nothing.
    expect(again.score).toMatchObject({ grade: null, parts: [{ code: "ACTIVITIES", got: 1 }] });
    expect(await minePage(head)).toContain("No overall grade: the timetable has no class to count.");
    // The principal reads the same line on it, so it is not said as "yours".
    expect(await own(head, "SEND")).toMatchObject({ stage: "REVIEWER" });
    expect(await sheetPage(principal, "principal", s.id)).toContain("The timetable has no class to take in this year.");
    expect((await own(head, "TAKE_BACK")).stage).toBe("SELF");
  });

  it("the librarian's own table: the staff register's days, their figures, and straight to the principal", async () => {
    await save(principal, { form: "LIBRARIAN" });
    const days = ["2026-09-07", "2026-09-08", "2026-09-09", "2026-09-10", "2026-09-11"];
    await db.staffAttendance.createMany({ data: days.map((dateKey, i) => ({ schoolId: school, membershipId: librarian.membershipId, dateKey, status: ["PRESENT", "LATE", "HALF_DAY", "ON_LEAVE", "PRESENT"][i]! })) });
    const said = { activities: [...did("SEMINAR_NATIONAL", "Delhi"), ...did("SEMINAR_STATE", "Pune"), ...did("DIGITISATION", "Theses")], figures: { DATABASE_PERCENT: 100, MISSING_PERCENT: 0.4 } };
    await expect(own(librarian, "SEND", { ...said, figures: { DATABASE_PERCENT: 100, CATALOGUE_PERCENT: 90 } })).rejects.toEqual(rule("appraisalRound.refuseTwoCatalogues"));
    await expect(own(librarian, "SEND", { activities: did("PHD_GUIDANCE", "x") })).rejects.toEqual(rule("appraisalRound.refuseActivity"));
    const s = await own(librarian, "SEND", said);
    // Three and a half of four days: 87.5 in a hundred is satisfactory.
    expect([s.stage, s.score.parts[0], s.score.grade]).toEqual(["REVIEWER", { code: "ATTENDANCE", got: 3.5, of: 4, grade: "SATISFACTORY" }, "SATISFACTORY"]);
    expect([s.figures, s.activities.map((a) => a.code)]).toEqual([{ DATABASE_PERCENT: 100, CATALOGUE_PERCENT: null, MISSING_PERCENT: 0.4 }, ["SEMINAR_NATIONAL", "SEMINAR_STATE", "DIGITISATION"]]);
    // The principal finds that the books were not checked.
    const done = await on(principal, s.id, "ACCEPT", { marks: { SEMINAR_NATIONAL: 1, SEMINAR_STATE: 1, SEMINAR_INSTITUTION: 0, DATABASE_PERCENT: 100, ACTIVITIES: 1 } });
    expect(done.score.grade).toBe("NOT_SATISFACTORY");
    expect(await minePage(librarian)).toContain("Days present: 3.5 of 4 (87.5%)");
    expect(await sheetPage(principal, "principal", s.id)).toContain("Books missing at the yearly check (%)");
  });

  it("the principal takes on a sheet whose head is late or gone; a closed round takes nothing more; a leaver is counted apart", async () => {
    const s = await own(colleague, "SEND", {});
    expect(s.stage).toBe("HEAD");
    await expect(on(principal, s.id, "TAKE_OVER")).rejects.toEqual(rule("appraisalRound.refuseTakeOver"));
    const r = (await rounds.appraisalRounds(principal)).rounds.find((x) => x.form === "UGC_TEACHER")!;
    await save(principal, { id: r.id, closesOn: "2026-12-20" });
    expect((await rounds.appraisalRounds(principal)).rounds.find((x) => x.id === r.id)!.late).toBe(true);
    expect((await on(principal, s.id, "TAKE_OVER")).stage).toBe("REVIEWER");
    await expect(on(head, s.id, "ACCEPT", { marks: { ACTIVITIES: 0 } })).rejects.toEqual(rule("appraisalRound.refuseStage"));
    // Paused for a while is not gone: the sheet still waits, and no page says that they have left.
    await db.membership.update({ where: { id: colleague.membershipId }, data: { status: "SUSPENDED", suspendedAt: new Date() } });
    const paused = (await rounds.appraisalRounds(principal)).rounds.find((x) => x.id === r.id)!;
    expect([paused.due.REVIEWER, paused.left, (await rounds.oneAppraisalSheet(principal, s.id)).left]).toEqual([1, 0, false]);
    await db.membership.update({ where: { id: colleague.membershipId }, data: { status: "LEFT", leftAt: new Date() } });
    const after = (await rounds.appraisalRounds(principal)).rounds.find((x) => x.id === r.id)!;
    expect([after.due.REVIEWER, after.left]).toEqual([0, 1]);
    expect(await roundsPage(principal)).toContain("Unfinished sheets of people who have left, not counted above: 1");
    await rounds.stepRound(principal, r.id, "CLOSE");
    await expect(on(principal, sheet, "TAKE_BACK")).rejects.toEqual(rule("appraisalRound.refuseClosed"));
    await expect(own(otherHead, "SAVE", { words: "late" })).rejects.toEqual(rule("appraisalRound.refuseClosed"));
    expect((await mine(otherHead)).can).toEqual([]);
    expect(await rounds.stepRound(principal, r.id, "CLOSE")).toEqual({ changed: false });
    await rounds.stepRound(principal, r.id, "REOPEN");
    expect((await own(otherHead, "SAVE", { words: "late" })).words).toBe("late");
  });
});

describe("the appraisal's edges", () => {
  let school = "";
  let principal: Person;
  beforeAll(async () => {
    school = await college("Appraisal edges");
    await modules(school);
    principal = await person(school, "PRINCIPAL", "ZZ Principal");
  }, 60_000);

  it("AICTE's hundred marks: the ten of the confidential report are the principal's alone, and four answers are no average", async () => {
    await expect(save(principal, { form: "AICTE_TEACHER" })).rejects.toEqual(rule("appraisalRound.refuseNobody"));
    const [head, teacher, student] = [await person(school, "HOD"), await person(school, "FACULTY"), await person(school, "STUDENT")];
    const d = await department(school, head);
    await db.departmentFaculty.create({ data: { schoolId: school, departmentId: d, membershipId: teacher.membershipId } });
    const at = await teaches(school, d, teacher, "MEC101");
    for (const day of MONDAYS.slice(0, 13)) await lecture(school, at, day, student);
    await db.leaveRequest.create({ data: { schoolId: school, teacherMembershipId: teacher.membershipId, fromDateKey: MONDAYS[13]!, toDateKey: MONDAYS[13]!, kind: "CASUAL", reason: "x", status: "APPROVED" } });
    await feedback(school, at.offeringId, [0, 4, 4, 4]);
    await save(principal, { form: "AICTE_TEACHER" });
    const s = await own(teacher, "SEND", { activities: [...did("DEPARTMENT", "Lab, odd", "Lab, even"), ...did("SOCIETY", "Blood donation camp")] });
    // AICTE sets the classes held against all that were scheduled, leave or not: 13 of 14 are 23.21 of 25.
    expect(s.teaching[0]).toMatchObject({ due: 14, held: 13 });
    expect([s.feedback, s.score.total, s.score.outOf]).toEqual([null, 34.21, 65]);
    expect(await minePage(teacher)).toContain("fewer are too few to show");
    await expect(on(head, s.id, "ACCEPT", { marks: { DEPARTMENT: 2, INSTITUTE: 0 } })).rejects.toEqual(rule("appraisalRound.refuseCount", { field: "SOCIETY" }));
    const mid = await on(head, s.id, "ACCEPT", { marks: { DEPARTMENT: 2, INSTITUTE: 0, SOCIETY: 1, ACR: 10 } });
    expect(mid.head!.marks).toEqual({ DEPARTMENT: 2, INSTITUTE: 0, SOCIETY: 1 });
    await expect(on(principal, s.id, "ACCEPT", { marks: { DEPARTMENT: 2, INSTITUTE: 0, SOCIETY: 1 } })).rejects.toEqual(rule("appraisalRound.refuseAcr", { field: "ACR" }));
    await expect(on(principal, s.id, "ACCEPT", { marks: { DEPARTMENT: 2, INSTITUTE: 0, SOCIETY: 1, ACR: 11 } })).rejects.toEqual(rule("appraisalRound.refuseAcr"));
    expect((await on(principal, s.id, "ACCEPT", { marks: { DEPARTMENT: 2, INSTITUTE: 0, SOCIETY: 1, ACR: 8.5 } })).score).toMatchObject({ total: 42.71, outOf: 75 });
    expect(await minePage(teacher)).toContain("Total: 42.71 out of 75");
  });

  it("before its first day nothing is written; one who joins later is given a sheet on opening the page; no head, and it goes to the principal", async () => {
    const other = await college("Appraisal later");
    const [boss, first] = [await person(other, "PRINCIPAL"), await person(other, "FACULTY", "ZZ First")];
    await save(boss, { opensOn: "2026-12-27" });
    await expect(own(first, "SAVE", { words: "early" })).rejects.toEqual(rule("appraisalRound.refuseNotOpen"));
    const { id: round } = (await rounds.appraisalRounds(boss)).rounds[0]!;
    await save(boss, { id: round, opensOn: "2026-12-26" });
    const late = await person(other, "FACULTY", "ZZ Late");
    const [a, b] = await Promise.all([rounds.myAppraisalSheets(late), rounds.myAppraisalSheets(late)]);
    expect([a.sheets.length, a.sheets[0]!.id === b.sheets[0]!.id]).toEqual([1, true]);
    expect((await own(first, "SEND", {})).stage).toBe("REVIEWER");
    expect(await told(boss, "Waiting")).toBe(1);
    // One opened by mistake is removed while nobody has written in it, and pressing twice does nothing more.
    const gone = await save(boss, { year: 2025, opensOn: "2026-12-26" });
    expect([await rounds.stepRound(boss, gone.id, "REMOVE"), await rounds.stepRound(boss, gone.id, "REMOVE")]).toEqual([{ changed: true }, { changed: false }]);
    // Another college's principal finds neither.
    await expect(rounds.stepRound(principal, round, "CLOSE")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(rounds.oneAppraisalSheet(principal, a.sheets[0]!.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a teacher made head of department in the year keeps one sheet with the whole year in it, whichever place they are signed in at", async () => {
    const other = await college("Appraisal two places");
    await modules(other);
    const [boss, meera, student] = [await person(other, "PRINCIPAL"), await person(other, "FACULTY", "ZZ Meera"), await person(other, "STUDENT")];
    const d = await department(other, null);
    await db.departmentFaculty.create({ data: { schoolId: other, departmentId: d, membershipId: meera.membershipId } });
    const at = await teaches(other, d, meera, "PHY301");
    for (const day of MONDAYS.slice(0, 12)) await lecture(other, at, day, student);
    await feedback(other, at.offeringId, [4, 4, 3, 3, 4]);
    await save(boss);
    const hod = await db.membership.create({ data: { userId: meera.user.id, schoolId: other, role: "HOD", status: "ACTIVE", joinedAt: new Date("2026-12-01T06:00:00Z") }, select: { id: true } });
    await db.department.update({ where: { id: d }, data: { hodMembershipId: hod.id } });
    // The leave is asked for from the new place, and the old one ends.
    await db.leaveRequest.create({ data: { schoolId: other, teacherMembershipId: hod.id, fromDateKey: MONDAYS[13]!, toDateKey: MONDAYS[13]!, kind: "CASUAL", reason: "x", status: "APPROVED" } });
    const asHead = { ...meera, membershipId: hod.id, role: "HOD" } as unknown as Person;
    for (const as of [meera, asHead]) {
      const { sheets } = await rounds.myAppraisalSheets(as);
      expect(sheets).toHaveLength(1);
      expect([sheets[0]!.teaching.map(({ due, held }) => ({ due, held })), sheets[0]!.leaveHalfDays, sheets[0]!.feedback]).toEqual([[{ due: 13, held: 12 }], 2, { averageHundredths: 360, answers: 5 }]);
    }
    await db.membership.update({ where: { id: meera.membershipId }, data: { leftAt: new Date("2026-11-30T12:00:00Z") } });
    const [line] = (await rounds.appraisalRounds(boss)).rounds[0]!.people;
    expect([line!.name, line!.left]).toEqual(["ZZ Meera", false]);
    // Their own department's head is themselves: the principal settles it.
    expect((await own(asHead, "SEND", {})).stage).toBe("REVIEWER");
  });

  it("the forms: what a person types stays in the box when it is refused, and a line each is an activity each", async () => {
    const other = await college("Appraisal forms");
    const [boss, books] = [await person(other, "PRINCIPAL"), await person(other, "LIBRARIAN")];
    const { saveRoundAction, mineAction, sheetAction } = await import("@/components/appraisal/actions");
    const form = (f: Record<string, string>) => { const d = new FormData(); for (const [k, v] of Object.entries(f)) d.set(k, v); return d; };
    who.ctx = boss;
    expect(await saveRoundAction(FORM_IDLE, form({ form: "LIBRARIAN", year: "2026", opensOn: "2026-12-01", closesOn: "2027-01-31" }))).toMatchObject({ ok: true, message: "The appraisal is open. People who got a sheet: 1." });
    who.ctx = books;
    const s = await mine(books);
    const box = { sheetId: s.id, version: s.version, form: s.form, step: "SEND", activity_SEMINAR_STATE: "Pune\n\n Nashik ", DATABASE_PERCENT: "100%", words: "ZZ kept" };
    expect(await mineAction(FORM_IDLE, form({ ...box, MISSING_PERCENT: "0.4567" }))).toMatchObject({ ok: false, field: "MISSING_PERCENT", values: { words: "ZZ kept" } });
    expect(await mineAction(FORM_IDLE, form({ ...box, MISSING_PERCENT: "0.45" }))).toMatchObject({ ok: true, message: "Your appraisal is sent." });
    expect((await mine(books)).activities).toEqual(did("SEMINAR_STATE", "Pune", "Nashik"));
    // Words of exactly the most the box takes: a browser sends each line's end as two characters, and it is one.
    await own(books, "TAKE_BACK");
    const long = `${"a".repeat(1499)}\n${"b".repeat(1500)}`;
    expect(await mineAction(FORM_IDLE, form({ ...box, version: (await mine(books)).version, words: long.replace("\n", "\r\n") }))).toMatchObject({ ok: true });
    expect((await mine(books)).words).toBe(long);
    who.ctx = boss;
    const v = await rounds.oneAppraisalSheet(boss, s.id);
    const said = { sheetId: v.id, version: v.version, form: v.form, step: "ACCEPT", SEMINAR_NATIONAL: "0", SEMINAR_STATE: "2", SEMINAR_INSTITUTION: "0", ACTIVITIES: "0", DATABASE_PERCENT: "100" };
    expect(await sheetAction(FORM_IDLE, form({ ...said, SEMINAR_STATE: "" }))).toMatchObject({ ok: false, field: "SEMINAR_STATE" });
    expect(await sheetAction(FORM_IDLE, form(said))).toMatchObject({ ok: true });
  });

  it("the doors answer as the pages do, none is the assistant's, and a school has none", async () => {
    const door = { rounds: await import("@/app/api/v1/appraisal-rounds/route"), one: await import("@/app/api/v1/appraisal-rounds/[roundId]/route"), mine: await import("@/app/api/v1/appraisal-rounds/mine/route"), dept: await import("@/app/api/v1/appraisal-rounds/department/route"), sheet: await import("@/app/api/v1/appraisal-rounds/sheets/[sheetId]/route") };
    who.ctx = principal;
    const answer = await door.rounds.GET(get(""));
    expect(answer.status).toBe(200);
    const { sheetId } = c.appraisalRoundsSchema.parse(await answer.json()).rounds[0]!.people[0]!;
    expect((await door.sheet.GET(get(""), { params: Promise.resolve({ sheetId }) })).status).toBe(200);
    expect((await door.sheet.POST(send("", {}), { params: Promise.resolve({ sheetId }) })).status).toBe(422);
    expect((await door.one.POST(send("", { step: "CLOSE" }), { params: Promise.resolve({ roundId: "czzappraisalnone00000001" }) })).status).toBe(404);
    expect((await door.rounds.POST(send("", {}))).status).toBe(422);
    expect((await door.mine.GET()).status).toBe(403);
    const doors = DOORS.filter((d) => d.path.startsWith("/api/v1/appraisal-rounds"));
    expect(doors).toHaveLength(8);
    expect(doors.every((d) => d.kinds === c.COLLEGE_KINDS)).toBe(true);
    for (const d of ENDPOINTS.filter((e) => e.method === "GET" && e.path.startsWith("/api/v1/appraisal-rounds"))) expect(neverReadWhy(d), d.path).toMatch(/never handed to the model/);
    const day = await college("Appraisal school", { kind: "SCHOOL" });
    const boss = await person(day, "PRINCIPAL");
    await expect(roundsPage(boss)).rejects.toThrow("NOT FOUND PAGE");
    await expect(save(boss)).rejects.toMatchObject({ key: "collegeOffice.refuseNotCollege" });
    await expect(gateRequest("GET /api/v1/appraisal-rounds", { role: "PRINCIPAL", schoolId: day })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("each coded word has a sentence in the three languages", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const words = DICTIONARIES[locale].appraisalRound as unknown as Record<string, Record<string, string>>;
      for (const [group, list] of Object.entries({ ...c.APPRAISAL_WORDS, mark: c.APPRAISAL_MARK_CODES })) expect(Object.keys(words[group]!).sort(), `${locale} ${group}`).toEqual([...list].sort());
      expect(Object.keys((DICTIONARIES[locale].staffWelfare as unknown as { for: object }).for).sort()).toEqual([...c.WELFARE_FOR].sort());
    }
  });
});

/* -------------------------------------------------------------------------- */
/* The welfare measures for staff (STAFF-21)                                   */
/* -------------------------------------------------------------------------- */

describe("the welfare measures of a year, with how many used each and never who", () => {
  let school = "";
  let iqac: Person;
  let office: Person;
  let principal: Person;
  const measure = (more: Record<string, unknown> = {}) => c.welfareSaveSchema.parse({ year: 2026, key: "zz-insurance", name: "Group medical insurance", kind: "ALL", staffUsed: 42, amountPaise: 12_500_050, ...more });
  const registers = async (as: Person, query: Record<string, string> = {}) => {
    who.ctx = as;
    const { StaffWelfareCard } = await import("@/components/iqac/staff-welfare");
    return draw(await StaffWelfareCard({ ctx: as, t: translator("en"), locale: "en", back: "/iqac/registers", asked: query.welfare }));
  };
  beforeAll(async () => {
    school = await college("Welfare");
    await modules(school);
    [iqac, office, principal] = [await person(school, "IQAC"), await person(school, "ADMIN"), await person(school, "PRINCIPAL")];
  }, 60_000);

  it("the gap's own example: a measure with its number, its amount and its paper, on the page; pressed twice it is one", async () => {
    expect(await registers(principal)).toContain("Nothing is recorded for 2026-27.");
    const fileId = `${id()}`;
    await db.uploadTicket.create({ data: { userId: iqac.user.id, fileId, mime: "application/pdf", size: 10 } });
    await Promise.all([saveWelfare(iqac, measure({ fileId })), saveWelfare(iqac, measure({ key: "zz-loans", name: "Staff loans", kind: "TEACHING", staffUsed: 0, amountPaise: null }))]);
    const v = await saveWelfare(iqac, measure({ key: "zz-loans", name: "Staff loans", kind: "TEACHING", staffUsed: 0, amountPaise: null }));
    expect(v.measures.map((m) => [m.name, m.staffUsed, m.amountPaise, m.files.length]).sort()).toEqual([["Group medical insurance", 42, 12_500_050, 1], ["Staff loans", 0, null, 0]]);
    expect(await db.auditLog.count({ where: { schoolId: school, action: "iqac.staffWelfare.save" } })).toBe(2);
    const html = await registers(principal);
    expect(html).toContain("₹1,25,000.50");
    expect(html).toContain("Not given");
    expect(html).toContain(`/api/files/${fileId}`);
    // The principal reads; the quality cell and the office write.
    expect(html).not.toContain("Add a measure");
    expect(await registers(office)).toContain("Add a measure");
    await expect(saveWelfare(principal, measure())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(staffWelfare(await person(school, "FACULTY"))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("is put right with the version read, and refused where somebody changed it since, a year has not begun, or the paper is another desk's", async () => {
    const read = (await staffWelfare(office)).measures.find((m) => m.key === "zz-insurance")!;
    await saveWelfare(office, measure({ version: read.version, staffUsed: 43 }));
    await expect(saveWelfare(iqac, measure({ version: read.version, staffUsed: 44 }))).rejects.toEqual(rule("staffWelfare.refuseChanged"));
    await expect(saveWelfare(iqac, measure({ year: 2027 }))).rejects.toEqual(rule("staffWelfare.refuseYear"));
    const complaint = id();
    await db.iqacFile.create({ data: { schoolId: school, fileId: complaint, title: "ZZ HARASSMENT", purpose: "GRIEVANCE", uploadedByUserId: office.user.id, uploadedByMembershipId: office.membershipId } });
    const now = (await staffWelfare(office)).measures.find((m) => m.key === "zz-insurance")!;
    await expect(saveWelfare(iqac, measure({ version: now.version, staffUsed: 43, fileId: complaint }))).rejects.toEqual(rule("iqac.refuseFile"));
    expect(now.staffUsed).toBe(43);
  });

  it("the form says what is missing, a blank is never 0, and a paper or a measure is taken off once", async () => {
    const { saveWelfareAction, removeWelfareAction } = await import("@/app/(app)/iqac/registers/welfare-actions");
    const form = (f: Record<string, string>) => { const d = new FormData(); for (const [k, v] of Object.entries(f)) d.set(k, v); return d; };
    who.ctx = iqac;
    const box = { year: "2026", key: "zz-creche", name: "Crèche", kind: "ALL", amount: "" };
    expect(await saveWelfareAction(FORM_IDLE, form({ ...box, staffUsed: "" }))).toMatchObject({ ok: false, field: "staffUsed", values: { name: "Crèche" } });
    expect(await saveWelfareAction(FORM_IDLE, form({ ...box, staffUsed: "0" }))).toMatchObject({ ok: true });
    const m = (await staffWelfare(iqac)).measures.find((x) => x.key === "zz-insurance")!;
    const off = { year: "2026", key: m.key, version: m.version };
    expect(await removeWelfareAction(FORM_IDLE, form({ ...off, fileId: m.files[0]!.fileId }))).toMatchObject({ ok: true, message: "The paper is taken off." });
    expect((await staffWelfare(iqac)).measures.find((x) => x.key === m.key)!.files).toEqual([]);
    // The version read before the paper went is no longer the measure's.
    expect(await removeWelfareAction(FORM_IDLE, form(off))).toMatchObject({ ok: false });
    const now = (await staffWelfare(iqac)).measures.find((x) => x.key === m.key)!;
    const gone = () => removeWelfare(iqac, { year: 2026, key: m.key, version: now.version });
    expect([(await gone()).measures.length, (await gone()).measures.length]).toEqual([2, 2]);
  });

  it("the doors answer, for a college with the quality cell on alone", async () => {
    const door = { list: await import("@/app/api/v1/iqac/staff-welfare/route"), remove: await import("@/app/api/v1/iqac/staff-welfare/remove/route") };
    who.ctx = iqac;
    expect((await door.list.GET(get("?year=2025"))).status).toBe(200);
    expect((await door.list.GET(get("?year=2027"))).status).toBe(422);
    expect((await door.list.POST(send("", {}))).status).toBe(422);
    expect((await door.remove.POST(send("", {}))).status).toBe(422);
    expect(ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/iqac/staff-welfare")).map((e) => e.module)).toEqual(["IQAC", "IQAC", "IQAC"]);
  });
});
