/**
 * The desk of cases as the reader who walked its pages found it (December 2026): the committee's page, the two sides' own
 * page, and the printed papers of harassment, ragging and discipline.
 *
 *   a typed name       takes the account that is added for it, and stands once;
 *   the seats by name  can be ticked as present, and count;
 *   ragging            nobody who reports it is named to the person complained of, by any road;
 *   the words          of an order, an appeal, a refusal and a paper say what stands in the case.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-hearing.test.ts does. One ZZ college of this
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as c from "@edulink/contracts";
import { caseAccess, caseFileFor, casePersonOf } from "@/lib/cases/access";
import { openDiscipline } from "@/lib/cases/discipline";
import { casesExport } from "@/lib/cases/export";
import { caseDoor, decideOrder, enterAppeal, enterAppealResult, proposeOrder } from "@/lib/cases/orders";
import { papersOf } from "@/lib/cases/paper-list";
import { casePaperSheet } from "@/lib/cases/papers";
import { appealMyCase, fileComplaint, partyCases, replyToCase } from "@/lib/cases/party";
import { addPerson, addStep, caseDetail, caseList, enterCase, enterFinding, removePerson } from "@/lib/cases/work";
import { db } from "@/lib/db";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { DICTIONARIES } from "@/lib/i18n/dictionary";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import type { ActiveContext } from "@/lib/session";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";
import { ToastProvider } from "@/components/ui/toast";
import { ComplaintForm } from "@/components/voice/complaint-form";
import { PartyCases } from "@/components/voice/party-cases";
import { getT } from "@/lib/i18n/server";
import * as actions from "@/app/(app)/cases/actions";
import { saveVersionAction } from "@/app/(app)/cases/conduct/actions";
import { decideAction as decideDiscipline } from "@/app/(app)/cases/discipline/actions";
import CasesPage from "@/app/(app)/cases/page";
import OneCasePage from "@/app/(app)/cases/[caseId]/page";

(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const clock = (day: string, time = "10:00") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: at(day, time) });
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", ICC1: "FACULTY", ICC2: "FACULTY", ICC3: "HOD", RAG1: "FACULTY", RAG2: "WARDEN", TEACHER: "FACULTY", PUPIL: "STUDENT", OTHER: "STUDENT", FRIEND: "STUDENT", WITNESS: "STUDENT", MINOR: "STUDENT" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
/** Names that no other word of these cases is. */
const NAMED: Partial<Record<Who, string>> = { TEACHER: "Sameer Zzkulkarni", PUPIL: "Ashwini Zzlimbu", OTHER: "Shruti Zzmore", FRIEND: "Noor Zzpathan", WITNESS: "Tara Zzwagh" };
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
  return forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].userId }, () => work(ctx(who)));
};
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const drawn = (el: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const page = (who: Who, caseId: string) => as(who, async () => drawn(await OneCasePage({ params: Promise.resolve({ caseId }) })));
const list = (who: Who) => as(who, async () => drawn(await CasesPage({ searchParams: Promise.resolve({}) })));
const send = (who: Who, action: (previous: FormState, form: FormData) => Promise<FormState>, fields: Record<string, string | string[]>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const v of Array.isArray(value) ? value : [value]) form.append(name, v);
  return as(who, () => action(FORM_IDLE, form));
};

type PartIn = { part: string; who?: Who; typed?: string };
const named = (parts: PartIn[]) => parts.map((p) => ({ part: p.part, membershipId: p.who ? people[p.who].membershipId : null, typedName: p.typed ?? null }));
const BOTH: PartIn[] = [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }];
let words = 0;
const enter = async (kind: "HARASSMENT" | "RAGGING", parts: PartIn[] = BOTH, more: Record<string, unknown> = {}) =>
  (await as(kind === "RAGGING" ? "RAG1" : "ICC2", (x) => enterCase(x, c.caseEnterSchema.parse({ kind, receivedHow: "PAPER", receivedAt: at("2026-07-01").toISOString(), text: `ZZ words on paper, number ${++words}`, people: named(parts), ...more }), at("2026-07-01", "12:00")))).id;
