/**
 * The pages called Cases (24 December 2026: app/(app)/cases, src/lib/cases/desk.ts, components/cases).
 *
 *   the list        for a confirmed member of any role and for the head, by the reference alone, with what a committee lacks;
 *   one case        its opening written down once and said, its people, papers, steps and days in words, and who has looked
 *                   in for the head and the presiding member alone;
 *   nobody else     the named principal, the other committee, the office, whoever has left it: "not found", and no title;
 *   the forms       each through its action, with the refusal at its field;
 *   the menu        the line for whoever has the seat, and no page by it;
 *   the police      the office, of ragging that names the principal while nobody on the committee can act.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-hearing.test.ts does. One ZZ college and one
 * ZZ school of this suite's own, removed at the end by their ids.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the cases run without row security.
  }
  return { admin, open: true };
});
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));
vi.mock("@/lib/committee-confirm", () => ({ get MEMBER_CONFIRM_OPEN() { return ENV.open; } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as c from "@edulink/contracts";
import { caseFileFor } from "@/lib/cases/access";
import { caseLinesHidden } from "@/lib/cases/desk";
import { proposeOrder, readOrders } from "@/lib/cases/orders";
import { addStep, caseDetail, caseList, enterCase, enterFinding, strikeOut } from "@/lib/cases/work";
import { db } from "@/lib/db";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { listCommittees } from "@/lib/iqac";
import { ticketForStored } from "@/lib/fresh-file";
import { DICTIONARIES } from "@/lib/i18n/dictionary";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { isActive, NAV } from "@/lib/nav";
import { modulePagePermitted } from "@/lib/role-gate";
import { searchEverything } from "@/lib/search";
import type { ActiveContext } from "@/lib/session";
import { keepsNoCopy } from "@/lib/sw-helpers";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";
import { ToastProvider } from "@/components/ui/toast";
import { navWalkPlan } from "../scripts/sweep-nav";
import * as actions from "@/app/(app)/cases/actions";
import CasesPage, { generateMetadata as listHead } from "@/app/(app)/cases/page";
import OneCasePage, { generateMetadata as caseHead } from "@/app/(app)/cases/[caseId]/page";
import NewCasePage, { generateMetadata as newHead } from "@/app/(app)/cases/new/page";

(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
/** The clock at a time of the college's own day; every page reads it. */
const clock = (day: string, time = "10:00") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: at(day, time) });
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", ICC1: "FACULTY", ICC2: "FACULTY", ICC3: "HOD", ICC4: "LIBRARIAN", RAG1: "FACULTY", RAG2: "WARDEN", PLAIN: "FACULTY", PUPIL: "STUDENT", OTHER: "STUDENT", WITNESS: "STUDENT", OUTSIDE: "ADMIN" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const people = {} as Record<Who, { schoolId: string; userId: string; membershipId: string; name: string }>;
const users: string[] = [];
const ids = { college: "", school: "", ICC: "", ANTI_RAGGING: "" };
const seats = {} as Record<string, string>;

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test", membershipId: people[who].membershipId, schoolId: people[who].schoolId, role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const as = <T,>(who: Who, work: (x: ActiveContext) => Promise<T>): Promise<T> => {
  signedIn.as = ctx(who);
  return forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].userId }, () => work(ctx(who)));
};
const person = (who: Who) => ({ ...people[who], role: ROLE[who] as never });
/** What a page or an action ended in: its value, "not found", or where it sent the browser. */
const outcome = async <T,>(work: Promise<T>): Promise<T | string> => {
  try {
    return await work;
  } catch (error) {
    const digest = String((error as { digest?: string }).digest ?? "");
    if (digest.includes("404")) return "not found";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2]!;
    throw error;
  }
};
const drawn = (el: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const list = (who: Who, search: { page?: string; aside?: string } = {}) => outcome(as(who, async () => drawn(await CasesPage({ searchParams: Promise.resolve(search) }))));
const open = (who: Who, caseId: string) => outcome(as(who, async () => drawn(await OneCasePage({ params: Promise.resolve({ caseId }) }))));
const title = async (who: Who, caseId: string) => as(who, () => caseHead({ params: Promise.resolve({ caseId }) }));
const send = (who: Who, action: (previous: FormState, form: FormData) => Promise<FormState>, fields: Record<string, string | string[] | File>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const v of Array.isArray(value) ? value : [value]) form.append(name, v);
  return outcome(as(who, () => action(FORM_IDLE, form)));
};

type PartIn = { part: string; who?: Who; typed?: string };
const named = (parts: PartIn[]) => parts.map((p) => ({ part: p.part, membershipId: p.who ? people[p.who].membershipId : null, typedName: p.typed ?? null }));
const BOTH: PartIn[] = [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }];
let words = 0;
const enter = async (kind: "HARASSMENT" | "RAGGING" = "HARASSMENT", parts: PartIn[] = BOTH, more: Record<string, unknown> = {}) =>
  (await as(kind === "RAGGING" ? "RAG1" : "ICC2", (x) => enterCase(x, c.caseEnterSchema.parse({ kind, receivedHow: "PAPER", receivedAt: at("2026-07-01").toISOString(), text: `ZZ words on paper, number ${++words}`, people: named(parts), ...more }), at("2026-07-01", "12:00")))).id;
