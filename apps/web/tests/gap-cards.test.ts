/**
 * LEAK-03: a report card asks the RESULTS grant (src/lib/report-cards.ts), like the examination cell's marks.
 *
 * Meera is 20, at a college, and has shared nothing with her father. Her published card says 41 per cent. He saw it in
 * the list under Exams and downloaded it. Held here: the list, the card, its PDF, the exams page, the search box, the
 * signature on it, her record's pages and the notice of publishing, each under RESULTS and each guardian on their own;
 * her attendance on the card under ATTENDANCE; and a student under 18, and an 18-year-old at a school, as before.
 *
 * THE WALK, so that a door added later cannot slip in: every door of the API catalogue a guardian may call stands in
 * DOORS below under the grant it asks or the reason it asks none, and a door that stands nowhere fails by name. Every
 * GET among them is then called, by its own route file, as the guardian of Meera and of a younger student about whom
 * the same marked facts are written: no answer may carry a fact of hers, and the younger one's must show, or the walk
 * would prove nothing.
 */
import * as React from "react";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, type ActiveContext } from "@/lib/session";
import { ENDPOINTS } from "@/lib/api-catalog";
import { getCard, publishCards } from "@/lib/report-cards";
import { previousSchoolsFor } from "@/lib/previous-schools";
import { cardSetId } from "@/lib/signatures";
import { recordFor } from "@/lib/student-record";
import { consentApplies } from "@/lib/student-consent";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { grantToGuardians, revokeFromGuardians } from "./consent-grants";

(globalThis as { React?: typeof React }).React = React;

