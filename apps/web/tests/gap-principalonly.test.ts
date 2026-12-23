/**
 * Who reads the open cases of a committee that has no members left (the owner, 23 December 2026: "Principal only").
 *
 *   emptied        the office marks every member as left: by no list, page, door, paper, file, count or notice does it find a
 *                  case, and the principal reads each one, is told, and enters what the head enters;
 *   as before      a committee that never had a confirmed member, a college without a principal, a principal named in the
 *                  case, a complaint whose writer has not said whom it is about, and one decided before the case desk;
 *   back again     a new member, once confirmed, has the case from the principal alone;
 *   the history    a member once confirmed stays on record, also when their account is gone and they are picked again;
 *   the words      the card, the question before the last member leaves, and the notes to whoever complains;
 *   ways round     the office cannot become the head by recording the only principal as having left, nor read by pausing a
 *                  second one or because the principal complained, and the principal hears of an invitation to their post.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-casebook.test.ts does. One ZZ college of this
 * suite's own, removed at the end by its id.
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
  return { admin };
});
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));
vi.mock("@/lib/committee-confirm", () => ({ MEMBER_CONFIRM_OPEN: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as c from "@edulink/contracts";
import { caseAccess, caseFileFor } from "@/lib/cases/access";
import { proposeOrder, readOrders } from "@/lib/cases/orders";
import { casePaper } from "@/lib/cases/papers";
import { fileComplaint, partyCases, peopleOffered } from "@/lib/cases/party";
import { remindCases } from "@/lib/cases/reminders";
import { addStep, caseDetail, caseList, enterCase } from "@/lib/cases/work";
import { yearlyKinds } from "@/lib/cases/yearly";
import { db } from "@/lib/db";
import { ticketForStored } from "@/lib/fresh-file";
import { translator } from "@/lib/i18n/dictionary";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { confirmMember, listCommittees, memberLeft, pickMember } from "@/lib/iqac";
import { suspendMembership } from "@/lib/membership";
import type { ActiveContext } from "@/lib/session";
import { recordStaffLeaving, writeStaffLeaving } from "@/lib/staff-leaving";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";
import { ToastProvider } from "@/components/ui/toast";
import { createInvites } from "@/app/(app)/admin/invites/actions";
import CasesPage from "@/app/(app)/cases/page";
import OneCasePage, { generateMetadata as caseHead } from "@/app/(app)/cases/[caseId]/page";

(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const clock = (day: string, time = "10:00") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: at(day, time) });
/** SECOND is a principal beside HEAD in the cases that seat one, and has left in all others. CLERK is a colleague of the office; the complaints are about them. */
const ROLE = { HEAD: "PRINCIPAL", SECOND: "PRINCIPAL", OFFICE: "ADMIN", CLERK: "ADMIN", ICC1: "FACULTY", ICC2: "FACULTY", RAG1: "FACULTY", RAG2: "WARDEN", NEW: "FACULTY", PUPIL: "STUDENT" } as const;
type Who = keyof typeof ROLE;
type Kind = "HARASSMENT" | "RAGGING";
const ALL = Object.keys(ROLE) as Who[];
const SEATS = [["ICC", "ICC1"], ["ICC", "ICC2"], ["ANTI_RAGGING", "RAG1"], ["ANTI_RAGGING", "RAG2"]] as const;
const people = {} as Record<Who, { schoolId: string; userId: string; membershipId: string; name: string }>;
const users: string[] = [];
const ids = { college: "", ICC: "", ANTI_RAGGING: "" };
const seats = {} as Record<string, string>;

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test", membershipId: people[who].membershipId, schoolId: people[who].schoolId, role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const as = <T,>(who: Who, work: (x: ActiveContext) => Promise<T>): Promise<T> => {
  signedIn.as = ctx(who);
  return forTenant({ ...NO_TENANT, schoolIds: [ids.college], userId: people[who].userId }, () => work(ctx(who)));
};
const person = (who: Who) => ({ ...people[who], role: ROLE[who] as never });
/** "taken", or by which words it was refused. */
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; messageKey?: string }) => e.key ?? e.messageKey ?? String(e));
const page = async (work: Promise<string>): Promise<string> => {
  try {
    return await work;
  } catch (error) {
    if (String((error as { digest?: string }).digest ?? "").includes("404")) return "not found";
    throw error;
  }
};
const drawn = (el: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const listPage = (who: Who) => page(as(who, async () => drawn(await CasesPage({ searchParams: Promise.resolve({}) }))));
const casePageOf = (who: Who, caseId: string) => page(as(who, async () => drawn(await OneCasePage({ params: Promise.resolve({ caseId }) }))));
const seat = (who: Who, caseId: string) => as(who, async () => (await caseAccess(person(who), caseId))?.seat ?? null);
/** In which seat each reads it: the principal, then the office. */
const readers = async (caseId: string) => [await seat("HEAD", caseId), await seat("OFFICE", caseId)];
const told = async () => {
  const rows = await owner.notification.findMany({ where: { schoolId: ids.college } });
  await owner.notification.deleteMany({ where: { schoolId: ids.college } });
  return ALL.filter((w) => rows.some((r) => r.userId === people[w].userId));
};
const upload = (who: Who) => as(who, () => ticketForStored(people[who].userId, { fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 }));

let words = 0;
/** A complaint made in the app, on 1 July unless another day is given, about these people. */
const complaint = async (kind: Kind, about: Who[] = ["CLERK"], more: { fileId?: string; unanswered?: true; on?: string; by?: Who } = {}) => {
  const text = `ZZ words of a complaint, number ${++words}`;
  await as(more.by ?? "PUPIL", (x) => fileComplaint(x, { kind, text, fileId: more.fileId ?? null, ...(more.unanswered ? {} : { about: about.map((w) => ({ membershipId: people[w].membershipId, name: "" })) }) }, at(more.on ?? "2026-07-01")));
  const f = await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college, grievance: { text } }, select: { id: true, reference: true } });
  return { ...f, text };
};
const step = (who: Who, caseId: string, code: c.CaseStepCode, day: string, more: Record<string, unknown> = {}) => as(who, (x) => addStep(x, caseId, c.caseStepSaveSchema.parse({ code, at: at(day).toISOString(), ...more }), at(day, "23:00")));
/** The office marks everybody on both committees as having left. */
const empty = async () => {
  for (const [kind, who] of SEATS) await as("OFFICE", (x) => memberLeft(x, ids[kind], seats[who]!));
};
const neverHad = () => owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });

