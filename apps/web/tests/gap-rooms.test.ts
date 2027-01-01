/**
 * THE COLLEGE'S ROOMS BESIDE WHAT THE COUNCIL ASKS (CAMPUS-03 of the review of 22 December 2026), at scratch ZZ colleges
 * of this suite's own with a ZZ school beside them. The numbers asked are AICTE's Approval Process Handbook 2024-27,
 * Annexure 3, printed pages 87 to 90. The clock stands in December 2026, so the session is 2026-27 and the next 2027-28.
 *
 * Below them, the councils' dates and the college's own (COUNCIL-09), what is typed on AICTE's sheet and its tests for an
 * approval of three years (COUNCIL-14), and autonomy's lead time with the apprenticeship line (COUNCIL-20); last, the
 * development plan with the Development Committee's report (NAAC-31), what audits and reviews found (NAAC-32) and the
 * annual report from the departments' parts (MONEY-29). The councils'
 * notices are entered for 2046 and 2047 there: RegulatorNotice belongs to no school, and a row of today's years would
 * change what another suite reads at the same moment.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { formatPaise } from "@edulink/i18n";
import { AICTE_ROOMS, academicsStructureSchema, aicteSheetSchema, collegeDatesSchema, deadlineApplies, deadlineWindows, iqacOverviewSchema, myDatesSchema, noticeYears, REGULATOR_DEADLINES, withNotices, type AicteSheet, type AicteTypedSave, type CollegeDateSave, type RegulatorNoticeSave, aicteCategoryX, aicteRoomsHeld, aicteRoomsNeeded, aicteRoomsOfCourse, collegeRoomsSchema, ROOM_KIND_FOR_OLD_PHONES, ROOM_KINDS, roomSaveSchema, type AicteRoomCourse, type CollegeRooms } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { academicsStructure, saveRoom, structureForPhones } from "@/lib/academics";
import { removeUnused } from "@/lib/academics-remove";
import { yearlyReport } from "@/lib/aqar-part-a";
import { labDesk } from "@/lib/duty-desks";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { NOT_EVIDENCE } from "@/lib/iqac-confidential";
import { deleteStoredFile, readStoredFile } from "@/lib/storage";
import { collegeRooms, countArea, countRooms } from "@/lib/room-norms";
import { saveRoomFactsAction } from "@/app/(app)/admin/academics/actions";
import { OfferingForm } from "@/components/academics/offering-form";
import RoomsPage from "@/app/(app)/admin/academics/rooms/page";
import TermsPage from "@/app/(app)/admin/academics/terms/page";
import { GET, POST } from "@/app/api/v1/academics/rooms/route";
import AicteSheetPage from "@/app/(app)/admin/approvals/aicte/page";
import { aicteTypedAction } from "@/app/(app)/admin/approvals/aicte/actions";
import ApprovalsPage from "@/app/(app)/admin/approvals/page";
import DatesPage from "@/app/(app)/iqac/dates/page";
import { markCollegeDateAction, removeCollegeDateAction, saveCollegeDateAction } from "@/app/(app)/iqac/dates/actions";
import MyPointsPage from "@/app/(app)/staff/points/page";
import { RegulatorNotices } from "@/app/root/colleges/calendar/notices";
import { POST as typedDoor } from "@/app/api/v1/approvals/aicte/typed/route";
import { POST as datesDoor } from "@/app/api/v1/iqac/dates/route";
import { GET as myDatesDoor } from "@/app/api/v1/my-dates/route";
import { POST as myDoneDoor } from "@/app/api/v1/my-dates/[dateId]/done/route";
import { aicteSheet, aicteSheetFile } from "@/lib/aicte-sheet";
import { filledYears, saveAicteTyped } from "@/lib/aicte-typed";
import { monthsBefore, remindApprovals } from "@/lib/approval-reminders";
import { collegeDates, saveCollegeDate } from "@/lib/college-dates";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { iqacOverview } from "@/lib/iqac";
import { remindRegulatorDeadlines, saveRegulatorNotice } from "@/lib/operator-college";
import { writeStaffLeaving } from "@/lib/staff-leaving";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { annualReportSchema, developmentReportSchema, departmentReportSchema, isReviewedKind, myActionsSchema, qualityPlanSchema, underCommitteeAct, type AuditSave, type QualityActionSave } from "@edulink/contracts";
import PlanPage from "@/app/(app)/iqac/plan/page";
import CommitteePage from "@/app/(app)/iqac/plan/committee/page";
import AnnualPage from "@/app/(app)/iqac/plan/annual/page";
import DepartmentReportPage from "@/app/(app)/hod/annual-report/page";
import { closeAnnualReportAction, finishQualityActionAction, removeAuditAction, removeDevelopmentPlanAction, reportMyActionAction, saveAnnualPartAction, saveAnnualReportAction, saveAuditAction, saveCommitteeReportAction, saveDevelopmentPlanAction, saveQualityActionAction } from "@/app/(app)/iqac/plan/actions";
import { GET as planGet, POST as planDoor } from "@/app/api/v1/iqac/plan/route";
import { POST as partDoor } from "@/app/api/v1/iqac/annual-report/department/route";
import { GET as myActionsDoor } from "@/app/api/v1/my-actions/route";
import { POST as reportDoor } from "@/app/api/v1/my-actions/[actionId]/report/route";
import { annualReport, annualReportFile, departmentReport, resultFigures } from "@/lib/annual-report";
import { committeeReport } from "@/lib/development-committee";
import { authorizeFileRead } from "@/lib/files";
import { listActivities, removeActivity, updateActivity } from "@/lib/iqac";
import { actionsOfDepartments, qualityPlan, saveAudit, saveQualityAction } from "@/lib/quality-plan";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const NOW = new Date("2026-12-15T06:30:00Z");
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  // The database dates a session by its own clock, which a clock set twenty years on would take for one long ended.
  await db.session.updateMany({ where: { userId: ids[who]! }, data: { createdAt: new Date() } });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const office = () => as("admin", "ADMIN");
const html = async (page: (props: never) => Promise<React.ReactNode>, searchParams: Record<string, string> = {}): Promise<string> => {
  const { prelude } = await prerenderToNodeStream(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams) } as never)));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
};
const room = async (name: string, kind: string, areaSqm: number | null, more: Record<string, unknown> = {}, school = "college") =>
  (ids[name] = (await db.room.create({ data: { schoolId: ids[school]!, name: `ZZ ${name}`, capacity: 60, kind, areaSqm, ...more }, select: { id: true } })).id);
const clearRooms = () => db.room.deleteMany({ where: { schoolId: { in: schools } } });
const seen = async (session?: number): Promise<CollegeRooms> => collegeRoomsSchema.parse(await collegeRooms(await office(), session === undefined ? {} : { session }));
const kind = (v: CollegeRooms, k: string) => v.council!.kinds.find((x) => x.kind === k)!;
const picture = async () => new File([new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: "#336699" } }).png().toBuffer())], "room.png", { type: "image/png" });
const form = (fields: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const versionNow = async (id: string) => (await seen()).rooms.find((r) => r.id === id)!.version;

beforeAll(async () => {
  const school = async (name: string, kindOf: string, modules: string[], streams: string[] = []) => {
    ids[name] = (await db.school.create({ data: { name: `ZZ Gap rooms ${name} ${STAMP}`, slug: `zz-gap-rooms-${name}-${STAMP}`, code: `ZZGRM${name.slice(0, 2).toUpperCase()}${STAMP}`, contactEmail: `zz-gaprooms-${name}-${STAMP}@test.invalid`, kind: kindOf, streamsJson: JSON.stringify(streams), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[name]!);
    await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: ids[name]!, module })) });
  };
  await school("college", "COLLEGE", ["ACADEMICS", "IQAC", "INVENTORY"], ["ENGINEERING", "MANAGEMENT"]);
  await school("arts", "COLLEGE", ["ACADEMICS"], ["ARTS"]);
  await school("law", "COLLEGE", ["ACADEMICS", "IQAC"], ["LAW"]);
  await school("school", "SCHOOL", []);
  const person = async (who: string, role: string, at = "college") => {
    ids[who] = (await db.user.create({ data: { name: `ZZ Gap Rooms ${who}`, email: `zz-gaprooms-${who}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
    users.push(ids[who]!);
    await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[at]!, role, status: "ACTIVE" } });
  };
  await person("admin", "ADMIN");
  await person("head", "PRINCIPAL");
  await person("iqac", "IQAC");
  await person("teacher", "FACULTY");
  await person("artsAdmin", "ADMIN", "arts");
  await person("lawAdmin", "ADMIN", "law");
  await person("lawIqac", "IQAC", "law");
  await person("schoolAdmin", "ADMIN", "school");
  const department = async (code: string, name: string, at = "college") => (ids[code] = (await db.department.create({ data: { schoolId: ids[at]!, code, name }, select: { id: true } })).id);
  await department("CSE", "ZZ Computing");
  await department("MECH", "ZZ Mechanical");
  await department("MGT", "ZZ Management");
  await department("HIS", "ZZ History", "arts");
  const programme = async (code: string, name: string, departmentId: string, intake: number, durationYears: number, more: Record<string, unknown> = {}, at = "college") =>
    (ids[code] = (await db.programme.create({ data: { schoolId: ids[at]!, departmentId, code, name, level: "UG", durationYears, intake, regulator: "AICTE", stream: "ENGINEERING", attendanceThreshold: 75, ...more }, select: { id: true } })).id);
  await programme("BTCS", "Computer Science and Engineering", ids.CSE!, 60, 4);
  await programme("BTME", "Mechanical Engineering", ids.MECH!, 90, 4);
  await programme("MTCS", "M.Tech Computer Science", ids.CSE!, 18, 2, { level: "PG" });
  await programme("MBA", "Master of Business Administration", ids.MGT!, 60, 2, { level: "PG", stream: "MANAGEMENT" });
  await programme("BTNO", "Electronics Engineering", ids.CSE!, 0, 4);
  await programme("BDES", "Bachelor of Design", ids.MGT!, 30, 4);
  await programme("BTNX", "Civil Engineering", ids.MECH!, 60, 4, { startYear: 2027 });
  await programme("BAHI", "History", ids.HIS!, 60, 3, { regulator: "UGC", stream: "ARTS" }, "arts");
});
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(async () => {
  vi.useRealTimers();
  await clearRooms();
});
afterAll(async () => {
  vi.useRealTimers();
  for (const f of await db.iqacFile.findMany({ where: { schoolId: { in: schools } }, select: { fileId: true } })) await deleteStoredFile(f.fileId).catch(() => {});
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("what AICTE's table asks (Annexure 3)", () => {
  const course = (more: Partial<AicteRoomCourse> = {}): AicteRoomCourse => ({ field: "ENGINEERING", level: "UG", seats: 60, years: 4, categoryX: false, ...more });
  const asks = (...courses: AicteRoomCourse[]) => Object.fromEntries(aicteRoomsNeeded(courses).rooms.map((r) => [r.code, r.rooms]));

  it("holds the sizes the handbook prints, each with its page", () => {
    const sizes = (field: keyof typeof AICTE_ROOMS) => Object.fromEntries(AICTE_ROOMS[field].map((r) => [r.code, r.areaSqm]));
    expect(sizes("ENGINEERING")).toEqual({ CLASSROOM_60: 66, CLASSROOM_30: 33, TUTORIAL: 33, LAB_FIRST_YEAR: 66, LAB_LATER_YEARS: 66, LAB_PG: 66, LAB_RESEARCH: 66, WORKSHOP: 200, WORKSHOP_X_DEGREE: 200, WORKSHOP_X_DIPLOMA: 150, DRAWING_HALL: 132, COMPUTER_CENTRE: 150, SEMINAR: 132, LANGUAGE_LAB: 33 });
    expect(sizes("COMPUTER_APPLICATIONS")).toEqual({ CLASSROOM_60: 66, TUTORIAL: 33, COMPUTER_LAB_PG: 66, COMPUTER_CENTRE: 150, SEMINAR: 132, LANGUAGE_LAB: 33 });
    expect(sizes("MANAGEMENT")).toEqual({ CLASSROOM_60: 66, TUTORIAL: 33, COMPUTER_CENTRE: 150, SEMINAR: 132, LANGUAGE_LAB: 33 });
    expect(new Set(Object.values(AICTE_ROOMS).flatMap((rows) => rows.map((r) => r.page)))).toEqual(new Set([87, 88, 89]));
  });
  it("one degree course of 60 seats over four years: two classrooms, a tutorial room, four and six laboratories", () => {
    expect(asks(course())).toEqual({ CLASSROOM_60: 2, TUTORIAL: 1, LAB_FIRST_YEAR: 4, LAB_LATER_YEARS: 6, WORKSHOP: 1, DRAWING_HALL: 1, COMPUTER_CENTRE: 1, SEMINAR: 1, LANGUAGE_LAB: 1 });
  });
  it("a class of 30 sits in a room of 33, one of 31 does not; and a diploma's own workshop is of 150", () => {
    expect(asks(course({ seats: 30 }))).toMatchObject({ CLASSROOM_30: 2 });
    expect(asks(course({ seats: 31 }))).toMatchObject({ CLASSROOM_60: 2 });
    const diploma = course({ level: "DIPLOMA", years: 3, categoryX: true });
    expect(asks(diploma)).toMatchObject({ CLASSROOM_60: 2, LAB_LATER_YEARS: 4, WORKSHOP_X_DIPLOMA: 1 });
    expect(aicteRoomsOfCourse(diploma)).toEqual({ divisions: 1, classRooms: 1.5, laboratories: 4, workshopSqm: 150 });
  });
  it("on the edges: 180 and 240 seats of a course, 600 and 660 of the college, 420 and 480 for the library", () => {
    expect([180, 181, 240].map((seats) => aicteRoomsOfCourse(course({ seats })).laboratories)).toEqual([6, 7, 8]);
    const college = (seats: number) => aicteRoomsNeeded([course({ seats })]);
    expect([600, 660].map((n) => college(n).rooms.filter((r) => ["WORKSHOP", "DRAWING_HALL", "COMPUTER_CENTRE", "LAB_FIRST_YEAR"].includes(r.code)).map((r) => r.rooms))).toEqual([[4, 1, 1, 1], [8, 2, 2, 2]]);
    expect([420, 421, 480].map((n) => college(n).library.areaSqm)).toEqual([400, 450, 450]);
  });
  it("management and computer applications by their own tables, and one set of halls for a college that runs several", () => {
    const mba = course({ field: "MANAGEMENT", level: "PG", years: 2 });
    expect(asks(mba)).toEqual({ CLASSROOM_60: 2, TUTORIAL: 1, COMPUTER_CENTRE: 1, SEMINAR: 1 });
    expect(aicteRoomsNeeded([mba]).library.areaSqm).toBe(100);
    expect(asks(course({ field: "COMPUTER_APPLICATIONS", level: "PG", years: 2 }))).toEqual({ CLASSROOM_60: 2, TUTORIAL: 1, COMPUTER_LAB_PG: 1, COMPUTER_CENTRE: 1, SEMINAR: 1, LANGUAGE_LAB: 1 });
    expect(asks(course(), mba)).toMatchObject({ CLASSROOM_60: 4, TUTORIAL: 1, COMPUTER_CENTRE: 1, SEMINAR: 1, LANGUAGE_LAB: 1 });
  });
  it("knows category X by the names printed, and no table for a doctorate or a design course", () => {
    expect(["Mechanical Engineering", "Civil Engineering", "Electrical and Electronics Engineering", "Computer Science", "Electronics Engineering"].map(aicteCategoryX)).toEqual([true, true, true, false, false]);
    expect([aicteRoomsHeld("ENGINEERING", "DOCTORATE"), aicteRoomsHeld("DESIGN", "UG"), aicteRoomsHeld("MANAGEMENT", "PG_DIPLOMA"), aicteRoomsHeld("ENGINEERING", "PG_DIPLOMA")]).toEqual([false, false, true, false]);
  });
});

describe("rooms against the number asked", () => {
  const of = (...areas: (number | null)[]) => areas.map((areaSqm) => ({ areaSqm }));
  it("a room exactly on the size is enough, one short of it is not, and one not measured is never called short", () => {
    expect(countRooms([66, 66], of(66, 65.99))).toEqual({ asked: 2, there: 2, largeEnough: 1, tooSmall: 1, notMeasured: 0, toMeasure: 0, short: 1 });
    expect(countRooms([66, 66, 66], of(70, null))).toMatchObject({ largeEnough: 1, toMeasure: 1, short: 1 });
    expect(countRooms([66], of(70, null))).toMatchObject({ toMeasure: 0, short: 0 });
    expect(countRooms([66], [])).toMatchObject({ there: 0, short: 1 });
  });
  it("a large room is not counted twice, and a small one takes the small class", () => {
    expect(countRooms([66, 33], of(200))).toMatchObject({ largeEnough: 1, short: 1 });
    expect(countRooms([66, 33], of(40, 40))).toMatchObject({ largeEnough: 1, tooSmall: 0, short: 1 });
  });
  it("an area is short only once every room of the kind is measured", () => {
    expect(countArea(400, of(250, 100.5))).toMatchObject({ measuredSqm: 350.5, shortSqm: 49.5 });
    expect(countArea(400, of(250, null)).shortSqm).toBeNull();
    expect(countArea(400, of(400, null)).shortSqm).toBe(0);
    expect(countArea(400, []).shortSqm).toBe(400);
  });
});

describe("the college's own count", () => {
  it("adds up its programmes, and says what is there, too small, not measured and short", async () => {
    for (const n of [1, 2, 3]) await room(`Class ${n}`, "CLASSROOM", 70, { projector: n === 1 ? true : null });
    await room("Class 4", "CLASSROOM", 40, { projector: false });
    await room("Class 5", "CLASSROOM", null, { projector: false });
    for (const n of [1, 2]) await room(`Lab ${n}`, "LAB", 66, { departmentId: ids.CSE });
    await room("Lab 3", "LAB", 50, { departmentId: ids.CSE });
    await room("Lab 4", "LAB", null, { departmentId: ids.MECH });
    await room("Lab 5", "LAB", 90);
    await room("Workshop", "WORKSHOP", 199.99);
    await room("Library", "LIBRARY", 300);
    await room("Reading room", "LIBRARY", 60.5);
    await room("Principal", "OFFICE", 40);
    await room("Staff room", "OFFICE", null);
    const v = await seen();
    expect([v.session, v.sessions, v.council!.intake, v.council!.normsCover]).toEqual([2026, [2026, 2027], 228, true]);
    // 14 halves of a classroom for engineering (7, three of them small) and two for the MBA.
    expect(kind(v, "CLASSROOM")).toMatchObject({ asked: 9, there: 5, largeEnough: 4, tooSmall: 0, notMeasured: 1, toMeasure: 1, short: 4, lines: [{ code: "CLASSROOM_60", rooms: 6, areaSqm: 66 }, { code: "CLASSROOM_30", rooms: 3, areaSqm: 33 }] });
    expect(kind(v, "LAB")).toMatchObject({ asked: 18, there: 5, largeEnough: 3, tooSmall: 1, notMeasured: 1, short: 14 });
    expect(kind(v, "LAB").lines.map((l) => [l.code, l.rooms])).toEqual([["LAB_FIRST_YEAR", 4], ["LAB_LATER_YEARS", 12], ["LAB_PG", 1], ["LAB_RESEARCH", 1]]);
    expect(kind(v, "WORKSHOP")).toMatchObject({ asked: 2, there: 1, largeEnough: 0, tooSmall: 1, short: 2 });
    expect(["TUTORIAL", "DRAWING_HALL", "COMPUTER_CENTRE", "SEMINAR", "LANGUAGE_LAB"].map((k) => kind(v, k).short)).toEqual([3, 1, 1, 1, 1]);
    expect(v.council!.areas).toEqual([
      { kind: "LIBRARY", page: 88, askedSqm: 400, measuredSqm: 360.5, there: 2, notMeasured: 0, shortSqm: 39.5 },
      { kind: "OFFICE", page: 90, askedSqm: 750, measuredSqm: 40, there: 2, notMeasured: 1, shortSqm: null },
      { kind: "COMMON_ROOM", page: 90, askedSqm: 500, measuredSqm: 0, there: 0, notMeasured: 0, shortSqm: 500 },
    ]);
    expect(v.council!.projectors).toEqual({ asked: 4, there: 1, notSaid: 2 });
    // By department: computing asks six for its degree and one for its master's; the laboratory of nobody is in no line.
    expect(v.council!.departments.map((d) => [d.code, d.asked, d.there, d.largeEnough, d.tooSmall, d.notMeasured, d.short])).toEqual([["CSE", 7, 3, 2, 1, 0, 5], ["MECH", 6, 1, 0, 0, 1, 5], ["MGT", 0, 0, 0, 0, 0, 0]]);
    expect(v.council!.departments[1]!.courses).toEqual([{ code: "BTME", seats: 90, years: 4, divisions: 2, classRooms: 4, laboratories: 6, workshopSqm: 200 }]);
    expect(v.council!.labsNoDepartment).toBe(1);
    // A course nobody gave seats and one whose table is not held are named, and one that starts next June is not asked for yet.
    expect(v.council!.notCompared).toEqual([{ code: "BDES", name: "Bachelor of Design", why: "NO_TABLE" }, { code: "BTNO", name: "Electronics Engineering", why: "NO_SEATS" }]);
  });

  it("asks for the next session with the course that starts then, and says that the handbook is of other years", async () => {
    const v = await seen(2027);
    expect([v.session, v.council!.intake, v.council!.normsCover]).toEqual([2027, 288, false]);
    expect(kind(v, "WORKSHOP").asked).toBe(3);
    // A year that is neither is answered with this one.
    expect((await seen(2019)).session).toBe(2026);
  });

  it("leaves a college of no course under AICTE its list alone", async () => {
    await room("Hall A", "CLASSROOM", 80, {}, "arts");
    const v = collegeRoomsSchema.parse(await collegeRooms(await as("artsAdmin", "ADMIN", "arts")));
    expect([v.council, v.rooms.length]).toEqual([null, 1]);
    await as("artsAdmin", "ADMIN", "arts");
    expect(await html(RoomsPage)).toContain(t("collegeRooms.councilNone"));
  });
});

describe("saving a room", () => {
  const body = (more: Record<string, unknown>) => roomSaveSchema.parse({ name: "ZZ Block A 101", capacity: 60, kind: "CLASSROOM", ...more });

  it("keeps what a caller leaves out, empties what it sends as null, and rounds an area to two places", async () => {
    const { id } = await saveRoom(await office(), body({ areaSqm: 66.125, building: "Block A", floor: "First", departmentId: ids.CSE, projector: true }));
    const read = () => db.room.findUniqueOrThrow({ where: { id }, select: { capacity: true, areaSqm: true, building: true, floor: true, departmentId: true, projector: true } });
    expect(await read()).toEqual({ capacity: 60, areaSqm: 66.13, building: "Block A", floor: "First", departmentId: ids.CSE, projector: true });
    // The short form of "Terms, rooms, divisions" and an older caller know none of these.
    await saveRoom(await office(), body({ id, capacity: 70 }));
    expect(await read()).toEqual({ capacity: 70, areaSqm: 66.13, building: "Block A", floor: "First", departmentId: ids.CSE, projector: true });
    await saveRoom(await office(), body({ id, capacity: 70, areaSqm: null, building: null, projector: null }));
    expect(await read()).toEqual({ capacity: 70, areaSqm: null, building: null, floor: "First", departmentId: ids.CSE, projector: null });
  });

  it("refuses an older page's save over somebody else's, and lets the same save be pressed twice", async () => {
    const { id } = await saveRoom(await office(), body({}));
    const version = await versionNow(id);
    await saveRoom(await office(), body({ id, areaSqm: 70, version }));
    await expect(saveRoom(await office(), body({ id, areaSqm: 45, version }))).rejects.toMatchObject({ key: "academics.refuseRoomChanged", status: 409 });
    expect((await db.room.findUniqueOrThrow({ where: { id } })).areaSqm).toBe(70);
    const lines = () => db.auditLog.count({ where: { schoolId: ids.college!, action: "academics.room.save", targetId: id } });
    const before = await lines();
    await saveRoom(await office(), body({ id, areaSqm: 70, version }));
    expect(await lines()).toBe(before);
  });

  it("two people at one moment: one save stands and the other is told", async () => {
    const { id } = await saveRoom(await office(), body({}));
    const version = await versionNow(id);
    const ctx = await office();
    const done = await Promise.allSettled([saveRoom(ctx, body({ id, areaSqm: 70, version })), saveRoom(ctx, body({ id, areaSqm: 45, version }))]);
    expect(done.map((d) => d.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("refuses another college's department, a teacher, the quality desk, and a school", async () => {
    await expect(saveRoom(await office(), body({ departmentId: ids.HIS }))).rejects.toMatchObject({ key: "academics.refuseUnknownDepartment", status: 422 });
    await expect(saveRoom(await as("iqac", "IQAC"), body({}))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(collegeRooms(await as("teacher", "FACULTY"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(collegeRooms(await as("schoolAdmin", "ADMIN", "school"))).rejects.toThrow();
    for (const [who, role] of [["head", "PRINCIPAL"], ["iqac", "IQAC"]] as const) expect((await collegeRooms(await as(who, role))).canWrite).toBe(false);
    expect(roomSaveSchema.safeParse({ name: "x", capacity: 1, kind: "LAB", areaSqm: 0 }).success).toBe(false);
  });

  it("holds a photograph, takes a new one in its place, and lets it go with the room", async () => {
    await office();
    const fields = { name: "ZZ Photo Room", kind: "LAB", capacity: "30", areaSqm: "66", building: "", floor: "", departmentId: "", projector: "" };
    expect(await saveRoomFactsAction(FORM_IDLE, form({ ...fields, photo: await picture() }))).toMatchObject({ ok: true });
    const read = () => db.room.findFirstOrThrow({ where: { schoolId: ids.college!, name: "ZZ Photo Room" } });
    const first = await read();
    expect([first.areaSqm, first.projector]).toEqual([66, null]);
    expect(await db.iqacFile.findUniqueOrThrow({ where: { fileId: first.photoFileId! }, select: { purpose: true, title: true } })).toEqual({ purpose: "ROOM", title: "ZZ Photo Room" });
    expect((await seen()).rooms[0]!.photoOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // A refused save keeps what was typed and leaves the first photograph where it is.
    const refused = await saveRoomFactsAction(FORM_IDLE, form({ ...fields, id: first.id, areaSqm: "70", version: "an older page", photo: await picture() }));
    expect(refused).toMatchObject({ ok: false, message: t("academics.refuseRoomChanged"), values: { areaSqm: "70" } });
    expect((await read()).photoFileId).toBe(first.photoFileId);
    await saveRoomFactsAction(FORM_IDLE, form({ ...fields, id: first.id, version: await versionNow(first.id), photo: await picture() }));
    const second = await read();
    expect(second.photoFileId).not.toBe(first.photoFileId);
    expect([await db.iqacFile.count({ where: { fileId: first.photoFileId! } }), await readStoredFile(first.photoFileId!)]).toEqual([0, null]);
    // A photograph is no evidence: it goes when the room is photographed again.
    expect(NOT_EVIDENCE).toContain("ROOM");
    await removeUnused(await office(), { kind: "ROOM", id: first.id });
    expect([await db.room.count({ where: { id: first.id } }), await db.iqacFile.count({ where: { fileId: second.photoFileId! } }), await readStoredFile(second.photoFileId!)]).toEqual([0, 0, null]);
  });

  it("refuses a paper in the photograph's place, at its box", async () => {
    await office();
    const pdf = new File([Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n")], "room.pdf", { type: "application/pdf" });
    expect(await saveRoomFactsAction(FORM_IDLE, form({ name: "ZZ Paper Room", kind: "LAB", capacity: "30", photo: pdf }))).toMatchObject({ ok: false, message: t("academics.refuseRoomPhoto"), field: "photo", values: { name: "ZZ Paper Room" } });
    expect(await db.room.count({ where: { schoolId: ids.college!, name: "ZZ Paper Room" } })).toBe(0);
  });
});

describe("who else reads a room's kind", () => {
  it("a workshop and a computer centre stay on the laboratory desk, and a tutorial room among NAAC's classrooms", async () => {
    await room("Turning shop", "WORKSHOP", 200);
    await room("Computers", "COMPUTER_CENTRE", 150);
    await room("Canteen", "COMMON_ROOM", 90);
    await room("Tutorial 1", "TUTORIAL", 33);
    await room("Class 1", "CLASSROOM", 66);
    expect((await labDesk(await office())).labs.map((l) => l.name)).toEqual(["ZZ Computers", "ZZ Turning shop"]);
    const report = JSON.stringify(await yearlyReport(await as("iqac", "IQAC"), 2026));
    expect(report).toContain('Total number of classrooms and seminar halls","value":"2"');
  });

  it("an installed phone is sent the nearest of the four kinds it knows, with the kind itself beside it", async () => {
    await room("Turning shop", "WORKSHOP", 200);
    const s = academicsStructureSchema.parse(structureForPhones(await academicsStructure(await office())));
    expect(s.rooms).toMatchObject([{ kind: "LAB", kindNow: "WORKSHOP" }]);
    expect(Object.keys(ROOM_KIND_FOR_OLD_PHONES).sort()).toEqual([...ROOM_KINDS].sort());
  });
});

describe("where a class is given its room", () => {
  it("offers no office, unless the class is held there already", async () => {
    await room("Dean", "OFFICE", 20);
    await room("Class 1", "CLASSROOM", 66);
    const s = await academicsStructure(await office());
    const scheme = { id: "zzs", programmeId: ids.BTCS! };
    const shown = async (roomId: string | null) => {
      const { prelude } = await prerenderToNodeStream(React.createElement(OfferingForm, { t, s: { ...s, schemes: [scheme], courses: [{ id: "zzc", schemeId: "zzs", code: "ZZ1", name: "ZZ", semester: 1 }] } as never, termId: "zzt", ...(roomId ? { offering: { id: "zzo", courseId: "zzc", roomId } as never } : {}) }));
      let out = "";
      for await (const chunk of prelude) out += String(chunk);
      return ["ZZ Dean", "ZZ Class 1"].map((n) => out.includes(n));
    };
    expect(await shown(null)).toEqual([false, true]);
    expect(await shown(ids.Dean!)).toEqual([true, true]);
  });
});

describe("the page and the door", () => {
  it("shows the office the count, the shortfall and the form for one room", async () => {
    await room("Lab 1", "LAB", 50, { building: "Block B", floor: "Ground", departmentId: ids.CSE, projector: true });
    await office();
    const page = await html(RoomsPage, { edit: ids["Lab 1"]! });
    for (const words of [t("collegeRooms.councilTitle", { session: "2026-27" }), t("collegeRooms.line", { what: t("collegeRooms.lineOf.LAB_LATER_YEARS"), n: 12, area: 66, page: 87 }), t("collegeRooms.short", { n: 18 }), t("collegeRooms.shortArea", { n: 750 }), t("collegeRooms.sqm", { n: 50 }), "Block B, Ground", t("collegeRooms.noSeats", { courses: "BTNO" }), t("collegeRooms.courseWorkshop", { code: "BTME", seats: 90, years: 4, rooms: 4, labs: 6, area: 200 }), t("academics.changeTitle", { name: "ZZ Lab 1" })]) expect(page).toContain(words);
    expect(page).toContain('name="version"');
    // The words of a dictionary that are missing are printed as their key.
    expect(page).not.toMatch(/collegeRooms\.|academics\.room|common\.|pupilRecord\./);
    expect(await html(RoomsPage, { session: "2027" })).toContain(t("aicteSheet.editionOld", { session: "2027-28" }));
    expect(await html(TermsPage)).toContain('href="/admin/academics/rooms"');
  });

  it("gives the principal and the quality desk the page without a form, and a teacher none", async () => {
    await room("Lab 1", "LAB", 50);
    for (const [who, role] of [["head", "PRINCIPAL"], ["iqac", "IQAC"]] as const) {
      await as(who, role);
      const page = await html(RoomsPage, { edit: ids["Lab 1"]! });
      expect(page).toContain("ZZ Lab 1");
      expect(page).not.toContain('name="areaSqm"');
    }
    await as("teacher", "FACULTY");
    await expect(html(RoomsPage)).rejects.toThrow();
  });

  it("the door answers the same count to the same three, and takes a save", async () => {
    const post = (b: unknown) => POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));
    const get = () => GET(new Request("http://localhost/api/v1/academics/rooms?session=2026"));
    await office();
    expect((await post({ name: "ZZ Door Room", capacity: 40, kind: "TUTORIAL", areaSqm: 33 })).status).toBe(200);
    await as("iqac", "IQAC");
    const v = collegeRoomsSchema.parse(await (await get()).json());
    expect(kind(v, "TUTORIAL")).toMatchObject({ asked: 3, largeEnough: 1, short: 2 });
    expect((await post({ name: "ZZ Other", capacity: 40, kind: "TUTORIAL" })).status).toBe(403);
    await as("teacher", "FACULTY");
    expect((await get()).status).toBe(403);
  });
});

/* ------------------------------------------------- the councils' dates */