const DOORS: Record<string, readonly string[]> = {
  // Asks the grant of the same name.
  RESULTS: [
    "GET /api/v1/family/practice",
    "GET /api/v1/family/practice/once",
    "GET /api/v1/family/exams",
    "GET /api/v1/family/report-cards",
    "GET /api/v1/family/report-cards/{cardId}",
    "GET /api/v1/shared/competitions",
    "GET /api/v1/shared/competitions/{competitionId}",
    "GET /api/v1/shared/competitions/{competitionId}/board",
    "GET /api/v1/shared/report-cards/{cardId}/pdf",
    "GET /api/v1/shared/signatures/{signatureId}",
    "GET /api/v1/exam-cell/hall-tickets/{ticketId}/pdf",
    "GET /api/v1/exam-cell/documents/{documentId}/pdf",
    "GET /api/v1/exam-cell/mine",
  ],
  ATTENDANCE: [
    "GET /api/v1/family/attendance",
    "GET /api/v1/family/timetable",
    "GET /api/v1/family/students/{membershipId}/absence-notes",
    "POST /api/v1/family/students/{membershipId}/absence-notes",
    "DELETE /api/v1/family/students/{membershipId}/absence-notes/{noteId}",
    "GET /api/v1/academics/family",
    // Where the student lives is told under HOSTEL_TRANSPORT besides.
    "GET /api/v1/college/undertakings/mine",
  ],
  MONEY: [
    "GET /api/v1/family/fees/plans",
    "POST /api/v1/family/fees/plans/enrol",
    "GET /api/v1/family/fees/calendar",
    "GET /api/v1/fees/receipts/{receiptId}",
    "GET /api/v1/fees/family",
    "POST /api/v1/fees/family/checkout",
    "POST /api/v1/fees/family/checkout/confirm",
    "POST /api/v1/fees/family/upi",
    "POST /api/v1/fees/family/upi/claim",
    "GET /api/v1/fees/family/payments/{paymentId}",
    "GET /api/v1/library/titles",
    "GET /api/v1/library/titles/{titleId}",
    "POST /api/v1/library/reservations",
    "POST /api/v1/library/reservations/{reservationId}/cancel",
    "GET /api/v1/library/mine",
    "GET /api/v1/student/scholarships",
    "GET /api/v1/student/ledger",
    "GET /api/v1/fees/family/leaving",
  ],
  HOSTEL_TRANSPORT: [
    "GET /api/v1/family/transport",
    "POST /api/v1/family/transport/alerts",
    "GET /api/v1/hostel/menu",
    "GET /api/v1/family/hostel",
    "POST /api/v1/family/hostel/leave",
    "POST /api/v1/family/hostel/leave/{leaveId}/consent",
    "POST /api/v1/family/hostel/leave/{leaveId}/cancel",
  ],
  PLACEMENT: [
    "GET /api/v1/family/placement",
    "POST /api/v1/family/placement/applications/{applicationId}/consent",
  ],
  MESSAGES: [
    "GET /api/v1/events",
    "GET /api/v1/shared/bulletin/global",
    "GET /api/v1/shared/inbox",
    "GET /api/v1/shared/threads/{threadId}",
    "POST /api/v1/shared/threads/{threadId}/reply",
    "POST /api/v1/teaching/remarks",
  ],
  // The home says what is shared, and shows the week under ATTENDANCE and the marks and next paper under RESULTS.
  // The search box: each kind of row under its own grant (report cards and set work RESULTS, conversations MESSAGES); of an adult no certificate. A file: handed-in work under RESULTS, a placement paper under PLACEMENT.
  MIXED: [
    "GET /api/v1/family/overview",
    "POST /api/v1/files/{fileId}/link",
    "GET /api/v1/search",
  ],
  // No grant covers it: an adult's guardian is refused, or the adult is left out of the list.
  REFUSED: [
    "GET /api/v1/family/assignments",
    "GET /api/v1/family/export",
    "GET /api/v1/family/agenda",
    "GET /api/v1/family/students/{membershipId}/health/reads",
    "GET /api/v1/shared/joins",
    "POST /api/v1/shared/claims/{claimId}/decide",
    "POST /api/v1/shared/competitions/{competitionId}/enter",
    "POST /api/v1/shared/competitions/entries/{entryId}/consent",
    "GET /api/v1/shared/archive",
    "DELETE /api/v1/contest/entries/{entryId}",
    "GET /api/v1/family/health",
    "POST /api/v1/family/health",
    "GET /api/v1/family/incidents",
    "GET /api/v1/shared/bulletin/{postId}/consent",
    "POST /api/v1/shared/bulletin/{postId}/consent",
    "GET /api/v1/shared/certificates/{certificateId}",
    "GET /api/v1/shared/certificates/{certificateId}/pdf",
    "GET /api/v1/family/record",
    "GET /api/v1/family/record/changes",
    "POST /api/v1/family/record/changes",
    "POST /api/v1/family/record/changes/{requestId}/withdraw",
    "GET /api/v1/family/certificates",
    "GET /api/v1/family/certificate-requests",
    "POST /api/v1/family/certificate-requests",
    "POST /api/v1/family/certificate-requests/{requestId}/cancel",
    "GET /api/v1/id-cards/pdf",
    "GET /api/v1/gigs/sessions",
    "POST /api/v1/gigs/sessions/book",
    "POST /api/v1/gigs/sessions/{bookingId}/consent",
    "POST /api/v1/gigs/sessions/{bookingId}/cancel",
    "POST /api/v1/gigs/sessions/{bookingId}/unheld",
    "POST /api/v1/gigs/sessions/{bookingId}/rate",
    "POST /api/v1/gigs/sessions/{bookingId}/checkout",
    "POST /api/v1/gigs/series/{seriesId}/book",
    "GET /api/v1/gigs/sessions/{bookingId}/join",
    "GET /api/v1/family/record/previous-schools",
  ],
  // About the student, no grant covers it, open today: named for the owner to decide, not closed here.
  OWNER: [
    "GET /api/v1/family/children",
    "GET /api/v1/family/meetings",
    "POST /api/v1/family/meetings",
    "GET /api/v1/family/reviews",
    "POST /api/v1/family/reviews",
    "GET /api/v1/shared/people",
    "GET /api/v1/teaching/remarks",
    "GET /api/v1/family/pen-changes",
    "POST /api/v1/family/pen-changes/{requestId}/decide",
  ],
  // The mentor's conversation: kept by its own piece of work.
  MENTOR: [
    "GET /api/v1/shared/mentoring",
    "GET /api/v1/shared/mentoring/{threadId}",
    "POST /api/v1/shared/mentoring/{threadId}/messages",
    "GET /api/v1/community/mentoring/options",
    "POST /api/v1/community/mentoring/{threadId}/consent",
    "POST /api/v1/community/mentoring/{threadId}/close",
  ],
  // The assistant: kept by its own piece of work.
  ASSISTANT: [
    "GET /api/v1/assistant",
    "POST /api/v1/assistant/conversations",
    "GET /api/v1/assistant/conversations",
    "GET /api/v1/assistant/conversations/{conversationId}",
    "DELETE /api/v1/assistant/conversations/{conversationId}",
    "POST /api/v1/assistant/conversations/{conversationId}/messages",
    "POST /api/v1/assistant/conversations/{conversationId}/feedback",
    "GET /api/v1/assistant/suggestions",
    "GET /api/v1/family/assistant",
    "POST /api/v1/family/assistant/opt-out",
  ],
  // The institution's own notices, polls and public pages: nothing about one student.
  COLLEGE: [
    "GET /api/v1/family/explore",
    "GET /api/v1/shared/bulletin",
    "POST /api/v1/shared/bulletin",
    "GET /api/v1/shared/bulletin/celebrations",
    "GET /api/v1/shared/bulletin/{postId}",
    "POST /api/v1/shared/bulletin/{postId}/react",
    "POST /api/v1/shared/bulletin/{postId}/comments",
    "GET /api/v1/expert/calendar.ics",
    "GET /api/v1/app/version",
    "POST /api/v1/app/report",
    "POST /api/v1/public/expert-applications",
    "GET /api/v1/community/schools/{schoolId}",
    "POST /api/v1/shared/bulletin/{postId}/ack",
    "GET /api/v1/public/certificates/{code}",
    "GET /api/v1/shared/schools/{schoolId}/admissions",
    "GET /api/v1/public/exam-documents/{code}",
    "GET /api/v1/public/surveys/{token}",
    "POST /api/v1/public/surveys/{token}",
    "GET /api/v1/public/faculty/{slug}",
    "GET /api/v1/public/disclosure/{slug}/letters/{letterId}",
    "GET /api/v1/voice",
    "POST /api/v1/voice/surveys/{surveyId}",
    "POST /api/v1/punch/{schoolId}",
    "GET /api/v1/public/papers/{paperId}",
  ],
  // The guardian's own account, devices, messages, payments and applications, and what they ask about their own data: about a child's only while the child is under eighteen (lib/data-requests.ts).
  OWN: [
    "POST /api/v1/auth/login",
    "POST /api/v1/auth/magic-link",
    "POST /api/v1/auth/magic-link/consume",
    "POST /api/v1/auth/first-signin",
    "POST /api/v1/auth/sso/exchange",
    "POST /api/v1/auth/totp",
    "POST /api/v1/auth/logout",
    "GET /api/v1/me",
    "POST /api/v1/me/context",
    "GET /api/v1/me/sessions",
    "DELETE /api/v1/me/sessions/{sessionId}",
    "POST /api/v1/me/devices",
    "DELETE /api/v1/me/devices",
    "POST /api/v1/messages",
    "POST /api/v1/family/meetings/cancel",
    "GET /api/v1/family/settings",
    "POST /api/v1/family/settings",
    "DELETE /api/v1/family/children/{membershipId}/link",
    "GET /api/v1/shared/conversations/{conversationId}",
    "POST /api/v1/shared/conversations",
    "GET /api/v1/shared/notifications",
    "POST /api/v1/shared/notifications/{notificationId}/read",
    "POST /api/v1/shared/notifications/read-all",
    "GET /api/v1/shared/enquiries",
    "GET /api/v1/shared/enquiries/{enquiryId}",
    "POST /api/v1/shared/enquiries",
    "POST /api/v1/shared/enquiries/{enquiryId}/reply",
    "POST /api/v1/uploads",
    "GET /api/v1/community/link-child",
    "POST /api/v1/community/link-child",
    "GET /api/v1/account",
    "POST /api/v1/account/prefs",
    "POST /api/v1/account/locale",
    "POST /api/v1/account/avatar",
    "POST /api/v1/account/devices/sign-out",
    "POST /api/v1/account/devices/sign-out-others",
    "POST /api/v1/account/mobile/code",
    "POST /api/v1/account/mobile/confirm",
    "DELETE /api/v1/account/mobile",
    "POST /api/v1/account/email/code",
    "POST /api/v1/account/email/confirm",
    "GET /api/v1/account/totp",
    "POST /api/v1/account/totp/start",
    "POST /api/v1/account/totp/confirm",
    "POST /api/v1/account/totp/disable",
    "POST /api/v1/join/lookup",
    "POST /api/v1/join",
    "GET /api/v1/join/requests",
    "GET /api/v1/family/applications",
    "POST /api/v1/family/applications",
    "GET /api/v1/family/applications/{applicationId}",
    "POST /api/v1/family/applications/{applicationId}/documents",
    "POST /api/v1/family/applications/{applicationId}/book",
    "POST /api/v1/family/applications/{applicationId}/respond",
    "POST /api/v1/family/applications/{applicationId}/withdraw",
    "GET /api/v1/gigs/payments/{paymentId}",
    "POST /api/v1/gigs/payments/{paymentId}/confirm",
    "GET /api/v1/gigs/payments/{paymentId}/receipt",
    "GET /api/v1/account/gig-invoices/{invoiceId}/pdf",
    "POST /api/v1/auth/recruiter/register",
    "GET /api/v1/account/pass",
    "POST /api/v1/account/pass/checkout",
    "POST /api/v1/account/pass/confirm",
    "GET /api/v1/account/pass/orders",
    "GET /api/v1/account/pass/orders/{id}",
    "GET /api/v1/account/pass/orders/{id}/invoice",
    "GET /api/v1/privacy/mine",
    "POST /api/v1/privacy/requests",
    "POST /api/v1/privacy/requests/{requestId}/withdraw",
    "POST /api/v1/privacy/notice",
  ],
};