beforeAll(async () => {
  ids.college = (await owner.school.create({ data: { name: `ZZ Gap principalonly ${STAMP}`, slug: `zz-gap-principalonly-${STAMP}`, code: `ZGP${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-principalonly-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "HOSTEL"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of ALL) {
    const name = `Zzprincipalonly ${who.toLowerCase()}`;
    const userId = (await owner.user.create({ data: { name, email: `zz-gap-principalonly-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: new Date("1990-01-01T00:00:00Z"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    people[who] = { schoolId: ids.college, userId, name, membershipId: (await owner.membership.create({ data: { userId, schoolId: ids.college, role: ROLE[who], status: "ACTIVE", joinedAt: at("2020-06-01") }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);

beforeEach(async () => {
  signedIn.as = null;
  clock("2026-07-03");
  await owner.membership.updateMany({ where: { id: { in: ALL.map((w) => people[w].membershipId) } }, data: { status: "ACTIVE", leftAt: null } });
  await owner.membership.update({ where: { id: people.SECOND.membershipId }, data: { leftAt: at("2026-06-01") } });
  await owner.scheduledDeparture.deleteMany({ where: { schoolId: ids.college } });
  await owner.invite.deleteMany({ where: { schoolId: ids.college } });
  await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
  await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  await owner.committeeMeeting.deleteMany({ where: { schoolId: ids.college } });
  await owner.auditLog.deleteMany({ where: { schoolId: ids.college } });
  await neverHad();
  for (const [kind, who] of SEATS)
    seats[who] = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], membershipId: people[who].membershipId, name: people[who].name, seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } })).id;
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
});

afterAll(async () => {
  vi.useRealTimers();
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  if (ids.college) {
    await owner.auditLog.deleteMany({ where: { schoolId: ids.college } });
    await owner.school.deleteMany({ where: { id: ids.college } });
  }
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("a committee whose members have all been marked as left", () => {
  /** A harassment and a ragging complaint about a colleague of the office, each with a paper, a step's paper and minutes; then the office empties both committees. */
  const emptied = async () => {
    const papers = { harassment: await upload("PUPIL"), ragging: await upload("PUPIL"), reply: await upload("ICC1"), squad: await upload("RAG1"), iccMinutes: `${randomUUID()}.pdf`, ragMinutes: `${randomUUID()}.pdf` };
    const [h, r] = [await complaint("HARASSMENT", ["CLERK"], { fileId: papers.harassment }), await complaint("RAGGING", ["CLERK"], { fileId: papers.ragging })];
    await step("ICC1", h.id, "REPLY", "2026-07-02", { fileId: papers.reply });
    await step("RAG1", r.id, "SQUAD_REPORT", "2026-07-02", { fileId: papers.squad });
    // Held before either complaint came in, so that nobody named in one is kept from them for that.
    for (const [kind, fileId] of [["ICC", papers.iccMinutes], ["ANTI_RAGGING", papers.ragMinutes]] as const) await owner.committeeMeeting.create({ data: { schoolId: ids.college, committeeId: ids[kind], at: "2026-06-10", minutesFileId: fileId } });
    for (const x of [h, r]) expect(await seat("OFFICE", x.id)).toBeNull();
    await told();
    await empty();
    clock("2026-07-04");
    return { h, r, papers };
  };

  it("shows the office no case by the list, its page, the case, its title or the orders, and the principal reads both whole", async () => {
    const { h, r } = await emptied();
    expect((await as("OFFICE", (x) => caseList(x))).items).toEqual([]);
    const office = await listPage("OFFICE");
    for (const x of [h, r]) {
      expect(await readers(x.id)).toEqual(["HEAD", null]);
      expect(office).not.toContain(x.reference);
      expect(await casePageOf("OFFICE", x.id)).toBe("not found");
      expect(JSON.stringify(await as("OFFICE", () => caseHead({ params: Promise.resolve({ caseId: x.id }) })))).not.toContain(x.reference);
      expect(await refusal(as("OFFICE", (o) => caseDetail(o, x.id)))).toBe("access.entryNotFound");
      expect(await refusal(as("OFFICE", () => readOrders(person("OFFICE"), x.id)))).toBe("access.entryNotFound");
      expect(await owner.caseRead.count({ where: { caseId: x.id, readerUserId: people.OFFICE.userId } })).toBe(0);
      expect(await casePageOf("HEAD", x.id)).toContain(x.text);
    }
    expect((await as("HEAD", (x) => caseList(x))).items.map((i) => i.id).sort()).toEqual([h.id, r.id].sort());
  });

  it("gives the office no print, no step's paper, no attachment and no minutes, and the principal all of them", async () => {
    const { h, r, papers } = await emptied();
    for (const x of [h, r]) expect(await refusal(as("OFFICE", (o) => casePaper(o, x.id, { paper: "ORDER" }, "en")))).toBe("access.entryNotFound");
    // For the head there is simply no such paper in the case yet.
    expect(await refusal(as("HEAD", (o) => casePaper(o, r.id, { paper: "ORDER" }, "en")))).toBe("casePapers.refuseNone");
    for (const [name, fileId] of Object.entries(papers)) {
      expect([name, await as("OFFICE", (x) => caseFileFor(fileId, x)), await as("HEAD", (x) => caseFileFor(fileId, x))]).toEqual([name, "NO", "YES"]);
    }
  });

  it("tells the principal and not the office: of a new complaint, and in the morning", async () => {
    await emptied();
    await told();
    for (const kind of ["HARASSMENT", "RAGGING"] as const) {
      await complaint(kind, ["CLERK"], { on: "2026-07-04" });
      expect(await told()).toEqual(["HEAD"]);
    }
    // The copy to the person complained of is due on the 8th, and ragging's inquiry must end: told on the 5th.
    for (const day of ["2026-07-05", "2026-07-08"]) {
      // The job reads its colleges on the owner's connection; here, inside this one.
      expect(await as("HEAD", () => remindCases(at(day, "08:10"), { schoolIds: [ids.college] }))).toMatchObject({ colleges: 1, people: expect.any(Number), failed: 0 });
      expect(await told(), day).toEqual(["HEAD"]);
    }
  });

  it("gives the office no figures of the year, and the principal both committees'", async () => {
    await emptied();
    expect(await as("OFFICE", (x) => yearlyKinds(x))).toBeNull();
    expect((await as("HEAD", (x) => yearlyKinds(x)))?.kinds).toEqual(["HARASSMENT", "RAGGING"]);
  });

  it("lets the principal enter what the head enters, while what needs two people waits", async () => {
    const { h, r } = await emptied();
    await step("HEAD", r.id, "POLICE_REPORT", "2026-07-04", { note: "ZZ station" });
    await step("HEAD", h.id, "NOTE", "2026-07-04", { note: "ZZ by the head" });
    expect(await owner.caseStep.count({ where: { caseId: { in: [h.id, r.id] }, byUserId: people.HEAD.userId } })).toBe(2);
    expect(await refusal(as("HEAD", () => proposeOrder(person("HEAD"), h.id, c.caseOrderProposeSchema.parse({ actionCode: "RELIEF_KEEP_DISTANCE", reasons: "ZZ" }))))).toBe("caseOrders.refuseYouDecide");
  });

  it("still says to the office that members must be named, in words that tell of no case", async () => {
    await empty();
    clock("2026-07-04");
    const without = await listPage("OFFICE");
    await complaint("RAGGING");
    expect(await listPage("OFFICE")).toBe(without);
    for (const word of ["The committees need something first", "Name the committee's members", "The head of the college alone reads them until a new member is confirmed."]) expect(without).toContain(word);
    expect(without).not.toContain("the office and the principal");
    const head = await listPage("HEAD");
    expect(head).toContain("You alone read them, and what needs two people waits until you have confirmed a new member.");
    // Named and not confirmed yet: the same is said beside it.
    await as("OFFICE", (x) => pickMember(x, ids.ICC, c.committeeMemberPickSchema.parse({ membershipId: people.NEW.membershipId, name: "", seat: "TEACHER", role: "", termEndsOn: "2028-06-30" })));
    expect(await listPage("OFFICE")).toContain("Its members are named and wait for the principal to confirm them. Nobody who can open its cases sits on it now. The head of the college alone reads them");
  });

  it("gives a case back to a new member, once the principal has confirmed them, from the principal alone", async () => {
    const h = await complaint("HARASSMENT");
    await empty();
    clock("2026-07-04");
    await as("OFFICE", (x) => pickMember(x, ids.ICC, c.committeeMemberPickSchema.parse({ membershipId: people.NEW.membershipId, name: "", seat: "PRESIDING", role: "", termEndsOn: "2028-06-30" })));
    expect([...(await readers(h.id)), await seat("NEW", h.id)]).toEqual(["HEAD", null, null]);
    const row = await owner.committeeMember.findFirstOrThrow({ where: { committeeId: ids.ICC, membershipId: people.NEW.membershipId } });
    await as("HEAD", (x) => confirmMember(x, ids.ICC, row.id));
    clock("2026-07-05");
    // Harassment is the committee's alone again until its report.
    expect([...(await readers(h.id)), await seat("NEW", h.id)]).toEqual([null, null, "ICC"]);
    expect(await casePageOf("NEW", h.id)).toContain(h.text);
  });

  it("is the same where nobody left but the accounts are paused, or the terms have ended", async () => {
    const [h, r] = [await complaint("HARASSMENT"), await complaint("RAGGING")];
    await owner.membership.updateMany({ where: { id: { in: SEATS.map(([, w]) => people[w].membershipId) } }, data: { status: "SUSPENDED" } });
    for (const x of [h, r]) expect(await readers(x.id)).toEqual(["HEAD", null]);
    await owner.membership.updateMany({ where: { id: { in: SEATS.map(([, w]) => people[w].membershipId) } }, data: { status: "ACTIVE" } });
    expect(await readers(h.id)).toEqual([null, null]);
    await owner.committeeMember.updateMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } }, data: { termEndsOn: "2026-07-02" } });
    for (const x of [h, r]) expect(await readers(x.id)).toEqual(["HEAD", null]);
  });

  it("is the same where the members still sit and every one of them is named in the case", async () => {
    const h = await complaint("HARASSMENT", ["CLERK", "ICC1", "ICC2"]);
    expect(await told()).toEqual(["HEAD"]);
    expect(await readers(h.id)).toEqual(["HEAD", null]);
  });
});

describe("what stays as it was", () => {
  it("a committee that never had a confirmed member: the office reads beside the principal, and is told", async () => {
    await neverHad();
    // Named and never confirmed, which is no member yet.
    await as("OFFICE", (x) => pickMember(x, ids.ICC, c.committeeMemberPickSchema.parse({ membershipId: people.NEW.membershipId, name: "", seat: "TEACHER", role: "", termEndsOn: "2028-06-30" })));
    await told();
    const minutes = `${randomUUID()}.pdf`;
    await owner.committeeMeeting.create({ data: { schoolId: ids.college, committeeId: ids.ICC, at: "2026-06-10", minutesFileId: minutes } });
    for (const kind of ["HARASSMENT", "RAGGING"] as const) {
      const x = await complaint(kind);
      expect(await told()).toEqual(["HEAD", "OFFICE"]);
      expect(await readers(x.id)).toEqual(["HEAD", "OFFICE"]);
      expect(await casePageOf("OFFICE", x.id)).toContain(x.text);
    }
    expect(await as("OFFICE", (x) => caseFileFor(minutes, x))).toBe("YES");
    expect((await as("OFFICE", (x) => yearlyKinds(x)))?.kinds).toEqual(["HARASSMENT", "RAGGING"]);
    const card = await listPage("OFFICE");
    expect(card).toContain("Until somebody does, a complaint comes to the office and the principal.");
    expect(card).not.toContain("alone reads them");
  });

  it("one committee's history opens nothing of the other's", async () => {
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ANTI_RAGGING } });
    await as("OFFICE", (x) => memberLeft(x, ids.ICC, seats.ICC1!));
    await as("OFFICE", (x) => memberLeft(x, ids.ICC, seats.ICC2!));
    clock("2026-07-04");
    const [h, r] = [await complaint("HARASSMENT"), await complaint("RAGGING")];
    expect([await readers(h.id), await readers(r.id)]).toEqual([["HEAD", null], ["HEAD", "OFFICE"]]);
    expect((await as("OFFICE", (x) => yearlyKinds(x)))?.kinds).toEqual(["RAGGING"]);
  });

  it("a college without a principal: the office is the head there", async () => {
    await owner.membership.update({ where: { id: people.HEAD.membershipId }, data: { leftAt: at("2026-06-30") } });
    const [h, r] = [await complaint("HARASSMENT"), await complaint("RAGGING")];
    await empty();
    clock("2026-07-04");
    for (const x of [h, r]) expect(await readers(x.id)).toEqual([null, "HEAD"]);
    expect((await as("OFFICE", (x) => yearlyKinds(x)))?.kinds).toEqual(["HARASSMENT", "RAGGING"]);
    expect(await listPage("OFFICE")).not.toContain("The head of the college alone");
  });

  it("a principal named in the case: the office reads harassment whole, and of ragging the police report alone", async () => {
    const [h, r] = [await complaint("HARASSMENT", ["HEAD"]), await complaint("RAGGING", ["HEAD"])];
    await empty();
    clock("2026-07-04");
    for (const x of [h, r]) expect(await readers(x.id)).toEqual([null, "OFFICE"]);
    expect(await casePageOf("OFFICE", h.id)).toContain(h.text);
    expect(await casePageOf("OFFICE", r.id)).not.toContain(r.text);
    expect((await as("OFFICE", (x) => caseDetail(x, r.id))).policeAlone).toBe(true);
  });

  it("nobody has said whom it is about, or it was decided before the case desk", async () => {
    const asked = await complaint("HARASSMENT", [], { unanswered: true });
    const old = await complaint("RAGGING");
    await owner.caseFile.update({ where: { id: old.id }, data: { findingCode: "NOT_RECORDED", closedAt: at("2026-07-02") } });
    for (const x of [asked, old]) expect(await readers(x.id)).toEqual(["HEAD", "OFFICE"]);
    await empty();
    clock("2026-07-04");
    for (const x of [asked, old]) expect(await readers(x.id)).toEqual(["HEAD", "OFFICE"]);
  });
});