const FAR = [2045, 2046, 2047];
const clock = (day: string) => vi.setSystemTime(new Date(`${day}T06:00:00Z`));
const operator = () => ({ user: { id: ids.admin!, isSuperuser: true, email: "zz-op@test.invalid" } }) as unknown as Parameters<typeof saveRegulatorNotice>[0];
const heard = async (who: string, prefix = "") => (await db.notification.findMany({ where: { userId: ids[who]!, OR: [{ bodyKey: { startsWith: prefix } }, { titleKey: { startsWith: prefix } }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { title: true, body: true, bodyKey: true, url: true } }));
const clearFar = async () => {
  await db.regulatorNotice.deleteMany({ where: { year: { in: FAR } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.collegeDate.deleteMany({ where: { schoolId: { in: schools } } });
  await db.collegeApproval.deleteMany({ where: { schoolId: { in: schools } } });
  await db.filingWorksheet.deleteMany({ where: { schoolId: { in: schools } } });
  await db.auditLog.deleteMany({ where: { schoolId: { in: schools }, action: { in: ["approval.remind"] } } });
  for (const id of schools) await db.auditLog.deleteMany({ where: { action: "superuser.regulator.remind", targetId: { startsWith: `${id}:` } } });
};
const BCI = { code: "BCI_YEARLY", year: 2046, opensOn: "2046-12-01", closesOn: "2046-12-31", lateUntil: "2047-01-15", note: "ZZ notice of 20 November" } as const satisfies RegulatorNoticeSave;
const call = (door: (r: Request, p: never) => Promise<Response>, body: unknown, params: Record<string, string> = {}) =>
  door(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve(params) } as never);
const cardOf = (page: string, id: string) => page.split(`data-testid="${id}"`)[1]?.split('data-testid="')[0] ?? "";

describe("the dates of the councils that keep no usual ones (COUNCIL-09)", () => {
  afterEach(clearFar);
  const rowOf = (code: string) => REGULATOR_DEADLINES.find((x) => x.code === code)!;

  it("a row stands by its notice alone, for the session after its year, and until the last day with a late charge", () => {
    const bci = rowOf("BCI_YEARLY");
    expect(deadlineWindows(bci, "2026-01-01", "2060-01-01")).toEqual([]);
    const noticed = withNotices(bci, [BCI]);
    expect(deadlineWindows(noticed, "2047-01-15", "2047-06-01")).toEqual([{ from: "2046-12-01", to: "2046-12-31", year: 2046, returnYear: 2045, entered: true, moved: true, note: BCI.note, lateUntil: "2047-01-15" }]);
    expect(deadlineWindows(noticed, "2047-01-16", "2047-06-01")).toEqual([]);
    expect(noticeYears("BCI_YEARLY", "2047-02-03").map((y) => y.year)).toEqual([2046, 2045, 2047]);
  });

  it("is asked of the college that runs a programme under the council, and in the health sciences of no other", () => {
    const college = (more: object) => ({ kind: "COLLEGE", aicteApprovalRef: null, naacGrade: null, ...more });
    expect(deadlineApplies(rowOf("BCI_YEARLY"), college({ streams: ["LAW"] }))).toBe(true);
    expect(deadlineApplies(rowOf("BCI_YEARLY"), college({ streams: ["ARTS"], councils: ["BCI"] }))).toBe(true);
    expect(deadlineApplies(rowOf("BCI_YEARLY"), college({ streams: ["ARTS"], councils: ["UGC"] }))).toBe(false);
    expect(deadlineApplies(rowOf("INC_YEARLY"), college({ streams: ["HEALTH_SCIENCES"], councils: ["INC"] }))).toBe(true);
    expect(deadlineApplies(rowOf("DCI_YEARLY"), college({ streams: ["HEALTH_SCIENCES"], councils: ["INC"] }))).toBe(false);
    expect(deadlineApplies(rowOf("BCI_YEARLY"), { ...college({ streams: ["LAW"] }), kind: "SCHOOL" })).toBe(false);
  });

  it("entered once by the operator, is on the law college's page and home and on no engineering college's; before that the page says no date is entered", async () => {
    clock("2046-11-20");
    const lawPage = async () => { await as("lawIqac", "IQAC", "law"); return html(DatesPage); };
    expect(cardOf(await lawPage(), "dates-waiting")).toContain("The Bar Council's yearly application");
    await saveRegulatorNotice(operator(), BCI);
    const page = cardOf(await lawPage(), "council-windows");
    for (const said of ["The Bar Council's yearly application", "for 2047-48", "1 Dec 2046 to 31 Dec 2046", "with a late charge until 15 Jan 2047", BCI.note]) expect(page).toContain(said);
    const home = iqacOverviewSchema.parse(await iqacOverview(await as("lawIqac", "IQAC", "law")));
    expect(home.councilDates).toMatchObject([{ code: "BCI_YEARLY", session: 2047, lateUntil: "2047-01-15", appliedOn: null }]);
    expect(home.calendar.map((x) => x.code)).not.toContain("BCI_YEARLY");
    const other = await collegeDates(await as("iqac", "IQAC"));
    expect([other.councils, other.waiting.map((w) => w.code)]).toEqual([[], ["NBA_APPLICATION"]]);
  });

  it("reminds when it opens, in its last days and once more while a late charge is taken, and falls silent once the application is on the register", async () => {
    await saveRegulatorNotice(operator(), BCI);
    const morning = (day: string) => remindRegulatorDeadlines(new Date(`${day}T06:00:00Z`), { schoolIds: [ids.law!] });
    const bci = async () => (await heard("lawIqac", "operatorCollege.remindBody")).filter((n) => n.title === "The Bar Council's yearly application");
    const told = async () => (await bci()).map((n) => n.bodyKey!.split(".").pop());
    for (const day of ["2046-11-05", "2046-11-20", "2046-11-21", "2046-12-20", "2046-12-21", "2047-01-02", "2047-01-03"]) await morning(day);
    expect(await told()).toEqual(["remindBodySoon", "remindBodyApply", "remindBodyLateApply"]);
    expect((await bci())[2]!.body).toMatch(/still takes it until (15 Jan 2047|15\/01\/2047)/);
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.auditLog.deleteMany({ where: { action: "superuser.regulator.remind", targetId: { startsWith: `${ids.law}:` } } });
    await db.collegeApproval.create({ data: { schoolId: ids.law!, kind: "COUNCIL_YEARLY", body: "BCI", title: "ZZ", state: "APPLIED", appliedOn: "2046-12-10", fromSession: 2047, toSession: 2047, createdByUserId: ids.lawAdmin! } });
    for (const day of ["2046-12-20", "2047-01-02"]) await morning(day);
    expect(await told()).toEqual([]);
  });

  it("the operator's form asks for the last day with a late charge, and lists such a notice by its session", async () => {
    await saveRegulatorNotice(operator(), BCI);
    const row = await db.regulatorNotice.findUniqueOrThrow({ where: { code_year: { code: "BCI_YEARLY", year: 2046 } } });
    const page = await html(async () => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as never, React.createElement(RegulatorNotices, { notices: [{ ...row, code: "BCI_YEARLY", updatedAt: row.updatedAt.toISOString() }] })));
    expect(page).toContain('name="lateUntil"');
    expect(page).toContain("Session 2047-48 · 01/12/2046 to 31/12/2046 · With a late charge until 15/01/2047");
    // A correction that says nothing of the late day leaves it, unless the window now closes after it; null takes it away.
    const plain = { code: BCI.code, year: BCI.year, opensOn: BCI.opensOn, closesOn: BCI.closesOn, note: BCI.note };
    await expect(saveRegulatorNotice(operator(), { ...plain, note: "ZZ a word put right" })).resolves.toMatchObject({ ok: true, notice: { lateUntil: "2047-01-15" } });
    await expect(saveRegulatorNotice(operator(), { ...plain, closesOn: "2047-01-31" })).resolves.toMatchObject({ ok: true, notice: { lateUntil: null } });
    await saveRegulatorNotice(operator(), BCI);
    await expect(saveRegulatorNotice(operator(), { ...BCI, lateUntil: null })).resolves.toMatchObject({ ok: true });
    expect((await db.regulatorNotice.findUniqueOrThrow({ where: { id: row.id } })).lateUntil).toBeNull();
  });
});

describe("the college's own dates (COUNCIL-09)", () => {
  afterEach(clearFar);
  const memberOf = async (who: string) => (await db.membership.findFirstOrThrow({ where: { userId: ids[who]! }, select: { id: true } })).id;
  const save = async (more: Partial<CollegeDateSave> = {}, who: [string, string] = ["iqac", "IQAC"]) =>
    saveCollegeDate(await as(...who), { title: "ZZ fire drill report", body: "FIRE", dueOn: "2027-01-14", ownerMembershipId: null, note: "", ...more } as CollegeDateSave);
  const list = async (all?: "1") => collegeDatesSchema.parse(await collegeDates(await as("iqac", "IQAC"), all ? { all } : {}));

  it("the desk writes one with the person who sees to it, who is told once, sees it on their own page and marks it done", async () => {
    const teacher = await memberOf("teacher");
    const saved = form({ title: "ZZ fire drill report", body: "", dueOn: "2027-01-14", ownerMembershipId: teacher, note: "ZZ bring the register" });
    await as("iqac", "IQAC");
    expect(await saveCollegeDateAction(FORM_IDLE, saved)).toMatchObject({ ok: true, message: "The date is saved" });
    expect(await saveCollegeDateAction(FORM_IDLE, saved)).toMatchObject({ ok: true, message: "This date is on the list already" });
    const [row] = (await list()).open;
    expect(row).toMatchObject({ title: "ZZ fire drill report", dueOn: "2027-01-14", daysLeft: 30, ownerName: "ZZ Gap Rooms teacher", doneOn: null });
    expect((await heard("teacher", "collegeDates.")).map((n) => [n.title, n.url])).toEqual([["A date is in your name", "/staff/points"]]);
    await as("teacher", "FACULTY");
    const page = cardOf(await html(MyPointsPage), "my-dates");
    for (const said of ["ZZ fire drill report", "By 14 Jan 2027", "30 days left", "ZZ bring the register"]) expect(page).toContain(said);
    await expect(html(DatesPage)).rejects.toThrow();
    const mine = myDatesSchema.parse(await (await myDatesDoor()).json());
    expect(mine.items.map((d) => d.id)).toEqual([row!.id]);
    expect((await call(myDoneDoor as never, { done: true }, { dateId: row!.id })).status).toBe(200);
    const after = await list();
    expect([after.open, after.done.map((d) => d.doneOn)]).toEqual([[], ["2026-12-15"]]);
  });

  it("nobody marks a date that names another, the principal reads without a form, and a school has none", async () => {
    const { id } = await save({ ownerMembershipId: await memberOf("teacher") });
    await as("head", "PRINCIPAL");
    expect((await call(myDoneDoor as never, { done: true }, { dateId: id })).status).toBe(404);
    const page = await html(DatesPage);
    expect(page).toContain("ZZ fire drill report");
    expect(page).not.toContain('name="dueOn"');
    expect(await markCollegeDateAction(FORM_IDLE, form({ dateId: id, done: "1" }))).toMatchObject({ ok: false });
    expect((await call(datesDoor as never, { title: "ZZ x y", dueOn: "2027-01-14" })).status).toBe(403);
    expect((await list()).open.map((d) => d.doneOn)).toEqual([null]);
    await as("schoolAdmin", "ADMIN", "school");
    expect((await call(datesDoor as never, { title: "ZZ x y", dueOn: "2027-01-14" })).status).toBeGreaterThanOrEqual(403);
    expect(await db.collegeDate.count({ where: { schoolId: ids.school! } })).toBe(0);
  });

  it("does not write over a change it has not seen, nor put a second date under one title and day", async () => {
    const { id } = await save();
    const { version } = (await list()).open[0]!;
    await save({ id, version, note: "ZZ first" });
    await expect(save({ id, version, note: "ZZ second" })).rejects.toMatchObject({ key: "collegeDates.refuseChanged" });
    await expect(save({ note: "ZZ other words" })).rejects.toMatchObject({ key: "collegeDates.refuseTwice" });
    expect((await list()).open.map((d) => d.note)).toEqual(["ZZ first"]);
    await as("iqac", "IQAC");
    expect(await removeCollegeDateAction(FORM_IDLE, form({ dateId: id }))).toMatchObject({ ok: true });
    expect((await list()).open).toEqual([]);
  });

  it("reminds the person 30, 7 and 1 days before and the day after, and the desk from 7 days or at once where nobody is named", async () => {
    await save({ ownerMembershipId: await memberOf("teacher") });
    await save({ title: "ZZ trust's own audit", dueOn: "2027-01-20" });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    const heardOn: Record<string, string[]> = { teacher: [], iqac: [], head: [] };
    for (let d = Date.parse("2026-12-10T06:00:00Z"); d < Date.parse("2027-01-26T00:00:00Z"); d += 86_400_000) {
      await remindApprovals(new Date(d), { schoolIds: [ids.college!] });
      for (const who of Object.keys(heardOn)) {
        for (const n of await heard(who, "collegeDates.")) heardOn[who]!.push(`${new Date(d).toISOString().slice(5, 10)} ${n.title.slice(3, 8)} ${n.bodyKey!.split(".").pop()}`);
      }
      await db.notification.deleteMany({ where: { userId: { in: users } } });
    }
    expect(heardOn).toEqual({
      teacher: ["12-15 fire  remindSoon", "01-07 fire  remindSoon", "01-13 fire  remindSoon", "01-15 fire  remindEnded"],
      iqac: ["12-21 trust remindNobody", "01-07 fire  remindSoon", "01-13 fire  remindSoon", "01-13 trust remindNobody", "01-15 fire  remindEnded", "01-19 trust remindNobody", "01-21 trust remindEnded"],
      head: [],
    });
  });

  it("when the person named leaves, the date is nobody's and the desk is told to name another", async () => {
    const leaver = await db.user.create({ data: { name: "ZZ Gap Rooms leaver", email: `zz-gaprooms-leaver-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } });
    users.push(leaver.id);
    const m = await db.membership.create({ data: { userId: leaver.id, schoolId: ids.college!, role: "FACULTY", status: "ACTIVE" }, select: { id: true } });
    await save({ ownerMembershipId: m.id });
    await writeStaffLeaving({ schoolId: ids.college!, membershipId: m.id, lastDay: "2026-12-15", reason: "RESIGNED", actorUserId: ids.admin! });
    expect((await list()).open).toMatchObject([{ ownerMembershipId: null, ownerName: null }]);
    expect((await heard("iqac", "collegeDates.")).map((n) => n.title)).toEqual(["Nobody sees to a date"]);
    await expect(save({ title: "ZZ another", ownerMembershipId: m.id })).rejects.toThrow();
  });
});

/* --------------------------------------------------- AICTE's sheet */

describe("what is typed on AICTE's sheet, and the approval for three years (COUNCIL-14)", () => {
  afterEach(async () => {
    await clearFar();
    await db.school.update({ where: { id: ids.college! }, data: { naacGrade: null, naacValidUntil: null, autonomousFrom: null } });
  });
  const sheet = async (session?: number): Promise<AicteSheet> => aicteSheetSchema.parse(await aicteSheet(await office(), session === undefined ? {} : { session }));
  const type = async (part: AicteTypedSave["part"], value: unknown, session = 2026) => saveAicteTyped(await office(), { session, part, value, version: (await sheet(session)).typed!.versions[part] } as AicteTypedSave);
  const test = (s: AicteSheet, code: string) => s.longApproval!.find((x) => x.code === code)!;

  it("rooms: the rooms page's own count is on the sheet and what is short can be made a point; with no room on record nothing is called short", async () => {
    const bare = await sheet();
    expect([bare.rooms, bare.shortfalls.filter((x) => /^(ROOMS|AREA):/.test(x.code))]).toEqual([null, []]);
    await room("T1", "TUTORIAL", 33);
    await room("L1", "LAB", null);
    const s = await sheet();
    expect(s.rooms!.kinds.find((k) => k.kind === "TUTORIAL")).toMatchObject({ asked: 3, largeEnough: 1, short: 2 });
    expect(s.shortfalls.find((x) => x.code === "ROOMS:TUTORIAL")).toMatchObject({ text: "AICTE 2026-27, rooms: Tutorial room: 2 short, 3 asked and 1 large enough" });
    const labs = (await seen()).council!.kinds.find((k) => k.kind === "LAB")!;
    expect(s.rooms!.kinds.find((k) => k.kind === "LAB")).toMatchObject({ short: labs.short, toMeasure: labs.toMeasure, notMeasured: 1 });
    // A room nobody has measured is not counted as one there is not: the line says that it is to be measured.
    await room("T2", "TUTORIAL", null);
    expect((await sheet()).shortfalls.find((x) => x.code === "ROOMS:TUTORIAL")).toMatchObject({ text: "AICTE 2026-27, rooms: Tutorial room: 1 short: 3 asked, 1 large enough, 1 to be measured first" });
    await db.room.delete({ where: { id: ids.T2! } });
  });

  it("the office types the books, a charge and a penalty with their references; they stand on the page and in the files and no money moves", async () => {
    await office();
    const { versions } = (await sheet()).typed!;
    const send = (part: string, fields: Record<string, string>, version = versions[part as "books"]) => aicteTypedAction(FORM_IDLE, form({ session: "2026", part, version, ...fields }));
    expect(await send("books", { titles: "4,200", volumes: "21000", journals: "", eJournals: "" })).toMatchObject({ ok: true });
    expect(await send("charge", { amount: "4,00,000", reference: "ZZ-UTR-1", paidOn: "2026-12-10" })).toMatchObject({ ok: true });
    expect(await send("penalty", { amount: "50000", reference: "", paidOn: "", reason: "ZZ applied late" })).toMatchObject({ ok: true });
    expect(await send("penalty", { amount: "", reference: "", paidOn: "", reason: "ZZ x y" }, (await sheet()).typed!.versions.penalty)).toMatchObject({ ok: false, field: "amount" });
    expect(await send("penalty", { amount: "50000", reference: "", paidOn: "", reason: "" }, (await sheet()).typed!.versions.penalty)).toMatchObject({ ok: false, field: "reason" });
    expect(await send("admittedPercent", { "percent-2025": "85", "percent-2024": "900" })).toMatchObject({ ok: false, field: "percent-2024" });
    expect(await send("charge", { amount: "1", reference: "", paidOn: "2026-12-16" }, (await sheet()).typed!.versions.charge)).toMatchObject({ ok: false, field: "paidOn" });
    const page = await html(AicteSheetPage);
    for (const said of ["Charge: ₹4,00,000. Reference ZZ-UTR-1. Paid on 10/12/2026.", "Penalty: ₹50,000. No reference is recorded. No day of payment is recorded. What for: ZZ applied late", "Nothing is paid here."]) expect(cardOf(page, "aicte-money")).toContain(said);
    expect(cardOf(page, "aicte-books")).toContain('value="4200"');
    const file = (await aicteSheetFile(await office(), { session: 2026, format: "csv" }) as { csv: string }).csv;
    for (const said of ["Titles", "4200", "ZZ-UTR-1"]) expect(file).toContain(said);
    const log = JSON.stringify(await db.auditLog.findMany({ where: { schoolId: ids.college!, action: "approvals.aicteTyped" }, select: { meta: true } }));
    expect(log).toContain("penalty");
    expect(log).not.toMatch(/applied late|UTR|400000/);
  });

  it("a part changed since is not written over, the same words again change nothing, and the principal types nothing", async () => {
    const before = (await sheet()).typed!.versions.books;
    const send = (value: unknown, version = before) => call(typedDoor as never, { session: 2026, part: "books", version, value });
    await office();
    expect((await send({ titles: 10 })).status).toBe(200);
    expect((await send({ titles: 10 })).status).toBe(200);
    expect((await send({ titles: 11 })).status).toBe(409);
    expect((await sheet()).typed!.books).toEqual({ titles: 10 });
    await as("head", "PRINCIPAL");
    expect((await send({ titles: 12 })).status).toBe(403);
    expect(cardOf(await html(AicteSheetPage), "aicte-books")).not.toContain("<input");
  });

  it("five tests, each met, not met or not known by what is on record", async () => {
    const bare = await sheet();
    expect(bare.longApproval!.map((x) => [x.code, x.met])).toEqual([["RANK", null], ["ACCREDITED", false], ["NAAC", null], ["AUTONOMY", false], ["ADMISSIONS", null]]);
    // Four courses under AICTE have two batches out by their length (BTNX begins in 2027): of six eligible, two awards to 30 April 2027 are a third.
    const eligible = 6;
    const award = (codes: string[], validUntil: string) => db.collegeApproval.create({ data: { schoolId: ids.college!, kind: "NBA_AWARD", body: "NBA", title: "ZZ", state: "GRANTED", letterDate: "2024-01-01", validUntil, createdByUserId: ids.admin!, seats: { create: codes.map((c) => ({ schoolId: ids.college!, programmeId: ids[c]! })) } } });
    await award(["BTCS"], "2027-04-30");
    await award(["BTME"], "2027-04-29");
    expect(test(await sheet(), "ACCREDITED")).toMatchObject({ met: false, text: expect.stringContaining(`1 of ${eligible}, 16.7 %`) });
    await award(["MBA"], "2027-06-30");
    expect(test(await sheet(), "ACCREDITED")).toMatchObject({ met: true, text: expect.stringContaining(`2 of ${eligible}, 33.3 %`) });
    const naac = async (naacGrade: string, until: string | null) => {
      await db.school.update({ where: { id: ids.college! }, data: { naacGrade, naacValidUntil: until ? new Date(until) : null } });
      return test(await sheet(), "NAAC").met;
    };
    expect([await naac("A", "2028-01-01"), await naac("B++", "2028-01-01"), await naac("A+", null), await naac("A", "2023-01-01")]).toEqual([true, false, null, false]);
    await type("rank", { category: "ENGINEERING", rank: 140, year: 2025 });
    expect(test(await sheet(), "RANK")).toEqual({ code: "RANK", met: true, text: "Rank 140, Engineering, in the list of 2025." });
    await type("rank", { category: "ENGINEERING", rank: 140, year: 2024 });
    expect(test(await sheet(), "RANK").met).toBeNull();
    await db.collegeApproval.create({ data: { schoolId: ids.college!, kind: "AUTONOMY", body: "UGC", title: "", state: "GRANTED", letterDate: "2020-01-01", fromSession: 2020, toSession: 2029, createdByUserId: ids.admin! } });
    expect(test(await sheet(), "AUTONOMY").met).toBe(true);
  });

  it("admissions: every one of the five years above 80 %, a typed share in place of the records', and a year on no record is not known", async () => {
    const years = { "2021": 85, "2022": 91.5, "2023": 80.1, "2024": 99 };
    await type("admittedPercent", years);
    expect(test(await sheet(), "ADMISSIONS")).toMatchObject({ met: null, text: expect.stringContaining("2025-26: not on record; 2024-25: 99 %") });
    await type("admittedPercent", { ...years, "2025": 82 });
    expect(test(await sheet(), "ADMISSIONS").met).toBe(true);
    // What was typed for the years gone by stands on the next session's sheet, which asks for 2026-27 as well.
    expect(test(await sheet(2027), "ADMISSIONS").text).toContain("2026-27: not on record; 2025-26: 82 %");
    await type("admittedPercent", { ...years, "2025": 80 });
    expect(test(await sheet(), "ADMISSIONS").met).toBe(false);
    // From the records only once every course of the year has somebody on them: one with nobody may never have been entered.
    const enter = async (code: string) => {
      const who = await db.user.create({ data: { name: "ZZ Gap Rooms student", email: `zz-gaprooms-student-${code}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } });
      users.push(who.id);
      const m = await db.membership.create({ data: { userId: who.id, schoolId: ids.college!, role: "STUDENT", status: "ACTIVE" }, select: { id: true } });
      await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: m.id, programmeId: ids[code]!, yearOfEntry: 2025, category: "OPEN", quota: "CAP", status: "ACTIVE" } });
    };
    const last = async () => (await filledYears(ids.college!, "Asia/Kolkata", 2026, {}))[0];
    await enter("BTCS");
    expect(await last()).toEqual({ year: 2025, percent: null, from: null });
    for (const code of ["BTME", "MTCS", "MBA", "BDES"]) await enter(code);
    // Five on the 258 seats of the courses that ran then: BTNO has no seats, and BTNX begins in 2027.
    expect(await last()).toEqual({ year: 2025, percent: 1.9, from: "records" });
    expect((await filledYears(ids.college!, "Asia/Kolkata", 2026, { "2025": 82 }))[0]).toEqual({ year: 2025, percent: 82, from: "typed" });
  });
});

