/**
 * THE POINTS UNDER A LETTER, A RETURN OR A VISIT, and the page of whoever is named on one (24 December 2026; the
 * approvals paper, section 8, cases 11 to 14).
 *
 *   case 11   NAAC asks on 5 January 2027: the form offers 20 January; "Asked again" opens the second attempt;
 *   case 12   a show-cause notice of 1 February 2027 offers 3 March 2027;
 *   case 13   a lecturer named on one point opens it and its letter and nothing else, and loses both when another is
 *             named or they leave; every staff role can be named, a driver too; another college's letter is "not found";
 *             a school has no menu line and is refused at every door;
 *   case 14   a reply citing a file its writer has not just uploaded is refused.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are written and read back by the
 * owner. The clock stands on 10 March 2027, so that the paper's own days are past. Two ZZ colleges and a ZZ school of
 * this suite's own, removed by their ids.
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

import * as React from "react";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { pointsAddSchema, pointsQuerySchema, type PointsAdd } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { db } from "@/lib/db";
import { ENDPOINTS } from "@/lib/api-catalog";
import { authorizeFileRead } from "@/lib/files";
import { gateRequest } from "@/lib/role-gate";
import { NAV } from "@/lib/nav";
import { enabledModules } from "@/lib/modules";
import { recordStaffLeaving } from "@/lib/staff-leaving";
import { readStoredFile } from "@/lib/storage";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import * as points from "@/lib/approval-points";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TODAY = "2027-03-10";
const MAIL = (who: string) => `zz-gap-points-${who.toLowerCase()}-${STAMP}@test.invalid`;
const STAFF = ["ADMIN", "PRINCIPAL", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "DRIVER", "LIBRARIAN", "WARDEN"] as const;
type Person = { user: string; membership: string; school: string; role: string };
const people: Record<string, Person> = {};
const users: string[] = [];
const schools: string[] = [];
const ids: Record<string, string> = {};
const SECRET = "ZZ the hospital has eighty beds";

async function person(who: string, role: string, school: string): Promise<void> {
  const user = await owner.user.create({ data: { name: `ZZ Gap Points ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } });
  users.push(user.id);
  const m = await owner.membership.create({ data: { userId: user.id, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2025-06-15T00:00:00Z") }, select: { id: true } });
  people[who] = { user: user.id, membership: m.id, school: ids[school]!, role };
}
/** Signed in as this person, on this page or door. */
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
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const add = async (texts: string[], over: Partial<PointsAdd> = {}, who = "ADMIN") => points.addPoints(await as(who), pointsAddSchema.parse({ approvalId: ids.letter, kind: "QUESTION", texts, receivedOn: "2027-01-05", dueOn: "2027-01-20", ...over }));
const one = async (text: string, over: Partial<PointsAdd> = {}) => (await add([text], over)).ids[0]!;
const row = (id: string) => owner.collegeApprovalPoint.findUniqueOrThrow({ where: { id } });
const upload = async (who: string, fileId = `${randomUUID()}.pdf`) => {
  await owner.uploadTicket.create({ data: { userId: people[who]!.user, fileId, mime: "application/pdf", size: 10 } });
  return fileId;
};
const paperOf = async (purpose: string, by: string, school = "college") => (await owner.iqacFile.create({ data: { schoolId: ids[school]!, fileId: `${randomUUID()}.pdf`, title: "ZZ paper", purpose, uploadedByUserId: people[by]!.user, uploadedByMembershipId: people[by]!.membership }, select: { fileId: true } })).fileId;
const letter = async (key: string, school: string, over: object = {}) => {
  ids[`${key}File`] = await paperOf("APPROVAL", school === "college" ? "ADMIN" : "otherAdmin", school);
  ids[key] = (await owner.collegeApproval.create({ data: { schoolId: ids[school]!, kind: "COUNCIL_YEARLY", body: "AICTE", state: "GRANTED", letterNumber: `ZZ/${key}/1`, letterDate: "2027-01-04", fileId: ids[`${key}File`], createdByUserId: people[school === "college" ? "ADMIN" : "otherAdmin"]!.user, ...over }, select: { id: true } })).id;
};
const notices = (who: string) => owner.notification.findMany({ where: { userId: people[who]!.user }, orderBy: { createdAt: "asc" } });