const step = (who: Who, caseId: string, code: c.CaseStepCode, day: string, more: Record<string, unknown> = {}) => as(who, (x) => addStep(x, caseId, c.caseStepSaveSchema.parse({ code, at: at(day).toISOString(), ...more }), at(day, "23:00")));
const detail = (who: Who, caseId: string, now = at("2026-07-20")) => as(who, async (x) => c.caseDetailSchema.parse(await caseDetail(x, caseId, now)));
const add = (who: Who, caseId: string, input: Record<string, unknown>, now = at("2026-07-06")) => as(who, (x) => addPerson(x, caseId, c.casePersonAddSchema.parse(input), now));
const mine = async (who: Who, caseId: string, now = at("2026-07-20")) => (await as(who, async (x) => c.partyCasesSchema.parse(await partyCases(x, now)))).items.find((i) => i.id === caseId);
/** One's own page as it is drawn. */
const ownPage = async (who: Who, now = at("2026-07-20")) => as(who, async (x) => drawn(React.createElement(PartyCases, { t: await getT(), locale: "en", cases: c.partyCasesSchema.parse(await partyCases(x, now)).items, more: false })));
const partyId = async (caseId: string, who: Who, part?: string) => (await owner.caseParty.findFirstOrThrow({ where: { caseId, membershipId: people[who].membershipId, ...(part ? { part } : {}) } })).id;
const partyRows = (caseId: string) => owner.caseParty.findMany({ where: { caseId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const paperText = (who: Who, caseId: string, q: { paper: c.CasePaperCode; about?: string; to?: string }, locale: "en" | "hi" | "mr" = "en", now = at("2026-07-20")) => as(who, async (x) => JSON.stringify((await casePaperSheet(x, caseId, q, locale, now)).sheet));
const propose = (who: Who, caseId: string, input: Record<string, unknown>, day: string) => as(who, (x) => proposeOrder(caseDoor(x), caseId, c.caseOrderProposeSchema.parse(input), at(day, "11:00")));
const decide = (who: Who, caseId: string, orderId: string, input: Record<string, unknown>, day: string) => as(who, (x) => decideOrder(caseDoor(x), caseId, orderId, c.caseOrderDecideSchema.parse(input), at(day, "12:00")));
/** A harassment case about a teacher: proved, reported, received by the college. */
const reported = async (accused: Who = "TEACHER") => {
  const id = await enter("HARASSMENT", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: accused }]);
  await step("ICC1", id, "COPY_SENT", "2026-07-02");
  await step("ICC1", id, "HEARING", "2026-07-04", { memberIds: [seats.ICC1, seats.ICC2, seats.ICC3] });
  await step("ICC1", id, "INQUIRY_ENDED", "2026-07-05");
  await as("ICC1", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-06")));
  await step("ICC1", id, "REPORT", "2026-07-07");
  await step("ICC1", id, "REPORT_SENT", "2026-07-07");
  return id;
};
const appeal = (who: Who, caseId: string, input: Record<string, unknown>, day: string) => as(who, (x) => enterAppeal(caseDoor(x), caseId, c.caseAppealSchema.parse({ at: at(day).toISOString(), ...input }), at(day, "12:00")));
const result = (who: Who, caseId: string, input: Record<string, unknown>, day: string) => as(who, (x) => enterAppealResult(caseDoor(x), caseId, c.caseAppealResultSchema.parse({ at: at(day).toISOString(), ...input }), at(day, "12:00")));

beforeAll(async () => {
  ids.college = (await owner.school.create({ data: { name: `ZZ Gap xcases ${STAMP}`, slug: `zz-gap-xcases-${STAMP}`, code: `ZGX${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-xcases-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of ALL) {
    const name = NAMED[who] ?? `Zzxcases ${who.toLowerCase()}`;
    const userId = (await owner.user.create({ data: { name, email: `zz-gap-xcases-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: new Date(`${who === "MINOR" ? "2009-08-02" : "1990-01-01"}T00:00:00Z`), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    people[who] = { schoolId: ids.college, userId, name, membershipId: (await owner.membership.create({ data: { userId, schoolId: ids.college, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);

beforeEach(async () => {
  signedIn.as = null;
  clock("2026-07-20");
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
  await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
  for (const [kind, who] of [["ICC", "ICC1"], ["ICC", "ICC2"], ["ICC", "ICC3"], ["ANTI_RAGGING", "RAG1"], ["ANTI_RAGGING", "RAG2"]] as const)
    seats[who] = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], membershipId: people[who].membershipId, name: people[who].name, seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } })).id;
  // Entered by name, as committee-members.ts keeps a seat without an account: nobody confirms it.
  for (const [key, kind, name, seat] of [["OUTSIDER", "ICC", "Adv Farida Zzcontractor", "OUTSIDE"], ["PARENT", "ANTI_RAGGING", "Zzparent of a student", "PARENT"]] as const)
    seats[key] = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], name, seat, joinedOn: "2026-06-01" } })).id;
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

describe("an account added for somebody whose name was typed (CAS-0)", () => {
  /** A complaint in the app that names its person by hand, with a notice of a hearing already entered about them. */
  const typedCase = async (name = "Prof Sameer") => {
    await as("PUPIL", (x) => fileComplaint(x, { kind: "HARASSMENT", text: `ZZ words of a complaint, number ${++words}`, fileId: null, about: [{ membershipId: null, name }], noneOfThese: true }, at("2026-07-01", "12:00")));
    const id = (await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college }, orderBy: { createdAt: "desc" } })).id;
    const typed = (await partyRows(id)).find((p) => p.typedName === name)!;
    await step("ICC1", id, "HEARING_NOTICE", "2026-07-03", { partyId: typed.id, note: "ZZ on Monday" });
    return { id, typed };
  };

  it("takes the typed row's place: one person, their steps kept, the warning gone, the name as typed in a note", async () => {
    const { id, typed } = await typedCase();
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: typed.id });
    const d = await detail("ICC1", id);
    expect(d.people.filter((p) => p.part === "COMPLAINED_OF").map((p) => [p.name, p.hasAccount])).toEqual([["Sameer Zzkulkarni", true]]);
    expect(d.steps.find((s) => s.code === "HEARING_NOTICE")!.partyId).toBe(d.people.find((p) => p.part === "COMPLAINED_OF")!.id);
    expect(d.steps.filter((s) => s.code === "NOTE").map((s) => s.note).join()).toContain("Prof Sameer");
    expect(await page("ICC1", id)).not.toContain(DICTIONARIES.en.casePages.warning.TYPED_NAME);
    // Pressed twice it is one.
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: typed.id });
    expect((await partyRows(id)).filter((p) => p.part === "COMPLAINED_OF")).toHaveLength(1);
    expect((await detail("ICC1", id)).steps.filter((s) => s.code === "NOTE")).toHaveLength(1);
  });

  it("shuts a member of the committee out, and shows the person nothing before the copy is sent", async () => {
    const { id, typed } = await typedCase("the head of my department");
    const seat = () => as("ICC3", (x) => caseAccess(casePersonOf(x)!, id, at("2026-07-20")));
    expect(await seat()).not.toBeNull();
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.ICC3.membershipId, typedPartyId: typed.id });
    expect(await seat()).toBeNull();
    expect(await mine("ICC3", id)).toBeUndefined();
    await step("ICC1", id, "COPY_SENT", "2026-07-07");
    expect(await mine("ICC3", id)).toBeDefined();
  });

  it("tells them where the copy had gone to the typed name already, as they read the case from then on", async () => {
    const { id, typed } = await typedCase();
    await step("ICC1", id, "COPY_SENT", "2026-07-04");
    await owner.notification.deleteMany({ where: { schoolId: ids.college } });
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: typed.id });
    expect((await owner.notification.findMany({ where: { schoolId: ids.college } })).map((n) => n.userId)).toEqual([people.TEACHER.userId]);
    expect(await mine("TEACHER", id)).toBeDefined();
  });

  it("joins the two rows where the account stands there already", async () => {
    const { id, typed } = await typedCase();
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: null });
    expect((await partyRows(id)).filter((p) => p.part === "COMPLAINED_OF")).toHaveLength(2);
    await step("ICC1", id, "COPY_SENT", "2026-07-04", { partyId: await partyId(id, "TEACHER") });
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: typed.id });
    const left = (await partyRows(id)).filter((p) => p.part === "COMPLAINED_OF");
    expect(left.map((p) => p.membershipId)).toEqual([people.TEACHER.membershipId]);
    const steps = await owner.caseStep.findMany({ where: { caseId: id, code: { in: ["COPY_SENT", "HEARING_NOTICE"] } } });
    expect(steps.map((s) => s.partyId)).toEqual([left[0]!.id, left[0]!.id]);
  });

  it("gives the typed name back where the account was the wrong one", async () => {
    await as("PUPIL", (x) => fileComplaint(x, { kind: "HARASSMENT", text: "ZZ words of a complaint with a name", fileId: null, about: [{ membershipId: null, name: "Prof Sameer" }], noneOfThese: true }, at("2026-07-01", "12:00")));
    const id = (await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college } })).id;
    const typed = (await partyRows(id)).find((p) => p.typedName)!;
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: typed.id });
    await as("ICC1", (x) => removePerson(x, id, typed.id, "ZZ another teacher was meant", at("2026-07-07")));
    expect((await detail("ICC1", id)).people.filter((p) => p.part === "COMPLAINED_OF").map((p) => [p.name, p.hasAccount])).toEqual([["Prof Sameer", false]]);
  });

  it("keeps a second person of the same name, typed after the first has an account", async () => {
    const { id, typed } = await typedCase("Rahul Zznamesake");
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: typed.id });
    const second = await add("ICC1", id, { part: "COMPLAINED_OF", typedName: "Rahul Zznamesake" });
    expect(second.id).not.toBe(typed.id);
    // Whoever of the committee the second one is, is shut out by an account of their own.
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.ICC3.membershipId, typedPartyId: second.id });
    expect((await detail("ICC1", id)).people.filter((p) => p.part === "COMPLAINED_OF").map((p) => [p.name, p.hasAccount])).toEqual([["Sameer Zzkulkarni", true], [people.ICC3.name, true]]);
    expect(await as("ICC3", (x) => caseAccess(casePersonOf(x)!, id, at("2026-07-20")))).toBeNull();
  });

  it("never lets a name that whoever complained wrote be taken off by way of an account", async () => {
    await as("PUPIL", (x) => fileComplaint(x, { kind: "HARASSMENT", text: "ZZ words of a complaint with a name in it", fileId: null, about: [{ membershipId: null, name: "Prof Sameer" }], noneOfThese: true }, at("2026-07-01", "12:00")));
    const id = (await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college } })).id;
    const typed = (await partyRows(id)).find((p) => p.typedName)!;
    // Added as a further person first, and only then said to be the typed one.
    const { id: account } = await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: null });
    await add("ICC1", id, { part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedPartyId: typed.id });
    await as("ICC1", (x) => removePerson(x, id, account!, "ZZ another teacher was meant", at("2026-07-07")));
    expect(await refusal(as("ICC1", (x) => removePerson(x, id, account!, "ZZ off the case", at("2026-07-08"))))).toBe("caseWork.refuseStays");
    expect((await detail("ICC1", id)).people.filter((p) => p.part === "COMPLAINED_OF").map((p) => p.name)).toEqual(["Prof Sameer"]);
  });

  it("asks which typed name it is, at that question, on the page's own form", async () => {
    const { id, typed } = await typedCase();
    const html = await page("ICC1", id);
    expect(html).toContain('name="typedPartyId"');
    expect(html).toContain("Prof Sameer, Complained of, typed name, no account");
    const one = JSON.stringify([{ part: "COMPLAINED_OF", membershipId: people.TEACHER.membershipId, typedName: null }]);
    expect(await send("ICC1", actions.addPersonAction, { caseId: id, people: one, typedPartyId: "" })).toMatchObject({ ok: false, field: "typedPartyId", message: DICTIONARIES.en.caseWork.refuseWhichTyped });
    expect(await send("ICC1", actions.addPersonAction, { caseId: id, people: one.replace("COMPLAINED_OF", "WITNESS"), typedPartyId: typed.id })).toMatchObject({ ok: false, field: "typedPartyId" });
    expect(await send("ICC1", actions.addPersonAction, { caseId: id, people: one, typedPartyId: typed.id })).toMatchObject({ ok: true });
    // With nobody typed there is nothing to ask.
    expect(await page("ICC1", id)).not.toContain('name="typedPartyId"');
  });
});