/* --------------------------------------- autonomy and apprenticeship */

describe("autonomy's lead time and the degree with apprenticeship (COUNCIL-20)", () => {
  afterEach(async () => {
    await clearFar();
    await db.school.update({ where: { id: ids.college! }, data: { naacGrade: null, naacValidUntil: null } });
  });
  const autonomy = (more: Record<string, unknown>) => db.collegeApproval.create({ data: { schoolId: ids.college!, kind: "AUTONOMY", body: "UGC", title: "", state: "GRANTED", letterDate: "2017-06-01", fromSession: 2017, toSession: 2026, createdByUserId: ids.admin!, ...more } });

  it("nine, six and four months before it ends the office, the coordinator and the principal hear by which day to ask for more, and nothing once that is applied for", async () => {
    expect([monthsBefore("2027-05-31", 3), monthsBefore("2027-06-30", 3), monthsBefore("2027-02-10", 3)]).toEqual(["2027-02-28", "2027-03-30", "2026-11-10"]);
    // Entered with its sessions alone, as the form allows: it ends with 2026-27, on 31 May 2027.
    await autonomy({});
    const days: string[] = [];
    for (let d = Date.parse("2026-08-25T06:00:00Z"); d < Date.parse("2027-02-05T00:00:00Z"); d += 86_400_000) {
      await remindApprovals(new Date(d), { schoolIds: [ids.college!] });
      for (const n of await heard("head", "approvalReminders.autonomySoon")) days.push(`${new Date(d).toISOString().slice(0, 10)} ${/apply by (.*?) and/.exec(n.body)?.[1]}`);
      await db.notification.deleteMany({ where: { userId: { in: users } } });
    }
    expect(days).toEqual(["2026-09-03 28/02/2027", "2026-12-02 28/02/2027", "2027-01-31 28/02/2027"]);
    await db.auditLog.deleteMany({ where: { schoolId: ids.college!, action: "approval.remind" } });
    await autonomy({ state: "APPLIED", appliedOn: "2026-08-01", letterDate: null, fromSession: 2027, toSession: 2036 });
    await remindApprovals(new Date("2026-09-03T06:00:00Z"), { schoolIds: [ids.college!] });
    expect(await heard("iqac", "approvalReminders.")).toEqual([]);
  }, 120_000);

  it("a letter typed in once the day to ask is past is not told to apply by it", async () => {
    const letter = await autonomy({ letterDate: "2017-03-16", validUntil: "2027-03-15" });
    const told = async (day: string) => {
      await db.notification.deleteMany({ where: { userId: { in: users } } });
      await db.auditLog.deleteMany({ where: { schoolId: ids.college!, action: "approval.remind" } });
      await remindApprovals(new Date(`${day}T06:00:00Z`), { schoolIds: [ids.college!] });
      return (await heard("head", "approvalReminders.autonomy")).map((n) => n.body);
    };
    // The UGC takes it until 15 December 2026: that day is still in time, and the next is not.
    expect(await told("2026-12-15")).toEqual([expect.stringContaining("so apply by 15/12/2026")]);
    for (const day of ["2026-12-16", "2026-12-29"]) expect([day, await told(day)]).toEqual([day, [expect.stringMatching(/its last day is 15\/03\/2027\. The day by which to ask the UGC for more years was 15\/12\/2026, and it has passed\. Write to the UGC at once/)]]);
    await db.collegeApproval.delete({ where: { id: letter.id } });
  });

  it("says on the register whether the college may offer such a degree: by a valid NAAC grade or a place in the University list, and else that it may not", async () => {
    const line = async () => { await office(); return cardOf(await html(ApprovalsPage), "approvals-apprenticeship"); };
    expect(await line()).toContain("may not offer degrees with apprenticeship");
    await db.school.update({ where: { id: ids.college! }, data: { naacGrade: "B", naacValidUntil: new Date("2028-03-31") } });
    expect(await line()).toContain("The college may offer degrees with apprenticeship: its NAAC grade B is valid until 31/03/2028");
    await db.school.update({ where: { id: ids.college! }, data: { naacGrade: "B", naacValidUntil: new Date("2023-03-31") } });
    expect(await line()).toContain("may not offer degrees with apprenticeship: its NAAC grade ended on 31/03/2023");
    const rank = async (category: string) => {
      const ctx = await office();
      const { typed } = await aicteSheet(ctx, { session: 2026 });
      await saveAicteTyped(ctx, { session: 2026, part: "rank", version: typed!.versions.rank, value: { category, rank: 88, year: 2026 } } as AicteTypedSave);
      return line();
    };
    expect(await rank("ENGINEERING")).toContain("may not offer");
    expect(await rank("UNIVERSITY")).toContain("rank 88 in the University category of the national ranking of 2026");
  });
});