/** A door called by its own route file, the gate reading the same path. */
const HANDLERS = {
  list: () => import("@/app/api/v1/approvals/points/route"),
  one: () => import("@/app/api/v1/approvals/points/[pointId]/route"),
  sent: () => import("@/app/api/v1/approvals/points/[pointId]/sent/route"),
  close: () => import("@/app/api/v1/approvals/points/[pointId]/close/route"),
  paper: () => import("@/app/api/v1/approvals/points/paper/route"),
  mine: () => import("@/app/api/v1/my-points/route"),
  reply: () => import("@/app/api/v1/my-points/[pointId]/reply/route"),
};
async function call(who: string, method: "GET" | "POST", path: string, body?: object): Promise<{ status: number; json: Record<string, unknown> | null; res: Response }> {
  const id = /points\/([^/?]+)(\/|$)/.exec(path)?.[1] ?? "";
  const at = path.split("?")[0]!;
  const which = at.endsWith("/reply") ? "reply" : at.endsWith("my-points") ? "mine" : at.endsWith("/paper") ? "paper" : at.endsWith("/sent") ? "sent" : at.endsWith("/close") ? "close" : at.endsWith("approvals/points") ? "list" : "one";
  await as(who, `${method} ${at}`);
  const handler = ((await HANDLERS[which]()) as Record<string, (r: Request, c: unknown) => Promise<Response>>)[method]!;
  const res = await handler(new Request(`http://localhost${path}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ pointId: id }) });
  return { status: res.status, json: res.headers.get("content-type")?.includes("json") ? ((await res.clone().json()) as Record<string, unknown>) : null, res };
}
const doorsOf = (id: string): [string, "GET" | "POST", string, object?][] => [
  ["list", "GET", "/api/v1/approvals/points"],
  ["add", "POST", "/api/v1/approvals/points", { approvalId: ids.letter, kind: "QUESTION", texts: ["ZZ asked"], receivedOn: "2027-01-05" }],
  ["paper", "GET", `/api/v1/approvals/points/paper?approvalId=${ids.letter}`],
  ["change", "POST", `/api/v1/approvals/points/${id}`, { dueOn: "2027-01-25" }],
  ["sent", "POST", `/api/v1/approvals/points/${id}/sent`, { sentOn: TODAY }],
  ["close", "POST", `/api/v1/approvals/points/${id}/close`, { result: "ACCEPTED", closedOn: TODAY }],
];
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(ToastProvider, null, node));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T06:00:00Z`) });
  for (const [key, kind] of [["college", "COLLEGE"], ["other", "AUTONOMOUS_COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap points ${key} ${STAMP}`, slug: `zz-gap-points-${key}-${STAMP}`, code: `ZGP${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
  }
  const modules = ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT", "TRANSPORT", "LIBRARY", "HOSTEL"];
  await owner.schoolModule.createMany({ data: [...["college", "other"].flatMap((s) => modules.map((module) => ({ schoolId: ids[s]!, module }))), ...["TRANSPORT", "LIBRARY"].map((module) => ({ schoolId: ids.school!, module }))] });
  for (const role of STAFF) await person(role, role, "college");
  for (const who of ["leaver", "second"]) await person(who, "FACULTY", "college");
  await person("support", "SUPPORT", "college");
  await person("student", "STUDENT", "college");
  await person("otherAdmin", "ADMIN", "other");
  await person("otherDriver", "DRIVER", "other");
  await person("schoolAdmin", "ADMIN", "school");
  await person("schoolDriver", "DRIVER", "school");
  await letter("letter", "college");
  await letter("letter2", "college", { kind: "COUNCIL_FIRST", body: "NMC", title: "ZZ second letter" });
  await letter("theirs", "other");
  ids.filing = (await owner.collegeFiling.create({ data: { schoolId: ids.college!, kind: "SSR", year: 2026, format: "CSV", body: "x", hash: "x" }, select: { id: true } })).id;
  ids.visit = (await owner.peerTeamVisit.create({ data: { schoolId: ids.college!, framework: "NBA", year: 2026, title: "ZZ NBA visit", fromDate: "2027-02-01", toDate: "2027-02-03", createdByUserId: people.ADMIN!.user }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
}, 60_000);

describe("the last day, and asked again", () => {
  it("case 11 and 12: 20 January for NAAC's question of 5 January, 3 March for a show-cause notice of 1 February", async () => {
    expect(points.lastDaysFor("QUESTION", "NAAC", "2027-01-05")).toBe("2027-01-20");
    expect(points.lastDaysFor("SHOW_CAUSE", "AICTE", "2027-02-01")).toBe("2027-03-03");
    expect(points.lastDaysFor("QUESTION", "AICTE", "2027-01-05")).toBeNull();
    // The form knows who asks: a self-study report is NAAC's, an NBA visit is not.
    const parents = await points.pointParents(await as("ADMIN"));
    expect(parents.filings.find((f) => f.value === `filingId:${ids.filing}`)).toMatchObject({ asker: "NAAC" });
    expect(parents.visits.find((v) => v.value === `visitId:${ids.visit}`)).toMatchObject({ asker: null, label: "ZZ NBA visit" });
    expect(parents.letters.map((l) => l.value)).not.toContain(`approvalId:${ids.theirs}`);
  });

  it("a letter with neither a number nor a date is named by its session and where it stands; one with either is not", async () => {
    const yearly = { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", createdByUserId: people.ADMIN!.user, schoolId: ids.college! };
    const made = await Promise.all([
      owner.collegeApproval.create({ data: { ...yearly, state: "PLANNED", fromSession: 2027, toSession: 2027 }, select: { id: true } }),
      owner.collegeApproval.create({ data: { ...yearly, state: "GRANTED", fromSession: 2026, toSession: 2028 }, select: { id: true } }),
      owner.collegeApproval.create({ data: { ...yearly, state: "GRANTED", fromSession: 2025 }, select: { id: true } }),
      owner.collegeApproval.create({ data: { ...yearly, state: "GRANTED", fromSession: 2026, toSession: 2026, letterNumber: "ZZ/AFF/26", letterDate: "2026-06-30" }, select: { id: true } }),
    ]);
    try {
      const { letters } = await points.pointParents(await as("ADMIN"));
      expect(made.map((m) => letters.find((l) => l.value === `approvalId:${m.id}`)?.label)).toEqual([
        "University's yearly affiliation · Session 2027-28 · Planned",
        "University's yearly affiliation · Sessions 2026-27 to 2028-29 · Granted",
        "University's yearly affiliation · From session 2025-26 until ended · Granted",
        "University's yearly affiliation · ZZ/AFF/26 · 30/06/2026",
      ]);
    } finally {
      await owner.collegeApproval.deleteMany({ where: { id: { in: made.map((m) => m.id) } } });
    }
  });

  it("case 11: 'Asked again' closes the question with its reply and opens the second attempt for the same person", async () => {
    const id = await one("ZZ how many books", { approvalId: null, filingId: ids.filing, ownerMembershipId: people.LIBRARIAN!.membership });
    await points.replyToPoint(await as("LIBRARIAN"), id, { reply: "ZZ nine thousand" });
    await points.markPointSent(await as("IQAC"), id, { sentOn: "2027-01-18" });
    // The next attempt's words are asked for.
    expect(await refusal(points.closePoint(await as("ADMIN"), id, { result: "ASKED_AGAIN", closedOn: "2027-02-02", next: null }))).toBe("approvalPoints.refuseNext");
    const next = await points.closePoint(await as("ADMIN"), id, { result: "ASKED_AGAIN", closedOn: "2027-02-02", next: { text: "ZZ how many are printed", receivedOn: "2027-02-02", dueOn: "2027-02-17" } });
    expect(next).toMatchObject({ attempt: 2, text: "ZZ how many are printed", dueOn: "2027-02-17", reply: "", kind: "QUESTION", ownerMembershipId: people.LIBRARIAN!.membership, parent: { of: "FILING", id: ids.filing } });
    expect(await row(id)).toMatchObject({ result: "ASKED_AGAIN", closedOn: "2027-02-02", reply: "ZZ nine thousand", sentOn: "2027-01-18" });
    // Pressed twice: one second attempt, not two.
    await points.closePoint(await as("ADMIN"), id, { result: "ASKED_AGAIN", closedOn: "2027-02-02", next: { text: "ZZ how many are printed", receivedOn: "2027-02-02", dueOn: "2027-02-17" } });
    expect(await owner.collegeApprovalPoint.count({ where: { followsId: id } })).toBe(1);
    const detail = await points.pointDetail(await as("PRINCIPAL"), next.id);
    expect(detail).toMatchObject({ canWrite: false, asker: "NAAC", nextId: null });
    expect(detail.earlier.map((e) => [e.id, e.attempt, e.reply])).toEqual([[id, 1, "ZZ nine thousand"]]);
    expect((await points.pointDetail(await as("ADMIN"), id)).nextId).toBe(next.id);
    // The one before is closed: nobody writes on it, and its last answer cannot become another.
    expect(await refusal(points.replyToPoint(await as("LIBRARIAN"), id, { reply: "ZZ late" }))).toBe("access.entryNotFound");
    expect(await refusal(points.closePoint(await as("ADMIN"), id, { result: "ACCEPTED", closedOn: "2027-02-02", next: null }))).toBe("approvalPoints.refuseClosed");
    expect(await refusal(points.changePoint(await as("ADMIN"), id, { text: "ZZ other words" }))).toBe("approvalPoints.refuseClosed");
  });
});

describe("adding points", () => {
  it("twenty lines make twenty points; the same lines again make none; the person named hears once, with no word of them", async () => {
    const texts = Array.from({ length: 20 }, (_, i) => `${SECRET} ${i + 1}`);
    const over = { approvalId: ids.letter2, kind: "DEFICIENCY" as const, ownerMembershipId: people.HOD!.membership };
    const before = (await notices("HOD")).length;
    expect(await add(texts, over)).toMatchObject({ added: 20, standing: 0 });
    expect(await add(texts, over)).toMatchObject({ added: 0, standing: 20 });
    expect(await owner.collegeApprovalPoint.count({ where: { approvalId: ids.letter2 } })).toBe(20);
    const told = (await notices("HOD")).slice(before);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ url: "/staff/points", schoolId: ids.college });
    expect(JSON.stringify(told)).toContain("20");
    expect(JSON.stringify(told)).not.toContain("beds");
    const log = await owner.auditLog.findMany({ where: { schoolId: ids.college, action: { startsWith: "approval.point." } } });
    expect(log.length).toBeGreaterThanOrEqual(20);
    expect(JSON.stringify(log)).not.toContain("beds");
  });

  it("two presses at one moment make one point", async () => {
    const ctx = await as("ADMIN");
    const input = pointsAddSchema.parse({ approvalId: ids.letter, kind: "CONDITION", texts: ["ZZ at one moment"], receivedOn: "2027-01-05" });
    const both = await Promise.all([points.addPoints(ctx, input), points.addPoints(ctx, input)]);
    expect(both.map((b) => b.added).sort()).toEqual([0, 1]);
    expect(await owner.collegeApprovalPoint.count({ where: { schoolId: ids.college, text: "ZZ at one moment" } })).toBe(1);
  });

  it("exactly one parent, the college's own and not taken back; real days in their order; a person who can sign in", async () => {
    const at = (over: object) => ({ kind: "CONDITION", texts: ["ZZ point"], receivedOn: "2027-01-05", dueOn: null, ownerMembershipId: null, approvalId: null, filingId: null, visitId: null, ...over }) as PointsAdd;
    const add1 = async (over: object) => refusal(points.addPoints(await as("ADMIN"), at(over)));
    expect(await add1({})).toBe("approvalPoints.refuseParent");
    expect(await add1({ approvalId: ids.letter, visitId: ids.visit })).toBe("approvalPoints.refuseParent");
    expect(await add1({ approvalId: ids.theirs })).toBe("approvalPoints.refuseParent");
    await owner.collegeApproval.update({ where: { id: ids.letter2 }, data: { state: "WITHDRAWN" } });
    expect(await add1({ approvalId: ids.letter2 })).toBe("approvalPoints.refuseParent");
    await owner.collegeApproval.update({ where: { id: ids.letter2 }, data: { state: "GRANTED" } });
    expect(await add1({ approvalId: ids.letter, receivedOn: "2027-03-11" })).toBe("approvalPoints.refuseFuture");
    expect(await add1({ approvalId: ids.letter, dueOn: "2027-01-04" })).toBe("approvalPoints.refuseOrder");
    for (const who of ["support", "student", "otherAdmin"]) expect(await add1({ approvalId: ids.letter, ownerMembershipId: people[who]!.membership }), who).toBe("approvalPoints.refusePerson");
    expect(await owner.collegeApprovalPoint.count({ where: { schoolId: ids.college, text: "ZZ point" } })).toBe(0);
    // The library called with two parents in one object, as another piece might by mistake.
    expect(await refusal(db.$tenantTransaction((tx) => points.createPoint(tx as never, { schoolId: ids.college!, userId: people.ADMIN!.user }, { approvalId: ids.letter!, visitId: ids.visit! } as never, { kind: "INSPECTION", text: "ZZ two", receivedOn: "2027-01-05", dueOn: null, ownerMembershipId: null })))).toBe("approvalPoints.refuseParent");
  });

  it("a visit called off is not offered and takes no point; what was asked of it before is still asked again", async () => {
    const off = (await owner.peerTeamVisit.create({ data: { schoolId: ids.college!, framework: "NBA", year: 2026, title: "ZZ called off", fromDate: "2027-04-12", toDate: "2027-04-14", createdByUserId: people.ADMIN!.user }, select: { id: true } })).id;
    const offered = async (also?: object) => (await points.pointParents(await as("ADMIN"), also)).visits.map((v) => v.value);
    expect(await offered()).toContain(`visitId:${off}`);
    const asked = await one("ZZ the lift's licence", { approvalId: null, visitId: off, ownerMembershipId: people.LIBRARIAN!.membership });
    await owner.peerTeamVisit.update({ where: { id: off }, data: { status: "CANCELLED", cancelledReason: "ZZ put off" } });
    expect(await offered()).not.toContain(`visitId:${off}`);
    expect(await offered({ visitId: off })).not.toContain(`visitId:${off}`);
    // The point says that its visit is off, wherever it is read.
    expect((await points.listPoints(await as("ADMIN"), pointsQuerySchema.parse({ visitId: off }))).items.map((p) => p.parent.label)).toEqual(["ZZ called off · Called off"]);
    expect(await offered({ visitId: ids.visit })).toContain(`visitId:${ids.visit}`);
    expect(await refusal(add(["ZZ another"], { approvalId: null, visitId: off }))).toBe("approvalPoints.refuseParent");
    await points.replyToPoint(await as("LIBRARIAN"), asked, { reply: "ZZ renewed" });
    await points.markPointSent(await as("ADMIN"), asked, { sentOn: "2027-01-18" });
    const next = { text: "ZZ until which day", receivedOn: "2027-02-02", dueOn: "2027-02-17" };
    expect(await points.closePoint(await as("ADMIN"), asked, { result: "ASKED_AGAIN", closedOn: "2027-02-02", next })).toMatchObject({ attempt: 2, parent: { of: "VISIT", id: off } });
  });

  it("norms and inspections: createPoint in their own transaction, pointsOf the nearest last day first", async () => {
    await as("ADMIN");
    const make = (text: string, dueOn: string | null) => db.$tenantTransaction((tx) => points.createPoint(tx as never, { schoolId: ids.college!, userId: people.ADMIN!.user }, { visitId: ids.visit! }, { kind: "INSPECTION", text, receivedOn: "2027-02-04", dueOn, ownerMembershipId: null }));
    const c = await make("ZZ none", null);
    const a = await make("ZZ later", "2027-04-01");
    const b = await make("ZZ sooner", "2027-03-20");
    expect((await points.pointsOf(ids.college!, { visitId: ids.visit! })).map((p) => p.id)).toEqual([b.id, a.id, c.id]);
  });
});

describe("case 13: the person named", () => {
  it("a lecturer opens the point that names them and its letter, and neither the list, nor the next point, nor another letter", async () => {
    const mine = await one(`${SECRET} for the lecturer`, { ownerMembershipId: people.FACULTY!.membership });
    const next = await one("ZZ the next point");
    const got = await call("FACULTY", "GET", "/api/v1/my-points");
    expect(got.status).toBe(200);
    expect(got.json!.items).toMatchObject([{ id: mine, canReply: true, daysLeft: -49, letter: { fileId: ids.letterFile, letterNumber: "ZZ/letter/1" }, parent: { href: null } }]);
    const faculty = await as("FACULTY");
    expect(await authorizeFileRead(ids.letterFile!, faculty)).toMatchObject({ allowed: true });
    expect(await authorizeFileRead(ids.letter2File!, faculty)).toMatchObject({ allowed: false });
    for (const [name, method, path, body] of doorsOf(mine)) expect((await call("FACULTY", method, path, body)).status, name).toBe(403);
    expect((await call("FACULTY", "POST", `/api/v1/my-points/${next}/reply`, { reply: "ZZ not mine" })).status).toBe(404);
    expect((await call("FACULTY", "POST", `/api/v1/my-points/${mine}/reply`, { reply: "ZZ eighty of eighty" })).status).toBe(200);
    // Another is named: both are lost at once, and the one named now has them.
    await points.changePoint(await as("ADMIN"), mine, { ownerMembershipId: people.second!.membership });
    expect((await call("FACULTY", "GET", "/api/v1/my-points")).json!.items).toEqual([]);
    expect((await call("FACULTY", "POST", `/api/v1/my-points/${mine}/reply`, { reply: "ZZ again" })).status).toBe(404);
    expect(await authorizeFileRead(ids.letterFile!, await as("FACULTY"))).toMatchObject({ allowed: false });
    expect(await authorizeFileRead(ids.letterFile!, await as("second"))).toMatchObject({ allowed: true });
    expect((await notices("second")).at(-1)).toMatchObject({ url: "/staff/points" });
    // Closed: it is done with, and so is the letter.
    await points.closePoint(await as("ADMIN"), mine, { result: "DROPPED", closedOn: TODAY, next: null });
    expect(await authorizeFileRead(ids.letterFile!, await as("second"))).toMatchObject({ allowed: false });
  });

  it("whoever is named leaves: the point and its letter are lost, and the office is told to name another", async () => {
    const id = await one("ZZ the leaver's point", { ownerMembershipId: people.leaver!.membership });
    const session = await as("leaver");
    expect((await points.myPoints(session)).items).toHaveLength(1);
    const before = (await notices("ADMIN")).length;
    expect(await recordStaffLeaving(await as("ADMIN"), people.leaver!.membership, { lastDay: "2027-03-08", reason: "RESIGNED" } as never)).toMatchObject({ ok: true });
    expect(await row(id)).toMatchObject({ ownerMembershipId: null, closedOn: null });
    const told = (await notices("ADMIN")).slice(before).filter((n) => n.url === "/admin/approvals/points");
    expect(told).toHaveLength(1);
    expect((await notices("IQAC")).filter((n) => n.url === "/admin/approvals/points")).toHaveLength(1);
    expect(JSON.stringify(told)).not.toContain("leaver's point");
    // A session still held from before opens neither.
    expect((await points.myPoints(session)).items).toEqual([]);
    expect(await refusal(points.replyToPoint(session, id, { reply: "ZZ from home" }))).toBe("access.entryNotFound");
    expect(await authorizeFileRead(ids.letterFile!, session)).toMatchObject({ allowed: false });
    expect(await refusal(points.changePoint(await as("ADMIN"), id, { ownerMembershipId: people.leaver!.membership }))).toBe("approvalPoints.refusePerson");
  });

  it("a member of staff paused by the office reads as nobody named, and is not offered", async () => {
    const id = await one("ZZ paused", { ownerMembershipId: people.second!.membership });
    await owner.membership.update({ where: { id: people.second!.membership }, data: { status: "SUSPENDED" } });
    expect((await points.pointDetail(await as("ADMIN"), id)).point).toMatchObject({ ownerMembershipId: null, ownerName: null });
    expect((await points.peopleToName(await as("ADMIN"))).map((p) => p.membershipId)).not.toContain(people.second!.membership);
    await owner.membership.update({ where: { id: people.second!.membership }, data: { status: "ACTIVE" } });
  });

  it.each(STAFF)("%s can be named: a menu line, the page, the letter, a reply with its paper; and loses them", async (role) => {
    const id = await one(`ZZ for ${role}`, { ownerMembershipId: people[role]!.membership });
    expect(await enabledModules(ids.college!)).toContain(NAV[role].find((i) => i.href === "/staff/points")!.module);
    const p = people[role]!;
    expect(await gateRequest("GET /staff/points", { role, schoolId: p.school, userId: p.user })).toBe("pass");
    const { default: MyPointsPage } = await import("@/app/(app)/staff/points/page");
    await as(role, "GET /staff/points");
    const html = draw(await MyPointsPage());
    expect(html).toContain(`ZZ for ${role}`);
    expect(html).toContain(`/api/files/${ids.letterFile}`);
    const fileId = await upload(role);
    const res = await call(role, "POST", `/api/v1/my-points/${id}/reply`, { reply: `ZZ from ${role}`, replyFileId: fileId });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ reply: `ZZ from ${role}`, replyFileId: fileId });
    expect(await owner.iqacFile.findUniqueOrThrow({ where: { fileId } })).toMatchObject({ purpose: "APPROVAL", uploadedByUserId: p.user });
    await points.changePoint(await as("ADMIN"), id, { ownerMembershipId: null });
    expect((await call(role, "GET", "/api/v1/my-points")).json!.items).not.toContainEqual(expect.objectContaining({ id }));
  });

  it("the list is the office's, the coordinator's and the principal's: the principal reads and writes nothing; nobody else opens it", async () => {
    const id = await one("ZZ who may");
    for (const who of ["ADMIN", "IQAC", "PRINCIPAL"]) expect(await call(who, "GET", "/api/v1/approvals/points"), who).toMatchObject({ status: 200, json: { canWrite: who !== "PRINCIPAL" } });
    for (const who of [...STAFF, "support", "student"].filter((r) => !["ADMIN", "IQAC", "PRINCIPAL"].includes(r))) for (const [name, method, path, body] of doorsOf(id)) expect((await call(who, method, path, body)).status, `${who} ${name}`).toBe(403);
    for (const [name, method, path, body] of doorsOf(id).filter(([, m]) => m === "POST")) expect((await call("PRINCIPAL", method, path, body)).status, name).toBe(403);
    for (const who of ["support", "student"]) expect((await call(who, "GET", "/api/v1/my-points")).status, who).toBe(403);
    expect((await row(id)).closedOn).toBeNull();
  });

  it("another college's point, letter and paper are not found; another college's driver sees none of ours", async () => {
    const id = await one("ZZ ours", { ownerMembershipId: people.DRIVER!.membership });
    for (const [name, method, path, body] of doorsOf(id).slice(2)) expect((await call("otherAdmin", method, path, body)).status, name).toBe(404);
    expect((await call("otherAdmin", "POST", "/api/v1/approvals/points", doorsOf(id)[1]![3])).status).toBe(422);
    expect((await call("otherAdmin", "GET", "/api/v1/approvals/points")).json).toMatchObject({ items: [], total: 0 });
    expect((await call("otherDriver", "GET", "/api/v1/my-points")).json).toEqual({ items: [] });
    expect((await call("otherDriver", "POST", `/api/v1/my-points/${id}/reply`, { reply: "ZZ theirs" })).status).toBe(404);
    expect(await authorizeFileRead(ids.letterFile!, await as("otherDriver"))).toMatchObject({ allowed: false });
  });

  it("a school has no menu line, no page, and is refused at every door", async () => {
    const on = await enabledModules(ids.school!);
    for (const role of STAFF) expect(on, role).not.toContain(NAV[role].find((i) => i.href === "/staff/points")!.module);
    for (const [name, method, path, body] of doorsOf("zz-no-such-point-here")) expect((await call("schoolAdmin", method, path, body)).status, name).toBe(404);
    for (const who of ["schoolAdmin", "schoolDriver"]) {
      expect((await call(who, "GET", "/api/v1/my-points")).status, who).toBe(404);
      expect((await call(who, "POST", "/api/v1/my-points/zz-no-such-point-here/reply", { reply: "ZZ" })).status, who).toBe(404);
    }
    expect(await gateRequest("GET /staff/points", { role: "DRIVER", schoolId: ids.school!, userId: people.schoolDriver!.user })).not.toBe("pass");
    for (const file of [import("@/app/(app)/staff/points/layout"), import("@/app/(app)/admin/approvals/points/layout")]) {
      await as("schoolAdmin");
      expect(await (await file).default({ children: "x" }).then(() => "drawn", (e: { digest?: string }) => e.digest)).toContain("404");
      await as("ADMIN");
      expect(await (await file).default({ children: "x" })).toBe("x");
    }
    expect(await refusal(points.listPoints(await as("schoolAdmin"), pointsQuerySchema.parse({})))).toBe("collegeOffice.refuseNotCollege");
  });
});