describe("the history of a committee", () => {
  it("is not lost when a member whose account is gone is picked again: the confirmed row stays, and the new one is confirmed like any other", async () => {
    const h = await complaint("HARASSMENT");
    // The account was taken off the college; the name stays on the list, confirmed as it was.
    await owner.committeeMember.delete({ where: { id: seats.ICC2! } });
    await owner.committeeMember.update({ where: { id: seats.ICC1! }, data: { membershipId: null, name: people.NEW.name } });
    expect(await readers(h.id)).toEqual(["HEAD", null]);
    await as("OFFICE", (x) => pickMember(x, ids.ICC, c.committeeMemberPickSchema.parse({ membershipId: people.NEW.membershipId, name: "", seat: "PRESIDING", role: "", termEndsOn: "2028-06-30" })));
    clock("2026-07-04");
    expect(await readers(h.id)).toEqual(["HEAD", null]);
    const rows = await owner.committeeMember.findMany({ where: { committeeId: ids.ICC }, orderBy: { createdAt: "asc" }, select: { id: true, membershipId: true, confirmedAt: true, leftAt: true } });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: seats.ICC1, membershipId: null, confirmedAt: at("2026-06-01") });
    expect(rows[0]!.leftAt).not.toBeNull();
    expect(rows[1]).toMatchObject({ membershipId: people.NEW.membershipId, confirmedAt: null, leftAt: null });
    // One name on the list, not two.
    expect((await as("OFFICE", (x) => listCommittees(x))).items.find((i) => i.id === ids.ICC)!.members.map((m) => [m.name, m.confirmed])).toEqual([[people.NEW.name, false]]);
  });

  it("a name that was never confirmed still gets the account of the colleague picked", async () => {
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ICC } });
    const typed = await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ICC, name: people.NEW.name, seat: "MEMBER" } });
    await as("OFFICE", (x) => pickMember(x, ids.ICC, c.committeeMemberPickSchema.parse({ membershipId: people.NEW.membershipId, name: "", seat: "TEACHER", role: "", termEndsOn: "2028-06-30" })));
    expect(await owner.committeeMember.findMany({ where: { committeeId: ids.ICC }, select: { id: true, membershipId: true } })).toEqual([{ id: typed.id, membershipId: people.NEW.membershipId }]);
  });
});