/* ------------------------------- the plan, the audits' findings, two reports */

/** In whichever order it is written, a case leaves none of the plan behind. */
const clearPlan = async () => {
  const of = { schoolId: { in: schools } };
  await db.qualityAction.deleteMany({ where: of });
  await db.activity.deleteMany({ where: of });
  await db.committee.deleteMany({ where: of });
  await db.auditLog.deleteMany({ where: { ...of, action: { startsWith: "annual." } } });
  await clearFar();
};
const memberIdOf = async (who: string) => (await db.membership.findFirstOrThrow({ where: { userId: ids[who]! }, select: { id: true } })).id;
const planNow = async (year?: number) => qualityPlanSchema.parse(await qualityPlan(await as("iqac", "IQAC"), year === undefined ? {} : { year }));
const goalOf = (more: Partial<QualityActionSave> = {}): QualityActionSave => ({ activityId: null, year: null, departmentId: null, title: "ZZ more placed", targets: null, ownerMembershipId: null, dueOn: null, ...more });
const auditOf = (more: Partial<AuditSave> = {}): AuditSave => ({ kind: "AUDIT_ACADEMIC", title: "ZZ academic audit", at: "2026-11-20", departmentId: null, audit: { from: "2025-06-01", to: "2026-05-31", auditors: ["ZZ Dr A, ZZ College"], grade: "B+", covers: "Criteria 2 and 3" }, ...more });
const aHead = async (who: string, ...codes: string[]) => {
  if (!ids[who]) {
    ids[who] = (await db.user.create({ data: { name: `ZZ Gap Rooms ${who}`, email: `zz-gaprooms-${who}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
    users.push(ids[who]!);
    await db.membership.create({ data: { userId: ids[who]!, schoolId: ids.college!, role: "HOD", status: "ACTIVE" } });
  }
  await db.department.updateMany({ where: { id: { in: codes.map((c) => ids[c]!) } }, data: { hodMembershipId: await memberIdOf(who) } });
};
const paperOf = async (pdf: Buffer) => {
  const doc = await getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise;
  let out = "";
  for (let n = 1; n <= doc.numPages; n += 1) out += (await (await doc.getPage(n)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ") + " ";
  return out.replace(/\s+/g, " ");
};

describe("the development plan and its goals (NAAC-31)", () => {
  afterEach(clearPlan);
  const plan = (more: Record<string, string> = {}) => form({ year: "2026", toYear: "2030", vision: "ZZ to teach well", mission: "", approvedOn: "2026-06-10", ...more });
  const goal = (more: Record<string, string> = {}) => form({ goal: "1", year: "2026", title: "ZZ more placed", departmentId: "", ownerMembershipId: "", dueOn: "2027-05-31", unit: "%", startYear: "2025", startValue: "42", "target.2026": "50", "reached.2026": "", "target.2027": "", "target.2030": "70", ...more });

  it("the desk writes a plan and a goal with its value at the start, a target a year, a person and a day; the principal reads it without a form", async () => {
    expect(await html(async () => { await as("iqac", "IQAC"); return PlanPage({ searchParams: Promise.resolve({}) }); })).toContain("No development plan is entered yet.");
    expect(await saveDevelopmentPlanAction(FORM_IDLE, plan())).toMatchObject({ ok: true, message: "The plan is saved" });
    expect(await saveQualityActionAction(FORM_IDLE, goal({ ownerMembershipId: await memberIdOf("teacher") }))).toMatchObject({ ok: true, message: "The goal is saved" });
    const { plan: p } = await planNow();
    expect(p).toMatchObject({ year: 2026, toYear: 2030, approvedOn: "2026-06-10" });
    expect(p!.goals).toMatchObject([{ source: "GOAL", ownerName: "ZZ Gap Rooms teacher", dueOn: "2027-05-31", targets: { unit: "%", start: { year: 2025, value: 42 }, years: [{ year: 2026, target: 50, reached: null }, { year: 2030, target: 70, reached: null }] } }]);
    expect((await heard("teacher", "qualityPlan.")).map((n) => [n.title, n.url])).toEqual([["A goal of the college is in your name", "/staff/points"]]);
    await as("head", "PRINCIPAL");
    const card = cardOf((await html(PlanPage)).replaceAll('data-testid="quality-action"', ""), "plan");
    for (const said of ["2026-27 – 2030-31", "Approved on 10 Jun 2026", "ZZ to teach well", "ZZ more placed", "At the start, 2025-26", "42 %", "50 %", "Not recorded", "ZZ Gap Rooms teacher sees to it"]) expect(card).toContain(said);
    expect(card).not.toContain("<input");
    expect(await saveDevelopmentPlanAction(FORM_IDLE, plan({ year: "2020" }))).toMatchObject({ ok: false });
  });

  it("keeps a goal's figures to the plan's years, says what is counted, and takes nothing reached in a year not begun", async () => {
    await as("iqac", "IQAC");
    await saveDevelopmentPlanAction(FORM_IDLE, plan());
    expect(await saveQualityActionAction(FORM_IDLE, goal({ unit: "" }))).toMatchObject({ ok: false, field: "unit" });
    expect(await saveQualityActionAction(FORM_IDLE, goal({ "target.2031": "80" }))).toMatchObject({ ok: false, message: "A target falls outside the plan's years." });
    expect(await saveQualityActionAction(FORM_IDLE, goal({ "target.2027": "", "reached.2027": "3" }))).toMatchObject({ ok: false, field: "target.2027" });
    expect(await saveQualityActionAction(FORM_IDLE, goal({ "reached.2030": "70" }))).toMatchObject({ ok: false, message: "A year that has not begun cannot have a figure reached." });
    expect(await saveQualityActionAction(FORM_IDLE, goal({ "reached.2026": "0" }))).toMatchObject({ ok: true });
    expect((await planNow()).plan!.goals[0]!.targets!.years[0]).toEqual({ year: 2026, target: 50, reached: 0 });
    const { version } = (await planNow()).plan!;
    expect(await saveDevelopmentPlanAction(FORM_IDLE, plan({ toYear: "2029", version }))).toMatchObject({ ok: false, field: "toYear" });
    expect(await saveDevelopmentPlanAction(FORM_IDLE, plan({ toYear: "2031", version }))).toMatchObject({ ok: true });
    expect(await saveDevelopmentPlanAction(FORM_IDLE, plan({ toYear: "2030", version }))).toMatchObject({ ok: false, message: expect.stringContaining("Somebody changed this") });
    expect(await saveDevelopmentPlanAction(FORM_IDLE, plan({ vision: "ZZ another" }))).toMatchObject({ ok: false, field: "year" });
    expect(await removeDevelopmentPlanAction(FORM_IDLE, form({ year: "2026" }))).toMatchObject({ ok: false, message: "This plan holds goals. Remove them first." });
  });

  it("two people at one moment write one goal, and a change nobody has seen is not written over", async () => {
    const [iqac, admin] = [await as("iqac", "IQAC"), await office()];
    const saved = await Promise.all([saveQualityAction(iqac, goalOf()), saveQualityAction(admin, goalOf())]);
    expect(saved.map((x) => x.changed).sort()).toEqual([false, true]);
    const [row] = (await planNow()).targets;
    await saveQualityAction(iqac, goalOf({ id: row!.id, version: row!.version, dueOn: "2027-01-01" }));
    await expect(saveQualityAction(admin, goalOf({ id: row!.id, version: row!.version, dueOn: "2027-02-01" }))).rejects.toMatchObject({ key: "qualityPlan.refuseChanged" });
    await expect(saveQualityAction(admin, goalOf({ dueOn: "2027-02-01" }))).rejects.toMatchObject({ key: "qualityPlan.refuseTwice" });
    expect((await planNow()).targets.map((x) => x.dueOn)).toEqual(["2027-01-01"]);
  });

  it("a teacher, another college and a school are refused, and a department or a person of another college is not taken", async () => {
    await as("teacher", "FACULTY");
    expect((await call(planDoor as never, { year: 2026, toYear: 2030 })).status).toBe(403);
    await expect(html(PlanPage)).rejects.toThrow();
    await as("artsAdmin", "ADMIN", "arts");
    expect((await call(planDoor as never, { year: 2026, toYear: 2030 })).status).toBe(403);
    await as("schoolAdmin", "ADMIN", "school");
    expect((await call(planDoor as never, { year: 2026, toYear: 2030 })).status).toBeGreaterThanOrEqual(403);
    expect(await db.filingWorksheet.count({ where: { schoolId: { in: schools } } })).toBe(0);
    const iqac = await as("iqac", "IQAC");
    await expect(saveQualityAction(iqac, goalOf({ departmentId: ids.HIS! }))).rejects.toMatchObject({ key: "qualityPlan.refuseDepartment" });
    await expect(saveAudit(iqac, auditOf({ departmentId: ids.HIS! }))).rejects.toMatchObject({ key: "qualityPlan.refuseDepartment" });
    await expect(saveQualityAction(iqac, goalOf({ ownerMembershipId: await memberIdOf("artsAdmin") }))).rejects.toThrow();
    const law = await as("lawIqac", "IQAC", "law");
    const { id } = await saveQualityAction(iqac, goalOf());
    await expect(saveQualityAction(law, goalOf({ id, version: "x" }))).rejects.toThrow();
    expect(await (await planGet(new Request("http://localhost/api/v1/iqac/plan?year=2019"))).json()).toMatchObject({ plan: null, targets: [] });
  });
});

describe("what an audit or a review found, and what was done (NAAC-32)", () => {
  afterEach(clearPlan);
  const finding = (activityId: string, more: Partial<QualityActionSave> = {}) => goalOf({ activityId, title: "ZZ no course files", dueOn: "2027-01-14", ...more });

  it("an audit is entered with its period, auditors and grade; its finding goes to the person named, who says what was done with a paper, and the desk closes it", async () => {
    await as("iqac", "IQAC");
    const auditForm = { kind: "AUDIT_ACADEMIC", title: "ZZ academic audit", at: "2026-11-20", departmentId: ids.CSE!, from: "2025-06-01", to: "2026-05-31", auditors: "ZZ Dr A, ZZ College\nZZ Dr B", grade: "B+", covers: "Criteria 2 and 3" };
    expect(await saveAuditAction(FORM_IDLE, form({ ...auditForm, to: "2025-05-31" }))).toMatchObject({ ok: false, field: "to" });
    expect(await saveAuditAction(FORM_IDLE, form({ ...auditForm, at: "2026-12-16" }))).toMatchObject({ ok: false, field: "at" });
    expect(await saveAuditAction(FORM_IDLE, form(auditForm))).toMatchObject({ ok: true });
    expect(await saveAuditAction(FORM_IDLE, form(auditForm))).toMatchObject({ ok: true, message: "It stands so already" });
    const audit = (await planNow()).reviews[0]!;
    expect(audit).toMatchObject({ kind: "AUDIT_ACADEMIC", departmentName: "ZZ Computing", audit: { from: "2025-06-01", to: "2026-05-31", auditors: ["ZZ Dr A, ZZ College", "ZZ Dr B"], grade: "B+", covers: "Criteria 2 and 3" } });
    expect(await saveQualityActionAction(FORM_IDLE, form({ activityId: audit.id, title: "ZZ no course files", departmentId: ids.CSE!, ownerMembershipId: await memberIdOf("teacher"), dueOn: "2027-01-14" }))).toMatchObject({ ok: true, message: "The finding is saved" });

    await as("teacher", "FACULTY");
    const [mine] = myActionsSchema.parse(await (await myActionsDoor()).json()).items;
    expect(mine).toMatchObject({ source: "AUDIT", of: "ZZ academic audit", title: "ZZ no course files", daysLeft: 30, action: "" });
    for (const said of ["ZZ no course files", "Found by: ZZ academic audit", "30 days left", "Say what was done"]) expect(cardOf(await html(MyPointsPage), "my-actions")).toContain(said);
    expect(await reportMyActionAction(FORM_IDLE, form({ actionId: mine!.id, lastAction: "", action: "ZZ files made for six courses", paper: await picture() }))).toMatchObject({ ok: true });
    expect((await call(reportDoor as never, { action: "ZZ other words", lastAction: "" }, { actionId: mine!.id })).status).toBe(409);
    expect((await heard("iqac", "qualityPlan.")).map((n) => n.title)).toEqual(["Something was done about a goal or a finding"]);

    await as("iqac", "IQAC");
    const row = (await planNow()).reviews[0]!.findings[0]!;
    expect(row).toMatchObject({ action: "ZZ files made for six courses", closedOn: null, fileId: expect.any(String) });
    const done = { actionId: row.id, version: row.version, step: "close", action: row.action, closedOn: "2026-12-15" };
    expect(await finishQualityActionAction(FORM_IDLE, form({ ...done, closedOn: "2026-12-16" }))).toMatchObject({ ok: false, field: "closedOn" });
    expect(await finishQualityActionAction(FORM_IDLE, form({ ...done, action: "" }))).toMatchObject({ ok: false, field: "action" });
    // Closing with no day is not taken for keeping it open.
    expect(await finishQualityActionAction(FORM_IDLE, form({ ...done, closedOn: "" }))).toMatchObject({ ok: false, field: "closedOn" });
    expect(await finishQualityActionAction(FORM_IDLE, form(done))).toMatchObject({ ok: true, message: "Closed" });
    expect((await planNow()).reviews[0]!.findings[0]).toMatchObject({ closedOn: "2026-12-15", daysLeft: null });
    await as("teacher", "FACULTY");
    expect((await call(reportDoor as never, { action: "ZZ once more", lastAction: row.action }, { actionId: row.id })).status).toBe(409);
    expect(cardOf(await html(MyPointsPage), "my-actions")).toContain("Closed on 15 Dec 2026");
    const log = JSON.stringify(await db.auditLog.findMany({ where: { schoolId: ids.college!, action: { startsWith: "quality." } }, select: { meta: true } }));
    expect(log).not.toMatch(/course files|six courses/);
  });

  it("nobody writes on a finding that names another, and the paper opens to the person named now", async () => {
    const iqac = await as("iqac", "IQAC");
    const { id: auditId } = await saveAudit(iqac, auditOf());
    const { id } = await saveQualityAction(iqac, finding(auditId, { ownerMembershipId: await memberIdOf("teacher") }));
    await as("teacher", "FACULTY");
    await reportMyActionAction(FORM_IDLE, form({ actionId: id, lastAction: "", action: "ZZ done", paper: await picture() }));
    const head = await as("head", "PRINCIPAL");
    expect((await call(reportDoor as never, { action: "ZZ mine now", lastAction: "ZZ done" }, { actionId: id })).status).toBe(404);
    expect(await finishQualityActionAction(FORM_IDLE, form({ actionId: id, version: "x", step: "save", action: "ZZ x y" }))).toMatchObject({ ok: false });
    expect(head.role).toBe("PRINCIPAL");
    const { fileId, version } = (await planNow()).reviews[0]!.findings[0]!;
    await aHead("hodOther", "MGT");
    const other = await db.membership.create({ data: { userId: ids.lawAdmin!, schoolId: ids.college!, role: "ACCOUNTS", status: "ACTIVE" }, select: { id: true } });
    const reader = await as("lawAdmin", "ACCOUNTS");
    expect((await authorizeFileRead(fileId!, reader)).allowed).toBe(false);
    await saveQualityAction(await as("iqac", "IQAC"), finding(auditId, { id, version, ownerMembershipId: other.id }));
    expect((await authorizeFileRead(fileId!, await as("lawAdmin", "ACCOUNTS"))).allowed).toBe(true);
    await db.qualityAction.deleteMany({ where: { id } });
    await db.membership.delete({ where: { id: other.id } });
  });

  it("an audit with findings stays an audit on the register, the register's form keeps its auditors, and one that went leaves its findings to be read", async () => {
    const iqac = await as("iqac", "IQAC");
    const { id } = await saveAudit(iqac, auditOf());
    await saveQualityAction(iqac, finding(id));
    expect(await removeAuditAction(FORM_IDLE, form({ auditId: id }))).toMatchObject({ ok: false, message: expect.stringContaining("has findings") });
    await expect(removeActivity(iqac, id)).rejects.toMatchObject({ key: "qualityPlan.refuseHasFindings" });
    const row = (await listActivities(iqac)).items.find((x) => x.id === id)!;
    const sent = { title: "ZZ audit, renamed", at: "2026-11-20", participants: 0, staffParticipants: 0, theme: null, version: row.version! };
    await expect(updateActivity(iqac, id, { ...sent, kind: "SPORTS" } as never)).rejects.toMatchObject({ key: "qualityPlan.refuseKind" });
    await updateActivity(iqac, id, { ...sent, kind: "AUDIT_ACADEMIC" } as never);
    expect((await planNow()).reviews[0]).toMatchObject({ title: "ZZ audit, renamed", audit: { grade: "B+", auditors: ["ZZ Dr A, ZZ College"] } });
    // As a row deleted by hand would leave it.
    await db.activity.delete({ where: { id } });
    expect((await planNow()).loose).toMatchObject([{ title: "ZZ no course files", of: null, source: "AUDIT" }]);
    await as("iqac", "IQAC");
    expect(await html(PlanPage)).toContain("Findings of an audit no longer on the register");
  });

  it("the quality cell's own review stands on the plan's page alone: no register and no count holds it", async () => {
    const iqac = await as("iqac", "IQAC");
    const { id } = await saveAudit(iqac, auditOf({ kind: "QUALITY_REVIEW", title: "ZZ review of results" }));
    await saveAudit(iqac, auditOf());
    await saveQualityAction(iqac, finding(id));
    const plan = await planNow();
    expect(plan.reviews.map((r) => [r.kind, r.findings.map((f) => f.source)]).sort()).toEqual([["AUDIT_ACADEMIC", []], ["QUALITY_REVIEW", ["REVIEW"]]]);
    expect((await listActivities(iqac)).items.map((x) => x.kind)).toEqual(["AUDIT_ACADEMIC"]);
    await expect(updateActivity(iqac, id, { title: "ZZ x y", at: "2026-11-20", kind: "SPORTS", participants: 0, staffParticipants: 0, theme: null, version: "x" } as never)).rejects.toThrow();
    const figures = annualReportSchema.parse(await annualReport(await as("iqac", "IQAC"), { year: 2026 })).figures.find((f) => f.heading === "Events and publications")!;
    expect(figures.rows).toEqual([{ label: "Academic and administrative audit", value: "1" }]);
    expect([isReviewedKind("QUALITY_REVIEW"), isReviewedKind("SPORTS")]).toEqual([true, false]);
  });

  it("reminds the person 30, 7 and 1 days before and the day after, and the desk from 7 days, or at once where nobody is named; what is said done only waits for the desk", async () => {
    const iqac = await as("iqac", "IQAC");
    const { id: auditId } = await saveAudit(iqac, auditOf());
    const teacher = await memberIdOf("teacher");
    await saveQualityAction(iqac, finding(auditId, { title: "ZZ named", ownerMembershipId: teacher }));
    await saveQualityAction(iqac, finding(auditId, { title: "ZZ nobodys" }));
    const { id: said } = await saveQualityAction(iqac, finding(auditId, { title: "ZZ said", ownerMembershipId: teacher }));
    await db.qualityAction.update({ where: { id: said }, data: { action: "ZZ done" } });
    await saveQualityAction(iqac, finding(auditId, { title: "ZZ closed", ownerMembershipId: teacher }));
    await db.qualityAction.updateMany({ where: { title: "ZZ closed", schoolId: ids.college! }, data: { closedOn: "2026-12-14" } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    const heardOn: Record<string, string[]> = { teacher: [], iqac: [], head: [] };
    for (let d = Date.parse("2026-12-13T06:00:00Z"); d < Date.parse("2027-01-20T00:00:00Z"); d += 86_400_000) {
      await remindApprovals(new Date(d), { schoolIds: [ids.college!] });
      for (const who of Object.keys(heardOn)) for (const n of await heard(who, "qualityPlan.")) heardOn[who]!.push(`${new Date(d).toISOString().slice(5, 10)} ${n.title.slice(3)} ${n.bodyKey!.split(".").pop()}`);
      await db.notification.deleteMany({ where: { userId: { in: users } } });
    }
    expect(heardOn.teacher).toEqual(["12-15 named remindSoon", "01-07 named remindSoon", "01-13 named remindSoon", "01-15 named remindEnded"]);
    expect(heardOn.iqac!.filter((x) => x.includes("nobodys"))).toEqual(["12-15 nobodys remindNobody", "01-07 nobodys remindNobody", "01-13 nobodys remindNobody", "01-15 nobodys remindEnded"]);
    expect(heardOn.iqac!.filter((x) => x.includes("said"))).toEqual(["01-07 said remindToClose", "01-13 said remindToClose", "01-15 said remindToClose"]);
    expect([heardOn.iqac!.filter((x) => x.includes("closed")), heardOn.head]).toEqual([[], []]);
  });

  it("when the person named leaves, an open finding is nobody's, a closed one keeps the name, and the desk is told", async () => {
    const leaver = await db.user.create({ data: { name: "ZZ Gap Rooms leaver two", email: `zz-gaprooms-leaver2-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } });
    users.push(leaver.id);
    const m = await db.membership.create({ data: { userId: leaver.id, schoolId: ids.college!, role: "FACULTY", status: "ACTIVE" }, select: { id: true } });
    const iqac = await as("iqac", "IQAC");
    await saveQualityAction(iqac, goalOf({ title: "ZZ open", ownerMembershipId: m.id }));
    const { id } = await saveQualityAction(iqac, goalOf({ title: "ZZ shut", ownerMembershipId: m.id }));
    await db.qualityAction.update({ where: { id }, data: { closedOn: "2026-12-01", action: "ZZ done" } });
    await writeStaffLeaving({ schoolId: ids.college!, membershipId: m.id, lastDay: "2026-12-15", reason: "RESIGNED", actorUserId: ids.admin! });
    expect((await planNow()).targets.map((x) => [x.title, x.ownerName, x.ownerGone])).toEqual([["ZZ open", null, false], ["ZZ shut", "ZZ Gap Rooms leaver two", true]]);
    expect((await heard("iqac", "qualityPlan.")).map((n) => n.title)).toEqual(["Nobody sees to a goal or a finding"]);
    await expect(saveQualityAction(iqac, goalOf({ title: "ZZ new", ownerMembershipId: m.id }))).rejects.toThrow();
  });
});