describe("the members entered by name (CAS-1)", () => {
  it("can be named for a hearing, count towards the three, and stand in it by their name", async () => {
    const id = await enter("HARASSMENT");
    expect((await detail("ICC1", id)).members!.map((m) => [m.name, (m as { byName?: boolean }).byName ?? false])).toContainEqual(["Adv Farida Zzcontractor", true]);
    expect(await page("ICC1", id)).toContain(DICTIONARIES.en.iqac.memberTyped);
    const made = await step("ICC1", id, "HEARING", "2026-07-04", { memberIds: [seats.ICC1, seats.ICC2, seats.OUTSIDER] });
    expect(made.warnings).toEqual([]);
    expect((await detail("ICC1", id)).steps.find((s) => s.code === "HEARING")!.sat).toContain("Adv Farida Zzcontractor");
    // Not before the day their seat began.
    const early = await enter("HARASSMENT", BOTH, { receivedAt: at("2026-05-01").toISOString() });
    expect(await refusal(as("ICC1", (x) => addStep(x, early, c.caseStepSaveSchema.parse({ code: "HEARING", at: at("2026-05-20").toISOString(), memberIds: [seats.OUTSIDER] }), at("2026-07-05"))))).toBe("caseWork.refuseSat");
  });
  it("and a member with an account still sits only once confirmed", async () => {
    const id = await enter("HARASSMENT");
    await owner.committeeMember.update({ where: { id: seats.ICC3 }, data: { confirmedAt: null, confirmedByUserId: null } });
    expect((await detail("ICC1", id)).members!.map((m) => m.id)).not.toContain(seats.ICC3);
    expect(await refusal(step("ICC1", id, "HEARING", "2026-07-04", { memberIds: [seats.ICC1, seats.ICC3] }))).toBe("caseWork.refuseSat");
  });
  it("sat at none once they had left, their term was over, or somebody of their name stands in the case", async () => {
    const id = await enter("HARASSMENT");
    const sits = (day: string, caseId = id) => refusal(step("ICC1", caseId, "HEARING", day, { memberIds: [seats.ICC1, seats.OUTSIDER] }));
    await owner.committeeMember.update({ where: { id: seats.OUTSIDER }, data: { termEndsOn: "2026-07-04" } });
    expect(await sits("2026-07-05")).toBe("caseWork.refuseSat");
    expect(await sits("2026-07-04")).toBe("taken");
    await owner.committeeMember.update({ where: { id: seats.OUTSIDER }, data: { termEndsOn: null, leftAt: at("2026-07-06", "09:00") } });
    expect(await sits("2026-07-06")).toBe("caseWork.refuseSat");
    await owner.committeeMember.update({ where: { id: seats.OUTSIDER }, data: { leftAt: null } });
    const named = await enter("HARASSMENT", [...BOTH, { part: "WITNESS", typed: "adv  farida ZZCONTRACTOR" }]);
    expect(await sits("2026-07-07", named)).toBe("caseWork.refuseSat");
  });
  it("and decide no case of ragging about somebody of their name", async () => {
    await owner.committeeMember.update({ where: { id: seats.PARENT }, data: { name: "Shruti Zzmore" } });
    const id = await enter("RAGGING");
    await step("RAG1", id, "SQUAD_REPORT", "2026-07-02", { note: "ZZ the squad" });
    await step("RAG1", id, "COPY_SENT", "2026-07-02", { note: "ZZ the students of the hostel stood in the rain." });
    await step("RAG1", id, "INQUIRY_ENDED", "2026-07-03");
    await as("RAG1", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-04")));
    const o = await propose("RAG1", id, { partyId: await partyId(id, "OTHER"), actionCode: "REPRESENTING_DEBARRED", reasons: "ZZ reasons" }, "2026-07-04");
    const by = (memberIds: string[]) => refusal(decide("RAG2", id, o.id, { approve: true, inNameOf: "ARC", reasons: "ZZ agreed", memberIds }, "2026-07-05"));
    expect(await by([seats.RAG1!, seats.PARENT!])).toBe("caseOrders.refuseMayNotSit");
    await owner.committeeMember.update({ where: { id: seats.PARENT }, data: { name: "Zzparent of a student" } });
    expect(await by([seats.RAG1!, seats.PARENT!])).toBe("taken");
  });
  it("are there for the decision of a ragging case too", async () => {
    const id = await enter("RAGGING");
    expect((await detail("RAG2", id)).members!.map((m) => m.name)).toContain("Zzparent of a student");
  });
});

it("gives every confirmed member the way to the committees and their minutes (CAS-2)", async () => {
  expect(await list("ICC2")).toMatch(new RegExp(`href="/admin/committees"[^>]*>${DICTIONARIES.en.iqac.navCommittees}`));
  expect(await list("HEAD")).not.toMatch(new RegExp(`href="/admin/committees"[^>]*>${DICTIONARIES.en.iqac.navCommittees}`));
});

it("holds the notice of a hearing back until the police have the report, as the copy and the hearing (CAS-3)", async () => {
  const id = await enter("RAGGING", [{ part: "COMPLAINANT", who: "MINOR" }, { part: "COMPLAINED_OF", who: "OTHER" }]);
  expect(await refusal(step("RAG1", id, "HEARING_NOTICE", "2026-07-02"))).toBe("caseWork.refusePoliceFirst");
  await step("RAG1", id, "POLICE_REPORT", "2026-07-02");
  expect(await refusal(step("RAG1", id, "HEARING_NOTICE", "2026-07-02"))).toBe("taken");
});

describe("what is meant by an order (CAS-4)", () => {
  it("is read by whoever the relief is for, without the reasons, and by nobody else; an action that says it all adds nothing", async () => {
    const id = await enter("HARASSMENT", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "TEACHER" }]);
    await step("ICC1", id, "COPY_SENT", "2026-07-02");
    const hers = await propose("ICC1", id, { partyId: await partyId(id, "PUPIL"), actionCode: "RELIEF_OTHER", reasons: "ZZ she asked", note: "ZZ another teacher takes her laboratory hours" }, "2026-07-03");
    await decide("HEAD", id, hers.id, { approve: true, inNameOf: "PRINCIPAL", reasons: "ZZ words of the decision" }, "2026-07-04");
    const his = await propose("ICC1", id, { partyId: await partyId(id, "TEACHER"), actionCode: "RELIEF_KEEP_DISTANCE", reasons: "", note: "ZZ a note that nobody needs" }, "2026-07-05");
    await decide("HEAD", id, his.id, { approve: true, inNameOf: "PRINCIPAL", reasons: "" }, "2026-07-06");
    expect((await mine("PUPIL", id))!.orders.map((o) => [o.actionCode, o.note])).toEqual([["RELIEF_OTHER", "ZZ another teacher takes her laboratory hours"], ["RELIEF_KEEP_DISTANCE", undefined]]);
    expect(await ownPage("PUPIL")).toContain("ZZ another teacher takes her laboratory hours");
    expect(JSON.stringify((await mine("TEACHER", id))!.orders)).not.toMatch(/laboratory|nobody needs/);
  });
});