describe("case 14: the reply and its paper", () => {
  it("a grievance's paper, another's upload and an upload spent before are refused, and nothing is written", async () => {
    const id = await one("ZZ papers", { ownerMembershipId: people.WARDEN!.membership });
    const grievance = await paperOf("GRIEVANCE", "student");
    const spent = await upload("WARDEN");
    const other = await one("ZZ papers two", { ownerMembershipId: people.WARDEN!.membership });
    await points.replyToPoint(await as("WARDEN"), other, { reply: "ZZ first use", replyFileId: spent });
    for (const fileId of [grievance, await upload("HOD"), spent, ids.letterFile!, "zz-no-such-file.pdf"]) {
      expect(await call("WARDEN", "POST", `/api/v1/my-points/${id}/reply`, { reply: "ZZ with a paper", replyFileId: fileId })).toMatchObject({ status: 422 });
    }
    expect(await row(id)).toMatchObject({ reply: "", replyFileId: null });
    expect(await authorizeFileRead(grievance, await as("WARDEN"))).toMatchObject({ allowed: false });
  });

  it("the same reply twice writes once; one over words not seen is refused; a paper left out stays, a new one takes its place, null takes it off", async () => {
    const id = await one("ZZ writing", { ownerMembershipId: people.TPO!.membership });
    const [first, second] = [await upload("TPO"), await upload("TPO")];
    await points.replyToPoint(await as("TPO"), id, { reply: "ZZ line one\r\nline two", replyFileId: first, lastReply: "" });
    // The web sends CR and LF, the phone LF alone: the same words.
    await points.replyToPoint(await as("TPO"), id, { reply: "ZZ line one\nline two", lastReply: "" });
    expect(await owner.auditLog.count({ where: { action: "approval.point.reply", targetId: id } })).toBe(1);
    expect(await refusal(points.replyToPoint(await as("TPO"), id, { reply: "ZZ other words", lastReply: "" }))).toBe("approvalPoints.refuseChanged");
    expect((await points.replyToPoint(await as("TPO"), id, { reply: "ZZ other words", lastReply: "ZZ line one\r\nline two" })).replyFileId).toBe(first);
    expect((await points.replyToPoint(await as("TPO"), id, { reply: "ZZ other words", replyFileId: second })).replyFileId).toBe(second);
    expect(await owner.iqacFile.findUnique({ where: { fileId: first } })).toBeNull();
    expect((await points.replyToPoint(await as("TPO"), id, { reply: "ZZ other words", replyFileId: null })).replyFileId).toBeNull();
  });

  it("no reply, nothing to send; once sent the reply stands; the day sent can be put right; closing is not before it", async () => {
    const id = await one("ZZ sending", { ownerMembershipId: people.ACCOUNTS!.membership });
    const sent = async (sentOn: string) => refusal(points.markPointSent(await as("ADMIN"), id, { sentOn }));
    expect(await sent("2027-01-10")).toBe("approvalPoints.refuseNoReply");
    await points.replyToPoint(await as("ACCOUNTS"), id, { reply: "ZZ the figures" });
    expect(await sent("2027-01-04")).toBe("approvalPoints.refuseBeforeReceived");
    expect(await sent("2027-03-11")).toBe("approvalPoints.refuseFuture");
    expect(await sent("2027-01-10")).toBe("taken");
    expect((await points.myPoints(await as("ACCOUNTS"))).items.find((p) => p.id === id)).toMatchObject({ canReply: false, daysLeft: null });
    expect(await refusal(points.replyToPoint(await as("ACCOUNTS"), id, { reply: "ZZ other figures" }))).toBe("approvalPoints.refuseSent");
    expect(await sent("2027-01-12")).toBe("taken");
    expect(await refusal(points.closePoint(await as("ADMIN"), id, { result: "ACCEPTED", closedOn: "2027-01-11", next: null }))).toBe("approvalPoints.refuseBeforeSent");
    expect(await points.closePoint(await as("ADMIN"), id, { result: "ACCEPTED", closedOn: "2027-01-30", next: null })).toMatchObject({ result: "ACCEPTED", closedOn: "2027-01-30", sentOn: "2027-01-12" });
    const closed = await points.listPoints(await as("ADMIN"), pointsQuerySchema.parse({ show: "closed", approvalId: ids.letter }));
    expect(closed.items.map((p) => p.id)).toContain(id);
  });

  it("from the page: the paper is stored with the reply, and thrown away when the reply is refused", async () => {
    const { replyPointAction } = await import("@/app/(app)/staff/points/actions");
    const id = await one("ZZ from the page", { ownerMembershipId: people.EXAM_CONTROLLER!.membership });
    const form = (reply: string, lastReply: string) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ pointId: id, reply, lastReply })) f.append(k, v);
      f.append("paper", new File([Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF")], "zz.pdf", { type: "application/pdf" }));
      return f;
    };
    await as("EXAM_CONTROLLER");
    expect(await replyPointAction(FORM_IDLE, form("ZZ by the page", ""))).toMatchObject({ ok: true, message: t("approvalPoints.replySaved") });
    const fileId = (await row(id)).replyFileId!;
    expect(await readStoredFile(fileId)).not.toBeNull();
    const refused = await replyPointAction(FORM_IDLE, form("ZZ over it", "ZZ not what stands"));
    expect(refused).toMatchObject({ ok: false, field: "reply", message: t("approvalPoints.refuseChanged") });
    const last = await owner.uploadTicket.findFirstOrThrow({ where: { userId: people.EXAM_CONTROLLER!.user, consumedAt: null }, orderBy: { createdAt: "desc" } });
    expect(await readStoredFile(last.fileId)).toBeNull();
    // Taken off: the college no longer holds the paper, nor its bytes.
    await points.replyToPoint(await as("EXAM_CONTROLLER"), id, { reply: "ZZ by the page", replyFileId: null });
    expect(await readStoredFile(fileId)).toBeNull();
  });
});

