/**
 * A COLLEGE'S PUBLIC PAPERS, AND THE ANTI-RAGGING UNDERTAKINGS YEAR BY YEAR (29 December 2026; MONEY-24, ADMIT-08);
 * REQUESTS ABOUT PERSONAL DATA, BREACHES, THE PRIVACY NOTICE AND THE PERSON'S OWN COPY (ADMIT-20).
 *
 *   the shelf     the office and the principal put a PDF up under a heading and a year; anybody opens it, signed out, at an
 *                 address that never changes; taken down it is not found from the next request; what is asked for is named;
 *   undertakings  who of a year's rolls has given them and who has not, by course; the first year's come from the admission
 *                 and a hostel bed from the hostel's register; a reminder to those missing; what the student and a guardian read.
 *   the data      a person asks the college about their data and reads its answer, given once and never by themself; breaches
 *                 with their days; the notice shown once a version; the copy a student takes holds the parts they meet.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are the owner's. The clock stands on
 * 10 March 2027, in the academic year 2026-27. Two ZZ colleges and one ZZ school of this suite's own, removed by their ids.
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
  const store = mkdtempSync(join(tmpdir(), "zz-gap-shelf-"));
  process.env.STORAGE_DIR = store;
  return { admin, store };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, replace() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import * as React from "react";
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { DATA_REQUESTS_OPEN_MAX, myDataSchema, myUndertakingsSchema, NOTICE_PARTS, NOTICE_VERSION, privacyDeskSchema, publicShelfDeskSchema, undertakingsSchema, type UndertakingSave } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { shelfDesk } from "@/lib/public-papers";
import { askAboutData, myData, privacyDesk, remindDataRequests } from "@/lib/data-requests";
import { noticeWaits } from "@/lib/privacy-notice";
import { ENDPOINTS } from "@/lib/api-catalog";
import { neverReadWhy } from "@/lib/assistant/doors";
import { JOBS } from "@/lib/jobs";
import { formatDateKey } from "@/lib/dates";
import { markPapers, myUndertakings, remindMissing, saveUndertaking, undertakings } from "@/lib/ragging-undertakings";
import { personExport } from "@/lib/person-export";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
vi.setConfig({ testTimeout: 120_000 });
const t = translator("en");
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const NOW = new Date("2027-03-10T06:00:00Z");
const MAIL = (who: string) => `zz-gap-shelf-${who.toLowerCase()}-${STAMP}@test.invalid`;
const people: Record<string, { user: string; membership: string; school: string | null; role: string }> = {};
const users: string[] = [];
const schools: string[] = [];
const ids: Record<string, string> = {};

async function person(who: string, role: string, school: string | null = "college", birth = "1985-01-01", left?: string): Promise<string> {
  const user = await owner.user.create({ data: { name: `ZZ Gap Shelf ${who}`, email: MAIL(who), prefs: "{}", isMinor: birth > "2009-03-10", birthdate: new Date(`${birth}T00:00:00Z`) }, select: { id: true } });
  users.push(user.id);
  const membership = school ? (await owner.membership.create({ data: { userId: user.id, schoolId: ids[school]!, role, status: left ? "LEFT" : "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z"), leftAt: left ? new Date(`${left}T06:00:00Z`) : null }, select: { id: true } })).id : "";
  people[who] = { user: user.id, membership, school: school && ids[school]!, role };
  return membership;
}
const student = async (who: string, entryYear: number, over: { birth?: string; left?: string; course?: string } = {}) => {
  const m = await person(who, "STUDENT", "college", over.birth ?? "2006-01-01", over.left);
  await owner.studentProgramme.create({ data: { schoolId: ids.college!, studentMembershipId: m, programmeId: ids[over.course ?? "bsc"]!, schemeId: ids[`${over.course ?? "bsc"}Scheme`]!, entryYear, yearOfStudy: 2027 - entryYear } });
  return m;
};
async function as(who: string): Promise<ActiveContext> {
  const p = people[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  const session = await getSession();
  if (!session) throw new Error(`no session for ${who}`);
  return session;
}
const signedOut = () => {
  __resetCookies();
  __setHeaders({});
};
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const draw = (node: React.ReactNode): Promise<string> =>
  new Promise((done, failed) => {
    const into = new PassThrough();
    text(into).then((html) => done(html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')), failed);
    const { pipe } = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => pipe(into), onError: failed });
  });
const form = (values: Record<string, string | File | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const one of Array.isArray(v) ? v : [v]) f.append(k, one);
  return f;
};
const pdf = (words = "ZZ paper") => new File([`%PDF-1.4\n${words}\n%%EOF`], "report.pdf", { type: "application/pdf" });
const logOf = (action: string, targetId?: string) => owner.auditLog.findMany({ where: { schoolId: ids.college!, action, ...(targetId ? { targetId } : {}) } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const [key, kind] of [["college", "COLLEGE"], ["other", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap shelf ${key} ${STAMP}`, slug: `zz-gap-shelf-${key}-${STAMP}`, code: `ZGS${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
    if (kind === "COLLEGE") await owner.schoolModule.create({ data: { schoolId: ids[key]!, module: "ACADEMICS" } });
  }
  for (const role of ["ADMIN", "PRINCIPAL", "FACULTY"]) await person(role, role);
  await person("ADMIN2", "ADMIN");
  await person("theirs", "ADMIN", "other");
  await person("schoolOffice", "ADMIN", "school");
  await person("schoolPupil", "STUDENT", "school", "2015-01-01");
  const dept = (await owner.department.create({ data: { schoolId: ids.college!, code: "SCI", name: "ZZ Science" }, select: { id: true } })).id;
  for (const [key, name] of [["bsc", "ZZ BSc"], ["bcom", "ZZ BCom"]] as const) {
    ids[key] = (await owner.programme.create({ data: { schoolId: ids.college!, departmentId: dept, code: key.toUpperCase(), name, level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
    ids[`${key}Scheme`] = (await owner.scheme.create({ data: { schoolId: ids.college!, programmeId: ids[key]!, name: `ZZ ${key} 2024`, effectiveYear: 2024, passingRules: "{}" }, select: { id: true } })).id;
  }
  await student("asha", 2025);
  await student("boarder", 2025);
  await student("fresh", 2026, { birth: "2009-08-01" });
  await student("gone", 2025, { left: "2026-12-01" });
  await student("other1", 2025, { course: "bcom" });
  const round = (await owner.admissionRound.create({ data: { schoolId: ids.college!, intakeYear: 2026, kind: "MERIT", name: "ZZ Merit", opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2026-07-31T00:00:00Z") }, select: { id: true } })).id;
  // Half past eight in the evening of the 5th by the server's clock is the 6th at the college.
  ids.application = (await owner.collegeApplication.create({ data: { schoolId: ids.college!, roundId: round, programmeId: ids.bsc!, number: 1, applicantName: "ZZ fresh", category: "OPEN", quota: "CAP", status: "ADMITTED", admittedMembershipId: people.fresh!.membership, antiRaggingStudentAt: new Date("2026-07-05T20:30:00Z"), antiRaggingParentAt: new Date("2026-07-05T20:30:00Z") }, select: { id: true } })).id;
  const hostel = (await owner.hostel.create({ data: { schoolId: ids.college!, name: "ZZ Gap hostel", kind: "BOYS" }, select: { id: true } })).id;
  const room = (await owner.hostelRoom.create({ data: { schoolId: ids.college!, hostelId: hostel, number: "1", beds: 2 }, select: { id: true } })).id;
  await owner.hostelAllotment.create({ data: { schoolId: ids.college!, membershipId: people.boarder!.membership, roomId: room, bed: 1, fromDate: "2026-07-15", allottedByUserId: people.ADMIN!.user } });
  for (const [parent, child] of [["mother", "asha"], ["father", "fresh"]] as const) {
    await person(parent, "PARENT", null);
    ids[`${parent}Link`] = (await owner.guardianship.create({ data: { parentUserId: people[parent]!.user, studentMembershipId: people[child]!.membership, studentSchoolId: ids.college!, relation: "PARENT", status: "ACTIVE", consentSharingAt: NOW, consentNotificationsAt: NOW }, select: { id: true } })).id;
  }
}, 120_000);

beforeEach(() => vi.setSystemTime(NOW));

afterAll(async () => {
  vi.useRealTimers();
  signedOut();
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await rm(ENV.store, { recursive: true, force: true });
}, 60_000);

describe("MONEY-24: a college's public papers", () => {
  const actions = () => import("@/app/(app)/admin/public-papers/actions");
  const putUp = async (who: string, over: Record<string, string | File> = {}) => {
    await as(who);
    return (await actions()).putUpPaperAction(FORM_IDLE, form({ heading: "SSR", year: "2025", title: "ZZ Self-study report, cycle 2", file: pdf(), ...over }));
  };
  const open = async (paperId: string, who?: string) => {
    if (who) await as(who);
    else signedOut();
    const { GET } = await import("@/app/api/v1/public/papers/[paperId]/route");
    return GET(new Request(`http://localhost/api/v1/public/papers/${paperId}`), { params: Promise.resolve({ paperId }) });
  };
  const publicPage = async (school = "college") => {
    signedOut();
    const { default: Page } = await import("@/app/public/papers/[slug]/page");
    return draw(await Page({ params: Promise.resolve({ slug: `zz-gap-shelf-${school}-${STAMP}` }) }));
  };
  const paper = (title: string, schoolId = ids.college!) => owner.publicPaper.findFirstOrThrow({ where: { schoolId, title } });

  it("the office puts the self-study report up; anybody opens it at its own address, and it is asked for no longer", async () => {
    const before = await shelfDesk(await as("PRINCIPAL"));
    expect(before.papers).toEqual([]);
    // No grade is on record, so the papers that follow NAAC's visit are not called missing; the ranking's are asked for three ended years.
    expect(before.empty).toEqual([
      ...(["SSR", "AQAR", "IQAC_MINUTES", "SURVEY_DATA"] as const).map((heading) => ({ by: "NAAC", heading, years: null })),
      { by: "NIRF", heading: "NIRF_DATA", years: [2025, 2024, 2023] },
      { by: "UGC", heading: "CREDIT_BANK", years: null },
    ]);
    expect(await putUp("ADMIN")).toMatchObject({ ok: true });
    expect(await putUp("PRINCIPAL", { heading: "NIRF_DATA", year: "2024", title: "ZZ Ranking data" })).toMatchObject({ ok: true });
    const row = await paper("ZZ Self-study report, cycle 2");
    const answer = await open(row.id);
    expect([answer.status, answer.headers.get("content-type"), answer.headers.get("cache-control"), answer.headers.get("x-robots-tag")]).toEqual([200, "application/pdf", "no-store", "noindex"]);
    expect(await answer.text()).toContain("ZZ paper");
    const html = await publicPage();
    expect(html).toContain("ZZ Self-study report, cycle 2");
    expect(html).toContain(`/api/v1/public/papers/${row.id}`);
    const desk = publicShelfDeskSchema.parse(await shelfDesk(await as("ADMIN")));
    expect(desk.papers.map((p) => [p.heading, p.title])).toEqual([["SSR", "ZZ Self-study report, cycle 2"], ["NIRF_DATA", "ZZ Ranking data"]]);
    expect(desk.papers[0]!.address.endsWith(`/api/v1/public/papers/${row.id}?of=zz-gap-shelf-college-${STAMP}`)).toBe(true);
    expect(desk.empty.map((e) => e.heading)).not.toContain("SSR");
    expect(desk.empty.find((e) => e.heading === "NIRF_DATA")!.years).toEqual([2025, 2023]);
    expect((await logOf("publicPaper.putUp", row.id)).map((l) => l.actorUserId)).toEqual([people.ADMIN!.user]);
    // The page draws, with the address to copy.
    const { default: Page } = await import("@/app/(app)/admin/public-papers/page");
    expect(await draw(await Page())).toContain(`/api/v1/public/papers/${row.id}`);
  });

  it("taken down, it is not found from the next request, and comes back at the same address", async () => {
    await putUp("ADMIN", { heading: "AQAR", title: "ZZ Taken down" });
    const row = await paper("ZZ Taken down");
    const { standPaperAction } = await actions();
    await as("ADMIN");
    expect(await standPaperAction(FORM_IDLE, form({ paperId: row.id, to: "down" }))).toMatchObject({ ok: true });
    // The college's own people as well: row security still shows them the row.
    for (const who of [undefined, "ADMIN"]) expect((await open(row.id, who)).status).toBe(404);
    expect(await publicPage()).not.toContain("ZZ Taken down");
    const desk = await shelfDesk(await as("ADMIN"));
    expect(desk.papers.find((p) => p.id === row.id)!.takenDownAt).not.toBeNull();
    expect(desk.empty.map((e) => e.heading)).toContain("AQAR");
    await as("ADMIN");
    expect(await standPaperAction(FORM_IDLE, form({ paperId: row.id, to: "up" }))).toMatchObject({ ok: true });
    expect((await open(row.id)).status).toBe(200);
    // The internal committee's minutes go out by no public address, though a row should come to name their file.
    const icc = await owner.committee.create({ data: { schoolId: ids.college!, kind: "ICC", name: "ZZ Internal Committee", meetings: { create: { schoolId: ids.college!, at: "2026-12-01", minutesFileId: row.fileId } } }, select: { id: true } });
    expect((await open(row.id)).status).toBe(404);
    await owner.committee.delete({ where: { id: icc.id } });
    expect((await open(row.id)).status).toBe(200);
  });

  it("a heading, a year or a title is corrected by whoever saw the paper as it stands, and never the file", async () => {
    await putUp("ADMIN", { heading: "OTHER", title: "ZZ Statemnt" });
    const row = await paper("ZZ Statemnt");
    const { correctPaperAction } = await actions();
    const boxes = { paperId: row.id, heading: "AUDITED_STATEMENT", year: "2024", title: "ZZ Statement", seen: row.updatedAt.toISOString() };
    await as("PRINCIPAL");
    expect(await correctPaperAction(FORM_IDLE, form(boxes))).toMatchObject({ ok: true });
    expect(await owner.publicPaper.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ heading: "AUDITED_STATEMENT", year: 2024, title: "ZZ Statement", fileId: row.fileId });
    expect(await correctPaperAction(FORM_IDLE, form({ ...boxes, title: "ZZ From the old page" }))).toMatchObject({ ok: false, message: t("publicPapers.refuseChanged") });
  });

  it("refuses a file that is no PDF, a year not begun and a paper with another's words; one press sent twice puts up one paper", async () => {
    const png = new File([Buffer.from("89504e470d0a1a0a0000000d49484452", "hex")], "x.png", { type: "image/png" });
    expect(await putUp("ADMIN", { title: "ZZ Picture", file: png })).toMatchObject({ ok: false, field: "file" });
    expect(await putUp("ADMIN", { title: "ZZ Next year", year: "2027" })).toMatchObject({ ok: false, field: "year", message: t("publicPapers.refuseYear") });
    const twice = { heading: "SURVEY_DATA", title: "ZZ Survey" };
    await as("ADMIN");
    const { putUpPaperAction } = await actions();
    const send = () => putUpPaperAction(FORM_IDLE, form({ year: "2025", ...twice, file: pdf("ZZ survey") }));
    expect((await Promise.all([send(), send()])).map((s) => s.ok)).toEqual([true, true]);
    expect(await owner.publicPaper.count({ where: { schoolId: ids.college!, title: "ZZ Survey" } })).toBe(1);
    // Another person's, under the same words, is another paper and is refused.
    expect(await putUp("PRINCIPAL", { ...twice, file: pdf("ZZ another survey altogether") })).toMatchObject({ ok: false, field: "title", message: t("publicPapers.refuseTwin") });
  });

  it("is kept by the office and the principal of the college alone, and a school has none", async () => {
    const row = await paper("ZZ Self-study report, cycle 2");
    for (const who of ["FACULTY", "asha"]) expect(await refusal(shelfDesk(await as(who)))).toBe("access.wrongRoleForThisAction");
    expect((await shelfDesk(await as("theirs"))).papers).toEqual([]);
    const { standPaperAction } = await actions();
    await as("theirs");
    expect(await standPaperAction(FORM_IDLE, form({ paperId: row.id, to: "down" }))).toMatchObject({ ok: false });
    expect((await open(row.id)).status).toBe(200);
    expect(await publicPage("other")).not.toContain("ZZ Self-study report");
    await as("schoolOffice");
    const { GET } = await import("@/app/api/v1/college/public-papers/route");
    expect((await GET()).status).toBe(403);
    expect(await putUp("schoolOffice")).toMatchObject({ ok: false });
    expect(await owner.publicPaper.count({ where: { schoolId: ids.school! } })).toBe(0);
    expect(await publicPage("school")).toContain(t("publicPapers.publicNoneTitle"));
  });

  it("no paper is open once the college is no longer here", async () => {
    await putUp("theirs", { title: "ZZ Theirs" });
    const row = await paper("ZZ Theirs", ids.other!);
    expect((await open(row.id)).status).toBe(200);
    await owner.school.update({ where: { id: ids.other! }, data: { removedAt: NOW } });
    expect((await open(row.id)).status).toBe(404);
    expect(await publicPage("other")).not.toContain("ZZ Theirs");
    await owner.school.update({ where: { id: ids.other! }, data: { removedAt: null } });
  });
});

describe("ADMIT-08: the undertakings of every year", () => {
  const save = (over: Partial<UndertakingSave> = {}): UndertakingSave => ({ year: 2026, studentOn: null, parentOn: null, how: null, portalRef: null, livesWhere: null, lodgingOn: null, seen: "none", ...over });
  const list = async (asks: Parameters<typeof undertakings>[1] = {}, who = "ADMIN") => undertakingsSchema.parse(await undertakings(await as(who), asks));
  const of = async (who: string, asks: Parameters<typeof undertakings>[1] = {}) => (await list({ show: "ALL", ...asks })).items.find((r) => r.studentMembershipId === people[who]!.membership)!;
  const clear = () => owner.raggingUndertaking.deleteMany({ where: { schoolId: ids.college! } });
  beforeEach(async () => {
    await clear();
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.auditLog.deleteMany({ where: { schoolId: ids.college!, action: "undertaking.remind" } });
  });

  it("lists by course who has not given this year's: the first year's come from the admission, a boarder owes one more, and who left owes nothing", async () => {
    const u = await list();
    expect([u.year, u.thisYear, u.canWrite]).toEqual([2026, 2026, true]);
    expect(u.courses.map((c) => [c.course?.name, c.students, c.missing])).toEqual([["ZZ BCom", 1, 1], ["ZZ BSc", 3, 2]]);
    expect(u.items.map((r) => [r.name.replace("ZZ Gap Shelf ", ""), r.missing])).toEqual([["other1", ["STUDENT", "PARENT"]], ["asha", ["STUDENT", "PARENT"]], ["boarder", ["STUDENT", "PARENT", "LODGING"]]]);
    expect(await of("fresh")).toMatchObject({ studentOn: "2026-07-06", parentOn: "2026-07-06", fromAdmission: true, missing: [], yearOfStudy: 1, seen: "none" });
    expect(await of("boarder")).toMatchObject({ livesWhere: "HOSTEL", fromHostel: true });
    expect(await of("asha")).toMatchObject({ livesWhere: null });
    expect(await of("gone")).toMatchObject({ left: true });
    // The year before: the student admitted in 2026 is not asked for it, and nobody is reminded of it.
    const last = await list({ year: 2025, show: "ALL" });
    expect(last.items.map((r) => r.name.replace("ZZ Gap Shelf ", "")).sort()).toEqual(["asha", "boarder", "gone", "other1"]);
    expect(last.courses.map((c) => c.canRemind)).toEqual([false, false]);
  });

  it("the office records a student in the second year: on the portal with its reference, for lodging one more, and the principal only reads", async () => {
    const id = people.asha!.membership;
    const office = await as("ADMIN");
    const day = { studentOn: "2026-07-12", parentOn: "2026-07-13", how: "PORTAL" as const };
    expect(await refusal(saveUndertaking(office, id, save(day)))).toBe("undertakings.refuseNoRef");
    expect(await refusal(saveUndertaking(office, id, save({ ...day, how: "PAPER", portalRef: "ZZ-1" })))).toBe("undertakings.refuseRefOnPaper");
    expect(await refusal(saveUndertaking(office, id, save({ ...day, how: null })))).toBe("undertakings.refuseHow");
    expect(await refusal(saveUndertaking(office, id, save({ ...day, portalRef: "ZZ-1", studentOn: "2027-03-11" })))).toBe("undertakings.refuseAhead");
    expect(await refusal(saveUndertaking(office, id, save({ ...day, portalRef: "ZZ-1", studentOn: "2025-12-31" })))).toBe("undertakings.refuseOtherYear");
    expect(await refusal(saveUndertaking(office, id, save({ year: 2027 })))).toBe("undertakings.refuseYear");
    expect(await refusal(saveUndertaking(office, id, save({ ...day, portalRef: "ZZ-1", livesWhere: "HOME", lodgingOn: "2026-07-14" })))).toBe("undertakings.refuseLodgingDay");
    const { saveUndertakingAction } = await import("@/app/(app)/admin/undertakings/actions");
    const boxes = { student: id, year: "2026", seen: "none", studentOn: "2026-07-12", parentOn: "2026-07-13", how: "PORTAL", portalRef: "ZZ-AR-1", livesWhere: "LODGING", lodgingOn: "" };
    expect(await saveUndertakingAction(FORM_IDLE, form({ ...boxes, portalRef: "" }))).toMatchObject({ ok: false, field: "portalRef", message: t("undertakings.refuseNoRef") });
    expect(await saveUndertakingAction(FORM_IDLE, form(boxes))).toMatchObject({ ok: true });
    const now = await of("asha");
    expect(now).toMatchObject({ portalRef: "ZZ-AR-1", livesWhere: "LODGING", missing: ["LODGING"] });
    await saveUndertaking(await as("ADMIN"), id, save({ ...day, portalRef: "ZZ-AR-1", livesWhere: "LODGING", lodgingOn: "2027-03-10", seen: now.seen }));
    expect((await of("asha")).missing).toEqual([]);
    // A page drawn before that undoes nothing.
    expect(await refusal(saveUndertaking(await as("ADMIN2"), id, save({ ...day, portalRef: "ZZ-AR-2", seen: now.seen })))).toBe("undertakings.refuseChanged");
    expect(await refusal(saveUndertaking(await as("PRINCIPAL"), id, save()))).toBe("access.wrongRoleForThisAction");
    expect((await list({}, "PRINCIPAL")).canWrite).toBe(false);
    // The log says the year, and neither a day, a reference nor where the student lives.
    const lines = await logOf("undertaking.record");
    expect(lines.map((l) => JSON.parse(l.meta))).toEqual([{ year: 2026 }, { year: 2026 }]);
    // The next June it is asked for again.
    vi.setSystemTime(new Date("2027-06-01T06:00:00Z"));
    expect(await of("asha")).toMatchObject({ year: 2027, studentOn: null, livesWhere: null, missing: ["STUDENT", "PARENT"] });
  });

  it("the admission's days are not copied, and a boarder's home is the hostel whatever is typed", async () => {
    const office = await as("ADMIN");
    const fresh = people.fresh!.membership;
    await saveUndertaking(office, fresh, save({ studentOn: "2026-07-06", parentOn: "2026-07-06", livesWhere: "HOME" }));
    expect(await owner.raggingUndertaking.findFirstOrThrow({ where: { studentMembershipId: fresh } })).toMatchObject({ studentOn: null, parentOn: null, livesWhere: "HOME" });
    await owner.collegeApplication.update({ where: { id: ids.application! }, data: { antiRaggingParentAt: new Date("2026-07-08T06:00:00Z") } });
    const row = await of("fresh");
    expect(row).toMatchObject({ studentOn: "2026-07-06", parentOn: "2026-07-08", missing: [] });
    expect(await refusal(saveUndertaking(office, fresh, save({ parentOn: "2026-07-08", seen: row.seen })))).toBe("undertakings.refuseAdmissionDay");
    await saveUndertaking(office, people.boarder!.membership, save({ livesWhere: "HOME", studentOn: "2026-07-12", how: "PAPER", lodgingOn: "2026-07-15" }));
    expect(await of("boarder")).toMatchObject({ livesWhere: "HOSTEL", missing: ["PARENT"] });
  });

  it("papers collected together fill in only what is missing, for nobody if one of them has left, and two presses at once write once", async () => {
    const [asha, boarder, gone] = [people.asha!.membership, people.boarder!.membership, people.gone!.membership];
    await saveUndertaking(await as("ADMIN"), asha, save({ studentOn: "2026-07-01", how: "PORTAL", portalRef: "ZZ-AR-9" }));
    const paper = { year: 2026, on: "2026-07-20" };
    expect(await refusal(markPapers(await as("ADMIN"), { ...paper, studentMembershipIds: [asha, gone] }))).toBe("undertakings.refuseStudents");
    expect(await of("asha")).toMatchObject({ parentOn: null });
    const { markPapersAction } = await import("@/app/(app)/admin/undertakings/actions");
    const send = () => markPapersAction(FORM_IDLE, form({ year: "2026", on: "2026-07-20", student: [asha, boarder] }));
    expect(await markPapersAction(FORM_IDLE, form({ year: "2026", on: "2026-07-20" }))).toMatchObject({ ok: false, message: t("undertakings.refuseNobody") });
    expect((await Promise.all([send(), send()])).map((s) => s.ok)).toEqual([true, true]);
    expect(await of("asha")).toMatchObject({ studentOn: "2026-07-01", parentOn: "2026-07-20", how: "PORTAL", portalRef: "ZZ-AR-9", missing: [] });
    expect(await of("boarder")).toMatchObject({ studentOn: "2026-07-20", parentOn: "2026-07-20", how: "PAPER", missing: ["LODGING"] });
    expect(await logOf("undertaking.papers")).toHaveLength(1);
    expect(await refusal(saveUndertaking(await as("ADMIN"), gone, save({ studentOn: "2026-07-01", how: "PAPER" })))).toBe("undertakings.refuseLeft");
  });

  it("a reminder reaches the students who have something missing, and a guardian only as an adult student allows; a course once in seven days", async () => {
    const office = await as("ADMIN");
    expect((await Promise.all([remindMissing(office, ids.bsc!), remindMissing(office, ids.bsc!)])).map((r) => [r.students, r.guardians, r.alreadyOn]).sort()).toEqual([[0, 0, "2027-03-10"], [2, 0, null]]);
    const told = async () => (await owner.notification.findMany({ where: { userId: { in: users } }, select: { userId: true, url: true, body: true } })).map((n) => [Object.keys(people).find((k) => people[k]!.user === n.userId), n.url]).sort();
    expect(await told()).toEqual([["asha", "/student/academics"], ["boarder", "/student/academics"]]);
    vi.setSystemTime(new Date("2027-03-16T06:00:00Z"));
    expect((await list()).courses.find((c) => c.course?.id === ids.bsc)).toMatchObject({ remindedOn: "2027-03-10", canRemind: false });
    vi.setSystemTime(new Date("2027-03-17T06:00:00Z"));
    await owner.studentConsent.create({ data: { schoolId: ids.college!, studentMembershipId: people.asha!.membership, guardianshipId: ids.motherLink!, grant: "ATTENDANCE" } });
    expect(await remindMissing(await as("ADMIN"), ids.bsc!)).toEqual({ students: 2, guardians: 1, alreadyOn: null });
    expect((await told()).filter(([who]) => who === "mother")).toEqual([["mother", `/parent/academics?child=${people.asha!.membership}`]]);
    expect(await refusal(remindMissing(await as("PRINCIPAL"), ids.bsc!))).toBe("access.wrongRoleForThisAction");
    expect(await refusal(remindMissing(await as("ADMIN"), "zz-no-such-course"))).toBe("access.entryNotFound");
    await owner.studentConsent.deleteMany({ where: { guardianshipId: ids.motherLink! } });
  });

  it("the student reads their own and is asked for what is missing; a guardian reads as the student allows, and where they live only by another permission", async () => {
    await saveUndertaking(await as("ADMIN"), people.boarder!.membership, save({ studentOn: "2026-07-12", how: "PORTAL", portalRef: "ZZ-AR-3" }));
    await saveUndertaking(await as("ADMIN"), people.asha!.membership, save({ year: 2025, studentOn: "2025-07-12", parentOn: "2025-07-12", how: "PAPER", livesWhere: "LODGING" }));
    const { GET } = await import("@/app/api/v1/college/undertakings/mine/route");
    const ask = async (who: string, child?: string) => {
      await as(who);
      const answer = await GET(new Request(`http://localhost/api/v1/college/undertakings/mine${child ? `?studentMembershipId=${people[child]!.membership}` : ""}`));
      return { status: answer.status, body: await answer.json() };
    };
    expect(myUndertakingsSchema.parse((await ask("boarder")).body).years).toMatchObject([{ year: 2026, portalRef: "ZZ-AR-3", missing: ["PARENT", "LODGING"] }]);
    expect((await ask("asha")).body.years).toMatchObject([{ year: 2026, missing: ["STUDENT", "PARENT"] }, { year: 2025, missing: ["LODGING"] }]);
    expect((await ask("asha", "boarder")).status).toBe(404);
    expect((await ask("mother", "boarder")).status).toBe(404);
    expect((await ask("mother")).body).toEqual({ allowed: false, thisYear: 2026, years: [] });
    const allow = (grant: string) => owner.studentConsent.create({ data: { schoolId: ids.college!, studentMembershipId: people.asha!.membership, guardianshipId: ids.motherLink!, grant } });
    // What the student is told each permission opens names what it opens here.
    expect(t("consent.grant.ATTENDANCE.what")).toContain("anti-ragging undertakings");
    expect(t("consent.grant.HOSTEL_TRANSPORT.what")).toContain("where you live");
    await allow("ATTENDANCE");
    expect((await ask("mother")).body.years[1]).toMatchObject({ year: 2025, studentOn: "2025-07-12", livesWhere: null, missing: [] });
    await allow("HOSTEL_TRANSPORT");
    expect((await ask("mother")).body.years[1]).toMatchObject({ year: 2025, livesWhere: "LODGING", missing: ["LODGING"] });
    await owner.studentConsent.deleteMany({ where: { guardianshipId: ids.motherLink! } });
    // A minor's guardian always.
    expect((await ask("father")).body).toMatchObject({ allowed: true, years: [{ year: 2026, missing: [] }] });
    // The web: asked on the home, told on the page.
    await as("boarder");
    const { default: Academics } = await import("@/app/(app)/student/academics/page");
    const html = await draw(await Academics({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Portal reference: ZZ-AR-3");
    expect(html).toContain(t("undertakings.howToGive"));
    const { default: Home } = await import("@/app/(app)/student/page");
    expect(await draw(await Home())).toContain(t("undertakings.askTitle", { year: "2026-27" }));
    await as("fresh");
    expect(await draw(await Home())).not.toContain("undertaking-ask");
    // The person's own export holds them.
    const mine = await personExport((await as("boarder")) as never);
    expect((mine.document as unknown as { raggingUndertakings: unknown }).raggingUndertakings).toMatchObject([{ year: 2026, portalRef: "ZZ-AR-3" }]);
  });

  it("the page draws for the office and the principal; a teacher, another college and a school find nothing", async () => {
    const { default: Page } = await import("@/app/(app)/admin/undertakings/page");
    const page = async (who: string, params = {}) => {
      await as(who);
      return draw(await Page({ searchParams: Promise.resolve(params) }));
    };
    const html = await page("ADMIN");
    expect(html).toContain("Something missing: 2 of 3");
    expect(html).toContain("ZZ Gap Shelf asha");
    expect(html).not.toContain("ZZ Gap Shelf fresh");
    expect(await page("ADMIN", { show: "ALL", course: "zz-none", year: "ten" })).toContain(t("undertakings.noneTitle"));
    const read = await page("PRINCIPAL", { show: "ALL" });
    expect(read).toContain("ZZ Gap Shelf fresh");
    expect(read).not.toContain(t("undertakings.record"));
    expect(read).not.toContain(t("undertakings.remind") + "<");
    expect(await refusal(undertakings(await as("FACULTY")))).toBe("access.wrongRoleForThisAction");
    expect((await undertakings(await as("theirs"), { show: "ALL" })).items).toEqual([]);
    expect(await refusal(saveUndertaking(await as("theirs"), people.asha!.membership, save({ studentOn: "2026-07-12", how: "PAPER" })))).toBe("access.entryNotFound");
    const school = await as("schoolOffice");
    const { GET } = await import("@/app/api/v1/college/undertakings/route");
    expect((await GET(new Request("http://localhost/api/v1/college/undertakings"))).status).toBe(403);
    expect(await refusal(undertakings(school))).not.toBe("taken");
    expect(await refusal(myUndertakings(await as("schoolPupil")))).not.toBe("taken");
    const { default: Home } = await import("@/app/(app)/student/page");
    expect(await draw(await Home())).not.toContain("undertaking-ask");
  });
});

it("the assistant reads neither who gave an undertaking and where they live, nor a request about data or a breach", () => {
  for (const path of ["/api/v1/college/undertakings", "/api/v1/college/undertakings/mine", "/api/v1/privacy/mine", "/api/v1/college/privacy"]) {
    const door = ENDPOINTS.find((e) => e.method === "GET" && e.path === path);
    expect(neverReadWhy(door!), path).toMatch(/never handed to the model/);
  }
});

describe("ADMIT-20: requests about personal data, breaches, the notice and the copy", () => {
  const mineActions = () => import("@/app/account/privacy/actions");
  const deskActions = () => import("@/app/(app)/admin/privacy/actions");
  const ask = async (who: string, over: Record<string, string> = {}) => {
    await as(who);
    return (await mineActions()).askAboutDataAction(FORM_IDLE, form({ who: ids.college!, kind: "CORRECTION", words: "ZZ my name is misspelt", ...over }));
  };
  const requestBy = (who: string, words: string) => owner.dataRequest.findFirstOrThrow({ where: { schoolId: ids.college!, userId: people[who]!.user, words } });
  const answer = async (who: string, r: { id: string; updatedAt: Date }, over: Record<string, string> = {}) => {
    await as(who);
    return (await deskActions()).answerRequestAction(FORM_IDLE, form({ requestId: r.id, seen: r.updatedAt.toISOString(), outcome: "ANSWERED", note: "ZZ corrected in the register", answeredOn: "2027-03-10", ...over }));
  };
  const setDay = async (who: string, r: { id: string; updatedAt: Date }, dueOn: string) => {
    await as(who);
    return (await deskActions()).setDueDayAction(FORM_IDLE, form({ requestId: r.id, seen: r.updatedAt.toISOString(), dueOn }));
  };
  const told = (who: string, titleKey: string) => owner.notification.count({ where: { userId: people[who]!.user, titleKey } });
  const minePage = async (who: string) => {
    await as(who);
    const { default: Page } = await import("@/app/account/privacy/page");
    return draw(await Page());
  };
  const deskPage = async (who: string, params: Record<string, string> = {}) => {
    await as(who);
    const { default: Page } = await import("@/app/(app)/admin/privacy/page");
    return draw(await Page({ searchParams: Promise.resolve(params) }));
  };

  it("a student asks once, the college sets its day and answers once, and the student reads it", async () => {
    // Two presses at once are one request, and the office and the principal are told of it once.
    expect((await Promise.all([ask("asha"), ask("asha")])).map((s) => s.ok)).toEqual([true, true]);
    expect(await owner.dataRequest.count({ where: { schoolId: ids.college!, userId: people.asha!.user } })).toBe(1);
    for (const who of ["ADMIN", "ADMIN2", "PRINCIPAL"]) expect([who, await told(who, "dataPrivacy.noticeAsked")]).toEqual([who, 1]);
    let r = await requestBy("asha", "ZZ my name is misspelt");
    expect(r).toMatchObject({ receivedOn: "2027-03-10", status: "OPEN", byUserId: people.asha!.user });
    expect((await myData(await as("asha"))).requests).toMatchObject([{ kind: "CORRECTION", dueOn: null, status: "OPEN" }]);
    // The day: not before the request came, and not from a page that somebody has written over.
    expect(await setDay("ADMIN", r, "2027-03-09")).toMatchObject({ ok: false, message: t("dataPrivacy.refuseDueBefore") });
    expect(await setDay("ADMIN", r, "2027-04-05")).toMatchObject({ ok: true });
    expect(await setDay("PRINCIPAL", r, "2027-04-20")).toMatchObject({ ok: false, message: t("dataPrivacy.refuseChanged") });
    r = await requestBy("asha", "ZZ my name is misspelt");
    expect(r.dueOn).toBe("2027-04-05");
    expect(await minePage("asha")).toContain(t("dataPrivacy.dueOn", { date: formatDateKey("2027-04-05", { dateStyle: "medium" }, "en") }));
    // The answer: a day between then and today, then once; a second one, from the same page, changes nothing.
    expect(await answer("ADMIN", r, { answeredOn: "2027-03-11" })).toMatchObject({ ok: false, message: t("dataPrivacy.refuseAnswerDay") });
    expect(await answer("ADMIN", r, { outcome: "WITHDRAWN" })).toMatchObject({ ok: false, message: t("dataPrivacy.refuseTheirs") });
    expect(await answer("PRINCIPAL", r)).toMatchObject({ ok: true });
    expect(await answer("PRINCIPAL", r)).toMatchObject({ ok: true });
    expect(await answer("ADMIN", r, { outcome: "REFUSED", note: "ZZ another answer" })).toMatchObject({ ok: false, message: t("dataPrivacy.refuseClosed") });
    expect(await owner.dataRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "ANSWERED", note: "ZZ corrected in the register", answeredOn: "2027-03-10", decidedByUserId: people.PRINCIPAL!.user });
    expect(await told("asha", "dataPrivacy.noticeAnswered")).toBe(1);
    expect(await minePage("asha")).toContain("Answer: ZZ corrected in the register");
    // The log holds the kind and the outcome, and no word of either side.
    const lines = await owner.auditLog.findMany({ where: { schoolId: ids.college!, targetId: r.id } });
    expect(lines.map((l) => l.action).sort()).toEqual(["dataRequest.answer", "dataRequest.ask", "dataRequest.day"]);
    expect(JSON.stringify(lines)).not.toContain("ZZ my name");
    expect(JSON.stringify(lines)).not.toContain("ZZ corrected");
  });

  it("nobody answers what they asked themself; only who asked takes it back; words are asked for", async () => {
    expect(await ask("ADMIN", { words: "ZZ my own record" })).toMatchObject({ ok: true });
    const own = await requestBy("ADMIN", "ZZ my own record");
    expect(await answer("ADMIN", own)).toMatchObject({ ok: false, message: t("dataPrivacy.refuseOwn") });
    expect(await deskPage("ADMIN")).toContain(t("dataPrivacy.own"));
    expect(await answer("ADMIN2", own)).toMatchObject({ ok: true });
    expect(await ask("boarder", { words: "" })).toMatchObject({ ok: false, field: "words", message: t("dataPrivacy.refuseNoWords") });
    expect(await ask("boarder", { kind: "ACCESS", words: "" })).toMatchObject({ ok: true });
    const seeing = await requestBy("boarder", "");
    const back = async (who: string) => {
      await as(who);
      return (await mineActions()).withdrawRequestAction(FORM_IDLE, form({ requestId: seeing.id }));
    };
    expect(await back("asha")).toMatchObject({ ok: false });
    expect(await back("boarder")).toMatchObject({ ok: true });
    expect((await owner.dataRequest.findUniqueOrThrow({ where: { id: seeing.id } })).status).toBe("WITHDRAWN");
    // Not more open at once than the college can read.
    const ctx = await as("boarder");
    for (let i = 0; i < DATA_REQUESTS_OPEN_MAX; i++) await askAboutData(ctx, { schoolId: ids.college!, kind: "COMPLAINT", words: `ZZ complaint ${i}` });
    expect(await ask("boarder", { words: "ZZ one more" })).toMatchObject({ ok: false, message: t("dataPrivacy.refuseTooMany", { max: DATA_REQUESTS_OPEN_MAX }) });
    await owner.dataRequest.deleteMany({ where: { schoolId: ids.college!, userId: people.boarder!.user } });
  });

  it("a guardian asks for a child under eighteen and for nobody grown; who left still asks; another college reads nothing", async () => {
    const about = (who: string) => `${ids.college}:${people[who]!.membership}`;
    expect((await myData(await as("father"))).colleges[0]!.children.map((c) => c.studentMembershipId)).toEqual([people.fresh!.membership]);
    expect((await myData(await as("mother"))).colleges).toMatchObject([{ schoolId: ids.college, children: [] }]);
    expect(await ask("father", { who: about("fresh"), words: "ZZ his address" })).toMatchObject({ ok: true });
    expect(await ask("mother", { who: about("asha"), words: "ZZ her address" })).toMatchObject({ ok: false });
    expect(await ask("father", { who: about("asha"), words: "ZZ not mine" })).toMatchObject({ ok: false });
    expect(await ask("mother", { words: "ZZ my number" })).toMatchObject({ ok: true });
    const r = await requestBy("father", "ZZ his address");
    expect(r.aboutMembershipId).toBe(people.fresh!.membership);
    expect(await answer("ADMIN", r, { note: "ZZ address changed" })).toMatchObject({ ok: true });
    expect((await myData(await as("father"))).requests).toMatchObject([{ note: "ZZ address changed" }]);
    // Grown since: what the college said is the student's to read.
    await owner.user.update({ where: { id: people.fresh!.user }, data: { birthdate: new Date("2009-03-01T00:00:00Z") } });
    expect((await myData(await as("father"))).requests).toMatchObject([{ status: "ANSWERED", note: null }]);
    // The card on a guardian's settings names what the file holds and does not call it everything: a college's holds less.
    expect(t("exports.childDataBody")).not.toMatch(/everything/i);
    // The page says where it is read: on the student's own page, from eighteen.
    expect(await minePage("father")).toContain("The student can read it on their own page.");
    // Nor by the copy: a grown student's guardian takes none.
    expect(await refusal(personExport((await as("father")) as never, people.fresh!.membership))).toBe("consent.refuseNotGranted");
    await owner.user.update({ where: { id: people.fresh!.user }, data: { birthdate: new Date("2009-08-01T00:00:00Z") } });
    expect(await ask("gone", { words: "ZZ my leaving paper" })).toMatchObject({ ok: true });
    // Another college's office, a teacher and a school's people.
    const gone = await requestBy("gone", "ZZ my leaving paper");
    expect(await answer("theirs", gone)).toMatchObject({ ok: false });
    expect(await setDay("theirs", gone, "2027-04-01")).toMatchObject({ ok: false });
    expect((await privacyDesk(await as("theirs"))).open).toEqual([]);
    expect(await ask("theirs", { words: "ZZ not my college" })).toMatchObject({ ok: false });
    expect(await refusal(privacyDesk(await as("FACULTY")))).toBe("access.wrongRoleForThisAction");
    expect(await refusal(privacyDesk(await as("schoolOffice")))).not.toBe("taken");
    expect((await myData(await as("schoolPupil"))).colleges).toEqual([]);
    expect(await ask("schoolPupil", { who: ids.school!, words: "ZZ a school" })).toMatchObject({ ok: false });
    expect(await refusal(minePage("schoolPupil"))).toMatch(/404|NOT_FOUND/);
  });

  it("the office enters what was asked on paper and puts it right; the register draws with the undated first", async () => {
    const enter = async (over: Record<string, string> = {}) => {
      await as("ADMIN");
      return (await deskActions()).enterRequestAction(FORM_IDLE, form({ askedByName: "ZZ Former student", kind: "ERASURE", words: "ZZ old photo", receivedOn: "2027-03-01", dueOn: "2027-03-08", studentCode: "", ...over }));
    };
    await owner.membership.update({ where: { id: people.gone!.membership }, data: { studentCode: `ZG${STAMP}` } });
    expect(await enter({ receivedOn: "2027-03-11", dueOn: "" })).toMatchObject({ ok: false, message: t("dataPrivacy.refuseAhead") });
    expect(await enter({ studentCode: "ZZ-NONE" })).toMatchObject({ ok: false, field: "studentCode", message: t("dataPrivacy.refuseNoStudent") });
    expect((await Promise.all([enter({ studentCode: `zg${STAMP}` }), enter({ studentCode: `zg${STAMP}` })])).map((s) => s.ok)).toEqual([true, true]);
    const row = await owner.dataRequest.findFirstOrThrow({ where: { schoolId: ids.college!, askedByName: "ZZ Former student" } });
    expect(await owner.dataRequest.count({ where: { schoolId: ids.college!, askedByName: "ZZ Former student" } })).toBe(1);
    expect(row).toMatchObject({ userId: null, aboutMembershipId: people.gone!.membership, dueOn: "2027-03-08" });
    const { correctRequestAction } = await deskActions();
    const boxes = { requestId: row.id, seen: row.updatedAt.toISOString(), askedByName: "ZZ Former student", kind: "ERASURE", words: "ZZ old photo and number", receivedOn: "2027-03-01", dueOn: "2027-03-08", studentCode: `ZG${STAMP}` };
    expect(await correctRequestAction(FORM_IDLE, form(boxes))).toMatchObject({ ok: true });
    expect(await correctRequestAction(FORM_IDLE, form({ ...boxes, words: "ZZ from the old page" }))).toMatchObject({ ok: false, message: t("dataPrivacy.refuseChanged") });
    // What a person wrote in the app is theirs.
    const theirs = await requestBy("mother", "ZZ my number");
    expect(await correctRequestAction(FORM_IDLE, form({ ...boxes, requestId: theirs.id, seen: theirs.updatedAt.toISOString() }))).toMatchObject({ ok: false, message: t("dataPrivacy.refuseTheirWords") });
    const desk = privacyDeskSchema.parse(await privacyDesk(await as("PRINCIPAL")));
    expect(desk.open.slice(0, 2).map((r) => [r.words, r.dueOn]).sort()).toEqual([["ZZ my leaving paper", null], ["ZZ my number", null]]);
    expect(desk.open.slice(2).map((r) => [r.words, r.late])).toEqual([["ZZ old photo and number", true]]);
    expect(desk.open.at(-1)).toMatchObject({ entered: true, about: { left: true, studentCode: `ZG${STAMP}` } });
    const html = await deskPage("PRINCIPAL", { page: "zz" });
    for (const said of ["ZZ old photo and number", t("dataPrivacy.late"), t("dataPrivacy.noDay"), t("dataPrivacy.onPaper"), "ZZ corrected in the register"]) expect(html).toContain(said);
  });

  it("answered requests are read fifty to a page, and the page says which of them it shows", async () => {
    const words = `ZZ page ${STAMP}`;
    await owner.dataRequest.createMany({ data: Array.from({ length: 51 }, (_, i) => ({ schoolId: ids.college!, userId: people.asha!.user, byUserId: people.asha!.user, kind: "CORRECTION", words: `${words} ${i}`, receivedOn: "2027-01-04", dueOn: "2027-01-20", answeredOn: "2027-01-10", status: "ANSWERED", note: "ZZ done" })) });
    const total = await owner.dataRequest.count({ where: { schoolId: ids.college!, status: { not: "OPEN" } } });
    expect(await deskPage("ADMIN")).toContain(t("people.showingRange", { from: 1, to: 50, total }));
    const second = await deskPage("ADMIN", { page: "2" });
    expect(second).toContain(t("people.showingRange", { from: 51, to: Math.min(100, total), total }));
    expect(second).toContain(t("people.pageOf", { page: 2, pages: Math.ceil(total / 50) }));
    await owner.dataRequest.deleteMany({ where: { schoolId: ids.college!, words: { startsWith: words } } });
  });

  it("the office and the principal are told in the morning of a request with no day, near its day or past it, once each", async () => {
    const run = (day: string) => remindDataRequests(new Date(`${day}T03:00:00Z`), { schoolIds: [ids.college!] });
    // Two asked today have no day yet and are left alone; the paper one's day has passed.
    expect((await run("2027-03-10")).requests).toBe(1);
    expect((await run("2027-03-10")).requests).toBe(0);
    const late = await owner.notification.findFirstOrThrow({ where: { userId: people.PRINCIPAL!.user, titleKey: "dataPrivacy.remindTitle" } });
    expect([late.bodyKey, late.url]).toEqual(["dataPrivacy.remindLate", "/admin/privacy"]);
    expect((await run("2027-03-13")).requests).toBe(2);
    expect((await run("2027-03-14")).requests).toBe(0);
    // A day set starts afresh, and the morning's job carries it.
    expect(await setDay("ADMIN", await requestBy("mother", "ZZ my number"), "2027-03-20")).toMatchObject({ ok: true });
    const job = JOBS["approvals:remind"];
    expect((await job.run({ now: new Date("2027-03-15T03:00:00Z"), scope: { schoolIds: [ids.college!] } } as never)).summary).toMatchObject({ dataRequests: 1 });
    expect((await remindDataRequests(new Date("2027-03-15T03:00:00Z"), { schoolIds: [ids.other!, ids.school!] })).requests).toBe(0);
  });

  it("a breach keeps its days by the college's clock, is not closed while somebody is untold, and opens again", async () => {
    const boxes = { foundAt: "2027-03-09T18:30", what: "ZZ a fee list went to the wrong class", peopleCount: "", boardToldAt: "", boardReportAt: "", peopleToldAt: "", note: "" };
    await as("ADMIN");
    const { recordBreachAction, changeBreachAction } = await deskActions();
    const record = (over: Record<string, string> = {}) => recordBreachAction(FORM_IDLE, form({ ...boxes, ...over }));
    expect(await record({ foundAt: "2027-03-10T12:00" })).toMatchObject({ ok: false, field: "foundAt", message: t("dataPrivacy.refuseFoundAhead") });
    expect(await record({ foundAt: "" })).toMatchObject({ ok: false, field: "foundAt" });
    expect(await record({ boardToldAt: "2027-03-09T18:00" })).toMatchObject({ ok: false, field: "boardToldAt", message: t("dataPrivacy.refuseToldWhen") });
    expect(await record({ boardReportAt: "2027-03-09T20:00" })).toMatchObject({ ok: false, message: t("dataPrivacy.refuseReportFirst") });
    expect((await Promise.all([record(), record()])).map((s) => s.ok)).toEqual([true, true]);
    const rows = await owner.dataBreach.findMany({ where: { schoolId: ids.college! } });
    expect(rows.map((b) => b.foundAt.toISOString())).toEqual(["2027-03-09T13:00:00.000Z"]);
    expect([await told("ADMIN", "dataPrivacy.noticeBreach"), await told("PRINCIPAL", "dataPrivacy.noticeBreach")]).toEqual([0, 1]);
    const id = rows[0]!.id;
    const change = async (over: Record<string, string>, seen?: string) => changeBreachAction(FORM_IDLE, form({ ...boxes, breachId: id, seen: seen ?? (await owner.dataBreach.findUniqueOrThrow({ where: { id } })).updatedAt.toISOString(), ...over }));
    const first = rows[0]!.updatedAt.toISOString();
    expect(await change({ boardToldAt: "2027-03-09T21:00", closed: "1" })).toMatchObject({ ok: false, field: "note", message: t("dataPrivacy.refuseCloseBare") });
    expect(await change({ boardToldAt: "2027-03-09T21:00", peopleCount: "40" })).toMatchObject({ ok: true });
    expect(await change({ what: "ZZ from the old page" }, first)).toMatchObject({ ok: false, message: t("dataPrivacy.refuseChanged") });
    const html = await deskPage("PRINCIPAL");
    expect(html).toContain("40 people");
    expect(html).toContain(`${t("dataPrivacy.toldPeople")}: ${t("dataPrivacy.notTold")}`);
    await as("ADMIN");
    const whole = { boardToldAt: "2027-03-09T21:00", boardReportAt: "2027-03-10T09:00", peopleToldAt: "2027-03-10T10:00", peopleCount: "40" };
    expect(await change({ ...whole, closed: "1" })).toMatchObject({ ok: true });
    expect((await owner.dataBreach.findUniqueOrThrow({ where: { id } })).closedAt).not.toBeNull();
    expect(await change(whole)).toMatchObject({ ok: true });
    expect((await owner.dataBreach.findUniqueOrThrow({ where: { id } })).closedAt).toBeNull();
    expect((await owner.auditLog.findMany({ where: { targetId: id }, orderBy: { createdAt: "asc" } })).map((l) => l.action).sort()).toEqual(["dataBreach.change", "dataBreach.close", "dataBreach.record", "dataBreach.reopen"]);
    await as("theirs");
    expect(await change({ what: "ZZ another college's hand" })).toMatchObject({ ok: false });
    expect((await privacyDesk(await as("theirs"))).breaches).toEqual([]);
  });

  it("the notice stands until it is opened, is kept once with its version and language, and is counted for the college", async () => {
    const { noticeShownAction } = await mineActions();
    expect(await noticeWaits((await as("asha")) as never)).toBe(true);
    await noticeShownAction(NOTICE_VERSION, "mr");
    vi.setSystemTime(new Date("2027-03-12T06:00:00Z"));
    await noticeShownAction(NOTICE_VERSION, "en");
    vi.setSystemTime(NOW);
    expect(await owner.noticeSeen.findMany({ where: { userId: people.asha!.user } })).toMatchObject([{ schoolId: ids.college, version: NOTICE_VERSION, language: "mr" }]);
    expect(await noticeWaits((await as("asha")) as never)).toBe(false);
    expect(await refusal(noticeShownAction("2020-01-01", "en"))).not.toBe("taken");
    expect(await noticeWaits((await as("father")) as never)).toBe(true);
    await noticeShownAction(NOTICE_VERSION, "hi");
    expect(await noticeWaits((await as("father")) as never)).toBe(false);
    for (const who of ["schoolPupil", "schoolOffice"]) expect([who, await noticeWaits((await as(who)) as never)]).toEqual([who, false]);
    const { notice } = await privacyDesk(await as("ADMIN"), { q: "shelf asha" });
    // Four of the five students are here now; the staff are five with the other office; two guardians.
    expect([notice.students, notice.staff, notice.guardians]).toEqual([{ people: 4, shown: 1 }, { people: 4, shown: 0 }, { people: 2, shown: 1 }]);
    expect(notice.found).toMatchObject({ more: 0, people: [{ userId: people.asha!.user, shown: [{ version: NOTICE_VERSION, language: "mr" }] }] });
    const html = await deskPage("ADMIN", { q: "shelf boarder" });
    expect(html).toContain("1 of 4");
    expect(html).toContain(t("dataPrivacy.neverShown"));
    // The line itself, and the page's own words in the reader's language.
    const { NoticeLine } = await import("@/components/privacy/notice-line");
    expect(await draw(await NoticeLine())).toContain('href="/account/privacy"');
    for (const part of NOTICE_PARTS) expect(await minePage("boarder")).toContain(t(`dataPrivacy.notice.${part}Body`).slice(0, 60));
  });

  it("the notice's words belong to its version: changed words need a new version, so that everybody is shown them", () => {
    const words = (["en", "hi", "mr"] as const).map((locale) => NOTICE_PARTS.flatMap((part) => [translator(locale)(`dataPrivacy.notice.${part}`), translator(locale)(`dataPrivacy.notice.${part}Body`)]));
    // Add a version to NOTICE_VERSIONS (packages/contracts/src/v1/privacy.ts) before changing this line.
    expect([NOTICE_VERSION, createHash("sha256").update(JSON.stringify(words)).digest("hex").slice(0, 16)]).toEqual(["2026-12-29", "6abf8cc11b9cbf86"]);
  });

  describe("the person's own copy", () => {
    beforeAll(async () => {
      const schoolId = ids.college!;
      const [who, user] = [people.boarder!.membership, people.boarder!.user];
      for (const part of ["SCHOLARSHIPS", "PLACEMENT", "HOSTEL", "LIBRARY", "EXAMS", "IQAC"]) await owner.schoolModule.create({ data: { schoolId, module: part } });
      const term = async (name: string, startsOn: string, endsOn: string) => (await owner.academicTerm.create({ data: { schoolId, name, academicYear: "2026-27", startsOn, endsOn, registrationOpensOn: startsOn, registrationClosesOn: startsOn }, select: { id: true } })).id;
      const terms = [await term("ZZ Term 1", "2026-07-01", "2026-12-15"), await term("ZZ Term 2", "2026-12-16", "2027-05-31")];
      for (const [i, termId] of terms.entries()) {
        const course = (await owner.course.create({ data: { schoolId, schemeId: ids.bscScheme!, code: `ZZC${i}`, name: `ZZ Course ${i}`, semester: i + 1 }, select: { id: true } })).id;
        const offeringId = (await owner.courseOffering.create({ data: { schoolId, termId, courseId: course, facultyMembershipId: people.FACULTY!.membership }, select: { id: true } })).id;
        await owner.courseRegistration.create({ data: { schoolId, studentMembershipId: who, offeringId, termId, kind: "REGULAR" } });
        const lecture = (await owner.lecture.create({ data: { schoolId, offeringId, dateKey: i ? "2027-01-12" : "2026-08-12", startMinute: 540, endMinute: 600 }, select: { id: true } })).id;
        await owner.lectureAttendance.create({ data: { schoolId, lectureId: lecture, studentMembershipId: who, status: "PRESENT", markedByMembershipId: people.FACULTY!.membership } });
        const part = (await owner.internalComponent.create({ data: { schoolId, offeringId, name: "ZZ Test", kind: "UNIT_TEST", maxMarks: 20, weight: 1, releasedAt: NOW }, select: { id: true } })).id;
        await owner.internalMark.create({ data: { schoolId, componentId: part, studentMembershipId: who, marksTenths: 150, enteredByUserId: people.FACULTY!.user } });
      }
      const group = (await owner.mentoringGroup.create({ data: { schoolId, facultyMembershipId: people.FACULTY!.membership, termId: terms[1]!, name: "ZZ Group" }, select: { id: true } })).id;
      await owner.mentoringMember.create({ data: { schoolId, groupId: group, studentMembershipId: who } });
      await owner.mentoringNote.create({ data: { schoolId, groupId: group, studentMembershipId: who, note: "ZZ the mentor's private note", authorUserId: people.FACULTY!.user } });
      await owner.grievance.create({ data: { schoolId, byMembershipId: who, kind: "ACADEMIC", text: "ZZ my grievance", dueOn: "2027-03-25" } });
      await owner.scholarshipClaim.create({ data: { schoolId, studentMembershipId: who, scheme: "MAHADBT", academicYear: "2026-27" } });
      await owner.placementProfile.create({ data: { schoolId, studentMembershipId: who } });
      await owner.examDocument.create({ data: { schoolId, studentMembershipId: who, kind: "GRADE_CARD", yearLabel: "2026-27", number: 1, serial: "ZZ/1", code: `ZZGS${STAMP}`, studentName: "ZZ boarder", dataJson: "{}", issuedByUserId: user } });
      const allotment = (await owner.hostelAllotment.findFirstOrThrow({ where: { membershipId: who }, select: { id: true } })).id;
      await owner.hostelAllotment.update({ where: { id: allotment }, data: { activePupilKey: who } });
      const day = (i: number) => new Date(Date.UTC(2026, 7, 1 + i, 6));
      await owner.hostelLeave.createMany({ data: Array.from({ length: 21 }, (_, i) => ({ schoolId, allotmentId: allotment, membershipId: who, kind: "NIGHT_OUT", fromAt: day(i), toAt: day(i + 1), destination: `ZZ place ${i}`, status: "APPROVED", requestedByUserId: user })) });
      const title = (await owner.libraryTitle.create({ data: { schoolId, title: "ZZ Book" }, select: { id: true } })).id;
      const copy = (await owner.libraryCopy.create({ data: { schoolId, titleId: title, accession: "ZZ1" }, select: { id: true } })).id;
      const member = (await owner.libraryMember.create({ data: { schoolId, membershipId: who, kind: "STUDENT", cardNumber: `ZZ${STAMP}` }, select: { id: true } })).id;
      await owner.libraryIssue.createMany({ data: Array.from({ length: 11 }, (_, i) => ({ schoolId, copyId: copy, memberId: member, issuedAt: day(i), dueOn: "2026-10-01", returnedAt: day(i + 1), issuedByUserId: people.ADMIN!.user })) });
      await owner.guardianship.create({ data: { parentUserId: people.father!.user, studentMembershipId: people.asha!.membership, studentSchoolId: schoolId, relation: "PARENT", status: "ACTIVE", consentSharingAt: NOW, consentNotificationsAt: NOW } }).catch(() => undefined);
    });

    it("a student's copy holds lectures, results, scholarship, placement, hostel, library, complaints and mentor, uncut", async () => {
      const { document } = await personExport((await as("boarder")) as never);
      const d = document as unknown as Record<string, unknown>;
      expect(document.sections).toEqual(expect.arrayContaining(["lectures", "examResults", "scholarships", "placement", "hostel", "library", "grievances", "mentoring"]));
      expect(d.lectures).toMatchObject([
        { term: "ZZ Term 1", attendance: [{ courseCode: "ZZC0", held: 1, attended: 1 }], marks: [{ courseCode: "ZZC0", components: [{ name: "ZZ Test" }] }] },
        { term: "ZZ Term 2", attendance: [{ courseCode: "ZZC1", held: 1, attended: 1 }] },
      ]);
      expect((d.examResults as { documents: { serial: string }[] }).documents.map((x) => x.serial)).toEqual(["ZZ/1"]);
      expect(JSON.stringify(d.scholarships)).toContain("MAHADBT");
      expect(d.placement).toMatchObject({ offers: [], drives: [] });
      expect(d.hostel).toMatchObject({ allotment: { roomNumber: "1", bed: 1 } });
      expect((d.hostel as { leave: unknown[] }).leave).toHaveLength(21);
      expect((d.library as { loans: unknown[] }).loans).toHaveLength(11);
      expect(d.grievances).toMatchObject([{ text: "ZZ my grievance" }]);
      expect(d.mentoring).toEqual([{ group: "ZZ Group", mentor: "ZZ Gap Shelf FACULTY" }]);
      expect(JSON.stringify(document)).not.toContain("private note");
      const asha = (await personExport((await as("asha")) as never)).document as unknown as Record<string, never>;
      expect(asha.dataRequests).toMatchObject([{ kind: "CORRECTION", note: "ZZ corrected in the register" }]);
      expect(asha.privacyNoticeShown).toMatchObject([{ version: NOTICE_VERSION, language: "mr" }]);
      expect(asha.grievances).toEqual([]);
      expect("hostel" in asha || "library" in asha).toBe(false);
    });

    it("a guardian's copy of a child says nothing of complaints or the mentor, and a school's copy is as it was", async () => {
      const { document } = await personExport((await as("father")) as never, people.fresh!.membership);
      expect(document.sections).toContain("scholarships");
      expect(document.sections.filter((s) => ["grievances", "mentoring", "unfairMeans", "privacyNoticeShown"].includes(s))).toEqual([]);
      expect((document as unknown as { dataRequests: unknown }).dataRequests).toMatchObject([{ words: "ZZ his address" }]);
      const school = (await personExport((await as("schoolPupil")) as never)).document;
      expect(school.sections.filter((s) => ["lectures", "examResults", "scholarships", "placement", "hostel", "library", "grievances", "mentoring", "dataRequests"].includes(s))).toEqual([]);
    });
  });

  it("the phone's doors answer in the shapes the phone reads, and refuse who is not signed in", async () => {
    const { GET } = await import("@/app/api/v1/privacy/mine/route");
    const { POST } = await import("@/app/api/v1/privacy/requests/route");
    const send = (body: unknown) => POST(new Request("http://localhost/api/v1/privacy/requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    await as("other1");
    const got = myDataSchema.parse(await (await GET()).json());
    expect(got).toMatchObject({ colleges: [{ schoolId: ids.college, seenAt: null }], requests: [] });
    const made = await send({ schoolId: ids.college, kind: "NOMINEE", words: "ZZ my sister" });
    expect(myDataSchema.parse(await made.json()).requests).toMatchObject([{ kind: "NOMINEE", words: "ZZ my sister" }]);
    expect((await send({ schoolId: ids.college, kind: "ERASURE", words: "" })).status).toBe(422);
    expect((await send({ schoolId: ids.other, kind: "ACCESS", words: "" })).status).toBe(404);
    signedOut();
    expect((await send({ schoolId: ids.college, kind: "ACCESS", words: "" })).status).toBe(401);
    const desk = await import("@/app/api/v1/college/privacy/route");
    await as("FACULTY");
    expect((await desk.GET(new Request("http://localhost/api/v1/college/privacy"))).status).toBe(403);
    await as("schoolOffice");
    expect((await desk.GET(new Request("http://localhost/api/v1/college/privacy"))).status).not.toBe(200);
  });
});