it("names the college's authority once on an order in discipline (CAS-5)", async () => {
  const { id } = await as("OFFICE", (x) => openDiscipline(x, c.caseDisciplineOpenSchema.parse({ studentMembershipId: people.OTHER.membershipId, charge: "ZZ broke a window of the library", receivedAt: at("2026-07-01").toISOString() }), at("2026-07-01", "12:00")));
  await step("OFFICE", id, "SHOW_CAUSE", "2026-07-02", { note: "ZZ say why" });
  await as("OFFICE", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-14")));
  const o = await propose("OFFICE", id, { partyId: await partyId(id, "OTHER"), actionCode: "WARNING", reasons: "ZZ reasons" }, "2026-07-14");
  // CAS-11: a refusal without its reasons says what is missing, here and in a case of the committee's.
  expect(await send("HEAD", decideDiscipline, { caseId: id, orderId: o.id, approve: "no", inNameOf: "PRINCIPAL", reasons: "", on: "2026-07-15" })).toMatchObject({ ok: false, field: "reasons", message: "Write the reasons for refusing." });
  await decide("HEAD", id, o.id, { approve: true, inNameOf: "PRINCIPAL", reasons: "" }, "2026-07-15");
  const said = await paperText("OFFICE", id, { paper: "ORDER" });
  expect(said).not.toMatch(/the The/i);
  expect(said).toContain("in the name of the principal.");
});

describe("who complained, to the person complained of (CAS-6)", () => {
  it("harassment: their page and the printed copy name them, as the form says", async () => {
    const id = await enter("HARASSMENT");
    await step("ICC1", id, "COPY_SENT", "2026-07-02");
    expect((await mine("OTHER", id))!).toMatchObject({ complainant: "Ashwini Zzlimbu", text: expect.stringContaining("ZZ words on paper") });
    expect(await ownPage("OTHER")).toContain("Ashwini Zzlimbu");
    expect(await paperText("ICC1", id, { paper: "COPY" })).toContain("Ashwini Zzlimbu");
    // Whoever complained is told nothing of themselves.
    expect((await mine("PUPIL", id))!).not.toHaveProperty("complainant");
  });

  it("harassment: a witness named in the complaint is left out on their page too, as on the copy", async () => {
    const id = await enter("HARASSMENT", [...BOTH, { part: "WITNESS", who: "WITNESS" }], { text: "ZZ he wrote to me again, and Tara Zzwagh saw it." });
    await step("ICC1", id, "COPY_SENT", "2026-07-02");
    for (const said of [(await mine("OTHER", id))!.text, await ownPage("OTHER"), await paperText("ICC1", id, { paper: "COPY" })]) {
      expect(said).toContain("ZZ he wrote to me again");
      expect(said).not.toMatch(/Tara|Zzwagh/);
    }
    expect((await mine("PUPIL", id))!.text).toContain("Tara Zzwagh");
  });

  it("the form says each kind's own rule, in the three languages", async () => {
    const people3 = [{ kind: "HARASSMENT" as const, people: [] }, { kind: "RAGGING" as const, people: [] }];
    const form = (kinds: ("HARASSMENT" | "RAGGING")[]) => drawn(React.createElement(ComplaintForm, { action: async () => FORM_IDLE, back: "/student/voice", kinds, asked: people3, today: "2026-07-20" }));
    expect(form(["HARASSMENT", "RAGGING"])).toContain(DICTIONARIES.en.voiceCase.copyNote);
    expect(form(["RAGGING"])).not.toContain(DICTIONARIES.en.voiceCase.copyNote);
    expect(form(["RAGGING"])).toContain(DICTIONARIES.en.voiceCase.copyNoteRagging);
    expect(DICTIONARIES.en.voiceCase.copyNoteRagging).toMatch(/must protect the identity of whoever reports ragging/);
  });

  const TOLD = "ZZ on 28 June you made new students of the hostel stand in the rain.";
  const ragging = async (more: Record<string, unknown> = {}) => {
    const fileId = `${randomUUID()}.pdf`;
    const id = await enter("RAGGING", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "AFFECTED", who: "FRIEND" }, { part: "WITNESS", who: "WITNESS" }, { part: "COMPLAINED_OF", who: "OTHER" }], { text: "ZZ I, Ashwini Zzlimbu, was made to stand in the rain with Noor.", ...more });
    const g = (await owner.caseFile.findUniqueOrThrow({ where: { id } })).grievanceId!;
    await owner.grievance.update({ where: { id: g }, data: { fileId } });
    await owner.iqacFile.create({ data: { schoolId: ids.college, purpose: "GRIEVANCE", title: "GRIEVANCE", fileId, uploadedByUserId: people.PUPIL.userId } as never });
    return { id, fileId };
  };
  /** The names, by any word of them, the complaint's own words, and its paper. */
  const GIVES_AWAY = /Ashwini|Zzlimbu|Noor|Zzpathan|Tara|Zzwagh|ZZ I, |with Noor/;

  it("ragging: the committee writes what they are said to have done, and the step is refused without it", async () => {
    const { id } = await ragging();
    expect(await send("RAG1", actions.addStepAction, { caseId: id, code: "COPY_SENT", at: "2026-07-02T10:00", note: "" })).toMatchObject({ ok: false, field: "note", message: DICTIONARIES.en.caseWork.refuseNotTold });
    expect(await page("RAG1", id)).toContain(DICTIONARIES.en.casePages.toldHint);
    expect(await page("RAG1", id)).not.toContain(DICTIONARIES.en.casePages.step.COPY_SENT);
    // Nothing is printed for them before those words stand.
    expect(papersOf(await detail("RAG1", id)).map((p) => p.paper)).not.toContain("COPY");
    await step("RAG1", id, "COPY_SENT", "2026-07-02", { note: TOLD });
    expect(await paperText("RAG1", id, { paper: "COPY" })).toContain(TOLD);
  });

  it("ragging: neither the complaint, its paper nor a name of whoever reported it reaches them by any road", async () => {
    const { id, fileId } = await ragging();
    const accused = await partyId(id, "OTHER");
    // A name that slips into the committee's words is left out of what they read.
    await step("RAG1", id, "COPY_SENT", "2026-07-02", { note: `${TOLD} Ashwini Zzlimbu says so.` });
    const own = (await mine("OTHER", id))!;
    expect(own.text).toContain(TOLD);
    expect(own.attachmentFileId).toBeNull();
    expect(own).not.toHaveProperty("complainant");
    expect(JSON.stringify(own)).not.toMatch(GIVES_AWAY);
    expect(await as("OTHER", (x) => caseFileFor(fileId, x, at("2026-07-20")))).toBe("NO");
    // Whoever complained still opens their own.
    expect(await as("PUPIL", (x) => caseFileFor(fileId, x, at("2026-07-20")))).toBe("YES");

    await step("RAG1", id, "HEARING_NOTICE", "2026-07-03", { partyId: accused, note: "ZZ Monday at ten, after Ashwini Zzlimbu and Noor Zzpathan are heard" });
    await step("RAG1", id, "SQUAD_REPORT", "2026-07-03", { note: "ZZ the squad heard Noor" });
    await step("RAG1", id, "INQUIRY_ENDED", "2026-07-04");
    await as("RAG1", (x) => enterFinding(x, id, { finding: "PROVED", note: "" }, at("2026-07-04", "12:00")));
    const o = await propose("RAG1", id, { partyId: accused, actionCode: "HOSTEL_SUSPENDED", fromOn: "2026-07-06", toOn: "2026-07-16", reasons: "ZZ for what was done to Ashwini and Noor Zzpathan" }, "2026-07-05");
    await decide("RAG2", id, o.id, { approve: true, inNameOf: "ARC", reasons: "ZZ Ashwini Zzlimbu was believed", memberIds: [seats.RAG1, seats.RAG2] }, "2026-07-06");
    await appeal("RAG1", id, { partyId: accused, note: "ZZ he appeals" }, "2026-07-08");
    await result("RAG1", id, { partyId: accused, orderStands: true, note: "ZZ the word of Noor Zzpathan is enough" }, "2026-07-10");

    const sheets = await Promise.all((["COPY", "HEARING_NOTICE", "ORDER"] as const).map((paper) => paperText("RAG1", id, { paper, to: accused })));
    for (const said of [JSON.stringify(await mine("OTHER", id)), await ownPage("OTHER"), ...sheets]) expect(said).not.toMatch(GIVES_AWAY);
    expect(sheets[0]).toContain(TOLD);
    expect(sheets[0]).not.toContain(DICTIONARIES.en.casePapers.copyWords);
    expect(sheets[0]).not.toContain(DICTIONARIES.en.casePapers.copyAttachment);
    const download = await casesExport({ schoolId: ids.college, studentMembershipId: people.OTHER.membershipId, role: "STUDENT" });
    expect(download).toHaveLength(1);
    expect(JSON.stringify(download)).not.toMatch(GIVES_AWAY);
    // Nor by a notice, whose words the push and the email carry, nor by the college's log.
    const notices = await owner.notification.findMany({ where: { userId: people.OTHER.userId } });
    expect(notices.length).toBeGreaterThan(0);
    expect(JSON.stringify([notices, await owner.auditLog.findMany({ where: { schoolId: ids.college } })])).not.toMatch(GIVES_AWAY);
    // Whoever complained is named on the notice that is their own, and reads their own words.
    expect((await mine("PUPIL", id))!.text).toContain("ZZ I, Ashwini");
  });

  it("ragging: a reporter's name typed wrongly before their account stood there, and one who had stepped aside, are left out too", async () => {
    await as("PUPIL", (x) => fileComplaint(x, { kind: "RAGGING", text: "ZZ words of a complaint of ragging", fileId: null, about: [{ membershipId: null, name: "a senior" }], noneOfThese: true }, at("2026-07-01", "12:00")));
    const id = (await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college } })).id;
    const typed = await add("RAG1", id, { part: "COMPLAINANT", typedName: "Ashvinee Zzlimboo" });
    await add("RAG1", id, { part: "COMPLAINANT", membershipId: people.PUPIL.membershipId, typedPartyId: typed.id });
    // Her own row, which nobody takes off or back to a typed name.
    expect(await refusal(as("RAG1", async (x) => removePerson(x, id, await partyId(id, "PUPIL"), "ZZ off the case", at("2026-07-07"))))).toBe("caseWork.refuseStays");
    await step("RAG2", id, "STEPPED_ASIDE", "2026-07-02");
    await add("RAG1", id, { part: "COMPLAINANT", membershipId: people.RAG2.membershipId, typedPartyId: null });
    const senior = (await partyRows(id)).find((p) => p.typedName === "a senior")!;
    await add("RAG1", id, { part: "COMPLAINED_OF", membershipId: people.OTHER.membershipId, typedPartyId: senior.id });
    await step("RAG1", id, "COPY_SENT", "2026-07-06", { note: `${TOLD} So say Ashvinee Zzlimboo and ${people.RAG2.name}.` });
    for (const said of [(await mine("OTHER", id))!.text, await paperText("RAG1", id, { paper: "COPY" })]) {
      expect(said).toContain(TOLD);
      expect(said).not.toMatch(/Ashvinee|Zzlimboo|Zzxcases rag2/);
    }
  });

  it("ragging: a copy marked as sent with no words shows that a complaint came, and that they may answer", async () => {
    const { id } = await ragging();
    await owner.caseStep.create({ data: { schoolId: ids.college, caseId: id, code: "COPY_SENT", at: at("2026-07-02"), partyId: await partyId(id, "OTHER"), byUserId: people.RAG1.userId } });
    const own = (await mine("OTHER", id))!;
    expect(own).toMatchObject({ text: "", attachmentFileId: null, mayReply: true });
    const html = await ownPage("OTHER");
    expect(html).toContain(DICTIONARIES.en.voiceCase.toldNothing);
    expect(html).not.toMatch(GIVES_AWAY);
  });
});