const db = new PrismaClient();
/** The app role's own connection, where this machine has one apart from the owner's (tests/setup.ts keeps it). */
const APP_URL = (() => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL ?? app;
  return app && admin && new URL(app).username !== new URL(admin).username ? app : null;
})();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
/** Every fact written about a student carries their word: an answer holding it has told that fact. */
const HERS = `ZZMEERA${TAIL}`;
const YOUNGER = `ZZYOUNGER${TAIL}`;
const NOT_SHARED = "This student has not let their guardians see this.";

type Student = { userId: string; id: string; cardId: string; certificateId: string; signatureId: string; receiptId: string; threadId: string };
const ids = { college: "", school: "", admin: "", adminMembership: "", teacher: "", father: "", mother: "", classId: "", year: "" };
let meera: Student;
let younger: Student;
let schoolPupil: Student;
const users: string[] = [];

const ctx = (userId: string, role: string, schoolId: string | null = null, membershipId: string | null = null) =>
  ({ sessionId: "t", membershipId, schoolId, role, user: { id: userId, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } }) as unknown as ActiveContext;

/** A catalogue door called through its own route file, as this guardian. */
async function door(who: string, path: string, params: Record<string, string> = {}, query: Record<string, string> = {}) {
  __resetCookies();
  await createSession(who, { schoolId: null, role: "PARENT" });
  __setHeaders({ "x-edulink-route": `GET ${path}` });
  const file = resolve(process.cwd(), `src/app${path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`);
  if (!existsSync(file)) throw new Error(`no route file for ${path}`);
  const route = (await import(/* @vite-ignore */ file)) as { GET: (r: Request, c: unknown) => Promise<Response> };
  const url = `http://localhost${path.replace(/\{(\w+)\}/g, (_, k: string) => params[k] ?? "none")}?${new URLSearchParams(query)}`;
  const res = await route.GET(new NextRequest(url), { params: Promise.resolve(params) });
  return { status: res.status, body: await res.text() };
}