describe("the words", () => {
  it("say before the last member is marked as left that the head alone reads the cases from then on", () => {
    const said = { en: "The head of the college alone reads them until a new member is confirmed, and what needs two people waits until then.", hi: "महाविद्यालय के प्रमुख", mr: "महाविद्यालयाचे प्रमुख" } as const;
    for (const locale of ["en", "hi", "mr"] as const) {
      const sentence = translator(locale)("iqac.memberLastLeft");
      expect(sentence).toContain(said[locale]);
      expect(sentence).not.toMatch(/office|कार्यालय/i);
    }
  });

  it("tell whoever complains who reads it: while members sit, before there was one, and once they have all left", () => {
    const three = {
      en: [/Until the principal has confirmed the committee's first member here, .*office/, /all left, the principal alone reads it/],
      hi: [/पहले सदस्य की पुष्टि.*कार्यालय/, /सभी सदस्य.*केवल प्राचार्य/],
      mr: [/पहिल्या सदस्याची पुष्टी.*कार्यालय/, /सर्व सदस्य.*फक्त प्राचार्य/],
    } as const;
    for (const locale of ["en", "hi", "mr"] as const) for (const key of ["iqac.raggingNote", "iqac.harassmentNote"] as const) for (const part of three[locale]) expect(translator(locale)(key), `${locale} ${key}`).toMatch(part);
    expect(translator("en")("voiceCase.copyNoteRagging")).toContain("Only those at the college who read the complaint see who you are.");
  });
});

it("the paper form: the principal enters one for an emptied committee, and the office hears of nothing", async () => {
  await empty();
  clock("2026-07-04");
  await told();
  const made = await as("HEAD", (x) => enterCase(x, c.caseEnterSchema.parse({ kind: "HARASSMENT", receivedHow: "PAPER", receivedAt: at("2026-07-03").toISOString(), text: "ZZ on paper", people: [{ part: "COMPLAINED_OF", membershipId: people.CLERK.membershipId, typedName: null }] }), at("2026-07-04")));
  expect(await told()).toEqual([]);
  expect(await readers(made.id)).toEqual(["HEAD", null]);
});

describe("ways round the principal", () => {
  const seatSecond = () => owner.membership.update({ where: { id: people.SECOND.membershipId }, data: { leftAt: null, status: "ACTIVE" } });
  const emptyNow = async () => {
    await empty();
    clock("2026-07-04");
  };

  it("the only principal is not recorded as having left, for a past day or a kept one, and the office does not become the head", async () => {
    const [h, r] = [await complaint("HARASSMENT"), await complaint("RAGGING")];
    await emptyNow();
    for (const lastDay of ["2026-07-02", "2026-07-20"]) expect(await as("OFFICE", (x) => recordStaffLeaving(x, people.HEAD.membershipId, { lastDay, reason: "RESIGNED" })), lastDay).toEqual({ ok: false, errorKey: "refusal.onlyHeadLeaves" });
    // A day kept while a second principal sat, come round after they had left.
    expect(await as("OFFICE", () => writeStaffLeaving({ schoolId: ids.college, membershipId: people.HEAD.membershipId, lastDay: "2026-07-02", reason: "RESIGNED", actorUserId: people.OFFICE.userId, via: "scheduled" }))).toEqual({ ok: false, errorKey: "refusal.onlyHeadLeaves" });
    for (const x of [h, r]) expect(await readers(x.id)).toEqual(["HEAD", null]);
    expect(await owner.scheduledDeparture.count({ where: { schoolId: ids.college } })).toBe(0);
    expect(await owner.auditLog.count({ where: { schoolId: ids.college, action: { startsWith: "staff.leave" } } })).toBe(0);
  });

  it("with the next principal added first, the one who goes is recorded, and the office still reads nothing", async () => {
    const h = await complaint("HARASSMENT");
    await seatSecond();
    await emptyNow();
    expect(await as("OFFICE", (x) => recordStaffLeaving(x, people.HEAD.membershipId, { lastDay: "2026-07-03", reason: "RETIRED" }))).toMatchObject({ ok: true, leftOn: "2026-07-03" });
    expect([await seat("SECOND", h.id), await seat("OFFICE", h.id)]).toEqual(["HEAD", null]);
  });

  it("a school's only head is recorded as having left, as before", async () => {
    await owner.school.update({ where: { id: ids.college }, data: { kind: "SCHOOL" } });
    try {
      expect(await as("OFFICE", (x) => recordStaffLeaving(x, people.HEAD.membershipId, { lastDay: "2026-07-02", reason: "RESIGNED" }))).toMatchObject({ ok: true, leftOn: "2026-07-02" });
    } finally {
      await owner.school.update({ where: { id: ids.college }, data: { kind: "COLLEGE" } });
    }
  });

  it("the principal is told when the office invites somebody else to the post, and of no other invitation", async () => {
    const who = `zz-gap-principalonly-next-${STAMP}@test.invalid`;
    try {
      expect(await as("OFFICE", () => createInvites({ role: "FACULTY", csv: who }))).toMatchObject({ ok: true, sent: 1 });
      expect(await told()).toEqual([]);
      expect(await as("OFFICE", () => createInvites({ role: "PRINCIPAL", csv: who }))).toMatchObject({ ok: true, sent: 1 });
      const [note, ...more] = await owner.notification.findMany({ where: { schoolId: ids.college } });
      expect(more).toEqual([]);
      expect(note).toMatchObject({ userId: people.HEAD.userId, titleKey: "invites.notifyPrincipalTitle" });
      expect(note!.body).toContain(who);
      // The same again invites nobody, and tells nobody.
      await told();
      expect(await as("OFFICE", () => createInvites({ role: "PRINCIPAL", csv: who }))).toMatchObject({ sent: 0 });
      expect(await told()).toEqual([]);
    } finally {
      await owner.outboundEmail.deleteMany({ where: { to: who } });
    }
  });

  it("a principal who complained hands their harassment complaint to nobody, and the page says to go outside the college", async () => {
    const h = await complaint("HARASSMENT", ["CLERK"], { by: "HEAD" });
    expect(await seat("ICC1", h.id)).toBe("ICC");
    await emptyNow();
    expect(await readers(h.id)).toEqual([null, null]);
    expect(await casePageOf("OFFICE", h.id)).toBe("not found");
    expect((await as("HEAD", (x) => partyCases(x))).items.find((i) => i.id === h.id)!.advice).toEqual(["OUTSIDE"]);
  });

  it("pausing the second principal opens no harassment complaint about the first to the office, and of ragging the police report alone", async () => {
    await seatSecond();
    const [h, r] = [await complaint("HARASSMENT", ["HEAD", "CLERK"]), await complaint("RAGGING", ["HEAD", "CLERK"])];
    await emptyNow();
    for (const x of [h, r]) expect([await seat("SECOND", x.id), await seat("OFFICE", x.id)]).toEqual(["HEAD", null]);
    expect(await as("OFFICE", (x) => suspendMembership(x, people.SECOND.membershipId, "ZZ a pause"))).toEqual({ ok: true });
    expect(await seat("OFFICE", h.id)).toBeNull();
    // The police must have it within a day, and nobody else is left to say so; no word of the complaint is shown.
    expect(await casePageOf("OFFICE", r.id)).not.toContain(r.text);
    expect((await as("OFFICE", (x) => caseDetail(x, r.id))).policeAlone).toBe(true);
  });

  it("ragging about the only principal: the student is told that nobody here reads it, before sending and after", async () => {
    await emptyNow();
    const offered = async (kind: Kind) => Object.fromEntries((await as("PUPIL", () => peopleOffered(ids.college, kind, people.PUPIL))).map((p) => [p.membershipId, p.reads]));
    const [head, office] = [people.HEAD.membershipId, people.OFFICE.membershipId];
    expect(await offered("RAGGING")).toMatchObject({ [head]: true, [office]: false });
    // Of harassment about the principal the office reads.
    expect(await offered("HARASSMENT")).toMatchObject({ [head]: true, [office]: true });
    await told();
    const r = await complaint("RAGGING", ["HEAD"], { on: "2026-07-04" });
    expect((await as("PUPIL", (x) => partyCases(x))).items.find((i) => i.id === r.id)!.advice).toEqual(["OUTSIDE"]);
    // The office is still told, as it enters the police report.
    expect(await told()).toEqual(["OFFICE", "CLERK"]);
    const said = { en: /about the principal and nobody on the committee can act on it, nobody at the college reads it/, hi: /प्राचार्य के बारे में है.*कोई नहीं पढ़ता/, mr: /प्राचार्यांविषयी असेल.*कोणीही वाचत नाही/ } as const;
    for (const locale of ["en", "hi", "mr"] as const) expect(translator(locale)("iqac.raggingNote")).toMatch(said[locale]);
  });

  it("a complaint with no answer yet as to whom it is about: its own page says that the principal and the office read it until then", () => {
    const said = { en: "the principal and the office read your complaint", hi: "प्राचार्य और कार्यालय पढ़ते हैं", mr: "प्राचार्य आणि कार्यालय वाचतात" } as const;
    for (const locale of ["en", "hi", "mr"] as const) expect(translator(locale)("voiceCase.askBody")).toContain(said[locale]);
  });
});