it("asks for whom interim relief is, as for whom a punishment (CAS-7)", async () => {
  const id = await enter("HARASSMENT");
  expect(await refusal(propose("ICC1", id, { actionCode: "RELIEF_LEAVE" }, "2026-07-03"))).toBe("caseOrders.refusePerson");
  expect(await send("ICC1", actions.proposeAction, { caseId: id, actionCode: "RELIEF_LEAVE", partyId: "" })).toMatchObject({ ok: false, field: "partyId" });
  for (const locale of ["en", "hi", "mr"] as const) for (const key of ["reliefRow", "reliefIntro"] as const) expect(DICTIONARIES[locale].casePages[key]).toContain({ en: "nterim relief", hi: "अंतरिम राहत", mr: "अंतरिम" }[locale]);
});

describe("an appeal (CAS-8, CAS-9)", () => {
  const dayOf = (days: { code: string; doneOn: string | null; dueOn: string }[], code: string) => days.find((d) => d.code === code)!;
  it("inside the college leaves the Act's own ninety days open, on both pages", async () => {
    const id = await reported();
    const his = await partyId(id, "TEACHER");
    await as("TEACHER", (x) => appealMyCase(x, id, { note: "ZZ I appeal", fileId: null }, at("2026-07-10")));
    for (const days of [(await mine("TEACHER", id))!.days, (await detail("ICC1", id)).days]) {
      expect(dayOf(days, "APPEAL").doneOn).toBe("2026-07-10");
      expect(dayOf(days, "EMPLOYEE_APPEAL")).toMatchObject({ doneOn: null, dueOn: "2026-10-05" });
    }
    await result("ICC1", id, { partyId: his, orderStands: true, note: "ZZ the authority agrees" }, "2026-07-15");
    await appeal("ICC1", id, { partyId: his, to: "ZZ the industrial tribunal", tribunal: true }, "2026-07-18");
    for (const days of [(await mine("TEACHER", id))!.days, (await detail("ICC1", id)).days]) {
      expect(dayOf(days, "APPEAL").doneOn).toBe("2026-07-10");
      expect(dayOf(days, "EMPLOYEE_APPEAL").doneOn).toBe("2026-07-18");
    }
  });
  it("made on one's own page after the thirty days goes to the tribunal, and that day is met", async () => {
    const id = await reported();
    await as("TEACHER", (x) => appealMyCase(x, id, { note: "ZZ I appeal", fileId: null }, at("2026-08-20")));
    const days = (await mine("TEACHER", id, at("2026-08-21")))!.days;
    expect(dayOf(days, "EMPLOYEE_APPEAL").doneOn).toBe("2026-08-20");
    expect(dayOf(days, "APPEAL").doneOn).toBeNull();
  });
  it("says to whoever appealed what became of it, with the words, and to the other side the result alone", async () => {
    const id = await reported();
    await as("TEACHER", (x) => appealMyCase(x, id, { note: "ZZ I appeal", fileId: null }, at("2026-07-10")));
    await result("ICC1", id, { orderStands: false, note: "ZZ the inquiry heard nobody" }, "2026-07-15");
    const said = (x: c.PartyCase | undefined) => x!.steps.filter((s) => s.code === "APPEAL_RESULT").map((s) => [(s as { result?: string }).result, s.note]);
    expect(said(await mine("TEACHER", id))).toEqual([["FALLS", "ZZ the inquiry heard nobody"]]);
    expect(said(await mine("PUPIL", id))).toEqual([["FALLS", ""]]);
    expect(await ownPage("TEACHER")).toContain(DICTIONARIES.en.voiceCase.result.FALLS);
    expect(await ownPage("PUPIL")).toContain(DICTIONARIES.en.voiceCase.result.FALLS);
  });
});

