/**
 * WHAT THE PHONE'S SCREENS OF A CASE ASK OF THE SERVER (24 December 2026): the cases, one case, "Raise a complaint" and a
 * student's code of conduct. The phone's own suite, apps/mobile/test/screens/cases.test.tsx, stands on made-up answers;
 * here the real doors give them, asked in the phone's order with the bodies the phone sends, and read with the schemas the
 * phone reads them with:
 *
 *   - a member of the committee finds the case, reads it, adds a step with a photograph and opens the photograph through
 *     the door, each opening written down, and by no link;
 *   - the principal, who reads no more yet than the request to keep two people apart, decides it from the phone;
 *   - the two sides read their page, answer and appeal; a complaint typed on an old phone still arrives, and asks;
 *   - the other committee, a member who is named, a member who left, the office, a student who is no party, another college
 *     and a school open nothing;
 *   - the phone is told of a seat apart from the duties, and stops being told the minute it ends;
 *   - a student signs the code of conduct once, whatever is pressed.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are written and read back by the
 * owner. The clock stands on 10 December 2026. ZZ colleges and a ZZ school of this suite's own, removed by their ids.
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { PrismaClient } from "@prisma/client";
import { caseDetailSchema, caseListSchema, caseOrdersSchema, caseWrittenSchema, conductSchema, okSchema, partyCasesSchema, uploadResultSchema, voiceSchema, type PartyCases } from "@edulink/contracts";
import { createSession, getSession } from "@/lib/session";
import { deleteStoredFile } from "@/lib/storage";
import { GET as meDoor } from "@/app/api/v1/me/route";
import { GET as listDoor } from "@/app/api/v1/cases/route";
import { GET as caseDoor } from "@/app/api/v1/cases/[caseId]/route";
import { POST as stepDoor } from "@/app/api/v1/cases/[caseId]/steps/route";
import { POST as removeDoor } from "@/app/api/v1/cases/[caseId]/people/[partyId]/remove/route";
import { POST as personDoor } from "@/app/api/v1/cases/[caseId]/people/route";
import { GET as ordersDoor, POST as proposeDoor } from "@/app/api/v1/cases/[caseId]/orders/route";
import { POST as decideDoor } from "@/app/api/v1/cases/[caseId]/orders/[orderId]/decide/route";
import { POST as openMatterDoor } from "@/app/api/v1/cases/discipline/route";
import { GET as matterDoor } from "@/app/api/v1/cases/discipline/mine/route";
import { POST as matterReplyDoor } from "@/app/api/v1/cases/discipline/[caseId]/reply/route";
import { GET as ownDoor } from "@/app/api/v1/voice/cases/route";
import { POST as aboutDoor } from "@/app/api/v1/voice/cases/[caseId]/about/route";
import { POST as replyDoor } from "@/app/api/v1/voice/cases/[caseId]/reply/route";
import { POST as appealDoor } from "@/app/api/v1/voice/cases/[caseId]/appeal/route";
import { POST as fileDoor } from "@/app/api/v1/voice/grievances/route";
import { GET as conductDoor } from "@/app/api/v1/conduct/route";
import { POST as signDoor } from "@/app/api/v1/conduct/sign/route";
import { POST as uploadDoor } from "@/app/api/v1/uploads/route";
import { POST as linkDoor } from "@/app/api/v1/files/[fileId]/link/route";
import { GET as fileRead } from "@/app/api/files/[fileId]/route";
import { casesShown } from "../../mobile/src/lib/nav";
import { screenFor } from "../../mobile/src/lib/links";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-casephone-${who.toLowerCase()}-${STAMP}@test.invalid`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const ROLE = {
  HEAD: "PRINCIPAL", OFFICE: "ADMIN", ICC1: "FACULTY", ICC2: "HOD", ICC3: "LIBRARIAN", RAG1: "WARDEN", RAG2: "FACULTY", PLAIN: "DRIVER",
  PUPIL: "STUDENT", OTHER: "STUDENT", OUTSIDE: "FACULTY", SCHOOLPUPIL: "STUDENT",
} as const;
type Who = keyof typeof ROLE;
const people = {} as Record<Who, { user: string; membership: string; school: string; role: string; name: string }>;
const users: string[] = [];
const schools: string[] = [];
const stored: string[] = [];
const ids: Record<string, string> = {};

type Handler = (r: Request, c: { params: Promise<never> }) => Promise<Response>;
/** A door asked as this person, the role gate reading the same path. */
async function ask(who: Who, handler: unknown, line: string, params: object = {}, body?: object | FormData): Promise<Response> {
  const p = people[who];
  const [method, path] = line.split(" ") as [string, string];
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  if (!(await getSession())?.membershipId) throw new Error(`no session for ${who}`);
  __setHeaders({ "x-edulink-route": `${method} ${path.split("?")[0]}` });
  const init: RequestInit = body instanceof FormData ? { method, body } : { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) };
  return (handler as Handler)(new Request(`http://localhost${path}`, init), { params: Promise.resolve(params as never) });
}
async function call(...asked: Parameters<typeof ask>): Promise<{ status: number; json: unknown }> {
  const res = await ask(...asked);
  return { status: res.status, json: await res.json().catch(() => null) };
}
const good = async (...asked: Parameters<typeof ask>): Promise<unknown> => {
  const r = await call(...asked);
  expect(r.status, `${asked[0]} ${asked[2]}: ${JSON.stringify(r.json)}`).toBeLessThan(300);
  return r.json;
};
const read = (who: Who, caseId: string) => call(who, caseDoor, `GET /api/v1/cases/${caseId}`, { caseId });
const detail = async (who: Who, caseId: string) => caseDetailSchema.parse(await good(who, caseDoor, `GET /api/v1/cases/${caseId}`, { caseId }));
const step = (who: Who, caseId: string, body: object) => call(who, stepDoor, `POST /api/v1/cases/${caseId}/steps`, { caseId }, { partyId: null, note: "", fileId: null, memberIds: [], ...body });
const orders = (who: Who, caseId: string) => call(who, ordersDoor, `GET /api/v1/cases/${caseId}/orders`, { caseId });
const own = async (who: Who): Promise<PartyCases> => partyCasesSchema.parse(await good(who, ownDoor, "GET /api/v1/voice/cases"));
const me = async (who: Who) => (await good(who, meDoor, "GET /api/v1/me")) as { committeeSeats?: string[]; duties?: string[]; modules?: string[] };
/** A photograph as the phone sends one: multipart, to the upload door. */
async function photograph(who: Who): Promise<string> {
  const form = new FormData();
  form.append("file", new File([PNG], "ZZ receipt.png", { type: "image/png" }));
  const { fileId } = uploadResultSchema.parse(await good(who, uploadDoor, "POST /api/v1/uploads", {}, form));
  stored.push(fileId);
  return fileId;
}
let words = 0;
/** The complaint as the phone's form sends it, and the id of its case. */
async function complain(who: Who, kind: "HARASSMENT" | "RAGGING", more: { about?: { membershipId: string | null; name: string }[]; noneOfThese?: boolean } = { about: [], noneOfThese: true }): Promise<string> {
  const text = `ZZ words of a complaint from the phone, ${++words}`;
  voiceSchema.parse(await good(who, fileDoor, "POST /api/v1/voice/grievances", {}, { kind, text, fileId: null, anonymousToStaff: false, ...(more.about ? { incidentOn: "2026-12-01" } : {}), ...more }));
  return (await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college, grievance: { text } }, select: { id: true } })).id;
}
const naming = (...who: Who[]) => ({ about: who.map((w) => ({ membershipId: people[w].membership, name: "" })), noneOfThese: false });
const party = async (caseId: string, who: Who) => (await owner.caseParty.findFirstOrThrow({ where: { caseId, membershipId: people[who].membership } })).id;
const readings = (caseId: string) => owner.caseRead.findMany({ where: { caseId }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { readerUserId: true, seat: true, what: true } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  for (const [key, kind] of [["college", "COLLEGE"], ["other", "AUTONOMOUS_COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap casephone ${key} ${STAMP}`, slug: `zz-gap-casephone-${key}-${STAMP}`, code: `ZGC${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
  }
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "TRANSPORT", "LIBRARY", "HOSTEL"].flatMap((module) => ["college", "other"].map((s) => ({ schoolId: ids[s]!, module }))) });
  for (const who of Object.keys(ROLE) as Who[]) {
    const name = `ZZ Gap Casephone ${who}`;
    const user = (await owner.user.create({ data: { name, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("1990-01-01T00:00:00Z"), isTestFixture: true }, select: { id: true } })).id;
    users.push(user);
    const school = ids[who === "OUTSIDE" ? "other" : who === "SCHOOLPUPIL" ? "school" : "college"]!;
    people[who] = { user, school, role: ROLE[who], name, membership: (await owner.membership.create({ data: { userId: user, schoolId: school, role: ROLE[who], status: "ACTIVE", joinedAt: new Date("2025-06-15T00:00:00Z") }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"]) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college!, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);
beforeEach(async () => {
  await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
  await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC!, ids.ANTI_RAGGING!] } } });
  for (const [kind, who, seat] of [["ICC", "ICC1", "PRESIDING"], ["ICC", "ICC2", "TEACHER"], ["ICC", "ICC3", "MEMBER"], ["ANTI_RAGGING", "RAG1", "PRESIDING"], ["ANTI_RAGGING", "RAG2", "TEACHER"]] as const)
    await owner.committeeMember.create({ data: { schoolId: ids.college!, committeeId: ids[kind]!, membershipId: people[who].membership, name: people[who].name, seat, joinedOn: "2026-06-01", confirmedAt: new Date("2026-06-01T06:00:00Z"), confirmedByUserId: people.HEAD.user } });
});
afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  for (const fileId of stored) await deleteStoredFile(fileId).catch(() => undefined);
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
}, 60_000);