describe("the office's pages and the paper", () => {
  it("the page lists the open points nearest first, says when it is cut, and offers the form to those who write", async () => {
    const { default: PointsPage } = await import("@/app/(app)/admin/approvals/points/page");
    await add(Array.from({ length: 60 }, (_, i) => `ZZ many ${i}`), { dueOn: null });
    const page1 = await points.listPoints(await as("ADMIN"), pointsQuerySchema.parse({ approvalId: ids.letter }));
    expect(page1.items).toHaveLength(points.POINTS_PAGE);
    expect(page1.total).toBeGreaterThan(points.POINTS_PAGE);
    const due = page1.items.map((p) => p.dueOn ?? "9999");
    expect(due).toEqual([...due].sort());
    const at = async (who: string, sp: Record<string, string> = {}) => {
      await as(who);
      return draw(await PointsPage({ searchParams: Promise.resolve(sp) }));
    };
    const office = await at("ADMIN", { approvalId: ids.letter! });
    expect(office).toContain(t("people.pageOf", { page: 1, pages: Math.ceil(page1.total! / points.POINTS_PAGE) }));
    expect(office).toContain(`/api/v1/approvals/points/paper?approvalId=${ids.letter}`);
    expect(office).toContain(t("approvalPoints.addIntro"));
    expect(office).toContain("ZZ/letter/1");
    const head = await at("PRINCIPAL");
    expect(head).not.toContain(t("approvalPoints.addIntro"));
    expect(await at("ADMIN", { show: "closed", approvalId: "zz-nothing-here" })).toContain(t("approvalPoints.noneClosed"));
  });

  it("the form: one point a line, the refusal beside its box, asked again and closed from the point's own page", async () => {
    const actions = await import("@/app/(app)/admin/approvals/points/actions");
    const { default: PointPage } = await import("@/app/(app)/admin/approvals/points/[pointId]/page");
    const form = (values: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(values)) f.append(k, v);
      return f;
    };
    const base = { under: `visitId:${ids.visit}`, kind: "SHOW_CAUSE", texts: "ZZ form one\r\n\r\n ZZ form two \r\n", receivedOn: "2027-02-01", dueOn: "2027-03-03", ownerMembershipId: "" };
    await as("IQAC");
    expect(await actions.addPointsAction(FORM_IDLE, form({ ...base, under: "" }))).toMatchObject({ ok: false, field: "under" });
    expect(await actions.addPointsAction(FORM_IDLE, form({ ...base, texts: "\r\n" }))).toMatchObject({ ok: false, field: "texts" });
    expect(await actions.addPointsAction(FORM_IDLE, form({ ...base, receivedOn: "2027-03-12", dueOn: "" }))).toMatchObject({ ok: false, field: "receivedOn", message: t("approvalPoints.refuseFuture") });
    expect(await actions.addPointsAction(FORM_IDLE, form(base))).toMatchObject({ ok: true, message: t("approvalPoints.addedMany", { count: 2 }) });
    expect(await actions.addPointsAction(FORM_IDLE, form(base))).toMatchObject({ ok: true, note: t("approvalPoints.standingMany", { count: 2 }) });
    const p = await owner.collegeApprovalPoint.findFirstOrThrow({ where: { visitId: ids.visit, text: "ZZ form two" } });
    expect(await actions.sentPointAction(FORM_IDLE, form({ pointId: p.id, sentOn: TODAY }))).toMatchObject({ ok: false, message: t("approvalPoints.refuseNoReply") });
    expect(await actions.changePointAction(FORM_IDLE, form({ pointId: p.id, text: "ZZ form two, put right", dueOn: "2027-01-01", ownerMembershipId: "" }))).toMatchObject({ ok: false, field: "dueOn" });
    expect(await actions.changePointAction(FORM_IDLE, form({ pointId: p.id, text: "ZZ form two, put right", dueOn: "", ownerMembershipId: people.DRIVER!.membership }))).toMatchObject({ ok: true });
    expect(await actions.askAgainAction(FORM_IDLE, form({ pointId: p.id, againText: "", receivedOn: TODAY, dueOn: "" }))).toMatchObject({ ok: false, field: "againText" });
    expect(await actions.askAgainAction(FORM_IDLE, form({ pointId: p.id, againText: "ZZ form three", receivedOn: TODAY, dueOn: "2027-04-09" }))).toMatchObject({ ok: true });
    const next = await owner.collegeApprovalPoint.findFirstOrThrow({ where: { followsId: p.id } });
    expect(next).toMatchObject({ text: "ZZ form three", kind: "SHOW_CAUSE", dueOn: "2027-04-09", ownerMembershipId: people.DRIVER!.membership });
    const html = draw(await PointPage({ params: Promise.resolve({ pointId: next.id }) }));
    expect(html).toContain(t("approvalPoints.attempt", { number: 2 }));
    expect(html).toContain("ZZ form two, put right");
    expect(html).toContain(t("approvalPoints.againTitle"));
    expect(await actions.closePointAction(FORM_IDLE, form({ pointId: next.id, result: "ACCEPTED", closedOn: TODAY }))).toMatchObject({ ok: true });
    expect(draw(await PointPage({ params: Promise.resolve({ pointId: next.id }) }))).not.toContain(t("approvalPoints.closeTitle"));
    await as("PRINCIPAL");
    expect(draw(await PointPage({ params: Promise.resolve({ pointId: p.id }) }))).toContain(t("approvalPoints.seeNext"));
  });

  it("the points of one letter print with their replies, the dropped ones left out, and the printing is on the record", async () => {
    await letter("printed", "college", { letterNumber: "ZZ/2027/77" });
    const under = { approvalId: ids.printed };
    const a = await one("ZZ printed one", { ...under, ownerMembershipId: people.HOD!.membership });
    const b = await one("ZZ printed two", under);
    await points.replyToPoint(await as("HOD"), a, { reply: "ZZ the reply printed" });
    await points.closePoint(await as("ADMIN"), b, { result: "DROPPED", closedOn: TODAY, next: null });
    const doc = JSON.stringify(await points.pointsDocument(ids.college!, ids.printed!));
    expect(doc).toContain("ZZ/2027/77");
    expect(doc).toContain("ZZ the reply printed");
    expect(doc).not.toContain("ZZ printed two");
    const res = await call("PRINCIPAL", "GET", `/api/v1/approvals/points/paper?approvalId=${ids.printed}`);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await owner.auditLog.count({ where: { action: "approval.point.paper", targetId: ids.printed } })).toBe(1);
  });

  it("asked again pressed twice answers with the attempt that opened; other words for it are refused, not dropped in silence", async () => {
    const id = await one("ZZ asked twice");
    const close = async (text: string, dueOn: string | null = "2027-02-17") => points.closePoint(await as("IQAC"), id, { result: "ASKED_AGAIN", closedOn: "2027-02-02", next: { text, receivedOn: "2027-02-02", dueOn } });
    const first = await close("ZZ the new question");
    expect(await close("ZZ the new question")).toMatchObject({ id: first.id, attempt: 2 });
    expect(await refusal(close("ZZ what the coordinator typed at the same time"))).toBe("approvalPoints.refuseClosed");
    expect(await refusal(close("ZZ the new question", "2027-02-20"))).toBe("approvalPoints.refuseClosed");
    expect(await owner.collegeApprovalPoint.count({ where: { followsId: id } })).toBe(1);
  });

  it("a browser ends each line with two characters: a reply and a point as long as their boxes allow are taken, and the reply can be changed after", async () => {
    const { replyPointAction } = await import("@/app/(app)/staff/points/actions");
    const { changePointAction } = await import("@/app/(app)/admin/approvals/points/actions");
    const id = await one("ZZ a long one", { ownerMembershipId: people.HOD!.membership });
    const full = (max: number) => `${"ZZ line of the reply\n".repeat(40)}`.padEnd(max, "x");
    const sent = (text: string) => text.replace(/\n/g, "\r\n");
    const form = (values: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(values)) f.append(k, v);
      return f;
    };
    await as("HOD");
    expect(await replyPointAction(FORM_IDLE, form({ pointId: id, reply: sent(full(4000)), lastReply: "" }))).toMatchObject({ ok: true });
    expect((await row(id)).reply).toBe(full(4000));
    expect(await replyPointAction(FORM_IDLE, form({ pointId: id, reply: "ZZ shorter", lastReply: sent(full(4000)) }))).toMatchObject({ ok: true });
    await as("ADMIN");
    expect(await changePointAction(FORM_IDLE, form({ pointId: id, text: sent(full(2000)), dueOn: "", ownerMembershipId: people.HOD!.membership }))).toMatchObject({ ok: true });
    expect((await row(id)).text).toBe(full(2000));
  });

  it("a person named on more points than their page holds keeps the reply and its paper", async () => {
    const { replyPointAction } = await import("@/app/(app)/staff/points/actions");
    const id = await one("ZZ the last of very many", { ownerMembershipId: people.second!.membership, dueOn: null });
    await owner.collegeApprovalPoint.createMany({ data: Array.from({ length: points.POINTS_MAX }, (_, i) => ({ schoolId: ids.college!, filingId: ids.filing!, kind: "QUESTION", text: `ZZ very many ${i}`, receivedOn: "2027-01-05", dueOn: "2027-01-20", ownerMembershipId: people.second!.membership, createdByUserId: people.ADMIN!.user })) });
    const f = new FormData();
    for (const [k, v] of Object.entries({ pointId: id, reply: "ZZ kept", lastReply: "" })) f.append(k, v);
    f.append("paper", new File([Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF")], "zz.pdf", { type: "application/pdf" }));
    await as("second");
    const answer = await replyPointAction(FORM_IDLE, f);
    await owner.collegeApprovalPoint.deleteMany({ where: { schoolId: ids.college, filingId: ids.filing, text: { startsWith: "ZZ very many" } } });
    expect(answer).toMatchObject({ ok: true });
    expect(await readStoredFile((await row(id)).replyFileId!)).not.toBeNull();
  });

  it("the list leads to one letter's points, and their paper is offered when all of them are closed, but not when none is left to print", async () => {
    const { default: PointsPage } = await import("@/app/(app)/admin/approvals/points/page");
    const at = async (sp: Record<string, string> = {}) => {
      await as("PRINCIPAL");
      return draw(await PointsPage({ searchParams: Promise.resolve(sp) }));
    };
    await letter("done", "college", { letterNumber: "ZZ/2027/88" });
    const id = await one("ZZ all done", { approvalId: ids.done, dueOn: "2027-01-05" });
    expect(await at()).toContain(`/admin/approvals/points?show=open&amp;approvalId=${ids.done}`);
    await points.closePoint(await as("ADMIN"), id, { result: "ACCEPTED", closedOn: TODAY, next: null });
    const paper = `/api/v1/approvals/points/paper?approvalId=${ids.done}`;
    expect(await at({ approvalId: ids.done! })).toContain(paper);
    await owner.collegeApprovalPoint.update({ where: { id }, data: { result: "DROPPED" } });
    expect(await at({ approvalId: ids.done!, show: "closed" })).not.toContain(paper);
  });

  it("two of one name and role are told apart where a person is named", async () => {
    const department = await owner.department.create({ data: { schoolId: ids.college!, name: "ZZ Physics", code: "ZZPH" }, select: { id: true } });
    for (const who of ["twinA", "twinB"]) await person(who, "FACULTY", "college");
    await owner.user.updateMany({ where: { id: { in: [people.twinA!.user, people.twinB!.user] } }, data: { name: "ZZ Same Name" } });
    await owner.departmentFaculty.create({ data: { schoolId: ids.college!, departmentId: department.id, membershipId: people.twinA!.membership } });
    await owner.staffRecord.create({ data: { schoolId: ids.college!, membershipId: people.twinB!.membership, staffNumber: "ZZ-17" } });
    const offered = await points.peopleToName(await as("ADMIN"));
    const shown = (who: string) => offered.find((p) => p.membershipId === people[who]!.membership)!.role;
    expect(shown("twinA")).toBe(`${t("role.faculty")}, ZZ Physics`);
    expect(shown("twinB")).toBe(`${t("role.faculty")}, ZZ-17`);
    expect(shown("FACULTY")).toBe(t("role.faculty"));
  });

  it("every door is a college's in the catalogue", () => {
    const mine = ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/approvals/points") || e.path.startsWith("/api/v1/my-points"));
    expect(mine).toHaveLength(8);
    for (const e of mine) expect(e.kinds, e.path).toEqual(["COLLEGE", "AUTONOMOUS_COLLEGE"]);
    expect(points.POINT_STAFF).toEqual(mine.find((e) => e.path === "/api/v1/my-points")!.access);
  });
});