async function user(name: string, birthdate: Date | null = null, isMinor = false) {
  const row = await db.user.create({ data: { name, email: `zz-gap-cards-${users.length}-${STAMP}@test.invalid`, birthdate, isMinor }, select: { id: true } });
  users.push(row.id);
  return row.id;
}

/** A student with one marked fact of every kind a family door reads. */
async function student(schoolId: string, name: string, word: string, birthdate: Date, isMinor: boolean, classId: string, year: string, adminMembership: string, guardians: string[]): Promise<Student> {
  const userId = await user(name, birthdate, isMinor);
  const id = (await db.membership.create({ data: { userId, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: `${word}CODE` }, select: { id: true } })).id;
  await db.guardianship.createMany({ data: guardians.map((parentUserId) => ({ parentUserId, studentMembershipId: id, studentSchoolId: schoolId, relation: "PARENT", status: "ACTIVE" })) });
  await db.enrollment.create({ data: { schoolId, classId, studentMembershipId: id, status: "ACTIVE" } });
  const of = { schoolId, studentMembershipId: id };
  const cardId = (await db.reportCard.create({ data: { ...of, classId, academicYearId: year, title: `${word} Semester 1`, remark: `${word} remark`, fromDateKey: "2026-06-01", toDateKey: "2026-10-31", attendancePresent: 50, attendanceTotal: 100, overallPercentMilli: 41_000, status: "PUBLISHED", publishedAt: new Date(), studentName: name }, select: { id: true } })).id;
  const signatureId = (await db.paperSignature.create({ data: { schoolId, paperKind: "REPORT_CARD_SET", paperId: cardSetId(classId, `${word} Semester 1`), slot: "LEFT", role: "PRINCIPAL", status: "SIGNED", signerName: "ZZ Head", png: Buffer.from("89504e470d0a1a0a", "hex") }, select: { id: true } })).id;
  const certificateId = (await db.issuedCertificate.create({ data: { ...of, kind: "BONAFIDE", locale: "en", serial: `${word}/1`, number: users.length, title: `${word} Bonafide`, intro: `${word} intro`, code: `${word}CERT`, studentName: name }, select: { id: true } })).id;
  await db.certificateRequest.create({ data: { ...of, requestedByUserId: userId, kind: "BONAFIDE", purpose: `${word} purpose` } });
  await db.healthCard.create({ data: { ...of, notes: `${word} health note` } });
  await db.incident.create({ data: { ...of, reportedByMembershipId: adminMembership, kind: "BEHAVIOUR", occurredAt: new Date(), title: `${word} incident`, body: `${word} incident body`, guardiansNotifiedAt: new Date() } });
  await db.pupilRecord.create({ data: { ...of, fatherName: `${word} father`, addressLine: `${word} lane` } });
  await db.recordChangeRequest.create({ data: { ...of, requestedByUserId: guardians[0]!, changesJson: "[]", reason: `${word} reason` } });
  await db.absenceNote.create({ data: { ...of, dateKey: "2026-09-01", reason: `${word} absent`, authorUserId: guardians[0]!, authorRole: "PARENT" } });
  await db.feeDemand.create({ data: { ...of, academicYearId: year, label: `${word} tuition`, dueDate: new Date("2026-12-01T00:00:00Z"), grossPaise: 100_00, netPaise: 100_00 } });
  const payment = await db.feePayment.create({ data: { ...of, amountPaise: 100_00, method: "CASH", status: "CONFIRMED", paidAt: new Date() }, select: { id: true } });
  const receiptId = (await db.feeReceipt.create({ data: { schoolId, paymentId: payment.id, academicYearId: year, number: users.length, serial: `${word}/R1`, snapshotJson: JSON.stringify({ serial: `${word}/R1` }) }, select: { id: true } })).id;
  const threadId = (await db.remarkThread.create({ data: { ...of, teacherMembershipId: ids.teacher && schoolId === ids.college ? ids.teacher : adminMembership, subject: `${word} thread` }, select: { id: true } })).id;
  await db.remarkMessage.create({ data: { schoolId, threadId, authorUserId: ids.admin, body: `${word} message` } });
  await db.earnedBadge.createMany({ data: [{ ...of, academicYearId: year, badgeId: "zz-first", label: `${word} badge` }, { ...of, academicYearId: year, badgeId: "regular", label: `${word} regular` }] });
  return { userId, id, cardId, certificateId, signatureId, receiptId, threadId };
}