describe("the Development Committee's report of the year to 30 June (NAAC-31)", () => {
  const state = (region: string | null) => db.school.update({ where: { id: ids.college! }, data: { region } });
  afterEach(async () => {
    await clearPlan();
    await state(null);
  });
  const meetings = async (...rows: [string, string | null][]) => {
    const c = await db.committee.create({ data: { schoolId: ids.college!, kind: "CDC", name: "ZZ CDC" }, select: { id: true } });
    await db.committeeMeeting.createMany({ data: rows.map(([at, state]) => ({ schoolId: ids.college!, committeeId: c.id, at, state })) });
  };
  const now = async (year?: number) => developmentReportSchema.parse(await committeeReport(await as("iqac", "IQAC"), year === undefined ? {} : { year }));
  const words = (version: string, more: Record<string, string> = {}) => form({ year: "2025", version, "text.PLAN": "ZZ plan for five years", "text.BUDGET": "ZZ budget passed", "text.CALENDAR": "", "text.OTHER": "", sentOn: "", ...more });

  it("is asked in Maharashtra of a college under a public university, of no college of agriculture or medicine alone, and is not known without a State", () => {
    expect([underCommitteeAct("Maharashtra", ["ENGINEERING"]), underCommitteeAct(" maharashtra ", []), underCommitteeAct("Maharashtra", ["AGRICULTURE"]), underCommitteeAct("Maharashtra", ["HEALTH_SCIENCES", "ARTS"]), underCommitteeAct("Goa", ["ARTS"]), underCommitteeAct(null, ["ARTS"])]).toEqual([true, true, false, true, false, false]);
  });

  it("counts the meetings held from 1 July to 30 June, says how many are missing, and is written under the Act's own tasks", async () => {
    await state("Maharashtra");
    await meetings(["2025-06-30", null], ["2025-07-01", null], ["2026-01-10", null], ["2026-02-10", "CALLED_OFF"], ["2026-06-30", null], ["2026-07-01", null]);
    const v = await now();
    expect(v).toMatchObject({ asked: true, year: 2025, from: "2025-07-01", to: "2026-06-30", over: true, meetings: ["2025-07-01", "2026-01-10", "2026-06-30"], sentOn: null });
    expect(await html(CommitteePage)).toContain("Meetings held in this year: 3. The Act asks for 4 at least.");
    expect(await saveCommitteeReportAction(FORM_IDLE, words(v.version))).toMatchObject({ ok: true, message: "The report is saved" });
    expect(await saveCommitteeReportAction(FORM_IDLE, words(v.version, { "text.PLAN": "ZZ x" }))).toMatchObject({ ok: false, message: expect.stringContaining("Somebody changed this") });
    // A meeting of a day to come is not one held, and this year's report cannot be marked sent yet.
    await meetings(["2026-12-15", null], ["2026-12-16", null]);
    expect(await now(2026)).toMatchObject({ over: false, meetings: ["2026-07-01", "2026-12-15"] });
    await state(null);
    expect((await now()).asked).toBeNull();
    expect(await html(CommitteePage)).toContain("State is not entered");
  });

  it("once it is marked sent its words stay until the day is taken off, and the day is never before 30 June", async () => {
    const v = await now(2025);
    expect(await saveCommitteeReportAction(FORM_IDLE, words(v.version, { sentOn: "2026-06-29" }))).toMatchObject({ ok: false, field: "sentOn" });
    expect(await saveCommitteeReportAction(FORM_IDLE, words(v.version, { sentOn: "2026-12-16" }))).toMatchObject({ ok: false, field: "sentOn" });
    expect(await saveCommitteeReportAction(FORM_IDLE, words(v.version, { sentOn: "2026-07-10", "text.PLAN": "", "text.BUDGET": "" }))).toMatchObject({ ok: false, message: "Write the report before you mark it sent." });
    expect(await saveCommitteeReportAction(FORM_IDLE, words(v.version, { sentOn: "2026-06-30" }))).toMatchObject({ ok: true, message: "The report is marked sent" });
    const sent = await now(2025);
    expect(await saveCommitteeReportAction(FORM_IDLE, words(sent.version, { sentOn: "2026-06-30", "text.PLAN": "ZZ other" }))).toMatchObject({ ok: false, message: expect.stringContaining("marked sent, so its words stay") });
    expect(await saveCommitteeReportAction(FORM_IDLE, words(sent.version))).toMatchObject({ ok: true });
    expect(await now(2025)).toMatchObject({ sentOn: null, text: { PLAN: "ZZ plan for five years" } });
    const { version } = await now(2025);
    await as("head", "PRINCIPAL");
    expect(await saveCommitteeReportAction(FORM_IDLE, words(version, { "text.PLAN": "ZZ mine" }))).toMatchObject({ ok: false });
  });

  it("the office, the principal and the coordinator hear 90 days before where a meeting is missing, 30 days before, and after 30 June until it is sent; outside Maharashtra nobody does", async () => {
    const run = async (from: string, to: string) => {
      const out: string[] = [];
      for (let d = Date.parse(`${from}T06:00:00Z`); d <= Date.parse(`${to}T06:00:00Z`); d += 86_400_000) {
        await remindApprovals(new Date(d), { schoolIds: [ids.college!] });
        for (const who of ["head", "iqac", "admin", "teacher"]) for (const n of await heard(who, "qualityPlan.")) out.push(`${new Date(d).toISOString().slice(0, 10)} ${who} ${n.bodyKey!.split(".").pop()} ${/so far: (\d)|in the year: (\d)/.exec(n.body)?.slice(1).find(Boolean)}`);
        await db.notification.deleteMany({ where: { userId: { in: users } } });
      }
      return out;
    };
    await state("Goa");
    expect(await run("2027-05-30", "2027-06-02")).toEqual([]);
    await state("Maharashtra");
    await meetings(["2026-07-10", null], ["2026-10-01", null], ["2027-01-05", null]);
    expect(await run("2027-03-30", "2027-04-03")).toEqual(["head", "iqac", "admin"].map((who) => `2027-04-01 ${who} remindCommitteeSoon 3`));
    await meetings(["2027-04-20", null]);
    expect(await run("2027-05-29", "2027-07-03")).toEqual([...["head", "iqac", "admin"].map((who) => `2027-05-31 ${who} remindCommitteeSoon 4`), ...["head", "iqac", "admin"].map((who) => `2027-07-01 ${who} remindCommitteeEnded 4`)]);
    // Four met before the ninetieth day: nothing to say then. And a report that is sent is not asked for.
    await db.auditLog.deleteMany({ where: { schoolId: ids.college!, action: "approval.remind" } });
    expect(await run("2027-04-21", "2027-04-22")).toEqual([]);
    await db.filingWorksheet.create({ data: { schoolId: ids.college!, kind: "COMMITTEE_REPORT", year: 2026, departmentId: "", itemsJson: JSON.stringify({ text: { PLAN: "ZZ" }, sentOn: "2027-07-01" }), updatedByUserId: ids.admin! } });
    expect(await run("2027-07-02", "2027-07-02")).toEqual([]);
  });
});

