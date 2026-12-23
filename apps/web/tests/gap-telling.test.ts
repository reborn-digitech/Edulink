/**
 * The complaint of harassment or ragging, and one's own case (24 December 2026, src/lib/cases/party.ts, the five functions
 * of src/lib/iqac.ts and app/api/v1/voice/cases).
 *
 *   the complaint   from a student or any member of staff, its case, its people and the answer in one transaction; whoever
 *                   is named is shut out before anybody is told; an older phone's; the attachment; sent twice;
 *   one's own page  what each side reads and when, no witness, one's own words alone, the answer, the notice, the appeal's
 *                   days worked by hand, and nothing for anybody else;
 *   the desk        only that a case exists, its days and its state, counted apart, and nothing for whoever is named;
 *   the way there   every staff role's line and door, the pages, and the module off.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-hearing.test.ts does. One ZZ college and one
 * ZZ school of this suite's own, removed at the end by their ids.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  return { appUser, admin };
});
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CASE_ACTIONS, CASE_AUTHORITIES, CASE_FINDINGS, CASE_STEPS, caseAboutSchema, COMMITTEE_STAFF_ROLES, COMPLAINT_CASE_KINDS, RELIEF_ACTIONS, caseStepSaveSchema, grievanceDeskSchema, grievanceFileSchema, partyCasesSchema, type CaseStepCode, type PartyCase } from "@edulink/contracts";
import StaffVoiceLayout from "@/app/(app)/staff/voice/layout";
import StaffVoicePage from "@/app/(app)/staff/voice/page";
import StudentVoicePage from "@/app/(app)/student/voice/page";
import GrievancesPage from "@/app/(app)/iqac/grievances/page";
import { actGrievanceAction, fileGrievanceAction } from "@/app/(app)/iqac/actions";
import { GET as myDoor } from "@/app/api/v1/voice/cases/route";
import { POST as aboutDoor } from "@/app/api/v1/voice/cases/[caseId]/about/route";
import { POST as replyDoor } from "@/app/api/v1/voice/cases/[caseId]/reply/route";
import { POST as appealDoor } from "@/app/api/v1/voice/cases/[caseId]/appeal/route";
import { POST as fileDoor } from "@/app/api/v1/voice/grievances/route";
import { ComplaintForm } from "@/components/voice/complaint-form";
import { PartyCases } from "@/components/voice/party-cases";
import { ToastProvider } from "@/components/ui/toast";
import { ENDPOINTS } from "@/lib/api-catalog";
import { neverReadWhy } from "@/lib/assistant/doors";
import { answerMyAbout, appealMyCase, fileComplaint, partyCases, replyToCase, type ComplaintIn } from "@/lib/cases/party";
import { caseAccess, caseFileFor, casePersonOf } from "@/lib/cases/access";
import { decideOrder, enterAppealResult, proposeOrder } from "@/lib/cases/orders";
import { addPerson, addStep, caseList, enterFinding } from "@/lib/cases/work";
import { db } from "@/lib/db";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { DICTIONARIES } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { FORM_IDLE } from "@/lib/form-state";
import { actOnGrievance, escalateMyGrievance, fileGrievance, grievanceDesk, myVoice } from "@/lib/iqac";
import { NAV } from "@/lib/nav";
import { gateRequest } from "@/lib/role-gate";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";
import { createSession, type ActiveContext } from "@/lib/session";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";

Object.assign(globalThis, { React });
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const ROLE = {
  HEAD: "PRINCIPAL", OFFICE: "ADMIN", ICC1: "FACULTY", ICC2: "FACULTY", ICC3: "HOD", ICC4: "LIBRARIAN", ICC5: "FACULTY", ICC6: "WARDEN", RAG1: "FACULTY", RAG2: "WARDEN",
  PLAIN: "FACULTY", IQAC: "IQAC", TPO: "TPO", EXAMS: "EXAM_CONTROLLER", ACCOUNTS: "ACCOUNTS", DRIVER: "DRIVER", HOD: "HOD", LIBRARIAN: "LIBRARIAN", WARDEN: "WARDEN", SUPPORT: "SUPPORT",
  PUPIL: "STUDENT", OTHER: "STUDENT", THIRD: "STUDENT", WITNESS: "STUDENT", GUARDIAN: "PARENT", OUTSIDE: "ADMIN", SCHOOLPUPIL: "STUDENT",
} as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const ICC: Who[] = ["ICC1", "ICC2", "ICC3", "ICC4", "ICC5", "ICC6"];
const STAFF: Who[] = ["HEAD", "OFFICE", "PLAIN", "IQAC", "TPO", "EXAMS", "ACCOUNTS", "DRIVER", "HOD", "LIBRARIAN", "WARDEN"];
const people = {} as Record<Who, { schoolId: string; userId: string; membershipId: string; name: string }>;
const users: string[] = [];
const ids = { college: "", school: "", ICC: "", ANTI_RAGGING: "" };

const ctx = (who: Who, role: string = ROLE[who]): ActiveContext => ({
  sessionId: "test", membershipId: people[who].membershipId, schoolId: people[who].schoolId, role: role as ActiveContext["role"],
  user: { id: people[who].userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const as = <T,>(who: Who, work: (c: ActiveContext) => Promise<T>, role?: string) => forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].userId }, () => work(ctx(who, role)));
/** A page and a form read the session from the cookie; a door reads the stand-in above. */
const signIn = async (who: Who) => {
  signedIn.as = ctx(who);
  __resetCookies();
  __setHeaders({});
  await createSession(people[who].userId, { schoolId: people[who].schoolId, role: ROLE[who] as never });
};
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");

