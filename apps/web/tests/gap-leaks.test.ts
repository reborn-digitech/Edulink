/**
 * The two leaks of the most private words (23 December 2026).
 *
 *   LEAK-01  the assistant never reads a students' complaint, a report to the safety centre or a case for a person, and
 *            no door of the catalog that sounds like one is readable until somebody has looked at it (REVIEWED below);
 *   LEAK-02  the safety centre's log says nothing of a harassment or a ragging complaint, new or old;
 *   LEAK-03  nor does the assistant read a mentor's notes, a case of unfair means, why somebody was away, on leave or
 *            excused, why their access was paused, or the numbers they are paid by (the owner: "Close the private ones").
 *
 * A scratch ZZ college of this suite's own, removed at the end by its ids.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import * as React from "react";
import type { ZodTypeAny } from "zod";
import type { ActiveContext } from "@/lib/session";
import { createSession } from "@/lib/session";
import { ROLES } from "@/lib/constants";
import * as iqac from "@/lib/iqac";
import { audit } from "@/lib/audit";
import { listAudit } from "@/lib/safety";
import { decideLeave } from "@/lib/leave";
import { notify } from "@/lib/notify";
import { translator } from "@/lib/i18n/dictionary";
import { LOCALES } from "@/lib/i18n/locales";
import { ENDPOINTS } from "@/lib/api-catalog";
import { NAV } from "@/lib/nav";
import { chooseDoors, runDoors } from "@/lib/assistant/router";
import { hintsOf, neverReadWhy, readableDoorsFor, type DataContext } from "@/lib/assistant/doors";
import { DOOR_LOADERS } from "@/lib/assistant/door-loaders";
import { summariseDoor } from "@/lib/assistant/summary";
import { GET as safetyDoor } from "@/app/api/v1/admin/safety/route";
import { GET as leaveDoor } from "@/app/api/v1/admin/leave/route";
import { GET as noticesDoor } from "@/app/api/v1/shared/notifications/route";
import { GET as grievancesDoor } from "@/app/api/v1/iqac/grievances/route";
import { GET as voiceDoor } from "@/app/api/v1/voice/route";
import SafetyPage from "@/app/(app)/admin/safety/page";
import { AuditTable } from "@/app/(app)/admin/safety/audit-table";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
type Who = "IQAC" | "ADMIN" | "PRINCIPAL" | "STUDENT";
const NAMES: Record<Who, string> = { IQAC: "ZZ Gap leaks IQAC", ADMIN: "ZZ Gap leaks Office", PRINCIPAL: "ZZ Gap leaks Head", STUDENT: "ZZ Asha Patil" };
const people = {} as Record<Who, { user: string; membership: string }>;
const users: string[] = [];
let college = "";
const WORDS = "ZZ he waits for me outside the laboratory every evening";
const FEE_WORDS = "ZZ my scholarship is not in the ledger";

const ctx = (role: Who): ActiveContext => ({
  sessionId: "test",
  membershipId: people[role].membership,
  schoolId: college,
  role: role as ActiveContext["role"],
  user: { id: people[role].user, name: NAMES[role], preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const at = (day: string, time: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T${time}:00+05:30`) });
const signIn = async (role: Who) => {
  __resetCookies();
  __setHeaders({});
  await createSession(people[role].user, { schoolId: college, role: role as never });
};
const file = async (kind: "HARASSMENT" | "RAGGING" | "FEES", text: string) => (await iqac.fileGrievance(ctx("STUDENT"), { kind, text, fileId: null, anonymousToStaff: false })).grievances.find((g) => g.text === text)!.id;
/** The rows the page hands to its table, found in the page as it is returned. */
const tableRows = (node: unknown): unknown[] => {
  if (Array.isArray(node)) return node.flatMap(tableRows);
  if (!React.isValidElement<{ rows?: unknown[]; children?: unknown }>(node)) return [];
  return node.type === AuditTable ? node.props.rows! : tableRows(node.props.children);
};
const rowsAbout = (id: string) => db.auditLog.findMany({ where: { schoolId: college, targetId: id }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  college = (await db.school.create({ data: { name: `ZZ Gap leaks college ${STAMP}`, slug: `zz-gap-leaks-${STAMP}`, code: `ZGL${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-leaks-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: '["ENGINEERING"]' } as never, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: college, module })) });
  for (const role of Object.keys(NAMES) as Who[]) {
    const user = (await db.user.create({ data: { name: NAMES[role], email: `zz-gap-leaks-${role.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
    users.push(user);
    people[role] = { user, membership: (await db.membership.create({ data: { userId: user, schoolId: college, role, status: "ACTIVE" }, select: { id: true } })).id };
  }
}, 60_000);

afterEach(() => void vi.useRealTimers());

afterAll(async () => {
  __resetCookies();
  if (college) {
    await db.auditLog.deleteMany({ where: { schoolId: college } });
    await db.grievance.deleteMany({ where: { schoolId: college } });
    await db.leaveRequest.deleteMany({ where: { schoolId: college } });
    await db.notification.deleteMany({ where: { schoolId: college } });
  }
  if (users.length) {
    await db.rateLimit.deleteMany({ where: { bucket: { in: users.map((u) => `assistant-tool:${u}`) } } });
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.membership.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  if (college) await db.school.delete({ where: { id: college } });
  await db.$disconnect();
}, 60_000);

/* -------------------------------------------------------------------------- */

const none = hintsOf("", new Date("2027-01-04T06:00:00Z"));
const asks = async (role: Who, door: string, question: string) => {
  await signIn(role);
  const data: DataContext = { role: role as DataContext["role"], membershipId: people[role].membership, children: [], childId: null, duties: [], now: new Date() };
  const chosen = chooseDoors({ hits: [{ door: `GET ${door}`, similarity: 0.95 }], language: "en", ctx: data, hints: none });
  return (await runDoors({ chosen, ctx: data, schoolId: college, userId: people[role].user, question, hints: none, lexicon: [], firstNumber: 1, conversationId: null, now: new Date() })).map((r) => r.data ?? "").join("\n");
};

describe("LEAK-01: the assistant never reads a complaint for a person", () => {
  it("\"any open complaints?\" puts no complaint's words before the model, whoever asks; the desk and the student's page still answer", async () => {
    await file("HARASSMENT", WORDS);
    await file("FEES", FEE_WORDS);
    for (const role of ["IQAC", "ADMIN", "PRINCIPAL"] as const) expect({ role, read: await asks(role, "/api/v1/iqac/grievances", "any open complaints?") }).toEqual({ role, read: "" });
    expect(await asks("STUDENT", "/api/v1/voice", "what happened to my complaint?")).toBe("");

    await signIn("ADMIN");
    const desk = (await (await grievancesDoor(new Request("http://localhost/api/v1/iqac/grievances"))).json()) as { data?: { items: { text: string; by: string }[] }; items?: { text: string; by: string }[] };
    expect((desk.data?.items ?? desk.items)!.map((g) => [g.text, g.by])).toEqual(expect.arrayContaining([["A case exists. Its words are not shown here.", "Name withheld"], [FEE_WORDS, NAMES.STUDENT]]));
    expect(JSON.stringify(desk)).not.toContain(WORDS);
    await signIn("STUDENT");
    expect(await (await voiceDoor()).text()).toContain(WORDS);
  });

  it("has a true reason for each closed door and no loader, and the page is still in the person's menu", () => {
    for (const path of ["/api/v1/iqac/grievances", "/api/v1/voice", "/api/v1/iqac/committees", "/api/v1/admin/safety", "/api/v1/hostel/expulsions", "/api/v1/hostel/squad-rounds",
      "/api/v1/academics/mentoring", "/api/v1/shared/mentoring/{threadId}", "/api/v1/duties/exam-squad", "/api/v1/duties/anti-ragging"]) {
      const e = ENDPOINTS.find((x) => x.method === "GET" && x.path === path);
      expect(e, path).toBeDefined();
      expect(neverReadWhy(e!), path).toMatch(/never handed to the model/);
      expect(DOOR_LOADERS[path], path).toBeUndefined();
    }
    expect(JSON.stringify(NAV.IQAC)).toContain('"/iqac/grievances"');
    expect(JSON.stringify(NAV.STUDENT)).toContain('"/student/voice"');
  });

  it("does not hand on a student's own caste category from the doors that carry it beside other things", () => {
    const summed = (door: string, raw: unknown) => summariseDoor(raw, { door, hints: none, question: "what do I owe", firstNumber: 1 }).text;
    expect(summed("/api/v1/student/ledger", { student: { programme: "B.Com", category: "SC" }, totals: { netDuePaise: 1240000 } })).not.toMatch(/\bSC\b/);
    expect(summed("/api/v1/student/ledger", { student: { programme: "B.Com", category: "SC" }, totals: { netDuePaise: 1240000 } })).toContain("₹12,400");
    expect(summed("/api/v1/placement/students", { students: [{ record: { cgpa: 8.1, category: "OBC" } }, { record: { cgpa: 7.2, category: "SC" } }] })).not.toMatch(/OBC|\bSC\b/);
    expect(summed("/api/v1/college/admissions/applications", { items: [{ status: "ADMITTED", category: "EWS" }, { status: "APPLIED", category: "SC" }] })).not.toMatch(/EWS|\bSC\b/);
    // The papers asked for and the quota tell the category as well; whether the papers are complete is still read.
    const papers = { status: "APPLIED", category: "SC", quota: "MINORITY", documents: [{ doc: "caste", required: true, status: "PENDING", note: "ZZ SC certificate not clear" }], scrutinyComplete: false };
    for (const [door, raw] of [["/api/v1/college/admissions/applications", { items: [papers] }], ["/api/v1/college/admissions/applications/{applicationId}", papers]] as const) {
      expect(summed(door, raw)).not.toMatch(/caste|\bSC\b|MINORITY/);
      expect(summed(door, raw)).toContain("scrutinyComplete: no");
    }
    expect(summed("/api/v1/admin/staff", { staff: [{ staffRecord: { designation: "Clerk", socialCategory: "ST" } }] })).not.toMatch(/\bST\b/);
    // The seat a student was admitted on says it too, and whom it was set aside for says more: neither is handed on.
    const seat = { studentCode: "ZZ-11", programmeCode: "BE-COMP", yearOfStudy: 2, socialCategory: "NT_B", seatKind: "NT_B", seatShare: "ORPHAN" };
    for (const [door, raw] of [["/api/v1/academics/students", { seats: [seat], unseated: [] }], ["/api/v1/college/admissions/applications", { items: [{ status: "ADMITTED", ...seat }] }]] as const) {
      expect(summed(door, raw)).not.toMatch(/NT_B|ORPHAN/);
      expect(summed(door, raw)).toMatch(/yearOfStudy: 2|year ?of ?study: ?2/i);
    }
    expect(summed("/api/v1/academics/students", { seats: [{ programmeCode: "BSC", socialCategory: "NT_C", seatKind: "MANAGEMENT", seatShare: "DISABILITY" }] })).not.toMatch(/NT_C|MANAGEMENT|DISABILITY/);
    // An assignment's category is a kind of work and is still read.
    expect(summed("/api/v1/family/student/assignments", { todo: [{ title: "Essay", category: "HOMEWORK" }] })).toContain("HOMEWORK");
  });
});

/* ---- the whole catalog ----------------------------------------------------- */

/** A door's path, its summary, or a field of its answer that says it may hold one of the kinds the assistant is kept from. */
const SUBJECT = /grievance|complain|ragging|harass|safeguard|incident|health|medic|sick|illness|blood|allerg|disab|counsel|mentor|therap|malpractice|unfair means|misconduct|disciplin|expulsion|expel|suspen|punish|bully|abuse|caste|religio|minorit|income|poverty|bank|payee|ifsc|absence.?note|condonation|social.?category/i;
const FIELD = /^(?:any|gender|category|ews|bpl)$|grievance|complain|ragging|harass|incident|health|medic|sick|blood|allerg|disab|counsel|mentor|mentee|malpractice|misconduct|disciplin|expulsion|suspen|bully|caste|religio|minorit|income|bank|ifsc|pfuan|absencenote|condonation|socialcategory/i;

function fieldsOf(schema: ZodTypeAny | undefined, depth = 0, out = new Set<string>()): Set<string> {
  let cur = schema as unknown as { _def: Record<string, never>; shape?: Record<string, ZodTypeAny> } | undefined;
  for (let i = 0; i < 12 && cur; i++) {
    const d = cur._def as unknown as { typeName: string; type: never; valueType: never; options: ZodTypeAny[] | Map<unknown, ZodTypeAny>; left: ZodTypeAny; right: ZodTypeAny; schema: never; in: never; innerType: never; getter: () => never };
    if (d.typeName === "ZodObject") {
      for (const [k, v] of Object.entries(cur.shape!)) {
        out.add(k);
        if (depth < 8) fieldsOf(v, depth + 1, out);
      }
      return out;
    }
    // Nobody can tell from the catalog what an untyped value holds: it is looked at like a field of that kind.
    if (d.typeName === "ZodAny" || d.typeName === "ZodUnknown") return out.add("any");
    if (d.typeName === "ZodUnion" || d.typeName === "ZodDiscriminatedUnion") {
      for (const o of d.options.values()) fieldsOf(o, depth, out);
      return out;
    }
    if (d.typeName === "ZodIntersection") return fieldsOf(d.right, depth, fieldsOf(d.left, depth, out));
    cur = d.typeName === "ZodArray" ? d.type : d.typeName === "ZodRecord" ? d.valueType : d.typeName === "ZodEffects" ? d.schema : d.typeName === "ZodPipeline" ? d.in : d.typeName === "ZodLazy" ? d.getter() : d.innerType;
  }
  return out;
}
const soundsPrivate = (e: { path: string; summary: string; response?: ZodTypeAny }) => SUBJECT.test(`${e.path} ${e.summary}`) || !e.response || [...fieldsOf(e.response)].some((f) => FIELD.test(f));

/**
 * The readable doors that sound like one of those kinds, each looked at on 23 December 2026. A NEW DOOR THAT FAILS THE
 * CASE BELOW: if its answer holds a complaint, a case, health, or a person's caste, religion or income, add it to
 * NEVER_DOORS in src/lib/assistant/doors.ts; only if it holds none of these, add it here under the reason that is true.
 */
const REVIEWED: Record<string, string[]> = {
  "the word names something else (a kind of homework, book, post or fee plan; the question bank; the note on how to pay; a report's question whether there is a way to complain; a setting; a device)": [
    "/me", "/staff/assignments", "/family/student/assignments", "/family/overview", "/family/assignments", "/family/report-cards/{cardId}", "/shared/bulletin", "/shared/bulletin/global", "/community/schools/{schoolId}",
    "/teaching/assignments/{assignmentId}", "/teaching/classes/{classId}/report-cards", "/library/titles", "/library/titles/{titleId}", "/library/college-settings", "/accounts/fee-structures", "/accounts/overview",
    "/academics/offerings/{offeringId}/work", "/academics/work/{assignmentId}", "/fees/settings", "/fees/receipts/{receiptId}", "/fees/family", "/family/fees/mine", "/gigs/questions", "/messaging/overview", "/office/self-read-age", "/admin/attendance-devices",
    "/iqac/evidence", "/iqac/yearly-report", "/duties/clinical", "/college/scholarships/schemes", "/expert/earnings",
  ],
  "who mentors whom, or how many, with no word of what was said": [
    "/staff/experts", "/shared/expert/profile", "/community/mentoring/options", "/alumni/home", "/alumni/directory", "/admin/alumni", "/alumni/college", "/admin/alumni/college", "/academics/structure", "/academics/offerings", "/academics/faculty-home",
    "/academics/hod-home", "/shared/mentoring", "/student/points",
  ],
  "counts alone": ["/principal/trends", "/principal/college", "/iqac/overview", "/hostel/college-table", "/admin/assistant/usage", "/placement/summary", "/placement/analytics", "/college/admissions/rounds/{roundId}/vacancy"],
  "a person's caste category, taken out before the model reads the rest (summary.ts)": [
    "/admin/people/{membershipId}/staff-record", "/admin/staff", "/staff/profile", "/placement/students", "/placement/drives/{driveId}/eligibility", "/student/placement", "/college/admissions/applications", "/college/admissions/applications/{applicationId}",
    "/student/scholarships", "/accounts/ledger/{studentMembershipId}", "/student/ledger", "/academics/students",
  ],
  "one private fact beside others, taken out before the model reads the rest (summary.ts; the case on every door's private facts below)": [
    "/academics/lectures/{lectureId}", "/staff/attendance/register", "/family/students/{membershipId}/absence-notes", "/academics/condonations", "/academics/mine", "/exam-cell/sessions/{sessionId}", "/admin/people",
    "/admin/payroll/salaries", "/admin/payroll/runs/{month}", "/expert/payout",
    "/staff/posts", "/staff/posts/{postId}", "/family/student/overview",
  ],
  "the college's own income and spending by head, added up, with no person in it": ["/accounts/year"],
};

describe("LEAK-01: every door of the catalog", () => {
  it("no role's assistant may read a door that sounds like a complaint, a case, health, caste, religion, income or bank details unless it was looked at", () => {
    const readable = new Map([...ROLES].flatMap((r) => readableDoorsFor(r)).concat(ENDPOINTS.filter((e) => e.method === "GET" && !neverReadWhy(e))).map((e) => [e.path, e]));
    expect(readable.size).toBeGreaterThan(300);
    const reviewed = Object.values(REVIEWED).flat().map((p) => `/api/v1${p}`);
    expect(new Set(reviewed).size).toBe(reviewed.length);
    const found: string[] = [...readable.values()].filter(soundsPrivate).map((e) => e.path);
    expect(found.filter((p) => !reviewed.includes(p)), "doors nobody has looked at").toEqual([]);
    expect(reviewed.filter((p) => !found.includes(p)), "looked at, and no longer such a door").toEqual([]);
  });

  it("the check sees a new door of this kind by its path, its summary, its fields and an answer it does not describe", () => {
    const text = ENDPOINTS.find((e) => e.path === "/api/v1/iqac/grievances" && e.method === "GET")!.response;
    expect(soundsPrivate({ path: "/api/v1/cases/complaints", summary: "x", response: undefined })).toBe(true);
    expect(soundsPrivate({ path: "/api/v1/x", summary: "What a student told the counsellor" })).toBe(true);
    expect(soundsPrivate({ path: "/api/v1/x", summary: "x" })).toBe(true);
    expect(fieldsOf(text).has("ombudspersonNote")).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */

/** An answer made from the door's own description, each text in it a mark; and where each mark stands. */
function sampleOf(door: string): { raw: unknown; at: Map<string, string>; /** The codes a text may be, by where it stands. */ codes: Map<string, string[]> } {
  const at = new Map<string, string>();
  const codes = new Map<string, string[]>();
  const build = (z: ZodTypeAny, path: string, depth: number): unknown => {
    const d = z._def as { typeName: string; type: ZodTypeAny; valueType: ZodTypeAny; options: ZodTypeAny[] | Map<unknown, ZodTypeAny>; left: ZodTypeAny; right: ZodTypeAny; schema: ZodTypeAny; in: ZodTypeAny; innerType: ZodTypeAny; getter: () => ZodTypeAny; values: string[] };
    if (depth > 9) return null;
    if (d.typeName === "ZodObject") return Object.fromEntries(Object.entries((z as unknown as { shape: Record<string, ZodTypeAny> }).shape).map(([k, v]) => [k, build(v, path ? `${path}.${k}` : k, depth + 1)]));
    if (d.typeName === "ZodArray") return [build(d.type, path, depth + 1)];
    if (d.typeName === "ZodRecord") return { any: build(d.valueType, `${path}.any`, depth + 1) };
    if (d.typeName === "ZodIntersection") return Object.assign({}, build(d.left, path, depth), build(d.right, path, depth));
    if (d.typeName === "ZodUnion" || d.typeName === "ZodDiscriminatedUnion") {
      const all = [...d.options.values()].map((o) => build(o, path, depth + 1));
      return all.every((v) => v && typeof v === "object" && !Array.isArray(v)) ? Object.assign({}, ...(all as object[])) : all[0];
    }
    const inner = d.typeName === "ZodEffects" ? d.schema : d.typeName === "ZodPipeline" ? d.in : d.typeName === "ZodLazy" ? d.getter() : d.innerType;
    if (inner) return build(inner, path, depth + 1);
    if (d.typeName === "ZodNumber") return 7;
    if (d.typeName === "ZodBoolean") return true;
    if (d.typeName === "ZodEnum") codes.set(path, d.values);
    at.set(`zz${at.size}zz`, path);
    return `zz${at.size - 1}zz`;
  };
  const e = ENDPOINTS.find((x) => x.method === "GET" && x.path === `/api/v1${door}`);
  expect(e?.response, `${door} is a door with a described answer`).toBeDefined();
  return { raw: build(e!.response!, "", 0), at, codes };
}
/** Where each text stands that the model is given of such an answer. */
const readOf = (door: string) => {
  const { raw, at, codes } = sampleOf(door);
  const text = summariseDoor(raw, { door: `/api/v1${door}`, hints: none, question: "", firstNumber: 1, maxChars: 1_000_000 }).text;
  return { all: [...at.values()], read: [...at].filter(([mark]) => text.includes(mark)).map(([, path]) => path), text, codes };
};

/** What the model never reads on a door it does read, and one thing it still reads there. */
const PRIVATE: Record<string, { never: string[]; still: string }> = {
  "/student/points": { never: ["items.decisionNote"], still: "items.status" },
  "/academics/points": { never: ["items.decisionNote"], still: "items.status" },
  "/academics/internal/corrections": { never: ["items.reason", "items.decisionNote"], still: "items.status" },
  "/academics/lectures/{lectureId}": { never: ["entries.absenceNote.reason", "entries.absenceNote.text", "lecture.cancelReason"], still: "entries.status" },
  "/academics/lectures": { never: ["notHeld.cancelReason"], still: "notHeld.courseCode" },
  "/academics/faculty-home": { never: ["today.notHeld.cancelReason"], still: "today.notHeld.courseCode" },
  "/staff/attendance/register": { never: ["roster.note", "roster.absenceNote.reason", "roster.absenceNote.text"], still: "roster.status" },
  "/staff/posts": { never: ["posts.vacantReason", "keyVacant.vacantReason"], still: "posts.state" },
  "/staff/posts/{postId}": { never: ["category", "vacantReason"], still: "state" },
  "/staff/attendance/me": { never: ["days.note"], still: "days.status" },
  "/office/staff-attendance": { never: ["rows.note"], still: "rows.status" },
  "/family/attendance": { never: ["days.note", "summary.recent.note"], still: "days.status" },
  "/family/overview": { never: ["todayRecord.note", "attendance.recent.note", "undertakings.name", "undertakings.missing"], still: "todayRecord.status" },
  "/family/student/overview": { never: ["attendance.recent.note", "undertakings.name", "undertakings.missing"], still: "attendance.recent.status" },
  "/family/students/{membershipId}/absence-notes": { never: ["notes.reason", "notes.text"], still: "notes.dateKey" },
  "/admin/leave": { never: ["pending.reason", "pending.kind", "pending.decisionNote", "decided.kind", "decided.decisionNote"], still: "pending.fromDateKey" },
  "/admin/calendar": { never: ["leave.reason", "leave.kind", "leave.decisionNote"], still: "entries.kind" },
  "/staff/leave": { never: ["requests.reason", "requests.kind", "requests.decisionNote"], still: "requests.status" },
  "/hostel/leave": { never: ["items.reason", "items.kind", "items.destination", "items.decisionNote"], still: "items.status" },
  "/hostel/night": { never: ["leaves.kind"], still: "leaves.state" },
  "/hostel/overview": { never: ["leaveToday.reason", "leaveToday.kind", "leaveToday.destination", "lateReturns.reason", "lateReturns.kind"], still: "leaveToday.status" },
  "/family/hostel": { never: ["leave.reason", "leave.kind", "leave.destination", "leave.decisionNote"], still: "leave.status" },
  "/academics/condonations": { never: ["items.ground", "items.note", "items.decisionNote"], still: "items.status" },
  "/academics/mine": { never: ["condonations.ground", "condonations.note", "condonations.decisionNote"], still: "condonations.status" },
  "/exam-cell/sessions/{sessionId}": { never: ["forms.waiverReason", "malpractice.note", "malpractice.decision", "malpractice.decisionNote", "graces.reason", "graces.decisionNote"], still: "graces.status" },
  "/exam-cell": { never: ["graceWaiting.reason"], still: "graceWaiting.sessionName" },
  // An open case of unfair means, and a student debarred for one, are among these codes.
  "/exam-cell/sessions/{sessionId}/results": { never: ["heldBack.reason"], still: "run.status" },
  "/exam-cell/sessions/{sessionId}/missed-papers": { never: ["opened.reason"], still: "opened.courseCode" },
  "/exam-cell/after": { never: ["backlogs.missed.reason", "credits.apaarId"], still: "backlogs.missed.sessionName" },
  "/exam-cell/mine": { never: ["backlogs.missed.reason", "heldBack.reason"], still: "heldBack.sessionName" },
  "/iqac/faculty-records/credentials": { never: ["items.rows.number", "left.rows.number"], still: "items.rows.state" },
  "/iqac/faculty-records/history": { never: ["items.degrees.returnedReason", "items.posts.returnedReason"], still: "items.degrees.state" },
  "/iqac/research": { never: ["items.detail.retractedReason"], still: "items.retractedOn" },
  "/admin/people": { never: ["members.suspendedReason"], still: "members.status" },
  "/admin/alumni": { never: ["alumni.muteReason"], still: "alumni.lastClass" },
  "/academics/late-registrations": { never: ["items.reason"], still: "items.status" },
  "/accounts/concessions": { never: ["items.reason"], still: "items.kind" },
  "/fees/pupils/{studentMembershipId}": { never: ["concessions.reason"], still: "concessions.kind" },
  "/admin/payroll/advances": { never: ["advances.reason", "advances.decisionNote"], still: "advances.status" },
  "/account/payslips": { never: ["advances.reason", "advances.decisionNote"], still: "advances.status" },
  "/library/fines": { never: ["items.waivedReason"], still: "items.reason" },
  "/library/mine": { never: ["fines.waivedReason"], still: "fines.reason" },
  "/library/members/{membershipId}": { never: ["fines.waivedReason"], still: "fines.reason" },
  "/office/substitutions": { never: ["lessons.substitute.declineReason"], still: "lessons.substitute.note" },
  "/staff/substitutions/me": { never: ["items.declineReason"], still: "items.note" },
  "/college/admissions/applications": { never: ["items.cancelReason", "items.supernumeraryReason", "items.refundAsk.reason", "items.refundAsk.note", "items.documents.note"], still: "items.status" },
  "/college/admissions/applications/{applicationId}": { never: ["cancelReason", "supernumeraryReason", "refundAsk.reason", "refundAsk.note", "documents.note"], still: "refundAsk.status" },
  "/college/admissions/refund-exceptions": { never: ["items.reason", "items.note"], still: "items.status" },
  "/placement/internships": { never: ["internships.host.name", "internships.host.role", "internships.host.phone", "internships.host.email", "internships.cancelledReason", "internships.visits.note"], still: "internships.visits.on" },
  "/student/placement": { never: ["internships.host.name", "internships.host.phone", "internships.host.email", "internships.cancelledReason", "internships.visits.note"], still: "internships.cancelledOn" },
  "/family/placement": { never: ["internships.host.name", "internships.host.phone", "internships.host.email", "internships.cancelledReason", "internships.visits.note"], still: "internships.cancelledOn" },
  "/duties/teaching-practice": { never: ["postings.cancelled.reason"], still: "postings.from" },
  "/admin/payroll/salaries": { never: ["staff.salary.pfUan", "staff.salary.esiNumber", "staff.salary.panLast4", "staff.salary.bankLast4", "staff.salary.bankIfsc", "staff.salary.bankName", "staff.salary.upiMasked"], still: "staff.designation" },
  "/admin/payroll/runs/{month}": { never: ["slips.bankLast4", "slips.upiMasked"], still: "slips.designation" },
  "/expert/payout": { never: ["payout.upiId", "payout.bankLast4", "payout.ifsc", "payout.panLast4", "payout.gstin", "payout.note"], still: "payout.status" },
  "/expert/invoices": { never: ["invoices.seller.gstin", "invoices.buyer.gstin"], still: "invoices.number" },
  "/gigs/questions": { never: ["payee.upiId"], still: "contributions.status" },
  "/iqac/faculty-records": { never: ["items.panLast4"], still: "items.designation" },
  "/shared/mentoring": { never: ["threads.purpose", "requests.purpose"], still: "threads.status" },
  "/shared/notifications": { never: ["items.body"], still: "items.title" },
};
/** A field of one of these names is nobody's to hand to the model, on whatever door it comes. */
const NEVER_NAMED = /^(?:absenceNote|ground|waiverReason|waivedReason|malpractice|suspendedReason|muteReason|supernumeraryReason|cancelReason|bankLast4|bankIfsc|ifsc|upiId|upiMasked|panLast4|pfUan|esiNumber)$/;

describe("LEAK-03: the private facts the owner closed on 23 December 2026", () => {
  it("each stands in its door's answer and is not read, while the rest of that answer still is", () => {
    const wrong = Object.entries(PRIVATE).flatMap(([door, { never, still }]) => {
      const { all, read } = readOf(door);
      return [...never.filter((p) => !all.includes(p)).map((p) => `${door}: ${p} is no longer in the answer`), ...never.filter((p) => read.includes(p)).map((p) => `${door}: ${p} is read`), ...(read.includes(still) ? [] : [`${door}: of ${read.join(" ")}, not ${still}`])];
    });
    expect(wrong).toEqual([]);
    // Whether a paper was handed in with the ask is a yes or a no, which carries no mark.
    for (const door of ["/academics/condonations", "/academics/mine"]) expect(readOf(door).text).not.toContain("hasDocument");
  });

  it("no door of the catalog, now or later, hands the model a field of these names, nor the reason or the kind of anybody's leave", () => {
    const doors = ENDPOINTS.filter((e) => e.method === "GET" && e.response && !neverReadWhy(e)).map((e) => e.path.replace("/api/v1", ""));
    const found: string[] = [];
    for (const door of doors) {
      const { all, read } = readOf(door);
      for (const p of read) {
        const parts = p.split(".");
        const row = parts.slice(0, -1).join(".");
        const last = parts[parts.length - 1]!;
        const ofLeave = ["fromAt", "fromDateKey"].some((k) => all.includes(`${row}.${k}`)) && ["decidedByName", "backBy"].some((k) => all.includes(`${row}.${k}`));
        if (parts.some((x) => NEVER_NAMED.test(x)) || (ofLeave && ["reason", "kind", "decisionNote", "destination"].includes(last))) found.push(`${door} ${p}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("nor a code that says unfair means, a debarment, ragging, harassment, a punishment or an illness, whatever its field is called", () => {
    // The squad is a duty of a member of staff, not what became of a student.
    const SAYS = /UNFAIR|MALPRACT|DEBAR|RAGGING(?!_SQUAD)|HARASS|MISCONDUCT|PUNISH|BULLY|ABUSE|EXPEL|ILLNESS|^SICK$/;
    const doors = ENDPOINTS.filter((e) => e.method === "GET" && e.response && !neverReadWhy(e)).map((e) => e.path.replace("/api/v1", ""));
    const found = doors.flatMap((door) => {
      const { read, codes } = readOf(door);
      return read.filter((p) => codes.get(p)?.some((code) => SAYS.test(code))).map((p) => `${door} ${p}`);
    });
    expect(found).toEqual([]);
    // The check itself sees such a code where it is read.
    expect(sampleOf("/exam-cell/mine").codes.get("heldBack.reason")).toContain("UNFAIR_MEANS_OPEN");
  });

  it("\"who has asked for leave?\" tells the days and the state, not the illness; the head's page still tells it", async () => {
    await db.leaveRequest.create({ data: { schoolId: college, teacherMembershipId: people.IQAC.membership, fromDateKey: "2027-01-11", toDateKey: "2027-01-12", kind: "SICK", reason: "ZZ dengue, admitted on Sunday" } });
    at("2027-01-04", "11:00");
    const read = await asks("PRINCIPAL", "/api/v1/admin/leave", "who has asked for leave?");
    expect(read).toContain("11 January 2027");
    expect(read).toContain("PENDING");
    expect(read).not.toMatch(/dengue|sick/i);
    expect(await (await leaveDoor()).text()).toContain("ZZ dengue, admitted on Sunday");
  });

  it("a notice tells its title, not the words in it: why leave was refused, a bank account's last digits; its own page still tells them", async () => {
    const asked = await db.leaveRequest.create({ data: { schoolId: college, teacherMembershipId: people.IQAC.membership, fromDateKey: "2027-01-18", toDateKey: "2027-01-19", kind: "OTHER", reason: "ZZ a surgery" }, select: { id: true } });
    at("2027-01-05", "10:00");
    expect(await decideLeave(ctx("PRINCIPAL"), asked.id, "DECLINED", { note: "ZZ the surgery can wait until May" })).toMatchObject({ ok: true });
    const to = { userId: people.IQAC.user, schoolId: college, kind: "SYSTEM" as const };
    await notify({ ...to, titleKey: "payroll.notifyPayChangedTitle", bodyKey: "payroll.notifyPayBankBody", bodyVars: { last4: "4321" }, url: "/account/payslips" });
    await notify({ ...to, titleKey: "examCell.notifyMalpractice", bodyKey: "examCell.notifyMalpracticeBody", url: "/student/exams" });
    const read = await asks("IQAC", "/api/v1/shared/notifications", "what are my notifications?");
    for (const title of ["Your leave was declined", "Your pay details were changed"]) expect(read).toContain(title);
    expect(read).toContain("items: 3 rows");
    expect(read).not.toMatch(/surgery|4321|unfair|committee/);
    const page = await (await noticesDoor(new Request("http://localhost/api/v1/shared/notifications"))).text();
    for (const words of ["ZZ the surgery can wait until May", "it now ends 4321", "A decision on an unfair-means case"]) expect(page).toContain(words);
  });

  it("a notice whose title itself speaks of unfair means, of a case, of a complaint under appeal, of an illness or of a pupil in need is a notice of its day and no more, in every language", () => {
    for (const { code } of LOCALES) {
      const t = translator(code);
      const read = (title: string) => summariseDoor({ items: [{ kind: "SYSTEM", title, body: "", read: false, createdAt: "2027-01-04T06:00:00.000Z" }] }, { door: "/api/v1/shared/notifications", hints: none, question: "", firstNumber: 1 }).text;
      expect(read(t("notifTitle.leaveApproved")), code).toContain(t("notifTitle.leaveApproved"));
      for (const title of [t("examCell.notifyMalpractice"), t("examCell.notifyUnfairWaits", { number: "UM/2027/004" }), t("examCell.notifyUnfairWritten", { number: "UM/2027/004" }), t("examCell.notifyUnfairHearingOff"), t("examCell.notifyUnfairNoticeOff"), t("examCell.notifyUnfairNobody"), t("duties.examSquad.notifyFlagged", { course: "ZZ101" }), t("iqac.notifyCaseTitle"), t("caseWork.notifyTitle"), t("iqac.notifyComplaintAppealed"), t("notifTitle.incidentIllness", { name: "ZZ Asha" }), t("assistantService.counsellorTitle")]) {
        expect(read(title), title).not.toContain(title);
        expect(read(title), title).toContain("4 January 2027");
      }
    }
  });
});

/* -------------------------------------------------------------------------- */

describe("LEAK-02: the safety centre's log", () => {
  const log = async (role: "ADMIN" | "PRINCIPAL" = "ADMIN") => (await listAudit(ctx(role), { action: "iqac.grievance" })).filter((r) => r.targetType === "Grievance");

  it("Asha's complaint of harassment of 4 January, 11:02, is in the table and not in the log, its door or its page", async () => {
    at("2027-01-04", "11:02");
    const harassment = await file("HARASSMENT", "ZZ Asha 11:02");
    const ragging = await file("RAGGING", "ZZ Asha ragging");
    const fees = await file("FEES", "ZZ Asha fees");
    await iqac.actOnGrievance(ctx("ADMIN"), fees, { action: "ACKNOWLEDGE", note: "ZZ seen" });
    await iqac.actOnGrievance(ctx("PRINCIPAL"), fees, { action: "RESOLVE", note: "ZZ decided" });
    await iqac.escalateMyGrievance(ctx("STUDENT"), fees, "ZZ I appeal");
    // The two are worked in their cases since 24 Dec 2026: the desk's buttons do nothing to them.
    for (const id of [harassment, ragging]) await expect(iqac.actOnGrievance(ctx("ADMIN"), id, { action: "ACKNOWLEDGE", note: "ZZ seen" })).rejects.toMatchObject({ key: "voiceCase.refuseDesk" });
    for (const role of ["ADMIN", "PRINCIPAL"] as const) {
      const shown = await log(role);
      expect(shown.filter((r) => [harassment, ragging].includes(r.targetId!)).map((r) => [r.actorName, r.action, r.meta])).toEqual([]);
      // An ordinary complaint's rows are what they were.
      expect(shown.filter((r) => r.targetId === fees).map((r) => [r.action, r.actorName]).sort()).toEqual([["iqac.grievance.acknowledge", NAMES.ADMIN], ["iqac.grievance.escalate", NAMES.STUDENT], ["iqac.grievance.file", NAMES.STUDENT], ["iqac.grievance.resolve", NAMES.PRINCIPAL]]);
      expect(shown.find((r) => r.targetId === fees && r.action === "iqac.grievance.file")!.meta).toEqual({ kind: "FEES", committee: "GRIEVANCE", dueOn: expect.any(String) });

      await signIn(role);
      const door = await (await safetyDoor(new Request("http://localhost/api/v1/admin/safety?tab=audit"))).text();
      const page = JSON.stringify(tableRows(await SafetyPage({ searchParams: Promise.resolve({ tab: "audit" }) } as never)));
      expect(door).toContain(fees);
      for (const text of [door, page]) {
        expect(text).toContain("FEES");
        for (const word of [harassment, ragging, "HARASSMENT", "RAGGING"]) expect(text).not.toContain(word);
      }
    }
    // The table itself holds one line for each: that a case was opened, by its reference, with no person, no kind and no complaint's id.
    for (const id of [harassment, ragging]) {
      expect(await rowsAbout(id)).toEqual([]);
      const { reference } = await db.caseFile.findFirstOrThrow({ where: { grievanceId: id }, select: { reference: true } });
      const rows = await rowsAbout(reference);
      expect(rows.map((r) => [r.action, r.actorUserId])).toEqual([["case.open", null]]);
      expect(rows.map((r) => r.meta).join()).not.toMatch(/HARASSMENT|RAGGING|ICC/);
    }
  }, 60_000);

  it("leaves out the rows written before, and those of a complaint no longer stored unless its filing says it was another kind", async () => {
    const membership = people.STUDENT.membership;
    const old = (await db.grievance.create({ data: { schoolId: college, byMembershipId: membership, kind: "HARASSMENT", committeeKind: "ICC", text: "ZZ old", dueOn: "2026-12-20" }, select: { id: true } })).id;
    const write = (targetId: string, action: string, meta: Record<string, unknown>) => audit({ schoolId: college, actorUserId: people.STUDENT.user, action, targetType: "Grievance", targetId, meta });
    const gone = { harassment: `zz-gone-h-${STAMP}`, unknown: `zz-gone-u-${STAMP}`, hostel: `zz-gone-o-${STAMP}` };
    await write(old, "iqac.grievance.file", { kind: "HARASSMENT", committee: "ICC", dueOn: "2026-12-20" });
    await write(gone.harassment, "iqac.grievance.file", { kind: "HARASSMENT", committee: "ICC", dueOn: "2026-12-20" });
    await write(gone.harassment, "iqac.grievance.escalate", { by: "student" });
    await write(gone.unknown, "iqac.grievance.file", {});
    await write(gone.hostel, "iqac.grievance.file", { kind: "HOSTEL", committee: "GRIEVANCE", dueOn: "2026-12-20" });
    await write(gone.hostel, "iqac.grievance.escalate", { by: "student" });
    const shown = (await log()).map((r) => r.targetId);
    for (const id of [old, gone.harassment, gone.unknown]) expect(shown).not.toContain(id);
    expect(shown.filter((id) => id === gone.hostel)).toHaveLength(2);
  });

  it("fills each page from the older rows, so that no short page shows that something was left out", async () => {
    const base = Date.now() + 3_600_000;
    const hidden = (await db.grievance.create({ data: { schoolId: college, byMembershipId: people.STUDENT.membership, kind: "RAGGING", committeeKind: "ANTI_RAGGING", text: "ZZ paging", dueOn: "2026-12-20" }, select: { id: true } })).id;
    const ids = Array.from({ length: 12 }, (_, i) => `zz-leaks-page-${STAMP}-${String(i).padStart(2, "0")}`);
    // Newest first: 11, 10, … 0; 10 to 6 are about the ragging complaint, so a page of three is 11, 5, 4.
    await db.auditLog.createMany({ data: ids.map((id, i) => ({ id, schoolId: college, actorUserId: people.STUDENT.user, action: "zz.page", targetType: i >= 6 && i <= 10 ? "Grievance" : "School", targetId: i >= 6 && i <= 10 ? hidden : college, meta: "{}", createdAt: new Date(base + i * 1000) })) });
    const seen: string[][] = [];
    let before: string | undefined;
    for (;;) {
      const page = await listAudit(ctx("ADMIN"), { action: "zz.page", take: 3, before });
      seen.push(page.map((r) => r.id));
      if (page.length < 3) break;
      before = page[page.length - 1]!.id;
    }
    expect(seen).toEqual([[ids[11], ids[5], ids[4]], [ids[3], ids[2], ids[1]], [ids[0]]]);
  });
});
