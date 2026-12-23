/**
 * Whoever a case is not theirs tries its doors (24 December 2026).
 *
 * Everybody here is signed in for real (a session row and its cookie, the middleware's stamp on the request), so that the
 * role gate, row security and the handler all answer as they do for a browser and the phone:
 *
 *   every door      no GET door of the whole catalog, called with the case's own ids in hand, says a word of it;
 *   each person     what each kind of person gets of the case, its papers, its prints, the year's figures and the notices;
 *   each write      a step, a finding, an order, a hold, an appeal, a person added or taken off, by whoever must not.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security. Two ZZ colleges of this suite's own, removed at the
 * end by their ids; the papers lie in a folder of its own.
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
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  for (const key of ["STORAGE_BUCKET", "STORAGE_S3_ENDPOINT", "STORAGE_S3_REGION", "STORAGE_S3_ACCESS_KEY_ID", "STORAGE_S3_SECRET_ACCESS_KEY"]) delete process.env[key];
  const store = mkdtempSync(join(tmpdir(), "zz-gap-breakin-"));
  process.env.STORAGE_DIR = store;
  return { admin, store };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { inspect } from "node:util";
import * as React from "react";
import { STUDENT_CONSENT_GRANTS } from "@edulink/contracts";
import * as disciplineForms from "@/app/(app)/cases/discipline/actions";
import * as conductForms from "@/app/(app)/student/conduct/actions";
import * as voiceForms from "@/app/(app)/staff/voice/actions";
import { fileGrievanceAction } from "@/app/(app)/iqac/actions";
import CasePage, { generateMetadata as caseHead } from "@/app/(app)/cases/[caseId]/page";
import MatterPage, { generateMetadata as matterHead } from "@/app/(app)/cases/discipline/[caseId]/page";
import { ENDPOINTS } from "@/lib/api-catalog";
import { hintsOf, type DataContext } from "@/lib/assistant/doors";
import { chooseDoors, runDoors } from "@/lib/assistant/router";
import { SESSION_COOKIE } from "@/lib/constants";
import { db } from "@/lib/db";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { ticketForStored } from "@/lib/fresh-file";
import { routeStamp } from "@/lib/route-header";
import { createSession } from "@/lib/session";
import { nameFor } from "@/lib/storage";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";
import { __resetCookies, __setCookie, __setHeaders, cookies } from "../tests/stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;

/** Each case asks many doors one after another; on a busy machine that is minutes. */
vi.setConfig({ testTimeout: 900_000 });

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const clock = (day: string, time = "10:00") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: at(day, time) });

const ROLE = {
  HEAD: "PRINCIPAL", OFFICE: "ADMIN", HOD: "HOD", PLAIN: "FACULTY",
  ICC1: "FACULTY", ICC2: "FACULTY", ICC3: "LIBRARIAN", RAG1: "FACULTY", RAG2: "WARDEN", COORD: "IQAC",
  NAMED: "FACULTY", LEFT: "FACULTY", ENDED: "FACULTY", WAITS: "FACULTY", MOVED: "FACULTY",
  PUPIL: "STUDENT", OTHER: "STUDENT", WITNESS: "STUDENT", STRANGER: "STUDENT", ALUM: "ALUMNUS",
  MOTHER: "PARENT", FATHER: "PARENT", FAR: "FACULTY", FARHEAD: "PRINCIPAL", OPERATOR: "PRINCIPAL",
} as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const AWAY: readonly Who[] = ["FAR", "FARHEAD"];
const NO_POST: readonly Who[] = ["MOTHER", "FATHER", "OPERATOR"];
const people = {} as Record<Who, { schoolId: string; userId: string; membershipId: string; name: string }>;
const tokens = {} as Partial<Record<Who, string>>;
const ids = { college: "", far: "", ICC: "", ANTI_RAGGING: "", FAR_ICC: "" };
const seats = {} as Record<string, string>;

/** Signed in as the browser is: a session row, minted once a person, and its cookie. */
const signIn = async (who: Who | null) => {
  __resetCookies();
  __setHeaders({});
  if (!who) return;
  if (!tokens[who]) {
    await createSession(people[who].userId, who === "OPERATOR" ? {} : { schoolId: who === "MOTHER" || who === "FATHER" ? null : people[who].schoolId, role: ROLE[who] });
    tokens[who] = (await cookies()).get(SESSION_COOKIE)!.value;
  }
  __setCookie(SESSION_COOKIE, tokens[who]!);
};