let words = 0;
const input = (more: Partial<ComplaintIn> = {}): ComplaintIn => ({ kind: "HARASSMENT", text: `ZZ words of a complaint, number ${++words}`, fileId: null, noneOfThese: true, about: [], ...more });
const naming = (...who: Who[]) => ({ about: who.map((w) => ({ membershipId: people[w].membershipId, name: "" })), noneOfThese: false });
const complaints = () => owner.grievance.findMany({ where: { schoolId: ids.college }, include: { caseFile: { include: { parties: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } } }, orderBy: { filedAt: "desc" } });
/** Files it as this person and answers the case's id. */
const file = async (who: Who, more: Partial<ComplaintIn> = {}, now = at("2026-07-01", "12:00")) => {
  const given = input(more);
  await as(who, (c) => fileComplaint(c, given, now));
  return (await owner.caseFile.findFirstOrThrow({ where: { grievance: { schoolId: ids.college, text: given.text } }, orderBy: { createdAt: "desc" } })).id;
};
const mine = (who: Who, now = at("2026-07-20"), role?: string) => as(who, async (c) => partyCasesSchema.parse(await partyCases(c, now)), role);
const own = async (who: Who, caseId: string, now?: Date) => (await mine(who, now)).items.find((c) => c.id === caseId) as PartyCase;
const partyId = async (caseId: string, who: Who) => (await owner.caseParty.findFirstOrThrow({ where: { caseId, membershipId: people[who].membershipId } })).id;
const step = (who: Who, caseId: string, code: CaseStepCode, day: string, more: Record<string, unknown> = {}) => as(who, (c) => addStep(c, caseId, caseStepSaveSchema.parse({ code, at: at(day).toISOString(), ...more }), at(day, "23:00")));
const sees = async (caseId: string, of: readonly Who[], now = at("2026-07-20")) => {
  const out: Who[] = [];
  for (const who of of) if (await as(who, (c) => caseAccess(casePersonOf(c)!, caseId, now))) out.push(who);
  return out;
};
const told = async () => {
  const rows = await owner.notification.findMany({ where: { schoolId: ids.college } });
  await owner.notification.deleteMany({ where: { schoolId: ids.college } });
  return { who: ALL.filter((w) => rows.some((r) => r.userId === people[w].userId)), text: JSON.stringify(rows.map((r) => [r.titleKey, r.bodyKey, r.bodyVars, r.url, r.titleVars])), count: rows.length };
};
const ticket = async (who: Who) => {
  const fileId = `zz-telling-${randomUUID()}`;
  await owner.uploadTicket.create({ data: { userId: people[who].userId, fileId, mime: "application/pdf", size: 10 } });
  return fileId;
};
const moduleOff = async (work: () => Promise<void>) => {
  await owner.schoolModule.deleteMany({ where: { schoolId: ids.college, module: "IQAC" } });
  try {
    await work();
  } finally {
    await owner.schoolModule.create({ data: { schoolId: ids.college, module: "IQAC" } });
  }
};
const html = (page: React.ReactElement) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
const post = (body: unknown) => new Request("http://localhost/api/v1/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (caseId: string) => ({ params: Promise.resolve({ caseId }) });
/** An inquiry of harassment to its report of 22 September 2026: the copy sent on 5 July, the inquiry ended on 15 September. */
const toReport = async (caseId: string, who: Who = "OTHER") => {
  const p = await partyId(caseId, who);
  await step("ICC2", caseId, "COPY_SENT", "2026-07-05", { partyId: p });
  await step("ICC2", caseId, "INQUIRY_ENDED", "2026-09-15");
  await step("ICC2", caseId, "REPORT", "2026-09-22");
  await step("ICC2", caseId, "REPORT_SENT", "2026-09-23");
};

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const)
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap telling ${key} ${STAMP}`, slug: `zz-gap-telling-${key}-${STAMP}`, code: `ZGT${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-telling-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of ALL) {
    const name = `Zztelling ${who.toLowerCase()}`;
    const userId = (await owner.user.create({ data: { name, email: `zz-gap-telling-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: new Date("1990-01-01T00:00:00Z"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    const schoolId = who === "OUTSIDE" || who === "SCHOOLPUPIL" ? ids.school : ids.college;
    people[who] = { schoolId, userId, name, membershipId: (await owner.membership.create({ data: { userId, schoolId, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);
beforeEach(async () => {
  signedIn.as = null;
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
  await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
  for (const [kind, who] of [...ICC.map((w) => ["ICC", w] as const), ["ANTI_RAGGING", "RAG1"] as const, ["ANTI_RAGGING", "RAG2"] as const])
    await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], membershipId: people[who].membershipId, name: people[who].name, seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } });
});
afterAll(async () => {
  const schools = [ids.college, ids.school].filter(Boolean);
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("a complaint of harassment or ragging", () => {
  it("is a case with its people and its answer the moment it is filed, and names nobody in the log", async () => {
    const since = new Date();
    await as("PUPIL", (c) => fileGrievance(c, grievanceFileSchema.parse({ kind: "HARASSMENT", text: "ZZ He would not let me pass.", incidentOn: "2026-06-28", noneOfThese: true })));
    const [g] = await complaints();
    expect(g).toMatchObject({ kind: "HARASSMENT", committeeKind: "ICC", status: "OPEN", byMembershipId: people.PUPIL.membershipId, anonymousToStaff: false });
    expect(g!.caseFile).toMatchObject({ kind: "HARASSMENT", receivedHow: "APP", receivedAt: g!.filedAt, incidentOn: "2026-06-28", createdByUserId: null });
    expect(g!.caseFile!.aboutAnsweredAt).toEqual(g!.filedAt);
    expect(g!.caseFile!.parties.map((p) => [p.part, p.membershipId, p.typedName])).toEqual([["COMPLAINANT", people.PUPIL.membershipId, null]]);
    const lines = await owner.auditLog.findMany({ where: { schoolId: ids.college, createdAt: { gte: since } } });
    expect(lines.map((l) => [l.action, l.actorUserId, l.targetId])).toEqual([["case.open", null, g!.caseFile!.reference]]);
    expect(JSON.stringify(lines)).not.toMatch(/HARASS|ZZ He|Zztelling/);
  });

  it("asks for an answer to \"is it about one of these people?\", and refuses a day to come, a stranger and oneself, with nothing kept", async () => {
    const now = at("2026-07-01", "12:00");
    const send = (more: Partial<ComplaintIn>) => refusal(as("PUPIL", (c) => fileComplaint(c, input(more), now)));
    expect(await send({ about: [], noneOfThese: false })).toBe("voiceCase.refuseAbout");
    expect(await send({ ...naming("ICC1"), noneOfThese: true })).toBe("voiceCase.refuseAbout");
    expect(await send({ incidentOn: "2026-07-02" })).toBe("caseWork.refuseIncident");
    expect(await send(naming("OUTSIDE"))).toBe("caseWork.refuseNotHere");
    // Whether another student has an account here is not told: they are typed.
    expect(await send(naming("OTHER"))).toBe("caseWork.refuseNotHere");
    expect(await refusal(as("ICC1", (c) => fileComplaint(c, input(naming("ICC1")), now)))).toBe("caseWork.refuseNotHere");
    expect(await complaints()).toEqual([]);
    expect((await told()).count).toBe(0);
  });

  it("of six members one is ticked: five are told, with no kind, name or day, and the sixth finds no case under any post", async () => {
    const id = await file("PUPIL", { ...naming("ICC4"), about: [...naming("ICC4").about, { membershipId: null, name: "ZZ Another" }] });
    const n = await told();
    expect(n.who).toEqual(["ICC1", "ICC2", "ICC3", "ICC5", "ICC6"]);
    expect(n.text).toContain("caseWork.notifyTitle");
    expect(n.text).not.toMatch(/HARASS|harass|Zztelling|ZZ|2026|voice|grievance/);
    expect(await sees(id, [...ICC, "HEAD", "OFFICE", "RAG1", "PLAIN", "IQAC"])).toEqual(["ICC1", "ICC2", "ICC3", "ICC5", "ICC6"]);
    expect((await as("ICC4", (c) => caseList(c, 1, at("2026-07-20")))).items).toEqual([]);
    const second = await owner.membership.create({ data: { userId: people.ICC4.userId, schoolId: ids.college, role: "PRINCIPAL", status: "ACTIVE" }, select: { id: true } });
    const under = { ...ctx("ICC4", "PRINCIPAL"), membershipId: second.id };
    expect(await as("ICC4", () => caseAccess(casePersonOf(under)!, id, at("2026-10-01")))).toBeNull();
    await owner.membership.delete({ where: { id: second.id } });
    expect((await owner.caseParty.findMany({ where: { caseId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).filter((p) => p.part === "COMPLAINED_OF").map((p) => p.typedName ?? p.membershipId).sort()).toEqual(["ZZ Another", people.ICC4.membershipId].sort());
  });

  it("of ragging reaches its committee and the principal at once; with the principal ticked, the committee alone", async () => {
    await file("PUPIL", { kind: "RAGGING" });
    expect((await told()).who).toEqual(["HEAD", "RAG1", "RAG2"]);
    const id = await file("PUPIL", { kind: "RAGGING", ...naming("HEAD") });
    expect((await told()).who).toEqual(["RAG1", "RAG2"]);
    expect(await sees(id, ["HEAD", "OFFICE", "RAG1", "RAG2", "ICC1"])).toEqual(["RAG1", "RAG2"]);
  });

  it("is open to every staff role that signs in, of these two kinds alone; not to a guardian, support staff or a school", async () => {
    expect(new Set<string>(STAFF.map((w) => ROLE[w]))).toEqual(new Set<string>(COMMITTEE_STAFF_ROLES));
    for (const who of STAFF) {
      const text = `ZZ from ${who}, who works here`;
      const back = await as(who, (c) => fileGrievance(c, grievanceFileSchema.parse({ kind: "RAGGING", text, noneOfThese: true })));
      expect(back.grievances.map((g) => g.text), who).toEqual([text]);
      expect((await mine(who, new Date())).items.map((c) => [c.part, c.text]), who).toEqual([["COMPLAINANT", text]]);
    }
    const send = (who: Who, kind = "HARASSMENT") => refusal(as(who, (c) => fileGrievance(c, grievanceFileSchema.parse({ kind, text: "ZZ words that are long enough", noneOfThese: true }))));
    expect(await send("PLAIN", "FEES")).toBe("voiceCase.refuseStaffKind");
    for (const who of ["GUARDIAN", "SUPPORT", "SCHOOLPUPIL"] as const) expect(await send(who), who).not.toBe("taken");
    expect(await send("PUPIL", "FEES")).toBe("taken");
  });

  it("pressed twice, or twice at one moment, is one complaint and is told once; other words, or a paper added, are another", async () => {
    const same = input();
    const now = at("2026-07-01", "12:00");
    await Promise.all([1, 2, 3].map(() => as("PUPIL", (c) => fileComplaint(c, same, now))));
    await as("PUPIL", (c) => fileComplaint(c, same, at("2026-07-01", "12:09")));
    expect(await complaints()).toHaveLength(1);
    expect((await told()).count).toBe(6);
    const fileId = await ticket("PUPIL");
    await as("PUPIL", (c) => fileComplaint(c, { ...same, fileId }, at("2026-07-01", "12:09")));
    expect(await complaints()).toHaveLength(2);
    await as("PUPIL", (c) => fileComplaint(c, same, at("2026-07-02")));
    expect(await complaints()).toHaveLength(3);
  });

  it("takes the sender's own fresh upload and no other file, and keeps nothing when it is refused", async () => {
    const theirs = await ticket("OTHER");
    expect(await refusal(as("PUPIL", (c) => fileComplaint(c, input({ fileId: theirs }), at("2026-07-01", "12:00"))))).toBe("iqac.refuseFile");
    const held = `zz-telling-${randomUUID()}`;
    await owner.iqacFile.create({ data: { schoolId: ids.college, fileId: held, title: "ZZ another's paper", purpose: "EVIDENCE", uploadedByUserId: people.IQAC.userId, uploadedByMembershipId: people.IQAC.membershipId } });
    expect(await refusal(as("PUPIL", (c) => fileComplaint(c, input({ fileId: held }), at("2026-07-01", "12:00"))))).toBe("iqac.refuseFile");
    expect(await complaints()).toEqual([]);
    expect((await told()).count).toBe(0);
    const fileId = await ticket("PUPIL");
    const id = await file("PUPIL", { fileId, ...naming("ICC4") });
    expect((await own("PUPIL", id)).attachmentFileId).toBe(fileId);
    // The stored file's own title says nothing of what it is about.
    expect((await owner.iqacFile.findUniqueOrThrow({ where: { fileId } })).title).not.toMatch(/HARASS/);
    const opens = (who: Who) => as(who, (c) => caseFileFor(fileId, c));
    expect([await opens("PUPIL"), await opens("ICC1"), await opens("ICC4"), await opens("OFFICE")]).toEqual(["YES", "YES", "NO", "NO"]);
  });

  it("from an older phone, which does not ask, is kept and closed to the committee until the student answers", async () => {
    await signIn("PUPIL");
    const response = await as("PUPIL", () => fileDoor(post({ kind: "HARASSMENT", text: "ZZ sent from an older phone" })));
    expect(response.status).toBe(200);
    const [g] = await complaints();
    const id = g!.caseFile!.id;
    expect(g!.caseFile!.aboutAnsweredAt).toBeNull();
    expect(await sees(id, [...ICC, "RAG1"], new Date())).toEqual([]);
    // Until then it stays where such a complaint always was, with the head and the office, and they are told.
    expect((await told()).who).toEqual(["HEAD", "OFFICE"]);

    const asked = await own("PUPIL", id, new Date());
    expect(asked.askAbout!.people.map((p) => p.membershipId)).toEqual([people.HEAD, ...ICC.map((w) => people[w]), people.OFFICE].map((p) => p.membershipId));
    expect(await refusal(as("OTHER", (c) => answerMyAbout(c, id, caseAboutSchema.parse({ noneOfThese: true }))))).toBe("access.entryNotFound");
    const answer = caseAboutSchema.parse({ membershipIds: [people.ICC1.membershipId] });
    await Promise.all([1, 2].map(() => as("PUPIL", (c) => answerMyAbout(c, id, answer))));
    expect(await told()).toMatchObject({ who: ["ICC2", "ICC3", "ICC4", "ICC5", "ICC6"], count: 5 });
    expect(await sees(id, [...ICC, "HEAD", "OFFICE"], new Date())).toEqual(["ICC2", "ICC3", "ICC4", "ICC5", "ICC6"]);
    expect((await own("PUPIL", id, new Date())).askAbout).toBeNull();
    expect(await refusal(as("PUPIL", (c) => answerMyAbout(c, id, caseAboutSchema.parse({ noneOfThese: true }))))).toBe("caseWork.refuseAnswered");
    expect(await owner.caseParty.count({ where: { caseId: id } })).toBe(2);
  });

  it("offers the principal, the committee of the kind and the office, once each and never the reader, and says who would read it", async () => {
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ICC, membershipId: people.ICC2.membershipId }, data: { confirmedAt: null, confirmedByUserId: null } });
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ICC, membershipId: people.ICC3.membershipId }, data: { leftAt: at("2026-06-30") } });
    await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ICC, membershipId: people.HEAD.membershipId, name: people.HEAD.name, seat: "MEMBER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.OFFICE.userId } });
    const form = (await mine("ICC5")).form!;
    expect(form.map((f) => f.kind)).toEqual(["HARASSMENT", "RAGGING"]);
    expect(form[0]!.people.map((p) => [p.name, p.post, p.reads])).toEqual([
      [people.HEAD.name, "PRINCIPAL", true], [people.ICC1.name, "COMMITTEE", true], [people.ICC2.name, "COMMITTEE", false], [people.ICC4.name, "COMMITTEE", true], [people.ICC6.name, "COMMITTEE", true], [people.OFFICE.name, "OFFICE", true],
    ]);
    expect(form[1]!.people.map((p) => p.name)).toEqual([people.HEAD.name, people.RAG1.name, people.RAG2.name, people.OFFICE.name]);
    expect((await mine("GUARDIAN").catch(() => null))).toBeNull();
  });

  it("about the principal names the Local Committee, and about everybody who could read it, the way outside", async () => {
    const one = await file("PUPIL", naming("HEAD"));
    expect((await own("PUPIL", one)).advice).toEqual(["LOCAL_COMMITTEE"]);
    expect((await told()).who).toEqual(ICC);
    const two = await file("PUPIL", { kind: "RAGGING", ...naming("HEAD", "OFFICE", "RAG1", "RAG2") });
    expect((await own("PUPIL", two)).advice).toEqual(["OUTSIDE"]);
    expect((await told()).count).toBe(0);
    expect(await sees(two, ["HEAD", "OFFICE", "RAG1", "RAG2", ...ICC, "IQAC"])).toEqual([]);
    expect((await own("PUPIL", await file("PUPIL"))).advice).toBeUndefined();
  });

  it("while no member was ever confirmed stays with the head and the office, less whoever is named", async () => {
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ICC }, data: { confirmedAt: null, confirmedByUserId: null } });
    const id = await file("PUPIL", naming("OFFICE"));
    expect((await told()).who).toEqual(["HEAD"]);
    expect(await sees(id, ["HEAD", "OFFICE", ...ICC])).toEqual(["HEAD"]);
  });
});

describe("one's own case", () => {
  it("shows whoever complained each step as a day, and the person complained of nothing at all before their copy has gone out", async () => {
    const id = await file("PUPIL", { about: [], noneOfThese: true });
    await as("ICC2", (c) => addPerson(c, id, { part: "COMPLAINED_OF", membershipId: people.OTHER.membershipId, typedName: null } as never, at("2026-07-02")));
    expect(await own("PUPIL", id, at("2026-07-03"))).toMatchObject({ part: "COMPLAINANT", state: "OPEN", receivedOn: "2026-07-01", finding: null, orders: [], mayReply: false, mayAppeal: false, askAbout: null });
    expect((await mine("OTHER", at("2026-07-04"))).items).toEqual([]);
    expect(await refusal(as("OTHER", (c) => replyToCase(c, id, { text: "ZZ I know of it", fileId: null }, at("2026-07-04"))))).toBe("access.entryNotFound");
    // Another person's copy opens nothing for this one.
    await as("ICC2", (c) => addPerson(c, id, { part: "COMPLAINED_OF", membershipId: people.THIRD.membershipId, typedName: null } as never, at("2026-07-04")));
    await step("ICC2", id, "COPY_SENT", "2026-07-05", { partyId: await partyId(id, "THIRD"), note: "ZZ by hand" });
    expect((await mine("OTHER", at("2026-07-06"))).items).toEqual([]);
    await step("ICC2", id, "COPY_SENT", "2026-07-06", { partyId: await partyId(id, "OTHER") });
    await step("ICC2", id, "COPY_RECEIVED", "2026-07-07", { partyId: await partyId(id, "OTHER") });
    const other = await own("OTHER", id, at("2026-07-08"));
    expect(other).toMatchObject({ part: "COMPLAINED_OF", mayReply: true, mayAppeal: false, askAbout: null });
    expect(other).not.toHaveProperty("advice");
    expect(other.steps).toEqual([{ code: "COPY_SENT", on: "2026-07-06", note: "", fileId: null }, { code: "COPY_RECEIVED", on: "2026-07-07", note: "", fileId: null }]);
    // Ten days from the day this person had it, worked by hand: 7 July and ten is 17 July.
    expect(other.days.map((d) => [d.code, d.dueOn])).toEqual([["REPLY", "2026-07-17"], ["INQUIRY", "2026-09-29"]]);
    expect((await own("THIRD", id, at("2026-07-08"))).days.map((d) => d.code)).toEqual(["INQUIRY"]);
    expect((await own("PUPIL", id, at("2026-07-08"))).steps.map((s) => [s.code, s.on, s.note])).toEqual([["COPY_SENT", "2026-07-05", ""], ["COPY_SENT", "2026-07-06", ""], ["COPY_RECEIVED", "2026-07-07", ""]]);
  });

  it("whoever the copy goes to is told once, on their own page's address, in words that say neither the kind nor that anybody complained", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    await as("ICC2", (c) => addPerson(c, id, { part: "COMPLAINED_OF", membershipId: people.OTHER.membershipId, typedName: null } as never, at("2026-07-02")));
    await told();
    await step("ICC2", id, "NOTE", "2026-07-03", { note: "ZZ nothing for them yet" });
    expect((await told()).count).toBe(0);
    const [other, plain] = [await partyId(id, "OTHER"), await partyId(id, "PLAIN")];
    const copy = () => step("ICC2", id, "COPY_SENT", "2026-07-05", { partyId: other });
    await copy();
    await copy();
    const first = await told();
    expect([first.who, first.count]).toEqual([["OTHER"], 1]);
    expect(first.text).toContain('"discipline.notifyStudentTitle","discipline.notifyBody"');
    expect(first.text).toContain('"/student/voice"');
    await step("ICC2", id, "COPY_SENT", "2026-07-06", { partyId: plain });
    const second = await told();
    expect([second.who, second.count]).toEqual([["PLAIN"], 1]);
    expect(second.text).toContain('"/staff/voice"');
    const said = DICTIONARIES.en!.discipline;
    expect(`${said.notifyStudentTitle} ${said.notifyBody}`).not.toMatch(/case|complain|harass|ragging|committee/i);
  });

  it("never names a witness, a note, who stepped aside, or that the case is kept longer, and a witness has no page", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    await as("ICC2", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.WITNESS.membershipId, typedName: null } as never, at("2026-07-02")));
    await step("ICC2", id, "COPY_SENT", "2026-07-05", { partyId: await partyId(id, "PLAIN"), note: "ZZ kept words" });
    await step("ICC2", id, "HEARING_NOTICE", "2026-07-06", { partyId: await partyId(id, "WITNESS"), note: "ZZ witness come" });
    await step("ICC2", id, "NOTE", "2026-07-07", { note: "ZZ between ourselves" });
    for (const who of ["PUPIL", "PLAIN"] as const) {
      const text = JSON.stringify((await mine(who)).items);
      expect(text, who).toContain("COPY_SENT");
      expect(text, who).not.toMatch(/HEARING_NOTICE|NOTE"|witness|ZZ kept|between ourselves|Zztelling icc/);
    }
    expect((await mine("WITNESS")).items).toEqual([]);
    for (const who of ["THIRD", "HEAD", "OFFICE", "ICC1", "IQAC"] as const) expect((await mine(who)).items, who).toEqual([]);
    for (const work of [replyToCase, appealMyCase] as const) expect(await refusal(as("WITNESS", (c) => work(c, id, { text: "ZZ x", note: "ZZ x", fileId: null } as never, at("2026-07-20"))))).toBe("access.entryNotFound");
    // Reading one's own case is no opening.
    expect(await owner.caseRead.count({ where: { caseId: id } })).toBe(0);
  });

  it("the person complained of answers once, in their own words, with their own paper, and the committee hears that something came in", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    await step("ICC2", id, "COPY_SENT", "2026-07-05", { partyId: await partyId(id, "PLAIN") });
    await told();
    const now = at("2026-07-10");
    expect(await refusal(as("PLAIN", async (c) => replyToCase(c, id, { text: "ZZ not mine", fileId: await ticket("OTHER") }, now)))).toBe("iqac.refuseFile");
    expect(await refusal(as("PUPIL", (c) => replyToCase(c, id, { text: "ZZ for him", fileId: null }, now)))).toBe("access.entryNotFound");
    const fileId = await ticket("PLAIN");
    await Promise.all([1, 2].map(() => as("PLAIN", (c) => replyToCase(c, id, { text: "ZZ It was not so.", fileId }, now))));
    const steps = await owner.caseStep.findMany({ where: { caseId: id, code: "REPLY" } });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ note: "ZZ It was not so.", fileId, byUserId: people.PLAIN.userId, partyId: await partyId(id, "PLAIN"), at: now });
    expect(await told()).toMatchObject({ who: ICC, count: 6 });
    expect(await own("PLAIN", id, now)).toMatchObject({ mayReply: false });
    expect((await own("PLAIN", id, now)).steps.at(-1)).toMatchObject({ code: "REPLY", note: "ZZ It was not so." });
    // The other side sees that it was answered, not what was said.
    expect((await own("PUPIL", id, now)).steps.at(-1)).toEqual({ code: "REPLY", on: "2026-07-10", note: "", fileId: null });
    expect(await refusal(as("PLAIN", (c) => replyToCase(c, id, { text: "ZZ And more.", fileId: null }, now)))).toBe("voiceCase.refuseReply");
  });

  it("a finding is out with the report, an order with its decision, and neither side reads a proposal or the other's order", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    const pid = await partyId(id, "PLAIN");
    await step("ICC2", id, "COPY_SENT", "2026-07-05", { partyId: pid });
    await as("ICC2", (c) => proposeOrder(casePersonOf(c)!, id, { partyId: pid, actionCode: "RELIEF_KEEP_DISTANCE", fromOn: null, toOn: null, reasons: "ZZ she asked for it", note: "" }, at("2026-07-06")));
    expect([(await own("PUPIL", id, at("2026-07-07"))).orders, (await own("PLAIN", id, at("2026-07-07"))).orders]).toEqual([[], []]);
    const relief = await owner.caseOrder.findFirstOrThrow({ where: { caseId: id } });
    await as("HEAD", (c) => decideOrder(casePersonOf(c)!, id, relief.id, { approve: true, inNameOf: "PRINCIPAL", reasons: "", note: "" } as never, at("2026-07-08")));
    expect((await own("PUPIL", id, at("2026-07-09"))).orders).toMatchObject([{ actionCode: "RELIEF_KEEP_DISTANCE", relief: true, state: "APPROVED", inNameOf: "PRINCIPAL" }]);
    expect((await own("PLAIN", id, at("2026-07-09"))).orders).toMatchObject([{ actionCode: "RELIEF_KEEP_DISTANCE", reasons: "" }]);
    await step("ICC2", id, "INQUIRY_ENDED", "2026-09-15");
    await as("ICC2", (c) => enterFinding(c, id, { finding: "PROVED", note: "ZZ the reasons" }, at("2026-09-16")));
    expect([(await own("PUPIL", id, at("2026-09-17"))).finding, (await own("PLAIN", id, at("2026-09-17"))).finding]).toEqual([null, null]);
    await step("ICC2", id, "REPORT", "2026-09-22");
    expect([(await own("PUPIL", id, at("2026-09-22", "23:30"))).finding, (await own("PLAIN", id, at("2026-09-22", "23:30"))).finding]).toEqual(["PROVED", "PROVED"]);
  });

  it("a notice to show cause is answered on its own page though an appeal runs or has ended before the college decided", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    const pid = await partyId(id, "PLAIN");
    await toReport(id, "PLAIN");
    await as("PUPIL", (c) => appealMyCase(c, id, { note: "ZZ I want more", fileId: null }, at("2026-10-01")));
    await step("HEAD", id, "SHOW_CAUSE", "2026-10-12", { partyId: pid, note: "ZZ say why not" });
    expect(await own("PLAIN", id, at("2026-10-13"))).toMatchObject({ state: "ESCALATED", mayReply: true });
    await as("ICC2", (c) => enterAppealResult(casePersonOf(c)!, id, { at: at("2026-10-14").toISOString(), partyId: null, orderStands: true, note: "", fileId: null } as never, at("2026-10-14", "18:00")));
    const c = await own("PLAIN", id, at("2026-10-15"));
    expect(c).toMatchObject({ state: "RESOLVED", mayReply: true });
    // The notice of 12 October and ten days.
    expect(c.days.find((d) => d.code === "ANSWER")).toMatchObject({ dueOn: "2026-10-22", doneOn: null });
    await as("PLAIN", (x) => replyToCase(x, id, { text: "ZZ this is why not", fileId: null }, at("2026-10-16")));
    expect(await owner.caseStep.findMany({ where: { caseId: id, code: "ANSWER" } })).toMatchObject([{ note: "ZZ this is why not", partyId: pid }]);
    expect(await own("PLAIN", id, at("2026-10-17"))).toMatchObject({ mayReply: false });
  });

  it("a notice that has been decided asks for no answer any more", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    const pid = await partyId(id, "PLAIN");
    await toReport(id, "PLAIN");
    await step("HEAD", id, "SHOW_CAUSE", "2026-10-12", { partyId: pid, note: "ZZ say why not" });
    await owner.caseOrder.create({ data: { schoolId: ids.college, caseId: id, partyId: pid, actionCode: "WARNING", state: "APPROVED", proposedByUserId: people.ICC2.userId, proposedAt: at("2026-10-20"), decidedByUserId: people.HEAD.userId, decidedAt: at("2026-10-24"), inNameOf: "PRINCIPAL" } });
    expect(await own("PLAIN", id, at("2026-10-23"))).toMatchObject({ mayReply: true });
    expect(await own("PLAIN", id, at("2026-10-25"))).toMatchObject({ mayReply: false });
    expect(await refusal(as("PLAIN", (c) => replyToCase(c, id, { text: "ZZ too late", fileId: null }, at("2026-10-25"))))).toBe("voiceCase.refuseReply");
  });

  it("a harassment appeal runs from the date on the report: 22 September 2026, open to 22 October, past on the 23rd; an employee has ninety days for the tribunal", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    expect(await refusal(as("PUPIL", (c) => appealMyCase(c, id, { note: "ZZ too soon", fileId: null }, at("2026-08-01"))))).toBe("caseOrders.refuseAppealNoReport");
    await toReport(id, "PLAIN");
    const on = async (who: Who, day: string) => { const c = await own(who, id, at(day)); return c.mayAppeal ? c.appealTo : null; };
    expect([await on("PUPIL", "2026-10-22"), await on("PUPIL", "2026-10-23")]).toEqual(["EXECUTIVE_AUTHORITY", "TRIBUNAL"]);
    expect([await on("PLAIN", "2026-10-22"), await on("PLAIN", "2026-10-23"), await on("PLAIN", "2026-12-21"), await on("PLAIN", "2026-12-22")]).toEqual(["EXECUTIVE_AUTHORITY", "TRIBUNAL", "TRIBUNAL", null]);
    await told();
    await Promise.all([1, 2].map(() => as("PUPIL", (c) => appealMyCase(c, id, { note: "ZZ I do not accept it", fileId: null }, at("2026-10-22")))));
    expect(await owner.caseStep.count({ where: { caseId: id, code: "APPEAL" } })).toBe(1);
    expect((await told()).who).toEqual(["HEAD", ...ICC]);
    const after = await own("PUPIL", id, at("2026-10-23"));
    expect(after).toMatchObject({ state: "ESCALATED", mayAppeal: false });
    expect(after.steps.at(-1)).toMatchObject({ code: "APPEAL", on: "2026-10-22" });
    expect((await as("PUPIL", (c) => myVoice(c))).grievances[0]!.status).toBe("ESCALATED");
  });

  it("between two students the thirty days end it, and the older list appeals by the same rule", async () => {
    const id = await file("PUPIL");
    await as("ICC2", (c) => addPerson(c, id, { part: "COMPLAINED_OF", membershipId: people.OTHER.membershipId, typedName: null } as never, at("2026-07-02")));
    await toReport(id);
    expect((await own("OTHER", id, at("2026-10-22"))).mayAppeal).toBe(true);
    expect([(await own("PUPIL", id, at("2026-10-23"))).mayAppeal, (await own("OTHER", id, at("2026-10-23"))).mayAppeal]).toEqual([false, false]);
    expect(await refusal(as("PUPIL", (c) => appealMyCase(c, id, { note: "ZZ late", fileId: null }, at("2026-10-23"))))).toBe("caseOrders.refuseAppealPast");
    const g = (await complaints())[0]!;
    expect(await refusal(as("PUPIL", (c) => escalateMyGrievance(c, g.id, "ZZ from the list")))).toBe("caseOrders.refuseAppealPast");
    expect(await refusal(as("OTHER", (c) => escalateMyGrievance(c, g.id, "ZZ not mine")))).toBe("iqac.refuseNoItem");
  });

  it("a complaint decided before there was a case desk still shows its answer, and may be appealed as it could", async () => {
    const old = await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.PUPIL.membershipId, kind: "HARASSMENT", committeeKind: "ICC", text: "ZZ decided long ago", filedAt: at("2026-05-01"), dueOn: "2026-07-30", status: "RESOLVED", resolvedAt: at("2026-06-01"), response: "ZZ the office answered" } });
    const [c] = (await mine("PUPIL")).items;
    expect(c).toMatchObject({ state: "RESOLVED", response: "ZZ the office answered", finding: null, days: [], askAbout: null, mayAppeal: true, appealTo: "EXECUTIVE_AUTHORITY" });
    await as("PUPIL", (x) => escalateMyGrievance(x, old.id, "ZZ I appeal"));
    expect((await owner.grievance.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("ESCALATED");
    expect((await mine("PUPIL", new Date())).items[0]).toMatchObject({ mayAppeal: false });
  });

  it("answers with the quality module off, where no new complaint is taken, and to a student who has become an alumnus", async () => {
    const id = await file("PUPIL", naming("PLAIN"));
    await step("ICC2", id, "COPY_SENT", "2026-07-05", { partyId: await partyId(id, "PLAIN") });
    await moduleOff(async () => {
      const [a, b] = [await mine("PUPIL"), await mine("PLAIN")];
      expect([a.items.length, b.items.length, a.form, b.form]).toEqual([1, 1, undefined, undefined]);
      await as("PLAIN", (c) => replyToCase(c, id, { text: "ZZ with the module off", fileId: null }, at("2026-07-10")));
      expect(await refusal(as("PUPIL", (c) => fileGrievance(c, grievanceFileSchema.parse({ kind: "HARASSMENT", text: "ZZ a new complaint", noneOfThese: true }))))).not.toBe("taken");
      await signIn("PUPIL");
      // The page with the module off holds the note that it is off, which draws itself on the server alone, and the cases under it.
      const page = (await as("PUPIL", () => StudentVoicePage({ searchParams: Promise.resolve({}) }))) as React.ReactElement<{ children: React.ReactElement[] }>;
      const cases = page.props.children.find((e) => e?.type === PartyCases)!;
      expect(html(cases)).toContain("My cases");
      expect(html(cases)).not.toContain('name="incidentOn"');
      await signIn("PLAIN");
      expect(html(await as("PLAIN", () => StaffVoicePage()))).toContain("no new complaint can be made here");
    });
    await owner.membership.update({ where: { id: people.PUPIL.membershipId }, data: { role: "ALUMNUS" } });
    try {
      expect(await mine("PUPIL", at("2026-07-20"), "ALUMNUS")).toMatchObject({ items: [{ id }] });
      expect((await mine("PUPIL", at("2026-07-20"), "ALUMNUS")).form).toBeUndefined();
    } finally {
      await owner.membership.update({ where: { id: people.PUPIL.membershipId }, data: { role: "STUDENT" } });
    }
  });
});

describe("the grievance desk", () => {
  const desk = (who: Who, month = "2026-07") => as(who, async (c) => grievanceDeskSchema.parse(await grievanceDesk(c, month)));

  it("shows of a case that it exists, its reference, days and state, to the office and the principal as to the IQAC, and no word or name", async () => {
    const id = await file("PUPIL", { text: "ZZ the words nobody reads here", fileId: await ticket("PUPIL"), incidentOn: "2026-06-30" });
    await as("PUPIL", (c) => fileGrievance(c, grievanceFileSchema.parse({ kind: "FEES", text: "ZZ my scholarship is missing" })));
    const reference = (await owner.caseFile.findUniqueOrThrow({ where: { id } })).reference;
    for (const who of ["OFFICE", "HEAD", "IQAC"] as const) {
      const d = await desk(who);
      const row = d.items.find((x) => x.kind === "HARASSMENT")!;
      expect(row, who).toMatchObject({ text: "A case exists. Its words are not shown here.", by: "Name withheld", fileId: null, response: "", status: "OPEN", dueOn: "2026-09-29", caseReference: reference, nextOn: "2026-07-08" });
      expect(JSON.stringify(row)).not.toMatch(/nobody reads|Zztelling|2026-06-30/);
      expect(d.items.find((x) => x.kind === "FEES")).toMatchObject({ text: "ZZ my scholarship is missing", by: people.PUPIL.name, hasAccount: true });
      expect(d.apart).toMatchObject([{ kind: "RAGGING", filed: 0 }, { kind: "HARASSMENT", filed: 1, open: 1 }]);
    }
  });

  it("an inquiry that has ended in time is late no more, though the case is open", async () => {
    const id = await file("PUPIL");
    await step("ICC2", id, "INQUIRY_ENDED", "2026-09-15");
    const row = (await desk("OFFICE")).items.find((x) => x.kind === "HARASSMENT")!;
    // Today is long past 29 September 2026, the ninetieth day.
    expect(Date.now()).toBeGreaterThan(at("2026-09-30").getTime());
    expect(row).toMatchObject({ dueOn: "2026-09-29", overdue: false, status: "ACKNOWLEDGED" });
    expect((await desk("OFFICE")).apart!.find((a) => a.kind === "HARASSMENT")).toMatchObject({ overdue: 0, open: 1 });
    const own = (await as("PUPIL", (c) => myVoice(c))).grievances[0]!;
    expect(own).toMatchObject({ dueOn: "2026-09-29", overdue: false });
  });

  it("says nothing of a case to whoever is named in it: no row, no number, and not found on its buttons", async () => {
    await file("PUPIL", naming("HEAD"));
    const g = (await complaints())[0]!;
    const [head, office] = [await desk("HEAD"), await desk("OFFICE")];
    expect(head.items).toEqual([]);
    expect(head.apart!.map((a) => [a.filed, a.open])).toEqual([[0, 0], [0, 0]]);
    expect(office.items).toHaveLength(1);
    const act = (who: Who, action: "ACKNOWLEDGE" | "RESOLVE" | "ESCALATE") => refusal(as(who, (c) => actOnGrievance(c, g.id, { action, note: "ZZ from the desk" })));
    for (const action of ["ACKNOWLEDGE", "RESOLVE", "ESCALATE"] as const) expect([await act("HEAD", action), await act("OFFICE", action)], action).toEqual(["iqac.refuseNoItem", "voiceCase.refuseDesk"]);
    expect((await complaints())[0]).toMatchObject({ status: "OPEN", response: "" });
  });

  it("says that nobody was told where whoever complained has no account", async () => {
    await signIn("OFFICE");
    const paper = await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: null, kind: "HOSTEL", committeeKind: "GRIEVANCE", text: "ZZ on paper", filedAt: at("2026-07-01"), dueOn: "2026-07-18" } });
    const form = (grievanceId: string) => { const f = new FormData(); for (const [k, v] of Object.entries({ grievanceId, action: "ACKNOWLEDGE", note: "ZZ seen", back: "/iqac/grievances" })) f.set(k, v); return f; };
    expect(await as("OFFICE", () => actGrievanceAction(FORM_IDLE, form(paper.id)))).toMatchObject({ ok: true, message: "Done. Whoever complained has no account here, so tell them yourself." });
    await as("PUPIL", (c) => fileGrievance(c, grievanceFileSchema.parse({ kind: "FEES", text: "ZZ with an account of my own" })));
    const mine = (await complaints()).find((g) => g.kind === "FEES")!;
    expect(await as("OFFICE", () => actGrievanceAction(FORM_IDLE, form(mine.id)))).toMatchObject({ ok: true, message: "Done, and the student is told." });
  });

  it("a complaint filed before the case desk gets its case the first time the desk is opened, and waits for its student's answer", async () => {
    const g = await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.PUPIL.membershipId, kind: "RAGGING", committeeKind: "ANTI_RAGGING", text: "ZZ filed before", filedAt: at("2026-07-01"), dueOn: "2026-07-08" } });
    const row = (await desk("IQAC")).items.find((x) => x.id === g.id)!;
    expect(row).toMatchObject({ caseReference: expect.stringMatching(/^[A-Z0-9]{8}$/), overdue: true });
    expect((await own("PUPIL", (await complaints())[0]!.caseFile!.id)).askAbout).not.toBeNull();
  });
});

describe("the way there", () => {
  it("every staff role and the student has the line in the menu, and every door names them", async () => {
    for (const role of COMMITTEE_STAFF_ROLES) expect(NAV[role].filter((i) => i.href === "/staff/voice"), role).toMatchObject([{ labelKey: "voiceCase.navTitle", module: "ACADEMICS" }]);
    expect(NAV.STUDENT.find((i) => i.href === "/student/voice")).toMatchObject({ module: "ACADEMICS" });
    const doors = ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/voice/cases"));
    expect(doors.map((d) => `${d.method} ${d.path}`)).toEqual(["GET /api/v1/voice/cases", "POST /api/v1/voice/cases/{caseId}/about", "POST /api/v1/voice/cases/{caseId}/reply", "POST /api/v1/voice/cases/{caseId}/appeal"]);
    for (const d of doors) expect(new Set(d.access as string[]), d.path).toEqual(new Set([...SIGNED_IN_STAFF_ROLES, "STUDENT", "ALUMNUS"]));
    const filing = ENDPOINTS.find((e) => e.method === "POST" && e.path === "/api/v1/voice/grievances")!;
    expect(new Set(filing.access as string[])).toEqual(new Set([...SIGNED_IN_STAFF_ROLES, "STUDENT"]));
  });

  it("a case stays open to its people while the module their own post hangs on is off, and the page is no school's and no support worker's", async () => {
    const gate = (role: string, route: string) => gateRequest(route, { role: role as never, schoolId: ids.college, membershipId: null }).catch((e: Error) => e.constructor.name);
    // This college has ACADEMICS and IQAC alone: no transport, library, hostel, examination cell, placement or alumni.
    await moduleOff(async () => {
      for (const role of COMMITTEE_STAFF_ROLES.filter((r) => r !== "ADMIN" && r !== "PRINCIPAL")) expect([await gate(role, "GET /staff/voice"), await gate(role, "GET /api/v1/voice/cases"), await gate(role, "POST /api/v1/voice/cases/x/reply")], role).toEqual(["pass", "pass", "pass"]);
      expect(await gate("ALUMNUS", "GET /api/v1/voice/cases")).toBe("pass");
      // Nothing else of the post comes back with it.
      expect(await gate("IQAC", "GET /api/v1/iqac/grievances")).not.toBe("pass");
      expect(await gate("DRIVER", "GET /staff/leave")).not.toBe("pass");
    });
    for (const role of ["SUPPORT", "RECRUITER"]) expect([await gate(role, "GET /staff/voice"), await gate(role, "GET /api/v1/voice/cases")], role).toEqual(["no-context", "AccessError"]);
  });

  it("has a word in three languages for every step, day, finding, order and authority a page can show, and is never read for the assistant", () => {
    const said = (locale: "en" | "hi" | "mr", key: string) => key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], DICTIONARIES[locale]);
    const NEVER_SHOWN = ["NOTE", "STEPPED_ASIDE", "MEMBER_LET_IN", "HOLD_PUT", "HOLD_LIFTED"];
    const keys = [
      ...CASE_STEPS.filter((code) => !NEVER_SHOWN.includes(code)).map((code) => `step.${code}`),
      ...["COPY", "REPLY", "INQUIRY", "REPORT", "APPEAL", "EMPLOYEE_APPEAL", "COLLEGE", "ANSWER"].map((code) => `day.${code}`),
      ...CASE_FINDINGS.filter((code) => code !== "NOT_RECORDED").map((code) => `finding.${code}`),
      ...[...RELIEF_ACTIONS, ...CASE_ACTIONS.HARASSMENT.STUDENT, ...CASE_ACTIONS.HARASSMENT.EMPLOYEE, ...CASE_ACTIONS.RAGGING.STUDENT].map((code) => `action.${code}`),
      ...CASE_AUTHORITIES.map((code) => `authority.${code}`),
      ...["APPROVED", "REFUSED", "SET_ASIDE"].map((code) => `orderState.${code}`),
      ...["EXECUTIVE_AUTHORITY", "VICE_CHANCELLOR", "TRIBUNAL"].map((code) => `appealIntro.${code}`),
      ...["LOCAL_COMMITTEE", "OUTSIDE_HARASSMENT", "OUTSIDE_RAGGING"].map((code) => `advice.${code}`),
    ];
    for (const locale of ["en", "hi", "mr"] as const) for (const key of [...keys, ...COMPLAINT_CASE_KINDS.flatMap((k) => [`nobodyReads.${k}`, `everybodyNamed.${k}`])]) expect(typeof said(locale, `voiceCase.${key}`), `${locale} ${key}`).toBe("string");
    expect(neverReadWhy(ENDPOINTS.find((e) => e.method === "GET" && e.path === "/api/v1/voice/cases")!)).toBeTruthy();
  });

  it("says before anything is sent that nobody there could read it, where nobody could", () => {
    const form = (people: { membershipId: string; name: string; post: "PRINCIPAL" | "COMMITTEE" | "OFFICE"; reads: boolean }[]) =>
      html(React.createElement(ComplaintForm, { action: async () => FORM_IDLE, back: "/staff/voice", kinds: COMPLAINT_CASE_KINDS, asked: [{ kind: "HARASSMENT", people }], today: "2026-12-23" }));
    const unread = "Nobody else at the college can open this now.";
    expect(form([])).toContain(unread);
    expect(form([{ membershipId: "m1", name: "ZZ Named, not confirmed", post: "COMMITTEE", reads: false }])).toContain(unread);
    expect(form([{ membershipId: "m1", name: "ZZ Office", post: "OFFICE", reads: true }])).not.toContain(unread);
  });

  it("the doors answer the two sides, refuse a guardian, and say nothing of a case to anybody else", async () => {
    const door = async (who: Who, work: () => Promise<Response>) => { signedIn.as = ctx(who); return as(who, work); };
    const id = await file("PUPIL", naming("PLAIN"), new Date());
    await owner.caseStep.create({ data: { schoolId: ids.college, caseId: id, code: "COPY_SENT", at: new Date(), partyId: await partyId(id, "PLAIN"), byUserId: people.ICC1.userId } });
    const read = await door("PLAIN", () => myDoor());
    expect(read.status).toBe(200);
    expect(JSON.stringify(await read.json())).toContain(id);
    expect((await door("GUARDIAN", () => myDoor())).status).toBe(403);
    expect((await door("OUTSIDE", () => myDoor())).status).not.toBe(200);
    for (const [who, status] of [["DRIVER", 404], ["PUPIL", 404], ["GUARDIAN", 403], ["PLAIN", 200]] as const) expect((await door(who, () => replyDoor(post({ text: "ZZ by the door" }), params(id)))).status, who).toBe(status);
    expect((await door("PLAIN", () => replyDoor(post({}), params(id)))).status).toBe(422);
    expect((await door("PUPIL", () => aboutDoor(post({}), params(id)))).status).toBe(422);
    expect((await door("PUPIL", () => aboutDoor(post({ noneOfThese: true }), params(id)))).status).toBe(409);
    expect((await door("PUPIL", () => appealDoor(post({ note: "ZZ too soon" }), params(id)))).status).toBe(409);
    expect((await door("THIRD", () => appealDoor(post({ note: "ZZ not mine" }), params(id)))).status).toBe(404);
  });

  it("the web form refuses a complaint with no answer, puts the refusal by the question, and leaves no file behind", async () => {
    await signIn("PLAIN");
    const form = (more: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ kind: "HARASSMENT", text: "ZZ from the web form", back: "/staff/voice", ...more })) f.set(k, v); return f; };
    expect(await as("PLAIN", () => fileGrievanceAction(FORM_IDLE, form({})))).toMatchObject({ ok: false, field: "about", message: 'Tick the people it is about, or "None of these".' });
    expect(await complaints()).toEqual([]);
    expect(await as("PLAIN", () => fileGrievanceAction(FORM_IDLE, form({ noneOfThese: "on", names: "ZZ One\n\nZZ Two" })))).toMatchObject({ ok: true, message: "Your complaint is with the college. Follow it on this page." });
    expect((await complaints())[0]!.caseFile!.parties.filter((p) => p.part === "COMPLAINED_OF").map((p) => p.typedName).sort()).toEqual(["ZZ One", "ZZ Two"]);
    // Somebody was ticked, so a name nobody can read is refused under the names and not as a missing tick.
    for (const names of ["Q", "ZZ " + "n".repeat(200)]) expect(await as("PLAIN", () => fileGrievanceAction(FORM_IDLE, form({ noneOfThese: "on", names }))), names.slice(0, 5)).toMatchObject({ ok: false, field: "names", message: "Write each name on a line of its own, in 2 to 120 letters, and no more than 20 names." });
    expect(await complaints()).toHaveLength(1);
  });

  it("the pages say what is so: who is given a copy, no name to hide, and the desk without buttons for a case", async () => {
    await file("PLAIN", { kind: "RAGGING", text: "ZZ on my own page" });
    await signIn("PLAIN");
    const staff = html(await as("PLAIN", () => StaffVoicePage()));
    for (const text of ["Is it about one of these people?", people.HEAD.name, "None of these", "is given a copy of these words", 'name="incidentOn"', "ZZ on my own page", "Its members alone read it until their report", "tell the police within 24 hours"]) expect(staff, text).toContain(text);
    expect(staff).not.toContain('name="anonymousToStaff"');
    expect(staff).not.toContain(people.PLAIN.name);
    await signIn("PUPIL");
    const student = html(await as("PUPIL", () => StudentVoicePage({ searchParams: Promise.resolve({}) })));
    expect(student).toContain("You have no case");
    expect(student).toContain('name="anonymousToStaff"');
    await signIn("OFFICE");
    const deskPage = html(await as("OFFICE", () => GrievancesPage({ searchParams: Promise.resolve({ month: "2026-07" }) })));
    expect(deskPage).toContain("A case exists. Its words are not shown here.");
    expect(deskPage).not.toMatch(/name="grievanceId"|ZZ on my own page/);
    await signIn("OUTSIDE");
    expect(await refusal(as("OUTSIDE", () => StaffVoiceLayout({ children: null }) as Promise<unknown>))).toMatch(/NEXT/);
  });
});