beforeAll(async () => {
  const school = async (tag: string, kind: string) =>
    (await db.school.create({ data: { name: `ZZ Gap cards ${tag} ${STAMP}`, slug: `zz-gap-cards-${tag.toLowerCase()}-${STAMP}`, code: `ZGC${tag[0]}${TAIL}`, contactEmail: `zz-gap-cards-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
  ids.college = await school("College", "COLLEGE");
  ids.school = await school("School", "SCHOOL");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS", "HOSTEL", "TRANSPORT", "LIBRARY", "PLACEMENT", "SCHOLARSHIPS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  ids.admin = await user("ZZ Gap cards Office");
  ids.father = await user("ZZ Gap cards Father");
  ids.mother = await user("ZZ Gap cards Mother");
  const teacherUser = await user("ZZ Gap cards Teacher");
  const place = async (userId: string, schoolId: string, role: string) => (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  ids.adminMembership = await place(ids.admin, ids.college, "ADMIN");
  ids.teacher = await place(teacherUser, ids.college, "TEACHER");
  const schoolAdmin = await place(ids.admin, ids.school, "ADMIN");
  const klass = async (schoolId: string, tag: string) => (await db.class.create({ data: { schoolId, name: `ZZ Gap ${tag}`, gradeLevel: "12", joinCode: `ZG${tag}${TAIL}` }, select: { id: true } })).id;
  const year = async (schoolId: string) => (await db.academicYear.create({ data: { schoolId, name: `ZZ 2026-27 ${TAIL}`, startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  ids.classId = await klass(ids.college, "C");
  ids.year = await year(ids.college);
  const now = new Date();
  const twenty = new Date(Date.UTC(now.getUTCFullYear() - 20, now.getUTCMonth() - 1, 1));
  meera = await student(ids.college, "ZZ Meera Gap", HERS, twenty, false, ids.classId, ids.year, ids.adminMembership, [ids.father, ids.mother]);
  younger = await student(ids.college, "ZZ Younger Gap", YOUNGER, new Date(Date.UTC(now.getUTCFullYear() - 16, 0, 1)), true, ids.classId, ids.year, ids.adminMembership, [ids.father]);
  // Eighteen and more, but at a school: its guardians read as they always have.
  schoolPupil = await student(ids.school, "ZZ School Gap", `ZZSCHOOL${TAIL}`, twenty, false, await klass(ids.school, "S"), await year(ids.school), schoolAdmin, [ids.mother]);
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const schools = [ids.college, ids.school].filter(Boolean);
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length) {
    await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

const CARD = "/api/v1/family/report-cards/{cardId}";
const PDF = "/api/v1/shared/report-cards/{cardId}/pdf";
const SIGNATURE = "/api/v1/shared/signatures/{signatureId}";
const at = (s: Student) => ({ cardId: s.cardId });
const groups = (body: string) => (JSON.parse(body) as { groups: { studentMembershipId: string; name: string | null; rows: { id: string }[]; notShared?: boolean }[] }).groups;
async function examsPage(who: string, tab: string) {
  __resetCookies();
  await createSession(who, { schoolId: null, role: "PARENT" });
  const { default: Page } = await import("@/app/(app)/exams/page");
  return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ tab }) } as never));
}

describe("Meera, 20, has shared nothing with her father", () => {
  it("he does not see her card at 41 per cent in the list, on its own page's door or as a PDF, and is told why", async () => {
    expect(await consentApplies(meera.id)).toBe(true);
    const list = await door(ids.father, "/api/v1/family/report-cards");
    expect(list.body).not.toContain(HERS);
    expect(groups(list.body).find((g) => g.studentMembershipId === meera.id)).toEqual({ studentMembershipId: meera.id, name: "ZZ Meera Gap", rows: [], notShared: true });
    expect((await door(ids.father, "/api/v1/family/exams")).body).not.toContain(HERS);
    for (const path of [CARD, PDF]) {
      const res = await door(ids.father, path, at(meera));
      expect([res.status, (JSON.parse(res.body) as { error: string }).error], path).toEqual([403, NOT_SHARED]);
    }
    expect((await door(ids.father, SIGNATURE, { signatureId: meera.signatureId })).status).toBe(404);
  });

  it("the exams page and the card's page say it is not shared", async () => {
    for (const tab of ["cards", "marks"]) {
      const html = await examsPage(ids.father, tab);
      expect(html).not.toContain(HERS);
      expect(html).toContain("Not shared with you");
      expect(html).toContain("ZZ Meera Gap is an adult student and has not shared this with you.");
    }
    expect(await examsPage(ids.father, "cards")).toContain(`${YOUNGER} Semester 1`);
    const { default: Page } = await import("@/app/(app)/report-cards/[cardId]/page");
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ cardId: meera.cardId }), searchParams: Promise.resolve({}) }));
    expect(html).toContain(NOT_SHARED);
    expect(html).not.toContain("41");
  });

  it("the search box finds him neither her card nor her certificate, and still the younger one's", async () => {
    for (const word of ["Semester", "Bonafide"]) {
      const { body } = await door(ids.father, "/api/v1/search", {}, { q: `${HERS} ${word}` });
      // The answer repeats what was typed, so her rows are looked for by their ids.
      for (const id of [meera.cardId, meera.certificateId]) expect(body).not.toContain(id);
    }
    expect((await door(ids.father, "/api/v1/search", {}, { q: `${YOUNGER} Semester` })).body).toContain(younger.cardId);
  });

  it("her record's page shows him neither marks, attendance nor badges, and she reads it whole", async () => {
    const his = await recordFor(ctx(ids.father, "PARENT"), meera.userId);
    expect(his!.schools[0]).toMatchObject({ cards: [], badges: [], attendanceMarked: 0, withheld: { attendance: true, results: true } });
    const { RecordView } = await import("@/app/record/record-view");
    expect(renderToStaticMarkup(await RecordView({ record: his!, self: false }))).toContain(NOT_SHARED);
    // With the attendance alone shared, the figures at the top do not count her cards and badges as none.
    const figures = renderToStaticMarkup(await RecordView({ record: { ...his!, totals: { ...his!.totals, attendanceMarked: 10, attendancePresent: 9, attendancePercent: 90 } }, self: false }));
    expect(figures).toContain("90%");
    expect(figures).not.toMatch(/>0<\/p>/);
    const hers = await recordFor(ctx(meera.userId, "STUDENT", ids.college, meera.id), meera.userId);
    expect(hers!.schools[0]).toMatchObject({ withheld: { attendance: false, results: false } });
    expect(hers!.schools[0]!.cards).toHaveLength(1);
    expect(hers!.schools[0]!.badges).toHaveLength(2);
  });

  it("her page among the people names her and shows him no badge", async () => {
    __resetCookies();
    await createSession(ids.father, { schoolId: null, role: "PARENT" });
    const { default: Page } = await import("@/app/(app)/people/[membershipId]/page");
    const html = async (s: Student) => renderToStaticMarkup(await Page({ params: Promise.resolve({ membershipId: s.id }), searchParams: Promise.resolve({}) } as never));
    const hers = await html(meera);
    expect(hers).toContain("ZZ Meera Gap");
    expect(hers).toContain(NOT_SHARED);
    expect(await html(younger)).not.toContain(NOT_SHARED);
  });

  it("the card of a college left as an adult is not told among the previous schools either", async () => {
    const earlier = await db.membership.create({ data: { userId: schoolPupil.userId, schoolId: ids.college, role: "STUDENT", status: "REMOVED", leftAt: new Date() }, select: { id: true } });
    await db.guardianship.create({ data: { parentUserId: ids.mother, studentMembershipId: earlier.id, studentSchoolId: ids.college, relation: "PARENT", status: "ACTIVE" } });
    await db.schoolRecord.create({ data: { schoolId: ids.college, studentUserId: schoolPupil.userId, studentMembershipId: earlier.id, schoolName: "ZZ Gap cards College", joinedAt: new Date("2025-06-01"), leftAt: new Date(), reason: "LEFT", serial: `ZG/${TAIL}` } });
    await db.reportCard.create({ data: { schoolId: ids.college, classId: ids.classId, studentMembershipId: earlier.id, title: "ZZ Gap earlier", fromDateKey: "2025-06-01", toDateKey: "2025-10-31", attendancePresent: 5, attendanceTotal: 10, status: "PUBLISHED", publishedAt: new Date() } });
    const read = async (who: ActiveContext) => (await previousSchoolsFor(who, schoolPupil.id)).schools.find((s) => s.schoolName === "ZZ Gap cards College")!.cards;
    expect(await read(ctx(ids.mother, "PARENT"))).toEqual([]);
    expect(await read(ctx(schoolPupil.userId, "STUDENT", ids.school, schoolPupil.id))).toHaveLength(1);
    // The panel says it is not shared, never that the college published none or that the days were none of none.
    const { PreviousSchoolsPanel } = await import("@/components/previous-schools-panel");
    const panel = async () => renderToStaticMarkup(await PreviousSchoolsPanel({ view: await previousSchoolsFor(ctx(ids.mother, "PARENT"), schoolPupil.id), zones: new Map() }));
    expect(await panel()).toContain(NOT_SHARED);
    expect(await panel()).not.toContain("published no report card");
    await grantToGuardians(db, ids.college, earlier.id, "RESULTS");
    expect(await read(ctx(ids.mother, "PARENT"))).toMatchObject([{ attendancePresent: 0, attendanceTotal: 0 }]);
    expect(await panel()).toContain("ZZ Gap earlier");
    expect(await panel()).not.toContain("Attendance 0 of 0<");
  });

  it("a card published hereafter tells her, and no guardian of hers; the younger student's guardian hears", async () => {
    await db.classTeacher.create({ data: { schoolId: ids.college, classId: ids.classId, teacherMembershipId: ids.teacher, role: "LEAD" } });
    const draft = (s: Student, title: string) => db.reportCard.create({ data: { schoolId: ids.college, classId: ids.classId, studentMembershipId: s.id, academicYearId: ids.year, title, fromDateKey: "2026-06-01", toDateKey: "2026-10-31", overallPercentMilli: 41_000, status: "DRAFT" } });
    await draft(meera, "ZZ Gap quiet");
    await draft(younger, "ZZ Gap quiet");
    const admin = ctx(ids.admin, "ADMIN", ids.college, ids.adminMembership);
    expect(await publishCards(admin, ids.classId, "ZZ Gap quiet")).toMatchObject({ ok: true, published: 2 });
    const told = async () => (await db.notification.findMany({ where: { userId: { in: users }, titleKey: { contains: "eportCardReady" } }, select: { userId: true } })).map((n) => n.userId).sort();
    expect(await told()).toEqual([meera.userId, younger.userId, ids.father].sort());
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    // One grant to one guardian: the mother alone is told, and reads it; the father still does not.
    const link = await db.guardianship.findFirstOrThrow({ where: { parentUserId: ids.mother, studentMembershipId: meera.id }, select: { id: true } });
    await db.studentConsent.create({ data: { schoolId: ids.college, studentMembershipId: meera.id, guardianshipId: link.id, grant: "RESULTS" } });
    await draft(meera, "ZZ Gap told");
    expect(await publishCards(admin, ids.classId, "ZZ Gap told")).toMatchObject({ ok: true, published: 1 });
    expect(await told()).toEqual([meera.userId, ids.mother].sort());
    expect((await door(ids.mother, CARD, at(meera))).status).toBe(200);
    expect((await door(ids.father, CARD, at(meera))).status).toBe(403);
    await revokeFromGuardians(db, meera.id);
    expect((await door(ids.mother, CARD, at(meera))).status).toBe(403);
  });
});

describe("what she shares opens, and no more", () => {
  it("RESULTS opens the card without her attendance; ATTENDANCE adds it", async () => {
    await grantToGuardians(db, ids.college, meera.id, "RESULTS");
    const father = ctx(ids.father, "PARENT");
    expect(groups((await door(ids.father, "/api/v1/family/report-cards")).body).find((g) => g.studentMembershipId === meera.id)!.rows.map((r) => r.id)).toContain(meera.cardId);
    expect(await getCard(father, meera.cardId)).toMatchObject({ overallPercent: 41, attendancePresent: 0, attendanceTotal: 0, attendancePercent: null, layout: { showAttendance: false } });
    expect((await door(ids.father, PDF, at(meera))).status).toBe(200);
    expect((await door(ids.father, SIGNATURE, { signatureId: meera.signatureId })).status).toBe(200);
    expect(await examsPage(ids.father, "cards")).toContain(`${HERS} Semester 1`);
    const record = (await recordFor(father, meera.userId))!.schools[0]!;
    expect(record.badges.map((b) => b.label)).toEqual([`${HERS} badge`]);
    expect(record.cards.find((c) => c.id === meera.cardId)).toMatchObject({ attendancePresent: 0, attendanceTotal: 0 });
    await grantToGuardians(db, ids.college, meera.id, "ATTENDANCE");
    expect(await getCard(father, meera.cardId)).toMatchObject({ attendancePresent: 50, attendanceTotal: 100, attendancePercent: 50 });
    expect((await recordFor(father, meera.userId))!.schools[0]!.badges).toHaveLength(2);
    await revokeFromGuardians(db, meera.id);
  });

  it("a student under 18, and one of 20 at a school, share as before without being asked", async () => {
    for (const [who, s] of [[ids.father, younger], [ids.mother, schoolPupil]] as const) {
      const card = await door(who, CARD, at(s));
      expect(card.status).toBe(200);
      expect(JSON.parse(card.body)).toMatchObject({ overallPercent: 41, attendancePresent: 50, attendanceTotal: 100 });
      expect((await door(who, PDF, at(s))).status).toBe(200);
      const group = groups((await door(who, "/api/v1/family/report-cards")).body).find((g) => g.studentMembershipId === s.id)!;
      expect(group.rows.map((r) => r.id)).toContain(s.cardId);
      expect(group.notShared).toBeUndefined();
      expect((await recordFor(ctx(who, "PARENT"), s.userId))!.schools.find((r) => r.membershipId === s.id)).toMatchObject({ withheld: { attendance: false, results: false } });
    }
  });
});

describe("every door of the catalogue a guardian may call", () => {
  const theirs = ENDPOINTS.filter((e) => e.access === "anyone" || e.access === "signed-in" || e.access === "account" || (Array.isArray(e.access) && e.access.includes("PARENT")));

  it("stands in DOORS above, once, under the grant it asks or the reason it asks none", () => {
    const listed = Object.values(DOORS).flat();
    const doors = theirs.map((e) => `${e.method} ${e.path}`);
    expect(doors.filter((d) => !listed.includes(d)), "new doors a guardian may call: say in DOORS which grant of an adult college student's each asks (src/lib/student-consent.ts)").toEqual([]);
    expect(listed.filter((d) => !doors.includes(d)), "doors that are gone").toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("tells nothing of Meera, and does tell the younger student's", { timeout: 300_000 }, async () => {
    await revokeFromGuardians(db, meera.id);
    // The stream never ends, and the sign-in doors are nobody's yet. Every other GET is called.
    const walked = theirs.filter((e) => e.method === "GET" && e.path !== "/api/v1/events");
    const ask = async (path: string, s: Student) =>
      door(ids.father, path,
        { ...Object.fromEntries([...path.matchAll(/\{(\w+)\}/g)].map((m) => [m[1]!, "none"])), membershipId: s.id, cardId: s.cardId, certificateId: s.certificateId, signatureId: s.signatureId, receiptId: s.receiptId, threadId: s.threadId, schoolId: ids.college },
        path === "/api/v1/search" ? { q: "Semester" } : { childId: s.id, student: s.id, studentMembershipId: s.id });
    const told: string[] = [];
    const answered: string[] = [];
    const showsYounger: string[] = [];
    const single = new Set([...DOORS.RESULTS!, ...DOORS.ATTENDANCE!, ...DOORS.MONEY!, ...DOORS.HOSTEL_TRANSPORT!, ...DOORS.PLACEMENT!, ...DOORS.REFUSED!]);
    for (const e of walked) {
      const adult = await ask(e.path, meera);
      if (adult.status >= 500) told.push(`${e.path} failed with ${adult.status}`);
      if (adult.status === 200 && adult.body.includes(HERS)) told.push(e.path);
      // A door that takes one child answers an adult's guardian with a refusal, not with an empty page.
      if (adult.status === 200 && single.has(`GET ${e.path}`)) answered.push(e.path);
      const minor = await ask(e.path, younger);
      if (minor.status === 200 && (minor.body.includes(YOUNGER) || minor.body.startsWith("%PDF") || e.path === SIGNATURE)) showsYounger.push(e.path);
    }
    expect(told, "doors that told her father a fact she has not shared").toEqual([]);
    // These list what he may see and leave hers out, or say in the answer that it is not shared.
    expect(answered.sort()).toEqual([
      "/api/v1/academics/family",
      "/api/v1/college/undertakings/mine",
      "/api/v1/family/certificates",
      "/api/v1/family/exams",
      "/api/v1/family/report-cards",
      "/api/v1/gigs/sessions",
      "/api/v1/shared/competitions",
      "/api/v1/shared/joins",
    ]);
    for (const path of ["/api/v1/family/exams", "/api/v1/family/report-cards", CARD, PDF, SIGNATURE, "/api/v1/search", "/api/v1/family/overview", "/api/v1/family/export", "/api/v1/shared/inbox", "/api/v1/fees/family", "/api/v1/family/health", "/api/v1/family/incidents", "/api/v1/family/certificates", "/api/v1/family/record"]) expect(showsYounger, "the walk sees a fact where one may be told").toContain(path);
  });
});

// Last in the file: the modules loaded anew here are not the ones the cases above hold.
describe("under the row policies", () => {
  it.skipIf(!APP_URL)("as the app's own database role, a guardian signed in at another school still opens the record, each child by the same rule", async () => {
    // Signed in as a teacher elsewhere, he has the row policies' guardian clauses alone: neither the college's own row nor
    // the student's grants are open to him until the read is bound to the child's school. The rest of this file connects
    // as the owner, whom no policy stops, so the library is loaded anew here on the app's connection.
    const kept = { url: process.env.DATABASE_URL, client: (globalThis as { prisma?: unknown }).prisma };
    process.env.DATABASE_URL = APP_URL!;
    delete (globalThis as { prisma?: unknown }).prisma;
    vi.resetModules();
    try {
      const record = await import("@/lib/student-record");
      const { forOwnSchools } = await import("@/lib/tenant-context");
      const read = async (s: Student) => (await forOwnSchools(ids.father, [ids.school], () => record.recordFor(ctx(ids.father, "TEACHER", ids.school), s.userId)))!.schools[0]!;
      const his = await read(younger);
      expect(his.withheld).toEqual({ attendance: false, results: false });
      expect(his.cards.map((c) => c.id)).toContain(younger.cardId);
      expect(await read(meera)).toMatchObject({ cards: [], badges: [], withheld: { attendance: true, results: true } });
      await grantToGuardians(db, ids.college, meera.id, "RESULTS");
      expect((await read(meera)).cards.map((c) => c.id)).toContain(meera.cardId);
      await revokeFromGuardians(db, meera.id);
      await (await import("@/lib/db")).db.$disconnect();
    } finally {
      process.env.DATABASE_URL = kept.url;
      (globalThis as { prisma?: unknown }).prisma = kept.client;
      vi.resetModules();
    }
  });
});
