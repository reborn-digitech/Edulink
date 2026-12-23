/**
 * WHAT THE PHONE'S TWO SCREENS OF A COLLEGE'S APPROVALS ASK OF THE SERVER (24 December 2026): "Points I answer" for
 * every staff role, and "Approvals" for the office, the quality coordinator and the principal. The phone's own suite,
 * apps/mobile/test/screens/approvals.test.tsx, stands on made-up answers; here the real doors give them, asked in the
 * phone's order and read with the schemas the phone reads them with:
 *
 *   - whoever is named, whatever their staff role: the list, the letter's file, a photograph of their own through the
 *     upload door, the reply; and the same reply sent twice, or after the answer was lost, changes nothing;
 *     (the upload door and the door that opens a file named none of the college's own roles until this piece);
 *   - the notice of a point opens the phone's screen, and the menu line stands in every staff role;
 *   - a member of staff who is not named, a support worker, a student, another college and a school get nothing.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are written and read back by the
 * owner. The clock stands on 10 March 2027. ZZ colleges and a ZZ school of this suite's own, removed by their ids.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { approvalSchema, approvalsSchema, fileLinkSchema, myPointSchema, myPointsSchema, pointsAddSchema, pointsSchema, uploadResultSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { db } from "@/lib/db";
import { addPoints, markPointSent } from "@/lib/approval-points";
import { deleteStoredFile } from "@/lib/storage";
import { MENU, menuFor } from "../../mobile/src/lib/nav";
import { screenFor } from "../../mobile/src/lib/links";
import { GET as registerDoor } from "@/app/api/v1/approvals/route";
import { GET as letterDoor } from "@/app/api/v1/approvals/[approvalId]/route";
import { GET as pointsDoor } from "@/app/api/v1/approvals/points/route";
import { GET as mineDoor } from "@/app/api/v1/my-points/route";
import { POST as replyDoor } from "@/app/api/v1/my-points/[pointId]/reply/route";
import { POST as uploadDoor } from "@/app/api/v1/uploads/route";
import { POST as linkDoor } from "@/app/api/v1/files/[fileId]/link/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-pocket-${who.toLowerCase()}-${STAMP}@test.invalid`;
const STAFF = ["ADMIN", "PRINCIPAL", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "DRIVER", "LIBRARIAN", "WARDEN"] as const;
const DESKS = ["ADMIN", "PRINCIPAL", "IQAC"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const people: Record<string, { user: string; membership: string; school: string; role: string }> = {};
const users: string[] = [];
const schools: string[] = [];
const stored: string[] = [];
const ids: Record<string, string> = {};

async function person(who: string, role: string, school: string): Promise<void> {
  const user = await owner.user.create({ data: { name: `ZZ Gap Pocket ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } });
  users.push(user.id);
  const m = await owner.membership.create({ data: { userId: user.id, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2025-06-15T00:00:00Z") }, select: { id: true } });
  people[who] = { user: user.id, membership: m.id, school: ids[school]!, role };
}
async function as(who: string, route?: string): Promise<ActiveContext> {
  const p = people[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who}`);
  if (route) __setHeaders({ "x-edulink-route": route });
  return session;
}
type Handler = (r: Request, c: { params: Promise<never> }) => Promise<Response>;
/** A door asked as this person, the role gate reading the same path. */
async function call(who: string, handler: unknown, method: "GET" | "POST", path: string, params: object = {}, body?: object | FormData): Promise<{ status: number; json: unknown }> {
  await as(who, `${method} ${path.split("?")[0]}`);
  const init: RequestInit = body instanceof FormData ? { method, body } : { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) };
  const res = await (handler as Handler)(new Request(`http://localhost${path}`, init), { params: Promise.resolve(params as never) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const mine = async (who: string) => call(who, mineDoor, "GET", "/api/v1/my-points");
const reply = async (who: string, pointId: string, body: object) => call(who, replyDoor, "POST", `/api/v1/my-points/${pointId}/reply`, { pointId }, body);
const link = async (who: string, fileId: string) => call(who, linkDoor, "POST", `/api/v1/files/${fileId}/link`, { fileId });
/** A photograph as the phone sends one: multipart, to the upload door. */
async function photograph(who: string): Promise<string> {
  const form = new FormData();
  form.append("file", new File([PNG], "ZZ permit.png", { type: "image/png" }));
  const res = await call(who, uploadDoor, "POST", "/api/v1/uploads", {}, form);
  expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
  const { fileId } = uploadResultSchema.parse(res.json);
  stored.push(fileId);
  return fileId;
}
const point = async (text: string, named: string | null) => (await addPoints(await as("ADMIN"), pointsAddSchema.parse({ approvalId: ids.letter, kind: "DEFICIENCY", texts: [text], receivedOn: "2027-03-01", dueOn: "2027-03-16", ownerMembershipId: named ? people[named]!.membership : null }))).ids[0]!;
const row = (id: string) => owner.collegeApprovalPoint.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-10T06:00:00Z") });
  for (const [key, kind] of [["college", "COLLEGE"], ["other", "AUTONOMOUS_COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap pocket ${key} ${STAMP}`, slug: `zz-gap-pocket-${key}-${STAMP}`, code: `ZGK${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
  }
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT", "TRANSPORT", "LIBRARY", "HOSTEL"].flatMap((module) => ["college", "other"].map((s) => ({ schoolId: ids[s]!, module }))) });
  await owner.schoolModule.createMany({ data: [{ schoolId: ids.school!, module: "TRANSPORT" }] });
  for (const role of STAFF) await person(role, role, "college");
  await person("notNamed", "DRIVER", "college");
  await person("support", "SUPPORT", "college");
  await person("student", "STUDENT", "college");
  await person("otherAdmin", "ADMIN", "other");
  await person("otherDriver", "DRIVER", "other");
  await person("schoolAdmin", "ADMIN", "school");
  await person("schoolDriver", "DRIVER", "school");
  ids.letterFile = (await owner.iqacFile.create({ data: { schoolId: ids.college!, fileId: `${randomUUID()}.pdf`, title: "ZZ paper", purpose: "APPROVAL", uploadedByUserId: people.ADMIN!.user, uploadedByMembershipId: people.ADMIN!.membership }, select: { fileId: true } })).fileId;
  ids.letter = (await owner.collegeApproval.create({ data: { schoolId: ids.college!, kind: "COUNCIL_YEARLY", body: "AICTE", state: "GRANTED", letterNumber: "ZZ/pocket/1", letterDate: "2027-02-27", validUntil: "2027-04-30", fileId: ids.letterFile, createdByUserId: people.ADMIN!.user }, select: { id: true } })).id;
}, 60_000);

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

describe("points I answer, from the phone", () => {
  it("runs as the application's role, under row security", async () => {
    const [who] = await db.$queryRaw<{ name: string }[]>`SELECT current_user::text AS name`;
    if (ENV.appUser) expect(who!.name).toBe(ENV.appUser);
  });

  it.each(STAFF)("%s: the notice opens the screen, the letter opens, a photograph of their own goes with the reply, and the reply sent again changes nothing", async (role) => {
    const id = await point(`ZZ pocket asks ${role}`, role);
    const note = await owner.notification.findFirstOrThrow({ where: { userId: people[role]!.user } });
    expect(screenFor(note.url!)).toEqual({ pathname: "/(app)/my-points" });
    const modules = ["ACADEMICS"];
    expect(menuFor(role, modules).flatMap((g) => g.items).filter((i) => i.screen === "/(app)/my-points")).toHaveLength(1);

    const list = await mine(role);
    expect(list.status).toBe(200);
    const asked = myPointsSchema.parse(list.json).items;
    expect(asked.map((p) => p.text)).toEqual([`ZZ pocket asks ${role}`]);
    expect(asked[0]).toMatchObject({ daysLeft: 6, canReply: true, reply: "", letter: { fileId: ids.letterFile } });

    const opened = await link(role, ids.letterFile!);
    expect(opened.status, JSON.stringify(opened.json)).toBe(200);
    expect(fileLinkSchema.parse(opened.json).url).toContain(ids.letterFile);

    const fileId = await photograph(role);
    const body = { reply: "ZZ it was put right in May", lastReply: "", replyFileId: fileId };
    const first = await reply(role, id, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(myPointSchema.parse(first.json)).toMatchObject({ reply: body.reply, replyFileId: fileId, canReply: true });
    const before = await row(id);
    const audits = () => owner.auditLog.count({ where: { schoolId: ids.college!, actorUserId: people[role]!.user } });
    const count = await audits();
    // The answer was lost on the way and the phone sends the very same words, the same upload and the same last reply.
    const again = await reply(role, id, body);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await row(id)).toEqual(before);
    expect(await audits()).toBe(count);
    expect((await link(role, fileId)).status).toBe(200);
  }, 30_000);

  it("words over a reply changed elsewhere are refused until its new words have been read; another's upload is no paper", async () => {
    const id = await point("ZZ pocket two hands", "HOD");
    expect((await reply("HOD", id, { reply: "ZZ from the web", lastReply: "" })).status).toBe(200);
    expect((await reply("HOD", id, { reply: "ZZ from the phone", lastReply: "" })).status).toBe(409);
    expect((await row(id)).reply).toBe("ZZ from the web");
    const now = myPointsSchema.parse((await mine("HOD")).json).items.find((p) => p.id === id)!;
    expect((await reply("HOD", id, { reply: "ZZ from the phone", lastReply: now.reply })).status).toBe(200);
    const theirs = await photograph("WARDEN");
    expect((await reply("HOD", id, { reply: "ZZ with a paper", lastReply: "ZZ from the phone", replyFileId: theirs })).status).toBe(422);
    expect(await row(id)).toMatchObject({ reply: "ZZ from the phone", replyFileId: null });
  });

  it("once the office has sent it the phone may no longer change it", async () => {
    const id = await point("ZZ pocket sent", "TPO");
    await reply("TPO", id, { reply: "ZZ final words", lastReply: "" });
    await markPointSent(await as("ADMIN"), id, { sentOn: "2027-03-10" });
    expect(myPointsSchema.parse((await mine("TPO")).json).items.find((p) => p.id === id)).toMatchObject({ canReply: false, sentOn: "2027-03-10" });
    expect((await reply("TPO", id, { reply: "ZZ second thoughts", lastReply: "ZZ final words" })).status).toBe(409);
  });

  it("a driver who is not named, support staff, a student, another college and a school reach neither the point nor its letter", async () => {
    const id = await point("ZZ pocket not yours", "DRIVER");
    for (const who of ["notNamed", "otherDriver"]) {
      expect(myPointsSchema.parse((await mine(who)).json).items, who).toEqual([]);
      expect((await reply(who, id, { reply: "ZZ me too", lastReply: "" })).status, who).toBe(404);
      expect((await link(who, ids.letterFile!)).status, who).toBeGreaterThanOrEqual(403);
    }
    // At a school the doors are not there at all.
    for (const [who, status] of [["support", 403], ["student", 403], ["schoolDriver", 404], ["schoolAdmin", 404]] as const) {
      expect((await mine(who)).status, who).toBe(status);
      expect((await reply(who, id, { reply: "ZZ me too", lastReply: "" })).status, who).toBe(status);
    }
    // Support staff keep their payslips and their own account, and gain neither door of the files.
    for (const [handler, path] of [[uploadDoor, "/api/v1/uploads"], [linkDoor, `/api/v1/files/${ids.letterFile}/link`]] as const) expect((await call("support", handler, "POST", path, { fileId: ids.letterFile })).status, path).toBe(403);
    expect((await row(id)).reply).toBe("");
    // The line is off the menu wherever the door says no.
    for (const role of Object.keys(MENU) as (keyof typeof MENU)[]) {
      expect(menuFor(role, ["TRANSPORT", "LIBRARY", "HOSTEL"]).flatMap((g) => g.items).some((i) => i.screen === "/(app)/my-points"), `${role} at a school`).toBe(false);
      if (!STAFF.includes(role as never)) expect(MENU[role].some((i) => i.screen === "/(app)/my-points"), role).toBe(false);
    }
  });
});

describe("the approvals, from the phone", () => {
  it("the office, the coordinator and the principal read the register, one letter, all open points and that letter's; nobody else", async () => {
    const loose = await point("ZZ pocket nobody named", null);
    for (const who of [...STAFF, "support", "student", "otherAdmin", "schoolAdmin"]) {
      const register = await call(who, registerDoor, "GET", "/api/v1/approvals");
      const one = await call(who, letterDoor, "GET", `/api/v1/approvals/${ids.letter}`, { approvalId: ids.letter });
      // As the phone asks: the first page of all, and of the one letter.
      const all = await call(who, pointsDoor, "GET", "/api/v1/approvals/points?page=1");
      const its = await call(who, pointsDoor, "GET", `/api/v1/approvals/points?page=1&approvalId=${ids.letter}`);
      if (DESKS.includes(who)) {
        const running = approvalsSchema.parse(register.json).running;
        expect(running.map((r) => [r.letterId, r.daysLeft]), who).toContainEqual([ids.letter, 51]);
        expect(approvalSchema.parse(one.json)).toMatchObject({ letterNumber: "ZZ/pocket/1", fileId: ids.letterFile });
        expect(approvalSchema.parse(one.json).openPoints).toBeGreaterThan(0);
        const items = pointsSchema.parse(all.json);
        expect(items.items.find((p) => p.id === loose), who).toMatchObject({ ownerName: null, parent: { of: "APPROVAL", id: ids.letter } });
        expect(items.total).toBe(items.items.length);
        expect(pointsSchema.parse(its.json).items.length).toBe(items.items.length);
        expect((await link(who, ids.letterFile!)).status, who).toBe(200);
        expect(menuFor(who as never, ["ACADEMICS"]).flatMap((g) => g.items).some((i) => i.screen === "/(app)/approvals"), who).toBe(true);
      } else if (who === "otherAdmin") {
        expect(approvalsSchema.parse(register.json).running).toEqual([]);
        expect(one.status).toBe(404);
        expect(pointsSchema.parse(all.json).items).toEqual([]);
        expect(JSON.stringify(its.json)).not.toContain("ZZ pocket");
      } else {
        const none = who === "schoolAdmin" ? 404 : 403;
        expect([register.status, one.status, all.status, its.status], who).toEqual([none, none, none, none]);
      }
    }
  }, 60_000);
});