const API = resolve(__dirname, "../src/app/api");
const ROUTES = new Map(
  (readdirSync(API, { recursive: true }) as string[]).filter((f) => f.endsWith("route.ts")).map((f) => [`/api/${dirname(f)}`.replace(/\[(\w+)\]/g, "{$1}"), join(API, f)]),
);
type Handler = (request: Request, at: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Ask = { params?: Record<string, string>; query?: string; body?: unknown };
/** One door as the browser and the phone reach it: stamped by the middleware, asked with the person's own session. */
const door = async (who: Who | null, method: string, path: string, { params = {}, query = "", body }: Ask = {}) => {
  await signIn(who);
  const url = path.replace(/\{(\w+)\}/g, (_, p: string) => encodeURIComponent(params[p]!));
  __setHeaders({ "x-edulink-route": routeStamp(method, url) });
  const handler = ((await import(/* @vite-ignore */ ROUTES.get(path)!)) as Record<string, Handler>)[method]!;
  const answer = await handler(new Request(`http://localhost${url}${query}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) }), { params: Promise.resolve(params) });
  const type = answer.headers.get("content-type") ?? "";
  const text = type.includes("event-stream") ? (await answer.body?.cancel(), "") : await answer.text();
  return { status: answer.status, text, body: type.includes("json") && text ? (JSON.parse(text) as Record<string, unknown>) : ({} as Record<string, unknown>), headers: answer.headers };
};
const get = (who: Who | null, path: string, ask?: Ask) => door(who, "GET", path, ask);
const post = (who: Who | null, path: string, params: Record<string, string>, body: unknown) => door(who, "POST", path, { params, body });

/** A paper on the uploader's own ticket, as the upload door leaves it. */
const paper = async (who: Who) => {
  const fileId = `${randomUUID()}.pdf`;
  const file = join(ENV.store, nameFor(fileId));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, "%PDF-1.4 ZZSECRET paper");
  return forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].userId }, () => ticketForStored(people[who].userId, { fileId, mime: "application/pdf", size: 22 }));
};

const WORDS = "ZZSECRET he waits for me by the gate each evening";
const done = async <T extends { status: number; text: string }>(answer: Promise<T>): Promise<T> => {
  const a = await answer;
  expect(a.status, a.text).toBe(200);
  return a;
};
const CASE = "/api/v1/cases/{caseId}";
type PartIn = { part: string; who: Who };
const enter = async (kind: "HARASSMENT" | "RAGGING" = "HARASSMENT", parts: PartIn[] = [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "WITNESS" }, { part: "WITNESS", who: "NAMED" }]) => {
  const made = await done(post(kind === "RAGGING" ? "RAG1" : "ICC1", "/api/v1/cases", {}, { kind, receivedHow: "PAPER", receivedAt: at("2026-12-01").toISOString(), text: `${WORDS} (${randomUUID()})`, people: parts.map((p) => ({ part: p.part, membershipId: people[p.who].membershipId, typedName: null })) }));
  return made.body.id as string;
};
const step = (who: Who, caseId: string, code: string, day: string, more: Record<string, unknown> = {}) => post(who, `${CASE}/steps`, { caseId }, { code, at: at(day).toISOString(), ...more });
const partyOf = async (caseId: string, who: Who) => (await owner.caseParty.findFirstOrThrow({ where: { caseId, membershipId: people[who].membershipId } })).id;
const reference = async (caseId: string) => (await owner.caseFile.findUniqueOrThrow({ where: { id: caseId } })).reference;

beforeAll(async () => {
  clock("2026-12-10");
  for (const key of ["college", "far"] as const)
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap breakin ${key} ${STAMP}`, slug: `zz-gap-breakin-${key}-${STAMP}`, code: `ZBI${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-breakin-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: '["ENGINEERING"]' } as never, select: { id: true } })).id;
  for (const schoolId of [ids.college, ids.far]) await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "LIBRARY", "HOSTEL", "ALUMNI", "EXAMS", "PLACEMENT", "ADMISSIONS", "SCHOLARSHIPS", "INVENTORY", "PAYROLL", "TRANSPORT", "WEBSITE", "ASSISTANT"].map((module) => ({ schoolId, module })) });
  for (const who of ALL) {
    const name = `Zzbreakin ${who.toLowerCase()}`;
    const userId = (await owner.user.create({ data: { name, email: `zz-gap-breakin-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: at("1990-01-01"), isTestFixture: true, isSuperuser: who === "OPERATOR" }, select: { id: true } })).id;
    const schoolId = AWAY.includes(who) ? ids.far : ids.college;
    people[who] = { schoolId, userId, name, membershipId: "" };
    if (!NO_POST.includes(who)) people[who].membershipId = (await owner.membership.create({ data: { userId, schoolId, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id;
  }
  for (const [parent, child] of [["MOTHER", "PUPIL"], ["FATHER", "OTHER"]] as const)
    await owner.guardianship.create({ data: { parentUserId: people[parent].userId, studentMembershipId: people[child].membershipId, studentSchoolId: ids.college, status: "ACTIVE", consentSharingAt: at("2026-01-01"), consentNotificationsAt: at("2026-01-01") } });
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
  ids.FAR_ICC = (await owner.committee.create({ data: { schoolId: ids.far, kind: "ICC", name: "ZZ ICC" }, select: { id: true } })).id;
}, 120_000);

/** The committees as they sit: whoever left did so yesterday, one term ended yesterday, and one waits for the principal. */
const seat = async () => {
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING, ids.FAR_ICC] } } });
  const row = async (kind: "ICC" | "ANTI_RAGGING" | "FAR_ICC", who: Who, more: Record<string, unknown> = {}) => {
    seats[who] = (await owner.committeeMember.create({ data: { schoolId: people[who].schoolId, committeeId: ids[kind], membershipId: people[who].membershipId, name: people[who].name, seat: "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId, ...more } })).id;
  };
  await row("ICC", "ICC1", { seat: "PRESIDING" });
  for (const who of ["ICC2", "ICC3", "NAMED", "MOVED"] as const) await row("ICC", who);
  await row("ICC", "LEFT", { leftAt: at("2026-12-09") });
  await row("ICC", "ENDED", { termEndsOn: "2026-12-09" });
  await row("ICC", "WAITS", { confirmedAt: null, confirmedByUserId: null });
  for (const who of ["RAG1", "RAG2"] as const) await row("ANTI_RAGGING", who);
  await row("FAR_ICC", "FAR", { seat: "PRESIDING" });
};

beforeEach(async () => {
  clock("2026-12-10");
  await signIn(null);
  await owner.rateLimit.deleteMany({ where: { OR: Object.values(people).map((p) => ({ bucket: { contains: p.userId } })) } });
  await owner.notification.deleteMany({ where: { userId: { in: Object.values(people).map((p) => p.userId) } } });
  await owner.caseFile.deleteMany({ where: { schoolId: { in: [ids.college, ids.far] } } });
  await owner.grievance.deleteMany({ where: { schoolId: { in: [ids.college, ids.far] } } });
  await seat();
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  const schools = [ids.college, ids.far].filter(Boolean);
  const users = Object.values(people).map((p) => p.userId).filter(Boolean);
  if (users.length > 0) {
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
    await owner.session.deleteMany({ where: { userId: { in: users } } });
    await owner.rateLimit.deleteMany({ where: { OR: users.map((u) => ({ bucket: { contains: u } })) } });
    await owner.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  }
  if (schools.length > 0) {
    await owner.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length > 0) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
  await rm(ENV.store, { recursive: true, force: true });
});

/** A case with something in each of its tables, and every word and id that belongs to nobody but its committee. */
const full = async (kind: "HARASSMENT" | "RAGGING" = "HARASSMENT") => {
  const id = await enter(kind);
  const by = kind === "RAGGING" ? "RAG1" : "ICC1";
  const fileId = await paper(by);
  await done(step(by, id, "NOTE", "2026-12-02", { note: "ZZSECRET a note of the committee", fileId }));
  const f = await owner.caseFile.findUniqueOrThrow({ where: { id }, include: { parties: true, steps: true, orders: true } });
  return { id, fileId, reference: f.reference, grievanceId: f.grievanceId!, marks: ["ZZSECRET", f.reference, id, fileId, f.grievanceId!, ...f.parties.map((p) => p.id), ...f.steps.map((s) => s.id)] };
};

/* ---------------------------------------------------------- the reading */

const ICC: readonly Who[] = ["ICC1", "ICC2", "ICC3", "MOVED"];
const NOWHERE = "czzbreakinnone00000000001";
/** What each road to a case answers, and what it says of a case that does not exist: the same, or a refusal gives it away. */
const roads = (one: { id: string; fileId: string; partyId: string }): [string, string, Ask, string?][] => [
  ["the case", CASE, { params: { caseId: one.id } }],
  ["its orders", `${CASE}/orders`, { params: { caseId: one.id } }],
  ["its print", `${CASE}/print`, { params: { caseId: one.id }, query: "?paper=COPY" }],
  ["a print for one of its people", `${CASE}/print`, { params: { caseId: one.id }, query: `?paper=HEARING_NOTICE&to=${one.partyId}&language=mr` }],
  ["a discipline page of it", "/api/v1/cases/discipline/{caseId}", { params: { caseId: one.id } }],
  ["its paper", "/api/files/{fileId}", { params: { fileId: one.fileId } }],
  ["a link to its paper", "/api/v1/files/{fileId}/link", { params: { fileId: one.fileId } }, "POST"],
];
/** What the same person is told of a case or a paper that is not there, by each road. */
const unreal = new Map<string, Promise<{ status: number; text: string }>>();
const notThere = (who: Who | null, what: string, method: string, path: string, ask: Ask) => {
  const key = `${who} ${what}`;
  if (!unreal.has(key)) unreal.set(key, door(who, method, path, { ...ask, params: path.includes("{caseId}") ? { caseId: NOWHERE } : { fileId: `${NOWHERE}.pdf` } }).then(({ status, text }) => ({ status, text })));
  return unreal.get(key)!;
};
const openings = (caseId: string) => owner.caseRead.count({ where: { caseId } });
const none = (text: string, marks: string[], what: string) => expect(marks.filter((m) => text.includes(m)), what).toEqual([]);
const say = async <T,>(work: (said: () => string) => Promise<T>): Promise<T> => {
  const spies = (["error", "warn", "log", "info"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => undefined));
  try {
    return await work(() => inspect(spies.flatMap((s) => s.mock.calls), { depth: 8, showHidden: true }));
  } finally {
    for (const s of spies) s.mockRestore();
  }
};

describe("what each person gets", () => {
  it("a complaint before the report: the committee's sitting members alone, and in ragging the head; to everybody else the case does not exist, and their asking writes nothing", async () => {
    for (const kind of ["HARASSMENT", "RAGGING"] as const) {
      const one = await full(kind);
      const partyId = await partyOf(one.id, "PUPIL");
      const mine: readonly Who[] = kind === "RAGGING" ? ["RAG1", "RAG2", "HEAD"] : ICC;
      const before = await openings(one.id);
      for (const who of [...ALL.filter((w) => !mine.includes(w)), null]) {
        for (const [what, path, ask, method = "GET"] of roads({ ...one, partyId })) {
          const real = await door(who, method, path, ask);
          expect([401, 403, 404], `${who} ${what}`).toContain(real.status);
          expect({ status: real.status, text: real.text }, `${who} ${what}`).toEqual(await notThere(who, what, method, path, ask));
          none(real.text, one.marks, `${who} ${what}`);
        }
        const list = await get(who, "/api/v1/cases");
        if (list.status === 200) expect(list.body.items, `${who}`).toEqual([]);
        else expect([401, 403], `${who}`).toContain(list.status);
      }
      expect(await openings(one.id)).toBe(before);
      for (const who of mine) {
        expect((await done(get(who, CASE, { params: { caseId: one.id } }))).body).toMatchObject({ reference: one.reference, seat: who === "HEAD" ? "HEAD" : kind === "RAGGING" ? "ANTI_RAGGING" : "ICC" });
        // The committee's own note and its paper are kept from the head of a ragging case too.
        if (who === "HEAD") {
          none((await get(who, CASE, { params: { caseId: one.id } })).text, ["a note of the committee", one.fileId], "the head's case");
          expect((await get(who, "/api/files/{fileId}", { params: { fileId: one.fileId } })).status).toBe(404);
          continue;
        }
        const read = await done(get(who, "/api/files/{fileId}", { params: { fileId: one.fileId } }));
        expect(read.headers.get("cache-control")).toMatch(/no-store/);
        // A member reads the paper signed in, and is never given a link that would open it to whoever holds it.
        expect((await door(who, "POST", "/api/v1/files/{fileId}/link", { params: { fileId: one.fileId } })).status).toBe(404);
      }
      await owner.caseFile.delete({ where: { id: one.id } });
    }
  });

  it("a member's seat ends the minute they leave, their term ends, they are named, or their account is paused: with the page still open and the paper in their browser", async () => {
    const one = await full();
    const reads = async () => {
      const a = await get("MOVED", CASE, { params: { caseId: one.id } });
      const list = await get("MOVED", "/api/v1/cases");
      const file = await get("MOVED", "/api/files/{fileId}", { params: { fileId: one.fileId } });
      const year = await get("MOVED", "/api/v1/cases/yearly", { query: "?year=2026" });
      return [a.status, list.status === 200 ? (list.body.items as unknown[]).length : list.status, file.status, year.status];
    };
    const etag = (await done(get("MOVED", "/api/files/{fileId}", { params: { fileId: one.fileId } }))).headers.get("etag")!;
    expect(await reads()).toEqual([200, 1, 200, 200]);
    const row = { id: seats.MOVED! };
    await done(post("OFFICE", "/api/v1/committees/{committeeId}/members/{memberId}/leave", { committeeId: ids.ICC, memberId: row.id }, {}));
    clock("2026-12-10", "10:01");
    expect(await reads()).toEqual([404, 0, 404, 404]);
    // The browser that holds the paper asks whether it still may: it may not.
    await signIn("MOVED");
    __setHeaders({ "x-edulink-route": `GET /api/files/${one.fileId}` });
    const { GET } = (await import(/* @vite-ignore */ ROUTES.get("/api/files/{fileId}")!)) as Record<string, Handler>;
    expect((await GET!(new Request(`http://localhost/api/files/${one.fileId}`, { headers: { "if-none-match": etag } }), { params: Promise.resolve({ fileId: one.fileId }) })).status).toBe(404);
    await owner.committeeMember.update({ where: row, data: { leftAt: null, termEndsOn: "2026-12-10" } });
    expect(await reads()).toEqual([200, 1, 200, 200]);
    clock("2026-12-11", "00:01");
    expect(await reads()).toEqual([404, 0, 404, 404]);
    await owner.committeeMember.update({ where: row, data: { termEndsOn: null, confirmedAt: null } });
    expect(await reads()).toEqual([404, 0, 404, 404]);
    await owner.committeeMember.update({ where: row, data: { confirmedAt: at("2026-06-01") } });
    await owner.membership.update({ where: { id: people.MOVED.membershipId }, data: { status: "SUSPENDED" } });
    expect((await reads()).every((s) => s !== 200 && s !== 1)).toBe(true);
    await owner.membership.update({ where: { id: people.MOVED.membershipId }, data: { status: "ACTIVE" } });
    expect(await reads()).toEqual([200, 1, 200, 200]);
    await done(post("ICC1", `${CASE}/people`, { caseId: one.id }, { part: "WITNESS", membershipId: people.MOVED.membershipId, typedName: null }));
    expect(await reads()).toEqual([404, 0, 404, 200]);
  });

  it("whoever's role was changed this minute: the old session opens nothing, a new one what the seat gives; and a head who is head no more nothing at all", async () => {
    const one = await full();
    await done(step("ICC1", one.id, "INQUIRY_ENDED", "2026-12-05"));
    await done(post("ICC1", `${CASE}/finding`, { caseId: one.id }, { finding: "NOT_PROVED", note: "" }));
    await done(step("ICC1", one.id, "REPORT", "2026-12-06"));
    await done(step("ICC1", one.id, "REPORT_SENT", "2026-12-06"));
    const role = (who: Who, to: string) => owner.membership.update({ where: { id: people[who].membershipId }, data: { role: to as never } });
    const status = async (who: Who) => (await get(who, CASE, { params: { caseId: one.id } })).status;
    expect([await status("HEAD"), await status("MOVED")]).toEqual([200, 200]);
    try {
      await role("MOVED", "LIBRARIAN");
      await role("HEAD", "FACULTY");
      expect([401, 403]).toContain(await status("MOVED"));
      expect([401, 403]).toContain(await status("HEAD"));
      expect((await get("HEAD", "/api/files/{fileId}", { params: { fileId: one.fileId } })).status).toBe(404);
      for (const [who, to] of [["MOVED", "LIBRARIAN"], ["HEAD", "FACULTY"]] as const) {
        await signIn(null);
        await createSession(people[who].userId, { schoolId: ids.college, role: to });
        tokens[who] = (await cookies()).get(SESSION_COOKIE)!.value;
      }
      expect([await status("MOVED"), await status("HEAD")]).toEqual([200, 404]);
      expect((await get("HEAD", "/api/v1/cases")).body.items).toEqual([]);
    } finally {
      await role("MOVED", "FACULTY");
      await role("HEAD", "PRINCIPAL");
      delete tokens.MOVED;
      delete tokens.HEAD;
    }
  });

  it("the principal and a member who are named in a case learn of it nowhere: not in the list, the register, the figures, the head's insights, the log, the search or a notice", async () => {
    const id = await enter("HARASSMENT", [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }, { part: "COMPLAINED_OF", who: "NAMED" }]);
    const f = await owner.caseFile.findUniqueOrThrow({ where: { id }, include: { parties: true } });
    const marks = ["ZZSECRET", id, f.reference, f.grievanceId!, ...f.parties.map((p) => p.id)];
    await done(step("ICC1", id, "INQUIRY_ENDED", "2026-12-05"));
    await done(post("ICC1", `${CASE}/finding`, { caseId: id }, { finding: "PROVED", note: "" }));
    await done(step("ICC1", id, "REPORT", "2026-12-06"));
    await done(step("ICC1", id, "REPORT_SENT", "2026-12-06"));
    const read = async (who: Who) => {
      const all = [];
      for (const [path, query] of [["/api/v1/cases", ""], ["/api/v1/cases/yearly", "?year=2026"], ["/api/v1/iqac/grievances", ""], ["/api/v1/iqac/overview", ""], ["/api/v1/principal/college", ""], ["/api/v1/admin/safety", ""], ["/api/v1/shared/notifications", ""], ["/api/v1/search", `?q=${f.reference}`], ["/api/v1/voice/cases", ""], ["/api/v1/voice", ""]] as const) {
        const a = await get(who, path, { query });
        none(a.text, path === "/api/v1/search" ? marks.filter((m) => m !== f.reference) : marks, `${who} ${path}`);
        all.push([path, a.status, a.text]);
      }
      return all;
    };
    const said = { HEAD: await read("HEAD"), NAMED: await read("NAMED") };
    expect((await get("HEAD", "/api/v1/cases/yearly", { query: "?year=2026" })).body.kinds).toMatchObject([{ received: 0, disposed: 0 }, { received: 0, disposed: 0 }]);
    // The whole answers are those of a college with no case at all.
    await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
    await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
    const quiet = { HEAD: await read("HEAD"), NAMED: await read("NAMED") };
    const plain = (rows: unknown[][]) => rows.map(([path, status, text]) => [path, status, String(text).replace(/"(?:asOf|at|generatedAt|now|createdAt|lastSeenAt)":"[^"]*"/g, "")]);
    for (const who of ["HEAD", "NAMED"] as const) for (const [i, row] of plain(said[who]).entries()) expect(row, `${who}`).toEqual(plain(quiet[who])[i]);
  });

  it("the office with no seat learns that a complaint of the kind exists and by which reference, and no word, name, finding or paper of it", async () => {
    const one = await full();
    await done(step("ICC1", one.id, "INQUIRY_ENDED", "2026-12-05"));
    await done(post("ICC1", `${CASE}/finding`, { caseId: one.id }, { finding: "NOT_PROVED", note: "" }));
    for (const who of ["OFFICE", "COORD"] as const) {
      const a = await get(who, "/api/v1/iqac/grievances", { query: "?month=2026-12" });
      const text = a.text;
      none(text, ["ZZSECRET", one.fileId, one.id, people.PUPIL.name, people.OTHER.name, people.PUPIL.membershipId, people.OTHER.membershipId, "NOT_PROVED"], who);
      expect(text, who).toContain(one.reference);
    }
    expect((await get("OFFICE", "/api/v1/cases/yearly", { query: "?year=2026" })).status).toBe(404);
    expect((await get("COORD", "/api/v1/cases/yearly", { query: "?year=2026" })).status).toBe(404);
    // Each committee's member reads the figures of their own cases alone.
    expect((await done(get("RAG1", "/api/v1/cases/yearly", { query: "?year=2026" }))).body.kinds).toMatchObject([{ kind: "RAGGING", received: 0 }]);
  });

  it("the two sides: whoever complained from the first minute and after the end, whoever is complained of from the day their copy went, neither the other's papers; a witness, a guardian and a stranger nothing", async () => {
    const one = await full();
    const voice = async (who: Who) => { const a = await get(who, "/api/v1/voice/cases"); return a.status === 200 ? (a.body.items as { part: string; text: string; finding: string | null; steps: { note: string; fileId: string | null }[] }[]) : a.status; };
    const other = await partyOf(one.id, "OTHER");
    expect(await voice("PUPIL")).toMatchObject([{ part: "COMPLAINANT" }]);
    for (const who of ["OTHER", "WITNESS", "STRANGER", "ALUM", "NAMED", "HOD"] as const) expect(await voice(who), who).toEqual([]);
    for (const who of ["MOTHER", "FATHER", "OPERATOR"] as const) expect([401, 403], who).toContain(await voice(who));
    expect((await post("OTHER", "/api/v1/voice/cases/{caseId}/reply", { caseId: one.id }, { text: "ZZ how did I know" })).status).toBe(404);
    await done(step("ICC1", one.id, "COPY_SENT", "2026-12-03", { partyId: other }));
    const copy = await voice("OTHER");
    expect(copy).toMatchObject([{ part: "COMPLAINED_OF", finding: null }]);
    // The committee's note and paper are on neither page, nor the witnesses' names.
    for (const who of ["PUPIL", "OTHER"] as const) none(JSON.stringify(await voice(who)), ["a note of the committee", one.fileId, people.WITNESS.name, people.NAMED.name], who);
    for (const who of ["WITNESS", "STRANGER", "ALUM", "NAMED"] as const) expect(await voice(who), who).toEqual([]);
    await done(step("ICC1", one.id, "INQUIRY_ENDED", "2026-12-05"));
    await done(post("ICC1", `${CASE}/finding`, { caseId: one.id }, { finding: "PROVED", note: "ZZSECRET why" }));
    expect((await voice("OTHER") as { finding: unknown }[])[0]!.finding).toBeNull();
    for (const code of ["REPORT", "REPORT_SENT"]) await done(step("ICC1", one.id, code, "2026-12-06"));
    for (const who of ["PUPIL", "OTHER"] as const) expect(await voice(who), who).toMatchObject([{ finding: "PROVED" }]);
    await owner.caseFile.update({ where: { id: one.id }, data: { closedAt: at("2026-12-07") } });
    expect(await voice("PUPIL")).toMatchObject([{ part: "COMPLAINANT" }]);
    for (const [, path, ask, method = "GET"] of roads({ ...one, partyId: other })) for (const who of ["PUPIL", "OTHER"] as const) expect([403, 404], `${who} ${path}`).toContain((await door(who, method, path, ask)).status);
    // Their own download holds their own part, a guardian's of the same student none of it.
    const mine = await done(get("PUPIL", "/api/v1/family/export"));
    expect(mine.text).toContain(one.reference);
    none(mine.text, ["a note of the committee", "ZZSECRET why", one.fileId, people.OTHER.name, people.WITNESS.name], "PUPIL's own download");
    none((await done(get("WITNESS", "/api/v1/family/export"))).text, one.marks, "WITNESS's own download");
    // An adult who lets their guardian see all that there is to let them see has not let them see this: the download is refused whole, and no door of the family's says it.
    for (const [who, child] of [["MOTHER", "PUPIL"], ["FATHER", "OTHER"]] as const) {
      const studentMembershipId = people[child].membershipId;
      const link = await owner.guardianship.findFirstOrThrow({ where: { parentUserId: people[who].userId } });
      await owner.studentConsent.createMany({ data: STUDENT_CONSENT_GRANTS.map((grant) => ({ schoolId: ids.college, studentMembershipId, guardianshipId: link.id, grant, grantedAt: at("2026-01-02") })) });
      expect((await get(who, "/api/v1/family/export", { query: `?student=${studentMembershipId}` })).status, who).toBe(403);
      for (const path of ["/api/v1/family/overview", "/api/v1/shared/notifications", "/api/v1/voice", "/api/v1/me"]) none((await get(who, path, { query: `?student=${studentMembershipId}` })).text, one.marks, `${who} ${path}`);
    }
    expect(await owner.notification.count({ where: { userId: { in: [people.MOTHER.userId, people.FATHER.userId, people.WITNESS.userId, people.STRANGER.userId] } } })).toBe(0);
  });

  it("a notice says that a case waits and no more: no name, no word, no reference, and only to those it is for", async () => {
    const id = await enter();
    const other = await partyOf(id, "OTHER");
    await done(step("ICC1", id, "COPY_SENT", "2026-12-03", { partyId: other }));
    await done(post("ICC1", `${CASE}/orders`, { caseId: id }, { partyId: other, actionCode: "RELIEF_KEEP_DISTANCE", reasons: "ZZSECRET reasons" }));
    const rows = await owner.notification.findMany({ where: { userId: { in: Object.values(people).map((p) => p.userId) } } });
    const f = await reference(id);
    none(JSON.stringify(rows), ["ZZSECRET", f, ...ALL.filter((w) => w !== "OPERATOR").map((w) => people[w].name)], "the notices");
    const to = ALL.filter((w) => rows.some((r) => r.userId === people[w].userId));
    expect(to.filter((w) => !["HEAD", "ICC1", "ICC2", "ICC3", "MOVED", "OTHER", "PUPIL"].includes(w))).toEqual([]);
    for (const who of ["OFFICE", "HEAD"] as const) none((await get(who, "/api/v1/admin/safety")).text, ["ZZSECRET", f, id, "case."], `${who}'s log`);
  });
});

const matter = async () => {
  const id = (await done(post("OFFICE", "/api/v1/cases/discipline", {}, { studentMembershipId: people.OTHER.membershipId, charge: "ZZSECRET he locked the laboratory from inside" }))).body.id as string;
  const fileId = await paper("OFFICE");
  await done(step("OFFICE", id, "NOTE", "2026-12-10", { note: "ZZSECRET a note of the office", fileId }));
  const f = await owner.caseFile.findUniqueOrThrow({ where: { id }, include: { parties: true, steps: true } });
  return { id, fileId, partyId: f.parties[0]!.id, reference: f.reference, marks: ["ZZSECRET", f.reference, id, fileId, ...f.parties.map((p) => p.id), ...f.steps.map((s) => s.id)] };
};

describe("a matter of discipline", () => {
  it("is the office's and the principal's; the student reads it from the day of their notice, without the office's own notes; no committee, colleague, guardian or fellow student ever", async () => {
    const one = await matter();
    const own = "/api/v1/cases/discipline/mine";
    const before = await openings(one.id);
    for (const who of [...ALL.filter((w) => w !== "OFFICE" && w !== "HEAD"), null]) {
      for (const [what, path, ask, method = "GET"] of roads(one)) {
        const real = await door(who, method, path, ask);
        expect([401, 403, 404], `${who} ${what}`).toContain(real.status);
        expect({ status: real.status, text: real.text }, `${who} ${what}`).toEqual(await notThere(who, what, method, path, ask));
      }
      for (const path of ["/api/v1/cases/discipline", own, "/api/v1/cases", "/api/v1/voice/cases"]) none((await get(who, path)).text, one.marks, `${who} ${path}`);
    }
    expect(await openings(one.id)).toBe(before);
    expect((await get("OTHER", own)).body.items).toEqual([]);
    expect((await post("OTHER", "/api/v1/cases/discipline/{caseId}/reply", { caseId: one.id }, { text: "ZZ I hear you have something" })).status).toBe(404);

    await done(step("OFFICE", one.id, "SHOW_CAUSE", "2026-12-10", { partyId: one.partyId, note: "ZZ say why", at: at("2026-12-10", "09:30").toISOString() }));
    const mine = await done(get("OTHER", own));
    expect(mine.body.items).toMatchObject([{ reference: one.reference, part: "COMPLAINED_OF" }]);
    none(mine.text, ["a note of the office", one.fileId], "the student's own page");
    expect((await get("OTHER", "/api/files/{fileId}", { params: { fileId: one.fileId } })).status).toBe(404);
    expect((await get("STRANGER", own)).body.items).toEqual([]);
    for (const who of ["STRANGER", "PUPIL", "WITNESS"] as const) for (const [path, body] of [["reply", { text: "ZZ for him" }], ["appeal", { note: "ZZ for him" }]] as const) expect((await post(who, `/api/v1/cases/discipline/{caseId}/${path}`, { caseId: one.id }, body)).status, who).toBe(404);
    expect((await get("FATHER", own)).status).toBe(403);

    // Whoever is named in it, the principal too, meets it no more; and the notices named nobody.
    expect((await get("HEAD", CASE.replace("cases/", "cases/discipline/"), { params: { caseId: one.id } })).status).toBe(200);
    await done(post("OFFICE", `${CASE}/people`, { caseId: one.id }, { part: "WITNESS", membershipId: people.HEAD.membershipId, typedName: null }));
    expect((await get("HEAD", "/api/v1/cases/discipline/{caseId}", { params: { caseId: one.id } })).status).toBe(404);
    none((await done(get("HEAD", "/api/v1/cases/discipline"))).text, one.marks, "the named principal's list");
    const rows = await owner.notification.findMany({ where: { userId: { in: Object.values(people).map((p) => p.userId) } } });
    none(JSON.stringify(rows), ["ZZSECRET", one.reference, people.OTHER.name], "the notices");
    expect(ALL.filter((w) => rows.some((r) => r.userId === people[w].userId)).filter((w) => !["OFFICE", "HEAD", "OTHER"].includes(w))).toEqual([]);
  });

  it("only the office writes in it, only the principal decides, and nobody else changes a word", async () => {
    const one = await matter();
    await done(step("OFFICE", one.id, "SHOW_CAUSE", "2026-12-10", { partyId: one.partyId, note: "ZZ say why", at: at("2026-12-10", "09:30").toISOString() }));
    await done(post("OTHER", "/api/v1/cases/discipline/{caseId}/reply", { caseId: one.id }, { text: "ZZ it was not I" }));
    await done(post("OFFICE", `${CASE}/finding`, { caseId: one.id }, { finding: "PROVED", note: "ZZ seen" }));
    const orderId = (await done(post("OFFICE", `${CASE}/orders`, { caseId: one.id }, { partyId: one.partyId, actionCode: "WARNING", reasons: "ZZ" }))).body.id as string;
    // The student is not told of a finding whose punishment nobody has decided yet.
    expect((await get("OTHER", "/api/v1/cases/discipline/mine")).body.items).toMatchObject([{ finding: null, orders: [] }]);
    const c = { id: one.id, other: one.partyId, orderId, stepId: (await owner.caseStep.findFirstOrThrow({ where: { caseId: one.id, code: "SHOW_CAUSE" } })).id };
    const answer = (await owner.caseStep.findFirstOrThrow({ where: { caseId: one.id, code: "ANSWER" } })).id;
    const before = await snapshot();
    for (const who of [...ALL.filter((w) => w !== "OFFICE" && w !== "HEAD"), null]) for (const [what, path, params, body] of writes(c)) expect([401, 403, 404], `${who} ${what}`).toContain((await post(who, path, params, body)).status);
    for (const what of ["a step", "striking a step", "a finding", "a proposal", "adding a person", "taking somebody off", "taking a proposal back"]) { const [, path, params, body] = writes(c).find(([w]) => w === what)!; expect([403, 404, 409, 422], `HEAD ${what}`).toContain((await post("HEAD", path, params, body)).status); }
    for (const inNameOf of ["PRINCIPAL", "GOVERNING_BODY"]) expect([403, 404, 409, 422]).toContain((await post("OFFICE", `${CASE}/orders/{orderId}/decide`, { caseId: one.id, orderId }, { approve: true, inNameOf, reasons: "ZZ", fileId: null })).status);
    // The student's own words are nobody's to strike out.
    expect([403, 404, 409, 422]).toContain((await post("OFFICE", `${CASE}/steps/{stepId}/strike`, { caseId: one.id, stepId: answer }, { reason: "ZZ gone" })).status);
    expect(await snapshot()).toBe(before);
    await done(post("HEAD", `${CASE}/orders/{orderId}/decide`, { caseId: one.id, orderId }, { approve: true, inNameOf: "PRINCIPAL", reasons: "ZZ" }));
    expect((await get("OTHER", "/api/v1/cases/discipline/mine")).body.items).toMatchObject([{ finding: "PROVED", orders: [{ actionCode: "WARNING" }] }]);
  });
});

describe("beside the desk", () => {
  it("the pages, asked for by whoever may not open them, are sent away or not found, and their title says nothing", async () => {
    const [one, two] = [await full(), await matter()];
    for (const who of ALL)
      for (const [f, page, head, mine] of [[one, CasePage, caseHead, ICC], [two, MatterPage, matterHead, ["OFFICE", "HEAD"]]] as const) {
        if ((mine as readonly Who[]).includes(who)) continue;
        await signIn(who);
        const props = () => ({ params: Promise.resolve({ caseId: f.id }), searchParams: Promise.resolve({}) }) as never;
        none(JSON.stringify(await (head as (p: never) => Promise<unknown>)(props()).catch((e: unknown) => String(e))), f.marks, `${who} title`);
        const end = await (page as (p: never) => Promise<unknown>)(props()).then(() => "drawn", (e: { digest?: string }) => String(e.digest ?? e));
        expect(end, `${who}`).toMatch(/^NEXT_/);
      }
  });

  it("the search finds no case by its reference or its words, for its own committee neither", async () => {
    const one = await full();
    for (const who of ALL) for (const q of [one.reference, "ZZSECRET he waits"]) none((await get(who, "/api/v1/search", { query: `?q=${encodeURIComponent(q)}` })).text, one.marks.filter((m) => !q.includes(m)), `${who} ${q}`);
  });

  it("the assistant, asked for a case by its reference, puts nothing of it before the model, whoever asks", async () => {
    const one = await full();
    const told = ENDPOINTS.filter((e) => e.method === "GET" && /\/(cases|voice|conduct|grievances|committees|safety|notifications|search|incidents|approvals)/.test(e.path));
    expect(told.length).toBeGreaterThan(8);
    const now = new Date();
    for (const who of ["ICC1", "RAG1", "HEAD", "OFFICE", "COORD", "PUPIL", "OTHER"] as const) {
      const question = `what happened in case ${one.reference} (${one.id})?`;
      const hints = hintsOf(question, now);
      const data: DataContext = { role: ROLE[who], membershipId: people[who].membershipId, children: [], childId: null, duties: [], now };
      for (const e of told) {
        await signIn(who);
        const chosen = chooseDoors({ hits: [{ door: `GET ${e.path}`, similarity: 0.95 }], language: "en", ctx: data, hints });
        const said = await runDoors({ chosen, ctx: data, schoolId: ids.college, userId: people[who].userId, question, hints, lexicon: [], firstNumber: 1, conversationId: null, now });
        none(JSON.stringify(said), one.marks.filter((m) => !question.includes(m)), `${who} ${e.path}`);
      }
    }
  });

  it("a failure of the database in the middle of a form or a door leaves no word of a complaint in the log", async () => {
    const [id, two] = [await enter(), await matter()];
    await done(step("ICC1", id, "COPY_SENT", "2026-12-03", { partyId: await partyOf(id, "OTHER") }));
    await done(step("OFFICE", two.id, "SHOW_CAUSE", "2026-12-10", { partyId: two.partyId, note: "ZZ say why", at: at("2026-12-10", "09:30").toISOString() }));
    const secret = "ZZSECRET what they typed";
    const send = (who: Who, action: (p: FormState, f: FormData) => Promise<FormState>, fields: Record<string, string>) => async () => {
      await signIn(who);
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      return (await action(FORM_IDLE, form)).ok;
    };
    const forms: [string, () => Promise<unknown>][] = [
      ["the office's note", send("OFFICE", disciplineForms.addStepAction, { caseId: two.id, code: "NOTE", on: "2026-12-10", note: secret })],
      ["a new matter", send("OFFICE", disciplineForms.openDisciplineAction, { studentMembershipId: people.PUPIL.membershipId, charge: secret, on: "2026-12-10" })],
      ["the student's reply", send("OTHER", conductForms.replyAction, { caseId: two.id, text: secret })],
      ["the reply to a complaint", send("OTHER", voiceForms.replyCaseAction, { caseId: id, text: secret })],
      ["a complaint", send("PUPIL", fileGrievanceAction, { kind: "HARASSMENT", text: secret, noneOfThese: "on" })],
      ["the committee's door", async () => (await step("ICC1", id, "NOTE", "2026-12-09", { note: secret })).status],
    ];
    const broken = new Prisma.PrismaClientValidationError(`Invalid \`prisma.caseStep.create()\` invocation: { data: { note: "${secret}" } }`, { clientVersion: "zz" });
    for (const [what, work] of forms) {
      await say(async (said) => {
        // The client is an extended one, on which a spy cannot be taken off again: what was there is put back by hand.
        const [held, real] = [db as unknown as { $tenantTransaction: unknown }, db.$tenantTransaction];
        held.$tenantTransaction = () => Promise.reject(broken);
        try {
          expect([false, 500], what).toContain(await work());
        } finally {
          held.$tenantTransaction = real;
        }
        expect(said(), what).toMatch(/PrismaClientValidationError/);
        expect(said(), what).not.toContain("ZZSECRET");
      });
    }
    // And the real thing: a character that the database takes in no text.
    const nul = `${secret} \u0000`;
    for (const [what, work] of [["the reply to a complaint", send("OTHER", voiceForms.replyCaseAction, { caseId: id, text: nul })], ["the committee's door", async () => (await step("ICC1", id, "NOTE", "2026-12-09", { note: nul })).status]] as const)
      await say(async (said) => {
        expect([false, 500, 422], what).toContain(await work());
        expect(said(), what).not.toContain("ZZSECRET");
      });
  });
});

/* ---------------------------------------------------------- the writing */

const snapshot = async (schoolId = ids.college) => JSON.stringify(await owner.caseFile.findMany({ where: { schoolId }, orderBy: { id: "asc" }, include: { parties: { orderBy: { id: "asc" } }, steps: { orderBy: { id: "asc" } }, orders: { orderBy: { id: "asc" } }, grievance: true } }));
/** Proved, reported, a notice to show cause answered, one punishment waiting for the head. */
const proved = async () => {
  const id = await enter();
  const other = await partyOf(id, "OTHER");
  await done(step("ICC1", id, "COPY_SENT", "2026-12-02", { partyId: other }));
  await done(step("ICC1", id, "INQUIRY_ENDED", "2026-12-04"));
  await done(post("ICC1", `${CASE}/finding`, { caseId: id }, { finding: "PROVED", note: "" }));
  for (const code of ["REPORT", "REPORT_SENT"]) await done(step("ICC1", id, code, "2026-12-05"));
  const orderId = (await done(post("ICC1", `${CASE}/orders`, { caseId: id }, { partyId: other, actionCode: "REFORMATIVE", reasons: "ZZ reasons" }))).body.id as string;
  const stepId = (await owner.caseStep.findFirstOrThrow({ where: { caseId: id, code: "INQUIRY_ENDED" } })).id;
  return { id, other, orderId, stepId };
};
const today = at("2026-12-10", "09:00").toISOString();
/** Every write of the desk, with a body its own people may send. */
const writes = (c: { id: string; other: string; orderId: string; stepId: string }): [string, string, Record<string, string>, unknown][] => [
  ["a step", `${CASE}/steps`, { caseId: c.id }, { code: "NOTE", at: today, note: "ZZ a word" }],
  ["stepping aside", `${CASE}/steps`, { caseId: c.id }, { code: "STEPPED_ASIDE", at: today, note: "ZZ I know them" }],
  ["the head's own step", `${CASE}/steps`, { caseId: c.id }, { code: "SHOW_CAUSE", at: today, partyId: c.other, note: "ZZ say why" }],
  ["striking a step", `${CASE}/steps/{stepId}/strike`, { caseId: c.id, stepId: c.stepId }, { reason: "ZZ wrong" }],
  ["a finding", `${CASE}/finding`, { caseId: c.id }, { finding: "NOT_PROVED", note: "ZZ after all" }],
  ["a proposal", `${CASE}/orders`, { caseId: c.id }, { partyId: c.other, actionCode: "EXPELLED", reasons: "ZZ" }],
  ["a decision", `${CASE}/orders/{orderId}/decide`, { caseId: c.id, orderId: c.orderId }, { approve: false, inNameOf: "PRINCIPAL", reasons: "ZZ refused" }],
  ["taking a proposal back", `${CASE}/orders/{orderId}/take-back`, { caseId: c.id, orderId: c.orderId }, { reason: "ZZ mistaken" }],
  ["a hold", `${CASE}/hold`, { caseId: c.id }, { hold: "POLICE", at: today, note: "" }],
  ["an appeal", `${CASE}/appeals`, { caseId: c.id }, { partyId: c.other, to: "ZZ the board", at: today, note: "ZZ" }],
  ["an appeal's result", `${CASE}/appeals/result`, { caseId: c.id }, { at: today, orderStands: false, note: "ZZ set aside" }],
  ["adding a person", `${CASE}/people`, { caseId: c.id }, { part: "WITNESS", membershipId: people.STRANGER.membershipId, typedName: null }],
  ["taking somebody off", `${CASE}/people/{partyId}/remove`, { caseId: c.id, partyId: c.other }, { reason: "ZZ not them" }],
  ["saying whom it is about", `${CASE}/about`, { caseId: c.id }, { membershipIds: [], typedNames: [], noneOfThese: true }],
  ["the reasons for a late one", `${CASE}/late`, { caseId: c.id }, { reason: "ZZ they were ill" }],
];

describe("what each person may write", () => {
  it("nobody without the seat writes anything of a case, and the refusal is that of a case that does not exist", async () => {
    const c = await proved();
    const before = await snapshot();
    for (const who of [...ALL.filter((w) => !ICC.includes(w) && w !== "HEAD"), null])
      for (const [what, path, params, body] of writes(c)) {
        const [real, unreal] = [await post(who, path, params, body), await post(who, path, { ...params, caseId: NOWHERE }, body)];
        expect([401, 403, 404], `${who} ${what}`).toContain(real.status);
        expect({ status: real.status, text: real.text }, `${who} ${what}`).toEqual({ status: unreal.status, text: unreal.text });
      }
    expect(await snapshot()).toBe(before);
    // Nor through the doors of the two sides, by whoever is on neither.
    for (const who of ALL.filter((w) => w !== "PUPIL" && w !== "OTHER"))
      for (const [path, body] of [["about", { membershipIds: [], typedNames: [], noneOfThese: true }], ["reply", { text: "ZZ an answer" }], ["appeal", { note: "ZZ an appeal" }]] as const)
        expect([401, 403, 404], `${who} ${path}`).toContain((await post(who, `/api/v1/voice/cases/{caseId}/${path}`, { caseId: c.id }, body)).status);
    expect((await post("PUPIL", "/api/v1/voice/cases/{caseId}/reply", { caseId: c.id }, { text: "ZZ in their name" })).status).not.toBe(200);
    expect(await snapshot()).toBe(before);
  });

  it("the head decides and does not inquire; the committee inquires and does not decide in the head's name, nor anybody their own proposal", async () => {
    const c = await proved();
    const before = await snapshot();
    const all = new Map(writes(c).map(([what, ...rest]) => [what, rest]));
    const does = async (who: Who, what: string) => { const [path, params, body] = all.get(what)!; return (await post(who, path, params, body)).status; };
    for (const what of ["stepping aside", "striking a step", "a finding", "a proposal", "adding a person", "taking somebody off", "the reasons for a late one", "taking a proposal back"]) expect([403, 404, 409, 422], `HEAD ${what}`).toContain(await does("HEAD", what));
    for (const what of ["a decision", "the head's own step", "saying whom it is about"]) for (const who of ["ICC1", "ICC2"] as const) expect([403, 404, 409, 422], `${who} ${what}`).toContain(await does(who, what));
    expect([403, 404, 409, 422]).toContain(await does("ICC2", "taking a proposal back"));
    expect(await snapshot()).toBe(before);
    expect(await does("HEAD", "a decision")).toBe(200);
  });

  it("sent twice at once, each is one", async () => {
    const c = await proved();
    const before = JSON.parse(await snapshot()) as { steps: unknown[]; orders: unknown[]; parties: unknown[] }[];
    const twice = async (who: Who, what: string) => {
      const [, path, params, body] = writes(c).find(([w]) => w === what)!;
      await signIn(who);
      const { POST } = (await import(/* @vite-ignore */ ROUTES.get(path)!)) as Record<string, Handler>;
      const url = path.replace(/\{(\w+)\}/g, (_, p: string) => params[p]!);
      __setHeaders({ "x-edulink-route": `POST ${url}` });
      const send = () => POST!(new Request(`http://localhost${url}`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve(params) });
      return (await Promise.all([send(), send()])).map((a) => a.status);
    };
    const grew = async () => { const [f] = JSON.parse(await snapshot()) as typeof before; return [f!.parties.length - before[0]!.parties.length, f!.steps.length - before[0]!.steps.length, f!.orders.length - before[0]!.orders.length]; };
    expect(await twice("ICC1", "adding a person")).toEqual([200, 200]);
    expect(await grew()).toEqual([1, 0, 0]);
    expect(await twice("ICC2", "a proposal")).toEqual([200, 200]);
    expect(await grew()).toEqual([1, 0, 1]);
    expect(await twice("ICC1", "a hold")).toEqual([200, 200]);
    expect(await grew()).toEqual([1, 1, 1]);
    expect(await twice("ICC2", "an appeal")).toEqual([200, 200]);
    expect(await grew()).toEqual([1, 2, 1]);
    expect((await twice("ICC2", "stepping aside")).filter((s) => s === 200).length).toBeGreaterThan(0);
    expect(await grew()).toEqual([2, 3, 1]);
    expect(await owner.caseStep.count({ where: { caseId: c.id, code: "STEPPED_ASIDE" } })).toBe(1);
  });

  it("a decision, a hold and a proposal of somebody named in the case while they waited for it are refused, as a step is", async () => {
    const c = await proved();
    const orders = () => owner.caseOrder.findMany({ where: { caseId: c.id }, select: { state: true, actionCode: true } });
    const before = await orders();
    const by = new Map(writes(c).map(([what, ...rest]) => [what, rest]));
    for (const [who, what] of [["HEAD", "a decision"], ["ICC2", "a hold"], ["ICC3", "a proposal"], ["MOVED", "an appeal"]] as const) {
      const waited = await owner.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "CaseFile" WHERE "id" = ${c.id} FOR UPDATE`;
        const [path, params, body] = by.get(what)!;
        const late = post(who, path, params, body).then((a) => a.status);
        await new Promise((r) => setTimeout(r, 2000));
        await tx.caseParty.create({ data: { schoolId: ids.college, caseId: c.id, part: "WITNESS", membershipId: people[who].membershipId } });
        return { late };
      }, { timeout: 30_000 });
      expect(await waited.late, `${who} ${what}`).toBe(404);
    }
    expect(await orders()).toEqual(before);
    expect((await owner.caseFile.findUniqueOrThrow({ where: { id: c.id } })).holdCode).toBeNull();
    expect(await owner.caseStep.count({ where: { caseId: c.id, code: { in: ["HOLD_PUT", "APPEAL", "ORDER"] } } })).toBe(0);
  });

  it("an id of another college or of another case is nobody's here", async () => {
    const c = await proved();
    const ragging = await full("RAGGING");
    const far = await owner.caseFile.create({ data: { schoolId: ids.far, kind: "HARASSMENT", reference: `ZBFAR${String(STAMP).slice(-4)}`, receivedAt: at("2026-12-01"), receivedHow: "PAPER", aboutAnsweredAt: at("2026-12-01"), parties: { create: [{ schoolId: ids.far, part: "COMPLAINED_OF", membershipId: people.FARHEAD.membershipId }] } }, include: { parties: true } });
    const [theirs, others] = [await paper("FAR"), await paper("ICC2")];
    const strangeStep = (await owner.caseStep.findFirstOrThrow({ where: { caseId: ragging.id } })).id;
    const before = [await snapshot(), await snapshot(ids.far)];
    const no = async (what: string, answer: Promise<{ status: number; text: string }>) => { const a = await answer; expect([403, 404, 409, 422], `${what}: ${a.text}`).toContain(a.status); none(a.text, [ragging.reference, far.reference, people.FARHEAD.name, "ZZSECRET"], what); };
    // The far committee's own member opens theirs, and neither end the other's.
    expect((await get("FAR", CASE, { params: { caseId: far.id } })).status).toBe(200);
    await no("another college's case", get("ICC1", CASE, { params: { caseId: far.id } }));
    for (const [what, path, params, body] of writes({ ...c, id: far.id })) await no(`${what} in another college's case`, post("ICC1", path, params, body));
    for (const [what, path, params, body] of writes({ ...c, id: ragging.id })) await no(`${what} in the other committee's case`, post("ICC1", path, params, body));
    const own = (path: string, body: unknown, more: Record<string, string> = {}) => post("ICC1", `${CASE}/${path}`, { caseId: c.id, ...more }, body);
    await no("a person of another college", own("people", { part: "WITNESS", membershipId: people.FAR.membershipId, typedName: null }));
    await no("a step about a person of another case", own("steps", { code: "COPY_SENT", at: today, partyId: far.parties[0]!.id }));
    await no("an order against a person of another case", own("orders", { partyId: far.parties[0]!.id, actionCode: "EXPELLED", reasons: "ZZ" }));
    await no("a person of another case taken off", own("people/{partyId}/remove", { reason: "ZZ not them" }, { partyId: far.parties[0]!.id }));
    await no("a step of another case struck", own("steps/{stepId}/strike", { reason: "ZZ wrong" }, { stepId: strangeStep }));
    await no("a seat of another college's committee at a hearing", own("steps", { code: "HEARING", at: at("2026-12-03").toISOString(), memberIds: [seats.ICC1, seats.ICC2, seats.FAR] }));
    await no("a seat of the other committee at a hearing", own("steps", { code: "HEARING", at: at("2026-12-03").toISOString(), memberIds: [seats.ICC1, seats.ICC2, seats.RAG1] }));
    for (const [what, fileId] of [["another college's upload", theirs], ["a colleague's upload", others], ["a paper of the other committee's case", ragging.fileId]] as const) await no(what, own("steps", { code: "NOTE", at: today, note: "ZZ", fileId }));
    expect([await snapshot(), await snapshot(ids.far)]).toEqual(before);
  });

  it("a field that is not the sender's to fill is not read: who wrote it, whose college, the state, the reference, a confirmed seat", async () => {
    const c = await proved();
    const forged = { schoolId: ids.far, caseId: NOWHERE, byUserId: people.HEAD.userId, createdByUserId: people.HEAD.userId, proposedByUserId: people.HEAD.userId, decidedByUserId: people.HEAD.userId, state: "APPROVED", struckAt: today, holdCode: "COURT", closedAt: today, reference: "ZZFORGED", findingCode: "PROVED", seat: "HEAD", id: "zzforged" };
    await done(post("ICC2", `${CASE}/steps`, { caseId: c.id }, { ...forged, code: "NOTE", at: today, note: "ZZ mine" }));
    expect(await owner.caseStep.findFirstOrThrow({ where: { caseId: c.id, code: "NOTE", note: "ZZ mine" } })).toMatchObject({ schoolId: ids.college, byUserId: people.ICC2.userId, struckAt: null });
    const made = (await done(post("ICC2", `${CASE}/orders`, { caseId: c.id }, { ...forged, partyId: c.other, actionCode: "EXPELLED", reasons: "ZZ" }))).body.id as string;
    expect(await owner.caseOrder.findUniqueOrThrow({ where: { id: made } })).toMatchObject({ schoolId: ids.college, state: "PROPOSED", proposedByUserId: people.ICC2.userId, decidedByUserId: null });
    await done(post("ICC2", `${CASE}/people`, { caseId: c.id }, { ...forged, addedByUserId: people.HEAD.userId, part: "WITNESS", membershipId: people.STRANGER.membershipId, typedName: null }));
    expect(await owner.caseParty.findFirstOrThrow({ where: { caseId: c.id, membershipId: people.STRANGER.membershipId } })).toMatchObject({ schoolId: ids.college, addedByUserId: people.ICC2.userId });
    const entered = (await done(post("ICC1", "/api/v1/cases", {}, { ...forged, grievanceId: NOWHERE, incidentId: NOWHERE, kind: "HARASSMENT", receivedHow: "PAPER", receivedAt: at("2026-12-08").toISOString(), text: "ZZ another complaint on paper", people: [{ part: "COMPLAINED_OF", membershipId: people.OTHER.membershipId, typedName: null, id: "zzforged", caseId: c.id }] }))).body.id as string;
    expect(await owner.caseFile.findUniqueOrThrow({ where: { id: entered } })).toMatchObject({ schoolId: ids.college, holdCode: null, closedAt: null, findingCode: null, createdByUserId: people.ICC1.userId });
    const f = await owner.caseFile.findUniqueOrThrow({ where: { id: c.id } });
    expect(f).toMatchObject({ holdCode: null, closedAt: null });
    expect(await owner.caseFile.count({ where: { reference: "ZZFORGED" } })).toBe(0);
  });
});

/* ---------------------------------------------------------- the whole of it */

describe("every door and every page", () => {
  /** What a page would send to the browser: every word and every property of what it returns, its parts that wait drawn too. */
  const seen = (node: unknown, out: string[], jobs: Promise<unknown>[], depth = 0): void => {
    if (node === null || node === undefined || typeof node === "boolean" || typeof node === "function") return;
    if (typeof node !== "object") return void out.push(String(node));
    if (depth > 40) return;
    if (Array.isArray(node)) return node.forEach((n) => seen(n, out, jobs, depth + 1));
    if (React.isValidElement<Record<string, unknown>>(node)) {
      for (const v of Object.values(node.props)) seen(v, out, jobs, depth + 1);
      if (typeof node.type === "function" && !("prototype" in node.type && (node.type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent)) {
        try {
          const drawn = (node.type as (p: unknown) => unknown)(node.props);
          if (drawn instanceof Promise) jobs.push(drawn.then((d) => seen(d, out, jobs, depth + 1), () => undefined));
        } catch {
          // A client part draws with hooks: what it is given is read above.
        }
      }
      return;
    }
    if (node instanceof Map || node instanceof Set) return [...node].forEach((n) => seen(n, out, jobs, depth + 1));
    if (node instanceof Date || node instanceof Promise) return;
    for (const v of Object.values(node)) seen(v, out, jobs, depth + 1);
  };
  it("called with the case's own ids in hand, none says a word of it: to the office only the register, that a complaint of the kind exists and by which reference; to the operator nothing", async () => {
    const one = await full();
    const pool: Record<string, string> = { membershipId: people.PUPIL.membershipId, studentMembershipId: people.PUPIL.membershipId, schoolId: ids.college, committeeId: ids.ICC, month: "2026-12", slug: `zz-gap-breakin-college-${STAMP}`, code: "ICC", kind: "RAGGING" };
    const [broad, echoed] = [`?q=${one.reference}&year=2026&month=2026-12&from=2026-11-01&to=2026-12-31&date=2026-12-02&format=csv&committeeId=${ids.ICC}&membershipId=${people.PUPIL.membershipId}&caseId=${one.id}&id=${one.id}&kind=HARASSMENT&page=1`, [one.reference, one.id]];
    const doors = ENDPOINTS.filter((e) => e.method === "GET" && ROUTES.has(e.path) && !e.path.endsWith("/events"));
    const APP = resolve(__dirname, "../src/app");
    const pages = (readdirSync(APP, { recursive: true }) as string[]).filter((f) => f.endsWith("page.tsx"));
    const fill = (path: string, name: RegExp) => Object.fromEntries([...path.matchAll(name)].map((m) => [m[1]!, pool[m[1]!] ?? one.id]));
    /** Six at a time: all are asked by one person, so that one session serves them. */
    const crowd = async <T,>(list: T[], work: (x: T) => Promise<void>) => {
      const queue = [...list];
      await Promise.all(Array.from({ length: 6 }, async () => { for (let x = queue.shift(); x !== undefined; x = queue.shift()) await work(x); }));
    };
    // Two of them each time, as each is a thousand requests; ZZ_WHO=HEAD,OTHER,... asks as anybody else of this suite (all were, on 24 December 2026).
    for (const who of (process.env.ZZ_WHO?.split(",") ?? ["OFFICE", "OPERATOR"]) as Who[]) {
      const found: string[] = [];
      let answered = 0;
      /** An id that the address itself carries is no news to whoever sent it. */
      const note = (path: string, text: string, echo: string[]) => {
        const got = one.marks.filter((m) => !echo.includes(m) && text.includes(m));
        if (got.length > 0) found.push(`${path}: ${got.join(" ")}`);
      };
      await signIn(who);
      await say(async () => {
        await crowd(doors, async (e) => {
          const params = fill(e.path, /\{(\w+)\}/g);
          const url = e.path.replace(/\{(\w+)\}/g, (_, p: string) => params[p]!);
          const { GET } = (await import(/* @vite-ignore */ ROUTES.get(e.path)!)) as Record<string, Handler>;
          for (const query of ["", broad]) {
            const a = await GET!(new Request(`http://localhost${url}${query}`), { params: Promise.resolve(params) });
            if (a.status === 200) answered++;
            note(`${e.path}${query && "?"}`, Buffer.from(await a.arrayBuffer()).toString("utf8"), [...Object.values(params), ...(query ? echoed : [])]);
          }
        });
        await crowd(pages, async (f) => {
          const params = fill(f, /\[(\w+)\]/g);
          const page = (await import(/* @vite-ignore */ join(APP, f))) as { default: (p: unknown) => Promise<unknown>; generateMetadata?: (p: unknown) => Promise<unknown> };
          for (const search of [{}, { q: one.reference, caseId: one.id, month: "2026-12", year: "2026", tab: "audit" }]) {
            const props = () => ({ params: Promise.resolve(params), searchParams: Promise.resolve(search) });
            const [out, jobs]: [string[], Promise<unknown>[]] = [[], []];
            try {
              out.push(JSON.stringify((await page.generateMetadata?.(props())) ?? ""));
              seen(await page.default(props()), out, jobs);
              for (let i = 0; i < jobs.length && i < 400; i++) await jobs[i];
              answered++;
            } catch {
              // Not this person's page: it sends them away, or is not found.
            }
            note(f, out.join("\n"), [...Object.values(params), ...("q" in search ? echoed : [])]);
          }
        });
      });
      // The register of complaints says that one of the kind exists, and which (lib/iqac.ts grievanceDesk).
      const register = /iqac\/grievances|admin\/grievances/;
      expect.soft(found.filter((x) => !(["OFFICE", "HEAD", "COORD"].includes(who) && register.test(x) && !/ZZSECRET/.test(x))), who).toEqual([]);
      expect.soft(answered, who).toBeGreaterThan(who === "OFFICE" ? 600 : 60);
    }
  }, 1_400_000);
});