it("says that the college decides once it has the report, and to whom the answer goes (CAS-10)", async () => {
  const id = await reported();
  const row = async (who: Who) => (await as(who, (x) => caseList(x, 1, at("2026-07-20")))).items.find((i) => i.id === id)!;
  expect(await row("HEAD")).toMatchObject({ state: "ACKNOWLEDGED", waitsForDecision: true });
  expect(await list("HEAD")).toContain(DICTIONARIES.en.casePages.stateWaits);
  expect(await list("HEAD")).not.toContain(DICTIONARIES.en.casePages.state.ACKNOWLEDGED);
  await step("HEAD", id, "SHOW_CAUSE", "2026-07-08");
  const html = await ownPage("TEACHER");
  expect(html).toContain(DICTIONARIES.en.casePages.stateWaits);
  expect(html).not.toContain(DICTIONARIES.en.iqac.grievanceStatus.ACKNOWLEDGED);
  expect(html).toContain("Send my answer to the college");
  await as("TEACHER", (x) => replyToCase(x, id, { text: "ZZ my answer", fileId: null }, at("2026-07-09")));
  // Before the report the committee is at work, and the first answer is the committee's to read.
  const other = await enter("HARASSMENT");
  await step("ICC1", other, "COPY_SENT", "2026-07-02");
  expect((await mine("OTHER", other))!).not.toHaveProperty("waitsForDecision");
  expect(await ownPage("OTHER")).toContain(DICTIONARIES.en.voiceCase.replySend);
});