describe("a member of the committee, on the phone", () => {
  it("finds the case, adds a step with a photograph, and opens it through the door alone, each opening written down", async () => {
    const caseId = await complain("PUPIL", "HARASSMENT", { about: [{ membershipId: null, name: "ZZ Somebody" }], noneOfThese: true });
    const list = caseListSchema.parse(await good("ICC1", listDoor, "GET /api/v1/cases?page=1"));
    expect(list.items.map((c) => c.id)).toEqual([caseId]);
    expect(JSON.stringify(list)).not.toMatch(/ZZ/);
    const c = await detail("ICC1", caseId);
    expect(c).toMatchObject({ seat: "ICC", kind: "HARASSMENT" });
    expect(c.people.map((p) => [p.part, p.name])).toEqual([["COMPLAINANT", people.PUPIL.name], ["COMPLAINED_OF", "ZZ Somebody"]]);

    const fileId = await photograph("ICC1");
    expect(fileId).toMatch(/\.(png|jpe?g|webp)$/);
    const sent = await step("ICC1", caseId, { code: "COPY_SENT", at: "2026-12-10T05:35:00.000Z", partyId: c.people[1]!.id, note: "ZZ by hand", fileId });
    expect(sent.status, JSON.stringify(sent.json)).toBeLessThan(300);
    caseWrittenSchema.parse(sent.json);
    expect((await detail("ICC1", caseId)).steps).toMatchObject([{ code: "COPY_SENT", note: "ZZ by hand", fileId, at: "2026-12-10T05:35:00.000Z" }]);

    const before = (await readings(caseId)).length;
    const picture = await ask("ICC2", fileRead, `GET /api/files/${fileId}`, { fileId });
    expect([picture.status, picture.headers.get("content-type")?.startsWith("image/")]).toEqual([200, true]);
    expect(picture.headers.get("cache-control")).toContain("no-store");
    expect((await readings(caseId)).slice(before)).toEqual([{ readerUserId: people.ICC2.user, seat: "ICC", what: "PAPER" }]);
    // No five-minute link for anybody, the member who added it included; and nobody else draws it.
    for (const who of ["ICC1", "HEAD", "OFFICE"] as const) expect([who, (await call(who, linkDoor, `POST /api/v1/files/${fileId}/link`, { fileId })).status]).toEqual([who, 404]);
    for (const who of ["HEAD", "OFFICE", "RAG1", "PLAIN", "OTHER", "OUTSIDE"] as const) expect([who, (await ask(who, fileRead, `GET /api/files/${fileId}`, { fileId })).status]).toEqual([who, 404]);
  });

  it("takes off somebody entered by mistake, whom the answer marked for it, and nobody else", async () => {
    const caseId = await complain("PUPIL", "HARASSMENT");
    await good("ICC1", personDoor, `POST /api/v1/cases/${caseId}/people`, { caseId }, { part: "WITNESS", membershipId: null, typedName: "ZZ Wrong name" });
    const c = await detail("ICC1", caseId);
    expect(c.people.map((p) => [p.part, p.mayGo === true])).toEqual([["COMPLAINANT", false], ["WITNESS", true]]);
    const off = (partyId: string) => call("ICC1", removeDoor, `POST /api/v1/cases/${caseId}/people/${partyId}/remove`, { caseId, partyId }, { reason: "ZZ another person" });
    expect((await off(c.people[0]!.id)).status).toBeGreaterThanOrEqual(400);
    caseWrittenSchema.parse((await off(c.people[1]!.id)).json);
    expect((await detail("ICC1", caseId)).people.map((p) => p.part)).toEqual(["COMPLAINANT"]);
  });

  it("opens the cases of their own committee alone; a member who is named, a member who left, the office and everybody else open nothing", async () => {
    const harassment = await complain("PUPIL", "HARASSMENT", naming("ICC2"));
    const ragging = await complain("OTHER", "RAGGING");
    const statuses = async (caseId: string, who: Who) => [who, (await read(who, caseId)).status, (await orders(who, caseId)).status];
    expect(await statuses(harassment, "ICC1")).toEqual(["ICC1", 200, 200]);
    for (const who of ["ICC2", "RAG1", "HEAD", "OFFICE", "PLAIN", "OUTSIDE"] as const) expect(await statuses(harassment, who)).toEqual([who, 404, 404]);
    // A student's role is turned away at the door, a party to the case or not.
    for (const who of ["PUPIL", "OTHER", "SCHOOLPUPIL"] as const) expect([who, (await read(who, harassment)).status >= 400]).toEqual([who, true]);
    expect(await statuses(ragging, "RAG1")).toEqual(["RAG1", 200, 200]);
    // The principal reads ragging from its first minute.
    expect(await statuses(ragging, "HEAD")).toEqual(["HEAD", 200, 200]);
    for (const who of ["ICC1", "OFFICE", "PLAIN"] as const) expect(await statuses(ragging, who)).toEqual([who, 404, 404]);
    for (const [who, count] of [["ICC2", 0], ["ICC3", 1], ["OFFICE", 0]] as const) expect([who, caseListSchema.parse(await good(who, listDoor, "GET /api/v1/cases?page=1")).items.length]).toEqual([who, count]);

    // The seat that ends: the phone is told no more of it, and the door is shut at once.
    expect((await me("ICC3")).committeeSeats).toEqual(["ICC"]);
    expect(await statuses(harassment, "ICC3")).toEqual(["ICC3", 200, 200]);
    await owner.committeeMember.updateMany({ where: { membershipId: people.ICC3.membership }, data: { leftAt: new Date("2026-12-10T05:59:00Z") } });
    expect((await me("ICC3")).committeeSeats).toEqual([]);
    expect(await statuses(harassment, "ICC3")).toEqual(["ICC3", 404, 404]);
    expect((await step("ICC3", harassment, { code: "NOTE", at: "2026-12-10T05:35:00.000Z", note: "ZZ late" })).status).toBe(404);
  });

  it("the phone is told of the seats apart from the duties; a student and a school hear nothing of them", async () => {
    const icc = await me("ICC1");
    expect([icc.committeeSeats, casesShown("FACULTY", icc.modules, icc.committeeSeats)]).toEqual([["ICC"], true]);
    expect(icc.duties ?? []).not.toContain("ICC");
    const plain = await me("PLAIN");
    expect([plain.committeeSeats, casesShown("DRIVER", plain.modules, plain.committeeSeats)]).toEqual([[], false]);
    const head = await me("HEAD");
    expect(casesShown("PRINCIPAL", head.modules, head.committeeSeats)).toBe(true);
    for (const who of ["PUPIL", "SCHOOLPUPIL"] as const) expect([who, (await me(who)).committeeSeats]).toEqual([who, undefined]);
    // The notice of a new complaint opens the phone's own screen, and says of whom and of what nothing.
    const caseId = await complain("PUPIL", "HARASSMENT");
    const note = await owner.notification.findFirstOrThrow({ where: { userId: people.ICC1.user }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    expect([screenFor(note.url!)?.pathname, screenFor(`/cases/${caseId}`)]).toEqual([expect.stringMatching(/^\/\(app\)\/cases?$/), { pathname: "/(app)/case", params: { caseId } }]);
    expect(JSON.stringify(note)).not.toMatch(/ZZ|HARASS|harass/);
  });
});

describe("the principal, on the phone", () => {
  it("reads the request to keep two people apart, which comes with the committee's proposal, and nothing else, and decides it; the member who proposed it does not", async () => {
    const caseId = await complain("PUPIL", "HARASSMENT", { about: [{ membershipId: null, name: "ZZ Somebody" }], noneOfThese: true });
    const complainant = await party(caseId, "PUPIL");
    await good("ICC1", proposeDoor, `POST /api/v1/cases/${caseId}/orders`, { caseId }, { partyId: complainant, actionCode: "RELIEF_LEAVE", fromOn: "2026-12-11", toOn: "2026-12-20", reasons: "ZZ asked for", note: "" });
    // The phone asks the first door, is told of no such case, and asks the second.
    expect((await read("HEAD", caseId)).status).toBe(404);
    const o = caseOrdersSchema.parse((await orders("HEAD", caseId)).json);
    expect(o).toMatchObject({ reliefOnly: true, asked: [{ partyId: complainant }], items: [{ reasons: "ZZ asked for", actionCode: "RELIEF_LEAVE", state: "PROPOSED" }] });
    const orderId = o.items[0]!.id;
    expect(o.mayDecide).toEqual([orderId]);
    const decide = (who: Who, body: object) => call(who, decideDoor, `POST /api/v1/cases/${caseId}/orders/${orderId}/decide`, { caseId, orderId }, { inNameOf: o.inNameOf[0], reasons: "", fileId: null, ...body });
    expect((await decide("ICC1", { approve: true })).status).toBeGreaterThanOrEqual(400);
    expect((await decide("OFFICE", { approve: true })).status).toBe(404);
    expect((await decide("HEAD", { approve: false })).status).toBeGreaterThanOrEqual(400);
    okSchema.parse(await good("HEAD", decideDoor, `POST /api/v1/cases/${caseId}/orders/${orderId}/decide`, { caseId, orderId }, { approve: true, inNameOf: o.inNameOf[0], reasons: "", fileId: null }));
    expect(caseOrdersSchema.parse((await orders("ICC1", caseId)).json).items).toMatchObject([{ state: "APPROVED", inNameOf: "PRINCIPAL" }]);
  });
});

describe("the two sides, on the phone", () => {
  it("whoever is complained of reads it once the copy is sent, answers once with a photograph, and nobody else does", async () => {
    const caseId = await complain("PUPIL", "HARASSMENT");
    await good("ICC1", personDoor, `POST /api/v1/cases/${caseId}/people`, { caseId }, { part: "COMPLAINED_OF", membershipId: people.PLAIN.membership, typedName: null });
    expect((await own("PLAIN")).items).toEqual([]);
    expect((await step("ICC1", caseId, { code: "COPY_SENT", at: "2026-12-10T05:35:00.000Z", partyId: await party(caseId, "PLAIN") })).status).toBeLessThan(300);
    const [theirs] = (await own("PLAIN")).items;
    expect(theirs).toMatchObject({ id: caseId, part: "COMPLAINED_OF", mayReply: true });
    const reply = (who: Who, fileId: string | null, text = "ZZ I was not there") => call(who, replyDoor, `POST /api/v1/voice/cases/${caseId}/reply`, { caseId }, { text, fileId });
    for (const who of ["OTHER", "OUTSIDE", "PUPIL"] as const) expect([who, (await reply(who, null)).status >= 400]).toEqual([who, true]);
    const after = await reply("PLAIN", await photograph("PLAIN"));
    expect(after.status, JSON.stringify(after.json)).toBeLessThan(300);
    expect(partyCasesSchema.parse(after.json).items[0]).toMatchObject({ mayReply: false });
    // Pressed again it is the same answer; other words are refused, and one answer stands.
    expect((await reply("PLAIN", null)).status).toBe(200);
    expect((await reply("PLAIN", null, "ZZ other words")).status).toBe(409);
    expect((await detail("ICC1", caseId)).steps.filter((s) => s.code === "REPLY")).toMatchObject([{ note: "ZZ I was not there", fileId: expect.any(String) }]);
  });

  it("whoever complained appeals within the days, once", async () => {
    const caseId = await complain("PUPIL", "HARASSMENT", { about: [{ membershipId: null, name: "ZZ Somebody" }], noneOfThese: true });
    await owner.caseFile.update({ where: { id: caseId }, data: { receivedAt: new Date("2026-11-01T06:00:00Z") } });
    for (const [code, at] of [["INQUIRY_ENDED", "2026-12-01"], ["REPORT", "2026-12-03"], ["REPORT_SENT", "2026-12-04"], ["FINDINGS_SERVED", "2026-12-05"]] as const) {
      const r = await step("ICC1", caseId, { code, at: `${at}T06:00:00.000Z` });
      expect(r.status, `${code} ${JSON.stringify(r.json)}`).toBeLessThan(300);
    }
    const [c] = (await own("PUPIL")).items;
    expect(c).toMatchObject({ mayAppeal: true, appealTo: "EXECUTIVE_AUTHORITY" });
    const appeal = (who: Who) => call(who, appealDoor, `POST /api/v1/voice/cases/${caseId}/appeal`, { caseId }, { note: "ZZ a witness was not heard", fileId: null });
    expect((await appeal("OTHER")).status).toBeGreaterThanOrEqual(400);
    expect(partyCasesSchema.parse((await appeal("PUPIL")).json).items[0]).toMatchObject({ mayAppeal: false });
  });

  it("a complaint typed on an old phone, with the name asked to be hidden, still arrives, and asks whom it is about before the committee reads it", async () => {
    const text = "ZZ typed on an old phone, which asks nothing";
    voiceSchema.parse(await good("PUPIL", fileDoor, "POST /api/v1/voice/grievances", {}, { kind: "HARASSMENT", text, anonymousToStaff: true }));
    const [c] = (await own("PUPIL")).items;
    expect(c).toMatchObject({ text, part: "COMPLAINANT" });
    expect(c!.askAbout!.people.map((p) => p.post)).toEqual(expect.arrayContaining(["PRINCIPAL", "COMMITTEE", "OFFICE"]));
    expect((await read("ICC1", c!.id)).status).toBe(404);
    const about = (who: Who, body: object) => call(who, aboutDoor, `POST /api/v1/voice/cases/${c!.id}/about`, { caseId: c!.id }, { membershipIds: [], typedNames: [], noneOfThese: false, ...body });
    expect((await about("PUPIL", {})).status).toBeGreaterThanOrEqual(400);
    expect((await about("OTHER", { noneOfThese: true })).status).toBeGreaterThanOrEqual(400);
    expect(partyCasesSchema.parse((await about("PUPIL", { membershipIds: [people.ICC2.membership] })).json).items[0]).toMatchObject({ askAbout: null });
    expect([(await read("ICC1", c!.id)).status, (await read("ICC2", c!.id)).status]).toEqual([200, 404]);
  });

  it("the form offers staff and students the two kinds with whom to name, and nothing at a school", async () => {
    for (const who of ["PLAIN", "HEAD", "ICC1", "PUPIL"] as const) expect([who, (await own(who)).form?.map((f) => f.kind)]).toEqual([who, ["HARASSMENT", "RAGGING"]]);
    expect((await call("SCHOOLPUPIL", ownDoor, "GET /api/v1/voice/cases")).status === 200 ? (await own("SCHOOLPUPIL")).form : undefined).toBeUndefined();
  });
});

describe("a student's code of conduct and their own notice, on the phone", () => {
  it("is signed once, whatever is pressed, and by a student alone", async () => {
    const codeId = (await owner.conductCode.create({ data: { schoolId: ids.college!, version: 1, firstDay: "2026-07-01", text: "ZZ the rules of the college, in words.", createdByUserId: people.OFFICE.user }, select: { id: true } })).id;
    const code = async (who: Who) => conductSchema.parse(await good(who, conductDoor, "GET /api/v1/conduct"));
    expect(await code("PUPIL")).toMatchObject({ current: { id: codeId, version: 1 }, mine: null, mustSign: true });
    const sign = (who: Who) => call(who, signDoor, "POST /api/v1/conduct/sign", {}, { codeId });
    for (const who of ["PLAIN", "OFFICE", "SCHOOLPUPIL"] as const) expect([who, (await sign(who)).status >= 400]).toEqual([who, true]);
    for (let i = 0; i < 2; i++) okSchema.parse((await sign("PUPIL")).json);
    expect(await owner.conductDeclaration.count({ where: { codeId } })).toBe(1);
    expect(await code("PUPIL")).toMatchObject({ mine: { signedOn: "2026-12-10", how: "APP" }, mustSign: false });
    expect((await code("OTHER")).mustSign).toBe(true);
  });

  it("reads a notice about themselves and replies; another student sees nothing of it", async () => {
    const opened = caseWrittenSchema.parse(await good("OFFICE", openMatterDoor, "POST /api/v1/cases/discipline", {}, { studentMembershipId: people.PUPIL.membership, charge: "ZZ is said to have broken a window", incidentId: null, incidentOn: null }));
    const mine = async (who: Who) => partyCasesSchema.parse(await good(who, matterDoor, "GET /api/v1/cases/discipline/mine")).items;
    expect(await mine("PUPIL")).toEqual([]);
    const notice = await step("OFFICE", opened.id!, { code: "SHOW_CAUSE", at: "2026-12-10T05:50:00.000Z", note: "ZZ answer this" });
    expect(notice.status, JSON.stringify(notice.json)).toBeLessThan(300);
    expect(await mine("PUPIL")).toMatchObject([{ text: "ZZ is said to have broken a window", mayReply: true, steps: [{ code: "SHOW_CAUSE", note: "ZZ answer this" }] }]);
    expect(await mine("OTHER")).toEqual([]);
    const reply = (who: Who) => call(who, matterReplyDoor, `POST /api/v1/cases/discipline/${opened.id}/reply`, { caseId: opened.id }, { text: "ZZ it was not me", fileId: null });
    expect((await reply("OTHER")).status).toBeGreaterThanOrEqual(400);
    okSchema.parse((await reply("PUPIL")).json);
    expect((await mine("PUPIL"))[0]!.steps.map((s) => s.code)).toEqual(["SHOW_CAUSE", "ANSWER"]);
    // It stands on the student's page and not among the cases of a committee.
    expect(screenFor("/student/conduct")).toEqual({ pathname: "/(app)/conduct" });
    expect((await own("PUPIL")).items).toEqual([]);
  });
});