const step = (who: Who, caseId: string, code: c.CaseStepCode, day: string, more: Record<string, unknown> = {}) => as(who, (x) => addStep(x, caseId, c.caseStepSaveSchema.parse({ code, at: at(day).toISOString(), ...more }), at(day, "23:00")));
const reference = async (caseId: string) => (await owner.caseFile.findUniqueOrThrow({ where: { id: caseId } })).reference;
const openings = (caseId: string) => owner.caseRead.count({ where: { caseId } });
const paper = (who: Who) => as(who, () => ticketForStored(people[who].userId, { fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 }));
const told = async () => {
  const rows = await owner.notification.findMany({ where: { schoolId: ids.college } });
  await owner.notification.deleteMany({ where: { schoolId: ids.college } });
  return { who: ALL.filter((w) => rows.some((r) => r.userId === people[w].userId)), rows };
};
/** Proved, reported and received by the college: the head reads it, and an order can be proposed. */
const proved = async (parts?: PartIn[]) => {
  const id = await enter("HARASSMENT", parts);
  await step("ICC1", id, "COPY_SENT", "2026-07-05");
  await step("ICC1", id, "HEARING", "2026-07-08", { memberIds: [seats.ICC1, seats.ICC2, seats.ICC4] });
  await step("ICC1", id, "INQUIRY_ENDED", "2026-07-10");
  await as("ICC1", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-11")));
  await step("ICC1", id, "REPORT", "2026-07-12");
  await step("ICC1", id, "REPORT_SENT", "2026-07-12");
  return id;
};

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const)
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap casebook ${key} ${STAMP}`, slug: `zz-gap-casebook-${key}-${STAMP}`, code: `ZGB${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-casebook-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "LIBRARY", "HOSTEL"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of ALL) {
    const name = `Zzcasebook ${who.toLowerCase()}`;
    const userId = (await owner.user.create({ data: { name, email: `zz-gap-casebook-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: new Date("1990-01-01T00:00:00Z"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    const schoolId = who === "OUTSIDE" ? ids.school : ids.college;
    people[who] = { schoolId, userId, name, membershipId: (await owner.membership.create({ data: { userId, schoolId, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);

beforeEach(async () => {
  ENV.open = true;
  signedIn.as = null;
  clock("2026-07-20");
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
  await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
  for (const [kind, who] of [["ICC", "ICC1"], ["ICC", "ICC2"], ["ICC", "ICC3"], ["ICC", "ICC4"], ["ANTI_RAGGING", "RAG1"], ["ANTI_RAGGING", "RAG2"]] as const)
    seats[who] = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], membershipId: people[who].membershipId, name: people[who].name, seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } })).id;
});

afterAll(async () => {
  vi.useRealTimers();
  const schools = [ids.college, ids.school].filter(Boolean);
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("the list", () => {
  it("shows each member their own committee's cases by the reference, with the next legal day in words and no name anywhere", async () => {
    const [harassment, ragging] = [await enter(), await enter("RAGGING")];
    const [hRef, rRef] = [await reference(harassment), await reference(ragging)];
    const icc = await list("ICC4");
    expect(icc).toContain(hRef);
    expect(icc).toContain(`href="/cases/${harassment}"`);
    expect(icc).not.toContain(rRef);
    for (const word of ["Harassment", "Received on 01/07/2026", "Not begun yet", "Next: Copy to the person complained of. Late: it was due by 08/07/2026"]) expect(icc).toContain(word);
    expect(icc).not.toContain("Zzcasebook");
    expect(icc).not.toContain("ZZ words");
    const rag = await list("RAG2");
    expect(rag).toContain(rRef);
    expect(rag).not.toContain(hRef);
    // The head reads ragging from the first minute and harassment from the report on.
    const head = await list("HEAD");
    expect([head.includes(rRef), head.includes(hRef)]).toEqual([true, false]);
    expect((await as("ICC4", () => listHead())).robots).toEqual({ index: false, follow: false });
  });

  it("is no page for the office once both committees have members, nor for a teacher, a student or a school", async () => {
    await enter();
    for (const who of ["OFFICE", "PLAIN", "PUPIL", "OUTSIDE"] as const) expect(await list(who), who).toBe("not found");
  });

  it("is no page for a member from the minute they have left", async () => {
    await enter();
    expect(await list("ICC4")).not.toBe("not found");
    await owner.committeeMember.update({ where: { id: seats.ICC4 }, data: { leftAt: new Date() } });
    expect(await list("ICC4")).toBe("not found");
  });

  it("says that there is no case where there is none, and turns its pages", async () => {
    const empty = await list("ICC1");
    expect(empty).toContain("No case is open to you now.");
    expect(empty).toContain('href="/cases/new"');
    await owner.caseFile.createMany({ data: Array.from({ length: 51 }, (_, i) => ({ schoolId: ids.college, kind: "HARASSMENT", reference: `PAGE${String(i).padStart(4, "0")}`, receivedAt: new Date(at("2026-07-01").getTime() - i * 60_000), receivedHow: "PAPER", aboutAnsweredAt: at("2026-07-01") })) });
    const first = await list("ICC1");
    expect([first.includes("PAGE0049"), first.includes("PAGE0050"), first.includes('href="/cases?page=2"')]).toEqual([true, false, true]);
    const second = await list("ICC1", { page: "2" });
    expect([second.includes("PAGE0050"), second.includes("Older cases"), second.includes('href="/cases"')]).toEqual([true, false, true]);
  }, 30_000);

  it("tells the office to name an empty committee's members and the principal to confirm them, and speaks of a term that has ended", async () => {
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ICC } });
    const office = await list("OFFICE");
    for (const word of ["Internal", "Name the committee's members", "Nobody who can open its cases sits on it now.", 'href="/admin/committees"']) expect(office).toContain(word);
    expect(await list("HEAD")).toContain("The office names the members");
    await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ICC, membershipId: people.ICC1.membershipId, name: "ZZ", seat: "PRESIDING" } });
    expect(await list("HEAD")).toContain(">Confirm them</a>");
    expect(await list("OFFICE")).toContain("wait for the principal to confirm them");
    // Until confirming is opened nobody is sent to a button that is not there.
    ENV.open = false;
    const shut = await list("HEAD");
    expect(shut).not.toContain(">Confirm them</a>");
    expect(shut).toContain(DICTIONARIES.en.iqac.confirmNotOpen);
    ENV.open = true;
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ANTI_RAGGING, membershipId: people.RAG2.membershipId }, data: { termEndsOn: "2026-07-19" } });
    expect(await list("HEAD")).toContain("A member's term has ended");
    // The committees' page shows an ended seat no more, so what clears the line is the next term, or somebody else's.
    expect(JSON.stringify(await as("OFFICE", (x) => listCommittees(x)))).not.toContain(people.RAG2.membershipId);
    await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ANTI_RAGGING, membershipId: people.RAG2.membershipId, name: "ZZ", seat: "TEACHER", joinedOn: "2026-07-20", termEndsOn: "2029-07-19" } });
    expect(await list("HEAD")).not.toContain("A member's term has ended");
    // A member is told nothing of the committees' lists here.
    expect(await list("RAG1")).not.toContain("The committees need something first");
  });
});

describe("one case", () => {
  it("writes its opening down once and says so, with the words, the people, the days and the forms of the seat", async () => {
    const id = await enter();
    await step("ICC1", id, "COPY_SENT", "2026-07-05");
    const page = await open("ICC2", id);
    expect(await openings(id)).toBe(1);
    expect(await owner.caseRead.findFirstOrThrow({ where: { caseId: id } })).toMatchObject({ readerUserId: people.ICC2.userId, seat: "ICC", what: "CASE" });
    for (const word of [await reference(id), "Your opening is recorded", "ZZ words on paper", people.PUPIL.name, people.OTHER.name, "Copy sent to the person complained of", "Done on 05/07/2026", "Due by 29/09/2026", "Enter a step", "Enter a hearing", "Enter the finding", "Step aside from this case", "Propose an action"]) expect(page, word).toContain(word);
    expect(page).toContain(people.ICC1.name);
  });

  it("shows who has looked in to the presiding member and the head, and to nobody else", async () => {
    const id = await proved();
    const looked = "Who has looked in";
    expect(await open("ICC2", id)).not.toContain(looked);
    const presiding = await open("ICC1", id);
    expect(presiding).toContain(looked);
    expect(presiding).toContain(`${people.ICC2.name} (internal complaints committee) opened the case on 20/07/2026`);
    expect(await open("HEAD", id)).toContain(looked);
  });

  it("is not found for a named principal, the other committee, the office, a plain teacher, a student, a school, a former member and an address with the reference, and nothing is written down", async () => {
    const id = await proved([{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }, { part: "WITNESS", who: "ICC3" }]);
    await owner.committeeMember.update({ where: { id: seats.ICC4 }, data: { leftAt: new Date() } });
    for (const who of ["HEAD", "RAG1", "OFFICE", "PLAIN", "PUPIL", "OUTSIDE", "ICC3", "ICC4"] as const) {
      expect(await open(who, id), who).toBe("not found");
      expect((await title(who, id)).title, who).toBe("Cases");
    }
    expect(await open("ICC1", await reference(id))).toBe("not found");
    expect(await openings(id)).toBe(0);
  });

  it("puts the reference alone in the browser's tab, asks no search engine in, and writes no opening for it", async () => {
    const id = await enter();
    expect(await title("ICC1", id)).toEqual({ title: await reference(id), robots: { index: false, follow: false } });
    expect(await openings(id)).toBe(0);
    expect((await as("ICC1", () => newHead())).title).toBe("A complaint on paper");
  });

  it("keeps a wrong step to be read, struck through, with who struck it and why", async () => {
    const id = await enter();
    const { id: wrong } = await step("ICC1", id, "COPY_SENT", "2026-07-05", { note: "ZZ the wrong day" });
    await as("ICC2", (x) => strikeOut(x, id, wrong, "ZZ typed on the wrong case", at("2026-07-06")));
    const page = await open("ICC1", id);
    expect(page).toMatch(/<s class="text-fg-muted"><span class="font-medium">Copy sent to the person complained of<\/span>/);
    expect(page).toContain(`by ${people.ICC2.name}.`);
    expect(page).toContain("Reason: ZZ typed on the wrong case");
    expect(page).toContain("Late: it was due by 08/07/2026");
  });

  it("says late and due in words, a party's day only passes, and a decided case is late no more", async () => {
    const id = await enter("HARASSMENT", BOTH, { incidentOn: "2026-02-20" });
    const late = await open("ICC1", id);
    expect(late).toContain("On 01/07/2026. The last day was 20/05/2026");
    expect(late).toContain("It came more than three months after the incident.");
    clock("2026-10-15");
    expect(await open("ICC1", id)).toContain("Late: it was due by 29/09/2026");
    clock("2026-07-20");
    const settled = await enter();
    await step("ICC1", settled, "INQUIRY_ENDED", "2026-07-10");
    await as("ICC1", (x) => enterFinding(x, settled, { finding: "NOT_PROVED", note: "" }, at("2026-07-11")));
    const row = (await as("ICC1", (x) => caseList(x))).items.find((i) => i.id === settled)!;
    expect(row).toMatchObject({ state: "RESOLVED", next: { code: "REPORT" } });
    expect(await open("ICC1", settled)).not.toContain("Copy to the person complained of");
  });

  it("shows the head before the report the request to keep two people apart and nothing else", async () => {
    const id = await enter();
    const partyId = (await owner.caseParty.findFirstOrThrow({ where: { caseId: id, part: "COMPLAINED_OF" } })).id;
    await as("ICC1", () => proposeOrder(person("ICC1"), id, c.caseOrderProposeSchema.parse({ partyId, actionCode: "RELIEF_KEEP_DISTANCE", reasons: "ZZ they share a class" }), at("2026-07-06")));
    const row = (await as("HEAD", (x) => caseList(x))).items[0]!;
    expect(row).toMatchObject({ id, relief: true, waitsForYou: true, next: null });
    const inList = await list("HEAD");
    expect(inList).toContain("Interim relief is asked for");
    expect(inList).toContain("Waits for you");
    const page = await open("HEAD", id);
    for (const word of ["You see this request and nothing else of the case.", "The person complained of keeps their distance", "ZZ they share a class", "Decide on this"]) expect(page).toContain(word);
    for (const word of ["ZZ words on paper", "Legal days", "Who has looked in", "Enter a step"]) expect(page).not.toContain(word);
    expect(await openings(id)).toBe(1);
    expect((await title("HEAD", id)).title).toBe(await reference(id));
  });

  it("opens a paper through the door alone, which gives the answer the page gives: to the committee, and to the head alone once nobody on it can act", async () => {
    const id = await enter();
    const file = await paper("ICC1");
    await step("ICC1", id, "REPLY", "2026-07-06", { fileId: file });
    const link = `href="/api/files/${file}"`;
    const both = async (who: Who) => [String(await open(who, id)).includes(link), (await as(who, (x) => caseFileFor(file, x))) === "YES"];
    expect([await both("ICC2"), await both("HEAD"), await both("OFFICE")]).toEqual([[true, true], [false, false], [false, false]]);
    await step("ICC1", id, "REPORT", "2026-07-12");
    // The head reads the case now; the reply stays the committee's, on the page and at the door.
    expect(await both("HEAD")).toEqual([false, false]);
    expect(await open("HEAD", id)).toContain("What was written here is for the committee alone.");
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ICC }, data: { leftAt: new Date() } });
    expect([await both("HEAD"), await both("OFFICE"), await both("ICC2")]).toEqual([[true, true], [false, false], [false, false]]);
  });
});

describe("ragging that names the principal, with nobody on the committee free to act", () => {
  const alone = async () => {
    const id = await enter("RAGGING", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }, { part: "WITNESS", who: "OTHER" }]);
    await step("RAG1", id, "NOTE", "2026-07-02", { note: "ZZ what the committee wrote" });
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ANTI_RAGGING }, data: { leftAt: new Date() } });
    return id;
  };

  it("lets the office enter that the police and the two offices were told, shows it nothing else, and says so", async () => {
    const id = await alone();
    expect(await open("HEAD", id)).toBe("not found");
    const inList = await list("OFFICE");
    expect(inList).toContain(await reference(id));
    expect(inList).toContain("Next: Report to the police. Late: it was due by 02/07/2026");
    const page = await open("OFFICE", id);
    expect(page).toContain("Nothing else of the case is shown to you.");
    for (const word of ["ZZ words", "ZZ what the committee wrote", "Zzcasebook head", "Zzcasebook pupil", "Zzcasebook other", "Proposals and orders", "Enter a hearing", "The complaint</"]) expect(page, word).not.toContain(word);
    const seen = await as("OFFICE", (x) => caseDetail(x, id));
    expect(seen).toMatchObject({ policeAlone: true, text: "", people: [], orders: [], steps: [], finding: null, may: ["POLICE_REPORT", "DISTRICT_TOLD", "UNIVERSITY_TOLD", "strike"] });
    expect(c.caseDetailSchema.parse(seen)).toEqual(seen);

    expect(await send("OFFICE", actions.addStepAction, { caseId: id, code: "POLICE_REPORT", at: "2026-07-03T11:00", note: "ZZ station diary 12" })).toMatchObject({ ok: true, message: "The step is entered." });
    const after = await open("OFFICE", id);
    for (const word of ["Reported to the police", "ZZ station diary 12", "Done late, on 03/07/2026."]) expect(after).toContain(word);
    expect(await send("OFFICE", actions.addStepAction, { caseId: id, code: "NOTE", at: "2026-07-03T11:00", note: "ZZ more" })).toMatchObject({ ok: false, field: "code" });
  });

  it("tells it that the committee had gone to the police, and keeps the committee's words and paper of that", async () => {
    const id = await enter("RAGGING", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }]);
    const file = await paper("RAG1");
    const { id: stepId } = await step("RAG1", id, "POLICE_REPORT", "2026-07-02", { note: "ZZ what the pupil told the police", fileId: file });
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ANTI_RAGGING }, data: { leftAt: new Date() } });
    const page = await open("OFFICE", id);
    for (const word of ["Reported to the police", "What was written here is for the committee alone."]) expect(page).toContain(word);
    for (const word of ["ZZ what the pupil", file, "Strike out"]) expect(page, word).not.toContain(word);
    expect(await as("OFFICE", (x) => caseFileFor(file, x))).toBe("NO");
    expect(await send("OFFICE", actions.strikeAction, { caseId: id, stepId, reason: "ZZ not ours" })).toMatchObject({ ok: false });
  });

  it("gives it neither the orders nor the committee's papers, and no paper sent with the complaint", async () => {
    const id = await enter("RAGGING", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }]);
    const [file, sent] = [await paper("RAG1"), `${randomUUID()}.pdf`];
    await step("RAG1", id, "SQUAD_REPORT", "2026-07-02", { fileId: file });
    const { grievanceId } = await owner.caseFile.findUniqueOrThrow({ where: { id } });
    await owner.grievance.update({ where: { id: grievanceId! }, data: { fileId: sent } });
    await owner.iqacFile.create({ data: { schoolId: ids.college, fileId: sent, title: "ZZ", purpose: "GRIEVANCE", uploadedByUserId: people.PUPIL.userId } as never });
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ANTI_RAGGING }, data: { leftAt: new Date() } });
    for (const f of [file, sent]) expect(await as("OFFICE", (x) => caseFileFor(f, x))).toBe("NO");
    const refused = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string }) => e.key);
    expect(await refused(as("OFFICE", () => readOrders(person("OFFICE"), id)))).toBe("access.entryNotFound");
    expect(await refused(as("OFFICE", () => proposeOrder(person("OFFICE"), id, c.caseOrderProposeSchema.parse({ actionCode: "RUSTICATED" }))))).toBe("access.entryNotFound");
    await owner.iqacFile.deleteMany({ where: { fileId: sent } });
  });

  it("where the principal is not named is the head's alone, and the office's too, whole, only where the committee never had a member", async () => {
    const id = await enter("RAGGING");
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ANTI_RAGGING }, data: { leftAt: new Date() } });
    expect(await open("HEAD", id)).toContain("ZZ words on paper");
    expect(await open("OFFICE", id)).toBe("not found");
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ANTI_RAGGING } });
    for (const who of ["HEAD", "OFFICE"] as const) expect(await open(who, id), who).toContain("ZZ words on paper");
    expect((await as("OFFICE", (x) => caseDetail(x, id))).policeAlone).toBeUndefined();
  });
});

describe("a proposal that waits", () => {
  it("is said in the list to whoever decides it and not to its proposer, and they are told once, in words that say nothing of it", async () => {
    const id = await proved();
    const partyId = (await owner.caseParty.findFirstOrThrow({ where: { caseId: id, part: "COMPLAINED_OF" } })).id;
    await told();
    const propose = (actionCode: string) => as("ICC1", () => proposeOrder(person("ICC1"), id, c.caseOrderProposeSchema.parse({ partyId, actionCode, reasons: "ZZ why" })));
    await propose("PRIVILEGES_WITHHELD");
    const first = await told();
    expect(first.who).toEqual(["HEAD"]);
    expect(first.rows[0]).toMatchObject({ url: "/cases" });
    expect(JSON.stringify(first.rows)).not.toMatch(/ZZ why|Zzcasebook|PRIVILEGES|harass/i);
    await propose("REFORMATIVE");
    expect((await told()).rows).toEqual([]);
    const waits = async (who: Who) => (await as(who, (x) => caseList(x))).items[0]!.waitsForYou;
    expect([await waits("HEAD"), await waits("ICC1"), await waits("ICC2")]).toEqual([true, undefined, undefined]);
  });

  it("in ragging waits for the rest of the committee and the head", async () => {
    const id = await enter("RAGGING");
    await step("RAG1", id, "INQUIRY_ENDED", "2026-07-05");
    await as("RAG1", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-06")));
    const partyId = (await owner.caseParty.findFirstOrThrow({ where: { caseId: id, part: "COMPLAINED_OF" } })).id;
    await told();
    await as("RAG1", () => proposeOrder(person("RAG1"), id, c.caseOrderProposeSchema.parse({ partyId, actionCode: "RESULTS_WITHHELD", reasons: "" })));
    expect((await told()).who).toEqual(["HEAD", "RAG2"]);
    // The head who enters what the committee decided can say who of it was there.
    const page = await open("HEAD", id);
    for (const who of ["RAG1", "RAG2"] as const) expect(page).toContain(`value="${seats[who]}"`);
  });

  it("in ragging is decided by nobody whom somebody named in the case confirmed, until they are let in", async () => {
    const id = await enter("RAGGING", [...BOTH, { part: "WITNESS", who: "OFFICE" }]);
    await step("RAG1", id, "SQUAD_REPORT", "2026-07-02");
    await step("RAG1", id, "COPY_SENT", "2026-07-02", { note: "ZZ the students of the hostel stood in the rain." });
    await step("RAG1", id, "INQUIRY_ENDED", "2026-07-05");
    await as("RAG1", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-06")));
    await owner.committeeMember.update({ where: { id: seats.RAG2 }, data: { confirmedByUserId: people.OFFICE.userId, confirmedAt: at("2026-07-03") } });
    const partyId = (await owner.caseParty.findFirstOrThrow({ where: { caseId: id, part: "COMPLAINED_OF" } })).id;
    await as("RAG1", () => proposeOrder(person("RAG1"), id, c.caseOrderProposeSchema.parse({ partyId, actionCode: "RESULTS_WITHHELD", reasons: "" })));
    const orderId = (await owner.caseOrder.findFirstOrThrow({ where: { caseId: id } })).id;
    const page = await open("HEAD", id);
    expect([page.includes(`value="${seats.RAG1}"`), page.includes(`value="${seats.RAG2}"`)]).toEqual([true, false]);
    const decide = (memberIds: string[]) => send("HEAD", actions.decideAction, { caseId: id, orderId, inNameOf: "ARC", approve: "YES", memberIds });
    expect(await decide([seats.RAG1!, seats.RAG2!])).toMatchObject({ ok: false, field: "memberIds" });
    expect(await decide([seats.RAG1!])).toMatchObject({ ok: true, message: "The decision is entered." });
  });

  it("in ragging, with nobody on the committee left, can be decided by the head it waits for: the office at a college without a principal", async () => {
    const id = await enter("RAGGING");
    await step("RAG1", id, "SQUAD_REPORT", "2026-07-02");
    await step("RAG1", id, "INQUIRY_ENDED", "2026-07-05");
    await as("RAG1", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-06")));
    const partyId = (await owner.caseParty.findFirstOrThrow({ where: { caseId: id, part: "COMPLAINED_OF" } })).id;
    await as("RAG1", () => proposeOrder(person("RAG1"), id, c.caseOrderProposeSchema.parse({ partyId, actionCode: "RESULTS_WITHHELD", reasons: "" })));
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ANTI_RAGGING }, data: { leftAt: new Date() } });
    expect((await as("OFFICE", (x) => caseList(x))).items).toEqual([]);
    const decides = async (who: Who) => {
      expect((await as(who, (x) => caseList(x))).items[0]).toMatchObject({ id, waitsForYou: true });
      expect(await open(who, id)).toContain(`value="${seats.RAG2}"`);
    };
    await decides("HEAD");
    await owner.membership.update({ where: { id: people.HEAD.membershipId }, data: { leftAt: new Date() } });
    try {
      await decides("OFFICE");
    } finally {
      await owner.membership.update({ where: { id: people.HEAD.membershipId }, data: { leftAt: null } });
    }
  });

  it("falls to the rest of the committee where the principal is named", async () => {
    const id = await proved([{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }]);
    const partyId = (await owner.caseParty.findFirstOrThrow({ where: { caseId: id, part: "COMPLAINED_OF" } })).id;
    await told();
    await as("ICC1", () => proposeOrder(person("ICC1"), id, c.caseOrderProposeSchema.parse({ partyId, actionCode: "WARNING", reasons: "" })));
    expect((await told()).who).toEqual(["ICC2", "ICC3", "ICC4"]);
  });
});

describe("the forms", () => {
  it("enter a complaint on paper and take the member to it, with the refusal at its field", async () => {
    expect(await outcome(as("PLAIN", () => NewCasePage()))).toBe("not found");
    const form = await outcome(as("HEAD", async () => drawn(await NewCasePage())));
    expect(form).toContain('value="RAGGING"');
    expect(form).not.toContain('value="HARASSMENT"');
    const fields = { kind: "HARASSMENT", receivedHow: "PARENT", receivedAt: "2026-07-18T11:30", text: "ZZ told by a parent at the gate", people: JSON.stringify(named(BOTH)) };
    expect(await send("ICC2", actions.enterCaseAction, { ...fields, people: "[]" })).toMatchObject({ ok: false, field: "people", message: "Find the person and press Add." });
    expect(await send("ICC2", actions.enterCaseAction, { ...fields, receivedAt: "2026-07-21T11:30" })).toMatchObject({ ok: false, field: "receivedAt" });
    expect(await send("RAG1", actions.enterCaseAction, fields)).toMatchObject({ ok: false });
    const to = await send("ICC2", actions.enterCaseAction, fields);
    const made = await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college } });
    expect(to).toBe(`/cases/${made.id}`);
    expect(made).toMatchObject({ receivedHow: "PARENT", receivedAt: at("2026-07-18", "11:30") });
  });

  it("find people by name for a member, and tell a plain teacher nothing", async () => {
    const found = await as("ICC1", () => actions.findPeopleAction("zzcasebook pup"));
    expect(found).toMatchObject({ items: [{ membershipId: people.PUPIL.membershipId, name: people.PUPIL.name }], more: false });
    expect(await as("PLAIN", () => actions.findPeopleAction("zzcasebook pup"))).toHaveProperty("refused");
  });

  it("enter a hearing with who sat, and warn where too few did", async () => {
    const id = await enter();
    expect(await send("ICC1", actions.addStepAction, { caseId: id, code: "HEARING", at: "2026-07-08T15:00" })).toMatchObject({ ok: false, field: "memberIds" });
    expect(await send("ICC1", actions.addStepAction, { caseId: id, code: "HEARING", at: "2026-07-08T15:00", memberIds: [seats.ICC1!, seats.ICC2!] })).toMatchObject({ ok: true, note: "Fewer than three members sat. The rules ask for at least three." });
    const page = await open("ICC1", id);
    expect(page).toContain(`There: ${people.ICC1.name}, ${people.ICC2.name}`);
    expect(page).toContain("Fewer than three members sat.");
  });

  it("strike a step, enter and take back a finding, add a person and shut out whoever adds themselves", async () => {
    const id = await enter();
    const { id: stepId } = await step("ICC1", id, "INQUIRY_ENDED", "2026-07-05");
    expect(await send("ICC1", actions.findingAction, { caseId: id, finding: "", note: "" })).toMatchObject({ ok: false, field: "finding" });
    expect(await send("ICC1", actions.findingAction, { caseId: id, finding: "NOT_PROVED", note: "" })).toMatchObject({ ok: true, message: "The finding is entered.", note: expect.stringContaining("No hearing that counts") });
    expect(await send("ICC1", actions.findingAction, { caseId: id, finding: "NONE", note: "" })).toMatchObject({ ok: false, field: "note" });
    expect(await send("ICC1", actions.findingAction, { caseId: id, finding: "NONE", note: "ZZ the wrong case" })).toMatchObject({ ok: true, message: "The finding is taken back." });
    expect(await send("ICC1", actions.strikeAction, { caseId: id, stepId, reason: "no" })).toMatchObject({ ok: false, field: "reason" });
    expect(await send("ICC1", actions.strikeAction, { caseId: id, stepId, reason: "ZZ the wrong day" })).toMatchObject({ ok: true });
    expect(await send("ICC1", actions.addPersonAction, { caseId: id, people: JSON.stringify(named([{ part: "WITNESS", typed: "ZZ Passer-by" }])) })).toMatchObject({ ok: true, note: "Somebody is named without an account. Nobody can be shut out by a typed name." });
    expect(await open("ICC1", id)).toContain("typed name, no account");
    const guard = await owner.caseParty.findFirstOrThrow({ where: { caseId: id, typedName: "ZZ Passer-by" } });
    // Both sides came with the complaint on paper, and no step names them: each may still be taken off.
    expect(String(await open("ICC1", id)).split("Why they do not belong here").length - 1).toBe(3);
    expect(await send("ICC1", actions.removePersonAction, { caseId: id, partyId: guard.id, reason: "no" })).toMatchObject({ ok: false, field: "reason" });
    expect(await send("ICC1", actions.removePersonAction, { caseId: id, partyId: guard.id, reason: "ZZ nobody saw it" })).toMatchObject({ ok: true, message: "They are off the case. A note keeps their name and your reason." });
    expect(await open("ICC1", id)).toContain("ZZ Passer-by: ZZ nobody saw it");
    // Named by their own hand, they are taken to the list: the case is theirs no more.
    expect(await send("ICC2", actions.addPersonAction, { caseId: id, people: JSON.stringify(named([{ part: "WITNESS", who: "ICC2" }])) })).toBe("/cases");
    expect(await open("ICC2", id)).toBe("not found");
  });

  it("offer the committee no striking out of what the head alone may enter", async () => {
    const id = await proved();
    await step("HEAD", id, "SHOW_CAUSE", "2026-07-13");
    const strikes = async (who: Who) => String(await open(who, id)).split("Why this step is wrong").length - 1;
    // The copy, the hearing, the inquiry's end, the finding's note, the report and its sending; the notice is the head's.
    expect([await strikes("ICC2"), await strikes("HEAD")]).toEqual([6, 1]);
  });

  it("step aside by one press, after which the list says so and the case is closed to them", async () => {
    const id = await enter();
    expect(await send("ICC3", actions.stepAsideAction, { caseId: id, note: "ZZ my own student" })).toBe("/cases?aside=1");
    expect(await list("ICC3", { aside: "1" })).toContain("You have stepped aside. That case is closed to you from now on.");
    expect(await open("ICC3", id)).toBe("not found");
  });

  it("let a member in whom somebody named in the case had confirmed", async () => {
    const id = await enter("HARASSMENT", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OFFICE" }]);
    await owner.committeeMember.update({ where: { id: seats.ICC2 }, data: { confirmedByUserId: people.OFFICE.userId, confirmedAt: at("2026-07-03") } });
    expect(await open("ICC2", id)).toBe("not found");
    expect(await open("ICC1", id)).toContain("Let a member in");
    expect(await send("ICC1", actions.addStepAction, { caseId: id, code: "MEMBER_LET_IN", memberIds: [seats.ICC2!] })).toMatchObject({ ok: true });
    expect(await open("ICC2", id)).toContain("ZZ words on paper");
  });

  it("propose, take back, decide, appeal and hold, each saying what it did", async () => {
    const id = await proved();
    const partyId = (await owner.caseParty.findFirstOrThrow({ where: { caseId: id, part: "COMPLAINED_OF" } })).id;
    const base = { caseId: id };
    expect(await send("ICC1", actions.proposeAction, { ...base, actionCode: "CAMPUS_BARRED", partyId })).toMatchObject({ ok: false, field: "fromOn" });
    expect(await send("ICC1", actions.proposeAction, { ...base, actionCode: "CAMPUS_BARRED", partyId, fromOn: "2026-08-01", toOn: "2026-08-31" })).toMatchObject({ ok: true, message: "The proposal is entered." });
    const orderId = (await owner.caseOrder.findFirstOrThrow({ where: { caseId: id } })).id;
    expect(await open("ICC1", id)).toContain("You proposed this, so somebody else decides it.");
    expect(await send("ICC1", actions.takeBackAction, { ...base, orderId, reason: "ZZ entered by mistake" })).toMatchObject({ ok: true });
    await send("ICC1", actions.proposeAction, { ...base, actionCode: "PRIVILEGES_WITHHELD", partyId });
    const waiting = (await owner.caseOrder.findFirstOrThrow({ where: { caseId: id, state: "PROPOSED" } })).id;
    await step("HEAD", id, "SHOW_CAUSE", "2026-07-13");
    await step("HEAD", id, "ANSWER", "2026-07-15");
    expect(await send("HEAD", actions.decideAction, { ...base, orderId: waiting, inNameOf: "PRINCIPAL" })).toMatchObject({ ok: false, field: "approve" });
    expect(await send("HEAD", actions.decideAction, { ...base, orderId: waiting, inNameOf: "GOVERNING_BODY", approve: "YES" })).toMatchObject({ ok: false, field: "file" });
    expect(await send("HEAD", actions.decideAction, { ...base, orderId: waiting, inNameOf: "PRINCIPAL", approve: "YES" })).toMatchObject({ ok: true, message: "The decision is entered." });
    const page = await open("ICC2", id);
    for (const word of ["Privileges withheld", "Approved", `Decided by ${people.HEAD.name}`, "In the name of: principal", "Set aside"]) expect(page).toContain(word);
    expect(await send("ICC1", actions.appealAction, { ...base, partyId, at: "2026-07-18T09:00" })).toMatchObject({ ok: false, field: "to" });
    expect(await send("ICC1", actions.appealAction, { ...base, partyId, to: "ZZ executive council", at: "2026-07-18T09:00" })).toMatchObject({ ok: true });
    expect(await list("ICC1")).toContain("Under appeal");
    expect(await send("ICC1", actions.appealResultAction, { ...base, at: "2026-07-19T09:00", orderStands: "" })).toMatchObject({ ok: false, field: "orderStands" });
    expect(await send("ICC1", actions.appealResultAction, { ...base, at: "2026-07-19T09:00", orderStands: "YES" })).toMatchObject({ ok: true });
    expect(await send("ICC1", actions.holdAction, { ...base, hold: "COURT", at: "2026-07-19T10:00" })).toMatchObject({ ok: true });
    expect(await open("ICC1", id)).toContain("Kept. Asked by: a court");
    // Each who asks is one line and one button of its own, and is offered no second time.
    expect(await send("ICC1", actions.holdAction, { ...base, hold: "POLICE", at: "2026-07-19T10:30" })).toMatchObject({ ok: true });
    const kept = await open("ICC1", id);
    expect(kept.match(/name="lift" value="\w+"/g)).toEqual(['name="lift" value="COURT"', 'name="lift" value="POLICE"']);
    expect(kept).not.toContain('<option value="COURT"');
    expect(await send("ICC1", actions.holdAction, { ...base, lift: "COURT" })).toMatchObject({ ok: true });
    expect((await owner.caseFile.findUniqueOrThrow({ where: { id } })).holdCode).toBe("POLICE");
    expect(await send("ICC1", actions.holdAction, { ...base, lift: "POLICE" })).toMatchObject({ ok: true });
    expect((await owner.caseFile.findUniqueOrThrow({ where: { id } })).holdCode).toBeNull();
    expect(await open("ICC1", id)).not.toContain('name="lift"');
    // Whoever may not open it is answered as if there were none, whatever they send.
    expect(await send("RAG1", actions.holdAction, { ...base, hold: "COURT", at: "2026-07-19T10:00" })).toMatchObject({ ok: false, message: DICTIONARIES.en.access.entryNotFound });
  }, 30_000);

  it("log a failure by its kind alone, never with the words typed", async () => {
    const id = await enter();
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = vi.spyOn(db as unknown as { $tenantTransaction: () => Promise<never> }, "$tenantTransaction").mockImplementation(() => Promise.reject(new Error("ZZ words of the complaint")));
    const answer = await send("ICC1", actions.addStepAction, { caseId: id, code: "NOTE", at: "2026-07-08T15:00", note: "ZZ words of the complaint" });
    const { inspect } = await import("node:util");
    const lines = inspect(said.mock.calls, { depth: 6 });
    broken.mockRestore();
    said.mockRestore();
    expect(answer).toMatchObject({ ok: false, message: DICTIONARIES.en.common.somethingWrong });
    expect(lines).toContain("[cases/actions]");
    expect(lines).not.toContain("ZZ words");
  });
});

describe("the menu", () => {
  const LINES = ["/cases", "/cases/discipline", "/cases/conduct", "/student/conduct"];
  const shown = async (who: Who) => {
    const hidden = await as(who, (x) => caseLinesHidden(x));
    return NAV[ROLE[who]].filter((i) => i.caseDesk && !hidden.includes(i.href)).map((i) => i.href);
  };

  it("has the line for whoever holds a confirmed seat, a librarian and a warden too, and for the head; the office only while a committee has nobody", async () => {
    const lines = {} as Record<Who, string[]>;
    for (const who of ALL) lines[who] = await shown(who);
    expect(lines).toEqual({
      HEAD: LINES.slice(0, 3), OFFICE: LINES.slice(1, 3), ICC1: ["/cases"], ICC2: ["/cases"], ICC3: ["/cases"], ICC4: ["/cases"], RAG1: ["/cases"], RAG2: ["/cases"],
      PLAIN: [], PUPIL: ["/student/conduct"], OTHER: ["/student/conduct"], WITNESS: ["/student/conduct"], OUTSIDE: [],
    });
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ANTI_RAGGING }, data: { leftAt: new Date() } });
    expect([await shown("OFFICE"), await shown("RAG2")]).toEqual([LINES.slice(0, 3), []]);
  });

  it("goes on for a member where the quality module is switched off, and not for the head or the office", async () => {
    await owner.schoolModule.deleteMany({ where: { schoolId: ids.college, module: "IQAC" } });
    try {
      expect([await shown("ICC1"), await shown("HEAD"), await shown("OFFICE")]).toEqual([["/cases"], LINES.slice(1, 3), LINES.slice(1, 3)]);
    } finally {
      await owner.schoolModule.create({ data: { schoolId: ids.college, module: "IQAC" } });
    }
  });

  it("is what the search finds, opens no page by itself, is lit on its own pages alone, and is not walked by the sweep unasked", async () => {
    const pages = async (who: Who) => (await as(who, (x) => searchEverything(x, { q: "Cases", limit: 5 }))).pages.map((p) => p.href);
    expect([(await pages("ICC4")).includes("/cases"), (await pages("PLAIN")).includes("/cases")]).toEqual([true, false]);
    expect([modulePagePermitted("LIBRARIAN", "/cases", ["LIBRARY", "ACADEMICS"]), modulePagePermitted("FACULTY", "/cases/x", ["ACADEMICS"])]).toEqual([false, false]);
    const line = NAV.PRINCIPAL.find((i) => i.href === "/cases")!;
    expect(["/cases", "/cases/zzid", "/cases/discipline", "/cases/conduct/x"].map((p) => isActive(p, line))).toEqual([true, true, false, false]);
    const walk = (caseLines?: string[]) => navWalkPlan("FACULTY", { modulesOn: ["ACADEMICS"], featuresOn: [], kinds: ["COLLEGE"], ...(caseLines ? { caseLines } : {}) }).shown.includes("/cases");
    expect([walk(), walk(["/cases"])]).toEqual([false, true]);
  });
});

describe("nothing left behind", () => {
  it("keeps no copy of these pages on the device, and every other page as before", () => {
    expect(["/cases", "/cases/zzid", "/cases/new", "/casesx", "/faculty", "/"].map(keepsNoCopy)).toEqual([true, true, true, false, false, false]);
    // The worker takes the first rule that fits, so this one stands before the rule that keeps pages.
    const worker = readFileSync("src/sw.ts", "utf8");
    const rule = worker.search(/keepsNoCopy\(url\.pathname\),\s*handler: new NetworkOnly\(\)/);
    expect(rule).toBeGreaterThan(0);
    expect(rule).toBeLessThan(worker.indexOf('cacheName: "edulink-pages"'));
  });

  it("has a word in each language for every code a case can bear", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const w = DICTIONARIES[locale].casePages as unknown as Record<string, Record<string, string>>;
      const has = (group: string, codes: readonly string[]) => expect(codes.filter((code) => !w[group]![code]), `${locale} ${group}`).toEqual([]);
      has("step", c.CASE_STEPS);
      has("part", c.CASE_PARTS);
      has("how", c.CASE_RECEIVED_HOW);
      has("kind", c.COMPLAINT_CASE_KINDS);
      has("day", c.CASE_DAYS);
      has("warning", c.CASE_WARNINGS);
      has("authority", c.CASE_AUTHORITIES);
      has("hold", c.CASE_HOLDS);
      has("orderState", c.CASE_ORDER_STATES);
      has("seat", c.CASE_READ_SEATS);
      has("readWhat", c.CASE_READ_WHAT);
      has("state", ["OPEN", "ACKNOWLEDGED", "ESCALATED", "RESOLVED"]);
      has("action", [...c.RELIEF_ACTIONS, ...Object.values(c.CASE_ACTIONS).flatMap((a) => [...a.STUDENT, ...a.EMPLOYEE])]);
    }
  });
});
