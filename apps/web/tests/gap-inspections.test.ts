/**
 * AFTER A VISIT, AND ON A RETURN THAT WENT IN (24 December 2026; the approvals paper, "Visits and returns, where they
 * are today").
 *
 *   a return   the day it was filed on the council's portal, the day the council approved it, and its receipt: neither
 *              day in the future, approval never before filing and never without it, and nothing guessed for a return
 *              marked filed before; our own principal's days stay apart;
 *   a visit    the team's report, its day and the outcome, once the visit has begun;
 *   both       the council's questions are points, made and kept by approval-points.ts: the pages lead to them. NAAC's
 *              letter of 5 January is due on 20 January;
 *   the files  are of purpose APPROVAL: never evidence, never opened to a head of department who did not upload them,
 *              nor to somebody for being named on a point.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are written and read back by the
 * owner. The clock stands on 10 March 2027. Two ZZ colleges of this suite's own, removed by their ids.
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
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { collegeFilingSchema, visitDetailSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { db } from "@/lib/db";
import { authorizeFileRead } from "@/lib/files";
import { readStoredFile } from "@/lib/storage";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { createPoint, pointsOf, tellNamed } from "@/lib/approval-points";
import { listEvidence } from "@/lib/iqac";
import { listFilings, markFiled } from "@/lib/iqac-filings";
import { addVisitItem, listVisits, updateVisit, visitDetail } from "@/lib/peer-visits";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TODAY = "2027-03-10";
const TOMORROW = "2027-03-11";
const MAIL = (who: string) => `zz-gap-insp-${who.toLowerCase()}-${STAMP}@test.invalid`;
type Person = { user: string; membership: string; school: string; role: string };
const people: Record<string, Person> = {};
const users: string[] = [];
const schools: string[] = [];
const ids: Record<string, string> = {};
const FOUND = "ZZ the laboratory has nine working lathes";

async function person(who: string, role: string, school = "college"): Promise<void> {
  const user = await owner.user.create({ data: { name: `ZZ Gap Inspections ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } });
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
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const upload = async (who: string) => {
  const fileId = `${randomUUID()}.pdf`;
  await owner.uploadTicket.create({ data: { userId: people[who]!.user, fileId, mime: "application/pdf", size: 10 } });
  return fileId;
};
const filing = async (over: object = {}, school = "college") => (await owner.collegeFiling.create({ data: { schoolId: ids[school]!, kind: "AQAR", year: 2025, format: "CSV", body: "x", hash: "f".repeat(64), status: "SIGNED_OFF", submittedAt: new Date("2027-02-01T05:00:00Z"), signedOffAt: new Date("2027-02-03T05:00:00Z"), ...over }, select: { id: true } })).id;
const visit = async (over: object = {}, school = "college") => (await owner.peerTeamVisit.create({ data: { schoolId: ids[school]!, framework: "NBA", departmentId: school === "college" ? ids.mech : null, year: 2026, title: "ZZ NBA mechanical", fromDate: "2027-02-01", toDate: "2027-02-03", createdByUserId: people.IQAC!.user, ...over }, select: { id: true } })).id;
const filed = (id: string) => owner.collegeFiling.findUniqueOrThrow({ where: { id }, select: { status: true, filedOn: true, approvedOn: true, fileId: true, submittedAt: true, signedOffAt: true } });
const seen = async (who: string, id: string) => (await listFilings(await as(who))).items.find((f) => f.id === id);
const logOf = (id: string) => owner.auditLog.findMany({ where: { targetId: id }, orderBy: { createdAt: "asc" } });
/** The whole page, its parts that read for themselves too. */
const draw = (node: React.ReactNode): Promise<string> =>
  new Promise((done, failed) => {
    const into = new PassThrough();
    text(into).then((html) => done(html.replace(/<!-- -->/g, "")), failed);
    const { pipe } = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => pipe(into), onError: failed });
  });