describe("the annual report from the departments' parts (MONEY-29)", () => {
  beforeAll(async () => {
    vi.useRealTimers();
    await aHead("hod", "CSE");
    await aHead("hodOther", "MGT");
  });
  afterEach(clearPlan);
  const report = async (year?: number) => annualReportSchema.parse(await annualReport(await as("iqac", "IQAC"), year === undefined ? {} : { year }));
  const mine = async (who = "hod") => departmentReportSchema.parse(await departmentReport(await as(who, "HOD"), { year: 2025 }));
  const ask = async (more: Record<string, string> = {}) => saveAnnualReportAction(FORM_IDLE, form({ year: "2025", version: (await report(2025)).version, partsDueOn: "2027-01-14", foreword: "ZZ a good year", ...more }));
  const part = async (send: "1" | "", text = "ZZ we taught forty lectures", more: Record<string, string> = {}) => {
    const { version } = (await mine()).parts[0]!;
    return saveAnnualPartAction(FORM_IDLE, form({ year: "2025", departmentId: ids.CSE!, version, text, send, ...more }));
  };

  it("the day is told to every head at once; a head's draft is read by nobody else, and once it is sent it stands in the report and in the paper", async () => {
    expect(await ask({ partsDueOn: "2026-12-14" })).toMatchObject({ ok: false, field: "partsDueOn" });
    expect(await ask()).toMatchObject({ ok: true, message: "The report is saved, and 2 heads are told" });
    expect(await ask({ foreword: "ZZ a very good year" })).toMatchObject({ ok: true, message: "The report is saved" });
    expect((await heard("hod", "qualityPlan.")).map((n) => [n.title, n.url])).toEqual([["Your department's part of the annual report, 2025-26", "/hod/annual-report?year=2025"]]);
    // The report still open is the one a head and the desk are shown first.
    expect([(await report()).year, (await mine()).parts.map((p) => p.departmentName)]).toEqual([2025, ["ZZ Computing"]]);
    expect(await part("", "ZZ half a word")).toMatchObject({ ok: true, message: "The part is kept as a draft" });
    expect((await report()).parts.find((p) => p.departmentId === ids.CSE)).toMatchObject({ text: "", started: true, sentOn: null, canWrite: false });
    expect(await html(AnnualPage)).not.toContain("ZZ half a word");
    await as("hod", "HOD");
    expect(await html(DepartmentReportPage)).toContain("ZZ half a word");
    expect(await part("1", "  ")).toMatchObject({ ok: false, field: "text", message: "Write the department's part before you send it." });
    expect(await part("1")).toMatchObject({ ok: true, message: "The part is sent" });
    expect(await part("1", "ZZ we taught fifty lectures")).toMatchObject({ ok: true });
    expect((await heard("iqac", "qualityPlan.")).map((n) => n.title)).toEqual(["ZZ Computing has sent its part"]);
    const pdf = await paperOf((await annualReportFile(await as("iqac", "IQAC"), { year: 2025 })).pdf);
    for (const said of ["ZZ a very good year", "ZZ we taught fifty lectures", "Departments whose part has not been received", "ZZ Management; ZZ Mechanical", "Final-year results"]) expect(pdf).toContain(said);
  });

  it("the year's money stands in the report as the accounts pages add it up, and is not recorded where the college has no such year", async () => {
    const money = async () => (await report(2025)).figures.find((f) => f.heading === "Money")!;
    expect(await money()).toMatchObject({ rows: [], notes: ["Not recorded"] });
    const year = await db.academicYear.create({ data: { schoolId: ids.college!, name: "ZZ 2025-26", startDate: new Date("2025-07-01"), endDate: new Date("2026-06-30") }, select: { id: true } });
    const run = await db.payrollRun.create({ data: { schoolId: ids.college!, month: "2025-09", status: "LOCKED", grossPaise: 5_000_000, employerPaise: 400_000 }, select: { id: true } });
    try {
      const said = Object.fromEntries((await money()).rows.map((r) => [r.label, r.value]));
      expect(said).toMatchObject({ "Salaries, with the employer's share": formatPaise(5_400_000, "en"), "Fees paid by families": "Not recorded", Purchases: "Not recorded" });
    } finally {
      await db.payrollRun.delete({ where: { id: run.id } });
      await db.academicYear.delete({ where: { id: year.id } });
    }
  });

  it("a head writes for no other department, the desk only where there is no head, and nobody once the report is closed", async () => {
    await ask();
    await as("hod", "HOD");
    const other = (await mine("hodOther")).parts[0]!;
    await as("hod", "HOD");
    expect((await call(partDoor as never, { year: 2025, departmentId: ids.MGT, text: "ZZ not my own part", version: other.version })).status).toBe(404);
    await as("iqac", "IQAC");
    expect((await call(partDoor as never, { year: 2025, departmentId: ids.MGT, text: "ZZ not my own part", version: other.version })).status).toBe(409);
    const headless = (await report(2025)).parts.find((p) => p.departmentId === ids.MECH)!;
    expect([headless.headName, headless.canWrite]).toEqual([null, true]);
    const written = await call(partDoor as never, { year: 2025, departmentId: ids.MECH, text: "ZZ the desk wrote this", send: true, version: headless.version });
    expect([written.status, (await written.json()).sentOn]).toEqual([200, "2026-12-15"]);
    expect(await closeAnnualReportAction(FORM_IDLE, form({ year: "2025", closed: "1" }))).toMatchObject({ ok: true });
    expect(await part("1")).toMatchObject({ ok: false, message: expect.stringContaining("annual report is closed") });
    expect((await mine()).parts[0]!.canWrite).toBe(false);
    expect(await ask({ foreword: "ZZ late words" })).toMatchObject({ ok: false });
    await as("head", "PRINCIPAL");
    expect(await closeAnnualReportAction(FORM_IDLE, form({ year: "2025", closed: "" }))).toMatchObject({ ok: false });
    await as("iqac", "IQAC");
    expect(await closeAnnualReportAction(FORM_IDLE, form({ year: "2025", closed: "" }))).toMatchObject({ ok: true });
    expect(await part("1")).toMatchObject({ ok: true });
  });

  it("the figures are the year's own from 1 June to 31 May, a goal's target beside what was reached, and nothing recorded is never nought", async () => {
    const figures = async (year: number) => new Map((await report(year)).figures.map((f) => [f.heading, f]));
    const bare = await figures(2025);
    expect([bare.get("Events and publications"), bare.get("Money"), bare.get("Final-year results")]).toEqual([{ heading: "Events and publications", rows: [], notes: ["Not recorded"] }, { heading: "Money", rows: [], notes: ["Not recorded"] }, { heading: "Final-year results", rows: [], notes: ["Not recorded"] }]);
    const event = (title: string, at: string) => db.activity.create({ data: { schoolId: ids.college!, kind: "SPORTS", title, at, createdByUserId: ids.admin! } });
    for (const [title, at] of [["ZZ day", "2025-05-31"], ["ZZ day", "2025-06-01"], ["zz  Day", "2025-06-01"], ["ZZ last", "2026-05-31"], ["ZZ next", "2026-06-01"]] as const) await event(title, at);
    await as("iqac", "IQAC");
    await saveDevelopmentPlanAction(FORM_IDLE, form({ year: "2024", toYear: "2026", vision: "", mission: "", approvedOn: "" }));
    await saveQualityAction(await as("iqac", "IQAC"), goalOf({ year: 2024, targets: { unit: "%", start: null, years: [{ year: 2025, target: 50, reached: 47.5 }, { year: 2026, target: 60, reached: null }] } }));
    const year = await figures(2025);
    expect(year.get("Events and publications")!.rows.map((r) => r.value)).toEqual(["2"]);
    expect(year.get("Goals of the development plan")!.rows).toEqual([{ label: "ZZ more placed", value: "Target 50 %, reached 47.5 %" }]);
    expect((await figures(2026)).get("Goals of the development plan")!.rows[0]!.value).toBe("Target 60 %, what was reached is not recorded");
    expect(resultFigures({ appeared: 4, passed: 3, heldBack: 0 }, t).rows.map((r) => r.value)).toEqual(["4", "Not shown"]);
    expect(resultFigures({ appeared: 5, passed: 4, heldBack: 1 }, t)).toMatchObject({ rows: [{ value: "5" }, { value: "4 (80%)" }], notes: ["One result is held back, and left out here."] });
  });

  it("a head reads the own department's goals and findings and no other's, and reminders go to a head whose part is not sent", async () => {
    const iqac = await as("iqac", "IQAC");
    await saveQualityAction(iqac, goalOf({ title: "ZZ of CSE", departmentId: ids.CSE! }));
    await saveQualityAction(iqac, goalOf({ title: "ZZ of MGT", departmentId: ids.MGT! }));
    expect((await mine()).actions.map((a) => a.title)).toEqual(["ZZ of CSE"]);
    expect(await actionsOfDepartments(ids.college!, [])).toEqual([]);
    await ask();
    await part("1");
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    const out: string[] = [];
    for (let d = Date.parse("2027-01-05T06:00:00Z"); d < Date.parse("2027-01-20T00:00:00Z"); d += 86_400_000) {
      await remindApprovals(new Date(d), { schoolIds: [ids.college!] });
      for (const who of ["hod", "hodOther", "iqac"]) for (const n of await heard(who, "qualityPlan.")) out.push(`${new Date(d).toISOString().slice(5, 10)} ${who} ${n.bodyKey!.split(".").pop()}`);
      await db.notification.deleteMany({ where: { userId: { in: users } } });
    }
    expect(out).toEqual(["01-07 hodOther remindPartSoon", "01-07 iqac remindPartsNoHead", "01-13 hodOther remindPartSoon", "01-13 iqac remindPartsNoHead", "01-15 hodOther remindPartEnded", "01-15 iqac remindPartsEnded"]);
  });
});