it("says what is wanted where a refusal has no reasons and a code of conduct is too short (CAS-11), and names no note (CAS-12)", async () => {
  const id = await enter("HARASSMENT");
  const o = await propose("ICC1", id, { partyId: await partyId(id, "PUPIL"), actionCode: "RELIEF_LEAVE" }, "2026-07-03");
  expect(await send("HEAD", actions.decideAction, { caseId: id, orderId: o.id, approve: "NO", inNameOf: "PRINCIPAL", reasons: "" })).toMatchObject({ ok: false, field: "reasons", message: "Write the reasons for refusing." });
  expect(await send("OFFICE", saveVersionAction, { firstDay: "2026-08-01", text: "ZZ short" })).toMatchObject({ ok: false, field: "text", message: "Write at least 20 letters, or add a file." });
  expect(await send("ICC1", actions.proposeAction, { caseId: id, actionCode: "RELIEF_OTHER", partyId: await partyId(id, "PUPIL"), note: "" })).toMatchObject({ ok: false, field: "note", message: "Write what is meant by this action." });
});

it("lists the six months only where the complaint came after the three (CAS-13)", () => {
  const codes = (receivedOn: string) => c.caseDays({ kind: "HARASSMENT", receivedAt: at(receivedOn), incidentOn: "2026-01-10" }, []).map((d) => d.code).filter((x) => x.startsWith("COMPLAINT"));
  expect(codes("2026-01-15")).toEqual(["COMPLAINT"]);
  expect(codes("2026-04-10")).toEqual(["COMPLAINT"]);
  expect(codes("2026-04-11")).toEqual(["COMPLAINT", "COMPLAINT_WITH_REASONS"]);
});

it("signs a paper for the college and for a committee without calling either a person (CAS-14)", async () => {
  const id = await enter("HARASSMENT");
  await step("ICC1", id, "COPY_SENT", "2026-07-02");
  const said = await paperText("ICC1", id, { paper: "COPY" }, "mr");
  expect(said).not.toContain("समिती यांच्या");
  expect(said).toContain("वतीने: अंतर्गत तक्रार समिती");
});