const form = (values: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
};
const pdf = () => new File([Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n")], "zz.pdf", { type: "application/pdf" });
const point = (under: { filingId: string } | { visitId: string }, over: object = {}) =>
  db.$tenantTransaction((tx) => createPoint(tx as unknown as typeof db, { schoolId: ids.college!, userId: people.IQAC!.user }, under, { kind: "QUESTION", text: FOUND, receivedOn: "2027-01-05", dueOn: "2027-01-20", ownerMembershipId: null, ...over }));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T06:00:00Z`) });
  for (const key of ["college", "other"] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap inspections ${key} ${STAMP}`, slug: `zz-gap-inspections-${key}-${STAMP}`, code: `ZGI${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
    await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS"].map((module) => ({ schoolId: ids[key]!, module })) });
  }
  for (const role of ["ADMIN", "PRINCIPAL", "IQAC", "HOD", "FACULTY", "TPO"]) await person(role, role);
  await person("otherHod", "HOD");
  await person("theirs", "IQAC", "other");
  ids.mech = (await owner.department.create({ data: { schoolId: ids.college!, code: "MECH", name: "ZZ Mechanical", hodMembershipId: people.HOD!.membership }, select: { id: true } })).id;
  ids.civil = (await owner.department.create({ data: { schoolId: ids.college!, code: "CIVIL", name: "ZZ Civil", hodMembershipId: people.otherHod!.membership }, select: { id: true } })).id;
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

describe("a return: its days at the council and its receipt", () => {
  it("the day it was filed and the day it was approved are the council's, beside our principal's own days", async () => {
    const id = await filing();
    await markFiled(await as("IQAC"), id, { filedOn: "2027-02-05" });
    expect(await filed(id)).toMatchObject({ status: "FILED", filedOn: "2027-02-05", approvedOn: null });
    await markFiled(await as("ADMIN"), id, { approvedOn: "2027-03-01" });
    const row = await filed(id);
    expect(row).toMatchObject({ filedOn: "2027-02-05", approvedOn: "2027-03-01" });
    expect(row.submittedAt?.toISOString()).toBe("2027-02-01T05:00:00.000Z");
    expect(row.signedOffAt?.toISOString()).toBe("2027-02-03T05:00:00.000Z");
    expect(collegeFilingSchema.parse(await seen("PRINCIPAL", id))).toMatchObject({ filedOn: "2027-02-05", approvedOn: "2027-03-01", receiptFileId: null });
    // The clock stands still in this suite, so the two lines carry one time and come in no order.
    expect((await logOf(id)).map((l) => l.meta).sort()).toEqual([JSON.stringify({ kind: "AQAR", fields: ["approvedOn"] }), JSON.stringify({ kind: "AQAR", fields: ["filedOn"] })]);
  });

  it("neither day in the future by the college's own day, no approval without filing or before it", async () => {
    const id = await filing();
    const iqac = await as("IQAC");
    expect(await refusal(markFiled(iqac, id, { filedOn: TOMORROW }))).toBe("approvalPoints.refuseFuture");
    expect(await refusal(markFiled(iqac, id, { approvedOn: "2027-03-01" }))).toBe("iqac.refuseApprovedNotFiled");
    expect(await refusal(markFiled(iqac, id, { filedOn: "2027-02-05", approvedOn: "2027-02-04" }))).toBe("iqac.refuseApprovedEarly");
    expect(await filed(id)).toMatchObject({ status: "SIGNED_OFF", filedOn: null });
    await markFiled(iqac, id, { filedOn: "2027-02-05", approvedOn: "2027-02-05" });
    expect(await refusal(markFiled(iqac, id, { approvedOn: TOMORROW }))).toBe("approvalPoints.refuseFuture");
    expect(await refusal(markFiled(iqac, id, { filedOn: "2027-02-06" }))).toBe("iqac.refuseApprovedEarly");
    expect(await refusal(markFiled(iqac, id, { filedOn: null }))).toBe("iqac.refuseApprovedNotFiled");
    expect(await filed(id)).toMatchObject({ filedOn: "2027-02-05", approvedOn: "2027-02-05" });
    // Half past midnight on the 11th in India is still the 10th on the server's clock.
    vi.setSystemTime(new Date("2027-03-10T19:00:00Z"));
    await markFiled(await as("IQAC"), id, { approvedOn: TOMORROW });
    vi.setSystemTime(new Date(`${TODAY}T06:00:00Z`));
    expect((await filed(id)).approvedOn).toBe(TOMORROW);
  });

  it("a caller that knows no days leaves them unrecorded; the same answer twice writes once", async () => {
    const id = await filing();
    const { POST } = await import("@/app/api/v1/iqac/filings/[filingId]/filed/route");
    const send = async (who: string, body: object, of = id) => {
      await as(who, "POST /api/v1/iqac/filings/x/filed");
      return POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ filingId: of }) });
    };
    expect((await send("IQAC", { fileId: null })).status).toBe(200);
    expect((await send("IQAC", {})).status).toBe(200);
    expect(await filed(id)).toMatchObject({ status: "FILED", filedOn: null, approvedOn: null, fileId: null });
    expect(await logOf(id)).toHaveLength(1);
    expect((await send("IQAC", { filedOn: "2027-02-30" })).status).toBe(422);
    for (const who of ["PRINCIPAL", "HOD", "FACULTY"]) expect((await send(who, { filedOn: "2027-02-05" })).status, who).toBe(403);
    expect((await send("theirs", { filedOn: "2027-02-05" })).status).toBe(404);
    expect((await send("IQAC", { filedOn: "2027-02-05" }, await filing({ status: "DRAFT" }))).status).toBe(409);
    expect((await filed(id)).filedOn).toBeNull();
  });

  it("the receipt is a paper of the register: the uploader's own, never evidence, replaced and not piled up", async () => {
    const id = await filing();
    expect(await refusal(markFiled(await as("IQAC"), id, { filedOn: "2027-02-05", fileId: await upload("ADMIN") }))).toBe("iqac.refuseFile");
    expect(await filed(id)).toMatchObject({ status: "SIGNED_OFF", fileId: null });
    const first = await upload("IQAC");
    // Two presses at one moment: one receipt, one line in the log.
    const iqac = await as("IQAC");
    await Promise.all([markFiled(iqac, id, { filedOn: "2027-02-05", fileId: first }), markFiled(iqac, id, { filedOn: "2027-02-05", fileId: first })]);
    expect(await logOf(id)).toHaveLength(1);
    expect((await owner.iqacFile.findUniqueOrThrow({ where: { fileId: first } })).purpose).toBe("APPROVAL");
    expect((await seen("PRINCIPAL", id))?.receiptFileId).toBe(first);
    expect(JSON.stringify(await listEvidence(await as("IQAC")))).not.toContain(first);
    const second = await upload("IQAC");
    await markFiled(await as("IQAC"), id, { fileId: second });
    expect((await filed(id)).fileId).toBe(second);
    expect(await owner.iqacFile.findUnique({ where: { fileId: first } })).toBeNull();
    // One stored before, under the older purpose, may be cited as evidence and stays.
    const old = `${randomUUID()}.pdf`;
    await owner.iqacFile.create({ data: { schoolId: ids.college!, fileId: old, title: "acknowledgement", purpose: "ACKNOWLEDGEMENT", uploadedByUserId: people.IQAC!.user } });
    const before = await filing({ status: "FILED", fileId: old });
    await markFiled(await as("IQAC"), before, { fileId: await upload("IQAC") });
    expect(await owner.iqacFile.findUnique({ where: { fileId: old } })).not.toBeNull();
  });
});

describe("a visit: its report, the report's day and the outcome", () => {
  it("recorded once the visit has begun, and read back by the desk and the department's own head", async () => {
    const id = await visit();
    const iqac = await as("IQAC");
    const file = await upload("IQAC");
    await updateVisit(iqac, id, { reportOn: "2027-02-20", reportFileId: file, outcome: "Accredited for three years" });
    // Nothing sent, nothing changed.
    await updateVisit(iqac, id, { status: "DONE", reportFileId: file });
    for (const who of ["IQAC", "ADMIN", "PRINCIPAL"]) {
      expect(visitDetailSchema.parse(await visitDetail(await as(who), id)), who).toMatchObject({ status: "DONE", reportOn: "2027-02-20", outcome: "Accredited for three years", reportFileId: file, reportHeld: true });
      expect((await authorizeFileRead(file, await as(who))).allowed, who).toBe(true);
    }
    const head = await visitDetail(await as("HOD"), id);
    expect(head).toMatchObject({ reportOn: "2027-02-20", outcome: "Accredited for three years", reportFileId: null, reportHeld: true });
    expect((await authorizeFileRead(file, await as("HOD"))).allowed).toBe(false);
    // The outcome is not for the log. The list shows it beside the visit, to those who may open the visit (tests/gap-leftdesk.test.ts, DSK-14).
    expect(JSON.stringify(await logOf(id))).not.toContain("Accredited");
    expect((await listVisits(await as("HOD"))).visits.find((v) => v.id === id)!.outcome).toBe("Accredited for three years");
    expect(JSON.stringify(await listVisits(await as("otherHod")))).not.toContain("Accredited");
  });

  it("another department's head, another college and those who only read are refused", async () => {
    const id = await visit();
    const write = { outcome: "ZZ not theirs" };
    expect(await refusal(updateVisit(await as("otherHod"), id, write))).toBe("access.entryNotFound");
    expect(await refusal(updateVisit(await as("theirs"), id, write))).toBe("access.entryNotFound");
    for (const who of ["PRINCIPAL", "ADMIN", "FACULTY"]) expect(await refusal(updateVisit(await as(who), id, write)), who).toBe("access.wrongRoleForThisAction");
    expect(await owner.peerTeamVisit.findUniqueOrThrow({ where: { id }, select: { outcome: true } })).toEqual({ outcome: null });
  });

  it("no report from the future or from before the visit, and nothing at all before it has begun", async () => {
    const id = await visit();
    const iqac = await as("IQAC");
    expect(await refusal(updateVisit(iqac, id, { reportOn: TOMORROW }))).toBe("approvalPoints.refuseFuture");
    expect(await refusal(updateVisit(iqac, id, { reportOn: "2027-01-31" }))).toBe("peerVisit.refuseReportEarly");
    await updateVisit(iqac, id, { reportOn: "2027-02-03" });
    expect(await refusal(updateVisit(iqac, id, { fromDate: "2027-02-04", toDate: "2027-02-05" }))).toBe("peerVisit.refuseReportEarly");
    const ahead = await visit({ fromDate: "2027-04-05", toDate: "2027-04-06" });
    expect(await refusal(updateVisit(iqac, ahead, { outcome: "ZZ early" }))).toBe("peerVisit.refuseNotBegun");
    expect(await refusal(updateVisit(iqac, ahead, { reportFileId: await upload("IQAC") }))).toBe("peerVisit.refuseNotBegun");
    // What a visit still ahead could be changed in before, it still can.
    await updateVisit(iqac, ahead, { title: "ZZ moved", fromDate: "2027-04-07", toDate: "2027-04-08" });
    await updateVisit(iqac, id, { reportOn: null, outcome: "" });
    expect(await visitDetail(iqac, id)).toMatchObject({ reportOn: null, outcome: null });
  });

  it("a head stores their own report and opens it, and cannot put one in the place of the coordinator's", async () => {
    const id = await visit();
    const own = await upload("HOD");
    await updateVisit(await as("HOD"), id, { reportFileId: own });
    expect(await visitDetail(await as("HOD"), id)).toMatchObject({ reportFileId: own, reportHeld: true });
    expect((await authorizeFileRead(own, await as("HOD"))).allowed).toBe(true);
    const theirs = await upload("IQAC");
    await updateVisit(await as("IQAC"), id, { reportFileId: theirs });
    expect(await owner.iqacFile.findUnique({ where: { fileId: own } })).toBeNull();
    expect((await owner.iqacFile.findUniqueOrThrow({ where: { fileId: theirs } })).purpose).toBe("APPROVAL");
    expect(await refusal(updateVisit(await as("HOD"), id, { reportFileId: await upload("HOD") }))).toBe("peerVisit.refuseReportHeld");
    expect(await refusal(updateVisit(await as("HOD"), id, { reportFileId: null }))).toBe("peerVisit.refuseReportHeld");
    expect(await refusal(updateVisit(await as("IQAC"), id, { reportFileId: await upload("ADMIN") }))).toBe("iqac.refuseFile");
    expect((await visitDetail(await as("IQAC"), id)).reportFileId).toBe(theirs);
  });

  it("the report is never evidence: not offered on a visit, not taken as a line, not in the evidence list", async () => {
    const id = await visit();
    const file = await upload("IQAC");
    const iqac = await as("IQAC");
    await updateVisit(iqac, id, { reportFileId: file });
    const stored = await owner.iqacFile.findUniqueOrThrow({ where: { fileId: file } });
    expect((await visitDetail(iqac, id)).options.files.map((f) => f.id)).not.toContain(stored.id);
    expect(await refusal(addVisitItem(iqac, id, { kind: "EVIDENCE", criterion: "4.5", title: "ZZ report", linkKind: "FILE", linkId: stored.id, note: "" }))).toBe("peerVisit.refuseLink");
    expect(JSON.stringify(await listEvidence(iqac))).not.toContain(file);
  });
});

describe("the council's questions and the team's findings are points", () => {
  it("whoever is named on a point of a return or a visit opens neither its receipt nor its report", async () => {
    const receipt = await upload("IQAC");
    const report = await upload("IQAC");
    const f = await filing();
    const v = await visit();
    await markFiled(await as("IQAC"), f, { filedOn: "2027-01-02", fileId: receipt });
    await updateVisit(await as("IQAC"), v, { reportFileId: report });
    const made = [await point({ filingId: f }, { ownerMembershipId: people.FACULTY!.membership }), await point({ visitId: v }, { ownerMembershipId: people.FACULTY!.membership, dueOn: null })];
    await tellNamed(ids.college!, made.map((m) => m.id));
    expect(await owner.notification.count({ where: { userId: people.FACULTY!.user } })).toBe(1);
    expect((await authorizeFileRead(receipt, await as("FACULTY"))).allowed).toBe(false);
    expect((await authorizeFileRead(report, await as("FACULTY"))).allowed).toBe(false);
    expect((await pointsOf(ids.college!, { filingId: f })).map((p) => p.dueOn)).toEqual(["2027-01-20"]);
  });

  it("the pages: the days, the receipt and the way to the points, 'Not recorded' for a return filed before", async () => {
    const { default: Documents } = await import("@/app/(app)/iqac/documents/page");
    const { default: Accreditation } = await import("@/app/(app)/principal/accreditation/page");
    const { default: Points } = await import("@/app/(app)/admin/approvals/points/page");
    const f = await filing();
    const receipt = await upload("IQAC");
    await markFiled(await as("IQAC"), f, { filedOn: "2027-01-02", approvedOn: "2027-02-28", fileId: receipt });
    const old = await filing({ status: "FILED", kind: "AISHE" });
    await point({ filingId: f });
    const card = (html: string, id: string) => html.slice(html.indexOf(`data-testid="filed-${id}"`)).split("</dl>")[0]!;
    for (const [who, page] of [["IQAC", Documents], ["PRINCIPAL", Accreditation]] as const) {
      await as(who);
      const html = await draw(await page({ searchParams: Promise.resolve({}) }));
      expect(card(html, f), who).toMatch(/2 Jan 2027[\s\S]*28 Feb 2027/);
      expect(card(html, f)).toContain(`/api/files/${receipt}`);
      expect(html).toContain(`/admin/approvals/points?filingId=${f}`);
      expect(html).toContain(t("iqac.pointsLine", { open: 1, closed: 0 }));
      expect(card(html, old).split(t("iqac.notRecorded")).length - 1).toBe(3);
      expect(html.includes(t("iqac.filedChange"))).toBe(who === "IQAC");
      expect(html.includes('name="approvedOnWas" value="2027-02-28"')).toBe(who === "IQAC");
    }
    // Two departments' reports of one year do not read alike to the principal. The college is a sample, to which the Board's
    // present formats are open, so a department's paper is named as one of the former format.
    for (const departmentId of [ids.mech!, ids.civil!]) await filing({ kind: "NBA_SAR", status: "FILED", departmentId });
    await as("PRINCIPAL");
    const two = await draw(await Accreditation({ searchParams: Promise.resolve({}) }));
    for (const name of ["ZZ Mechanical", "ZZ Civil"]) expect(two).toContain(`${t("iqac.filingKind.NBA_SAR")} · ${name} · ${t("nbaReport.former")} · 2025-26`);
    // The points page opens on that return, and counts NAAC's fifteen days from the day the letter came.
    await as("IQAC");
    vi.setSystemTime(new Date("2027-01-05T06:00:00Z"));
    const html = await draw(await Points({ searchParams: Promise.resolve({ filingId: f }) }));
    vi.setSystemTime(new Date(`${TODAY}T06:00:00Z`));
    expect(html).toContain(`<option value="filingId:${f}" selected="">`);
    expect(html).toContain('value="20/01/2027"');
  });

  it("the visit's page: the desk is led to the points, the head reads the visit without a word of them", async () => {
    const { default: Desk } = await import("@/app/(app)/iqac/visits/[visitId]/page");
    const { default: Head } = await import("@/app/(app)/hod/visits/[visitId]/page");
    const id = await visit();
    await updateVisit(await as("IQAC"), id, { reportOn: "2027-02-20", reportFileId: await upload("IQAC"), outcome: "Accredited for three years" });
    await point({ visitId: id }, { dueOn: null });
    const at = async (who: string, page: typeof Desk, of = id) => {
      await as(who);
      return draw(await page({ params: Promise.resolve({ visitId: of }) }));
    };
    const desk = await at("IQAC", Desk);
    expect(desk).toContain(`/admin/approvals/points?visitId=${id}`);
    expect(desk).toContain(t("iqac.pointsLine", { open: 1, closed: 0 }));
    expect(desk).toContain("Accredited for three years");
    expect(desk).toContain('name="report"');
    expect(desk).toContain('name="outcomeWas" value="Accredited for three years"');
    expect(desk).toContain('name="reportOnWas" value="2027-02-20"');
    expect(await at("PRINCIPAL", Desk)).not.toContain('name="outcome"');
    const head = await at("HOD", Head);
    expect(head).toContain("Accredited for three years");
    expect(head).toContain(t("peerVisit.reportHeld"));
    expect(head).not.toContain('name="report"');
    expect(head).not.toContain("approvals/points");
    expect(head).not.toContain(FOUND);
    const ahead = await at("IQAC", Desk, await visit({ fromDate: "2027-04-05", toDate: "2027-04-06" }));
    expect(ahead).toContain(t("peerVisit.afterNotYet"));
    expect(ahead).not.toContain('name="outcome"');
  });

  it("from the forms: the file goes in with the days, the refusal sits beside its box and throws the file away", async () => {
    const { filedAction } = await import("@/app/(app)/iqac/actions");
    const { afterVisitAction } = await import("@/app/(app)/iqac/visits/actions");
    const f = await filing();
    await as("IQAC");
    const tickets = async () => owner.uploadTicket.findMany({ where: { userId: people.IQAC!.user, consumedAt: null }, select: { fileId: true } });
    const spare = (await tickets()).length;
    expect(await filedAction(FORM_IDLE, form({ back: "/iqac/documents", filingId: f, filedOn: TOMORROW, file: pdf() }))).toMatchObject({ ok: false, field: "filedOn", message: t("approvalPoints.refuseFuture") });
    const left = await tickets();
    expect(left).toHaveLength(spare + 1);
    for (const { fileId } of left.slice(-1)) expect(await readStoredFile(fileId).catch(() => null)).toBeNull();
    expect(await filedAction(FORM_IDLE, form({ back: "/iqac/documents", filingId: f, filedOn: "2027-02-05", file: pdf() }))).toMatchObject({ ok: true, message: t("iqac.filedOk") });
    const receipt = (await filed(f)).fileId!;
    expect(await readStoredFile(receipt)).toBeTruthy();
    expect(await filedAction(FORM_IDLE, form({ back: "/iqac/documents", filingId: f, filedOn: "2027-02-05", approvedOn: "2027-02-01" }))).toMatchObject({ ok: false, field: "approvedOn" });
    expect(await filedAction(FORM_IDLE, form({ back: "/iqac/documents", filingId: f, filedOn: "2027-02-05", approvedOn: "2027-03-01" }))).toMatchObject({ ok: true, message: t("iqac.filedChanged") });
    expect(await filed(f)).toMatchObject({ filedOn: "2027-02-05", approvedOn: "2027-03-01", fileId: receipt });
    const v = await visit();
    expect(await afterVisitAction(FORM_IDLE, form({ base: "/iqac/visits", visitId: v, reportOn: "2027-01-01", outcome: "", report: pdf() }))).toMatchObject({ ok: false, field: "reportOn" });
    expect(await afterVisitAction(FORM_IDLE, form({ base: "/iqac/visits", visitId: v, reportOn: "2027-02-20", outcome: "Three years\r\nfrom 2027", report: pdf() }))).toMatchObject({ ok: true });
    const kept = await visitDetail(await as("IQAC"), v);
    expect(kept).toMatchObject({ reportOn: "2027-02-20", outcome: "Three years\nfrom 2027" });
    // The words put right without a new file: the report stays.
    expect(await afterVisitAction(FORM_IDLE, form({ base: "/iqac/visits", visitId: v, reportOn: "2027-02-20", outcome: "Three years" }))).toMatchObject({ ok: true });
    expect(await visitDetail(await as("IQAC"), v)).toMatchObject({ outcome: "Three years", reportFileId: kept.reportFileId });
  });

  it("a page opened before somebody else recorded a day or the outcome does not wipe it out when it is saved", async () => {
    const { filedAction } = await import("@/app/(app)/iqac/actions");
    const { afterVisitAction } = await import("@/app/(app)/iqac/visits/actions");
    const f = await filing({ status: "FILED", filedOn: "2027-02-05", approvedOn: "2027-03-01" });
    await as("IQAC");
    // Drawn when the approval was not there yet; only the acknowledgement was added.
    expect(await filedAction(FORM_IDLE, form({ back: "/iqac/documents", filingId: f, filedOn: "2027-02-05", filedOnWas: "2027-02-05", approvedOn: "", approvedOnWas: "", file: pdf() }))).toMatchObject({ ok: true });
    expect(await filed(f)).toMatchObject({ filedOn: "2027-02-05", approvedOn: "2027-03-01", fileId: expect.any(String) });
    // Emptied by hand it is taken away.
    expect(await filedAction(FORM_IDLE, form({ back: "/iqac/documents", filingId: f, filedOn: "2027-02-05", filedOnWas: "2027-02-05", approvedOn: "", approvedOnWas: "2027-03-01" }))).toMatchObject({ ok: true });
    expect((await filed(f)).approvedOn).toBeNull();
    const v = await visit({ outcome: "Three years\nfrom 2027" });
    await as("HOD");
    expect(await afterVisitAction(FORM_IDLE, form({ base: "/hod/visits", visitId: v, reportOn: "2027-02-20", reportOnWas: "", outcome: "", outcomeWas: "" }))).toMatchObject({ ok: true });
    expect(await visitDetail(await as("HOD"), v)).toMatchObject({ reportOn: "2027-02-20", outcome: "Three years\nfrom 2027" });
    expect(await afterVisitAction(FORM_IDLE, form({ base: "/hod/visits", visitId: v, reportOn: "2027-02-20", reportOnWas: "2027-02-20", outcome: "", outcomeWas: "Three years\r\nfrom 2027" }))).toMatchObject({ ok: true });
    expect((await visitDetail(await as("HOD"), v)).outcome).toBeNull();
  });

  it("a failure after the row was written leaves the file the row now holds", async () => {
    const { filedAction } = await import("@/app/(app)/iqac/actions");
    const { afterVisitAction } = await import("@/app/(app)/iqac/visits/actions");
    const loud = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const f = await filing();
    const v = await visit();
    await as("IQAC");
    const lists = vi.spyOn(db.collegeFiling, "findMany").mockRejectedValue(new Error("ZZ the reading after the writing"));
    expect(await filedAction(FORM_IDLE, form({ back: "/iqac/documents", filingId: f, filedOn: "2027-02-05", file: pdf() }))).toMatchObject({ ok: false });
    expect(await afterVisitAction(FORM_IDLE, form({ base: "/iqac/visits", visitId: v, reportOn: "2027-02-20", outcome: "", report: pdf() }))).toMatchObject({ ok: false });
    lists.mockRestore();
    loud.mockRestore();
    expect(await readStoredFile((await filed(f)).fileId!)).toBeTruthy();
    expect(await readStoredFile((await owner.peerTeamVisit.findUniqueOrThrow({ where: { id: v } })).reportFileId!)).toBeTruthy();
  });
});
