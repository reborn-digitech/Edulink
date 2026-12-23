import { Linking } from "react-native";
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { staffLeaveSchema, staffRecordViewSchema, type RoleCode } from "@edulink/contracts";
import { ToastProvider } from "@/components";
import { AdminHome } from "@/screens/staff/admin-home";
import { CertificateIssue } from "@/screens/staff/certificate-issue";
import { LeaveDesk } from "@/screens/staff/leave";
import { OfficeAcademicsScreen, OfficeAdmissionsScreen, OfficeAlumniScreen, OfficeTransportScreen } from "@/screens/staff/office-college";
import { People } from "@/screens/staff/people";
import { PrincipalHome } from "@/screens/staff/principal-home";
import { StaffAttendance } from "@/screens/staff/staff-attendance";
import { StaffRecord } from "@/screens/staff/staff-record";
import { TeacherLeave } from "@/screens/teacher/leave";
import { CertificateView } from "@/screens/shared/certificate";
import { json, me, mountStaff, type Answers } from "./staff-harness";

/** The office's and the principal's phone, as a reader who walked the pages saw them (December 2026). */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

const at = (role: RoleCode, kind: "COLLEGE" | "SCHOOL") => ({ me: { ...me(role), institutionKind: kind, modules: ["ACADEMICS", "ADMISSIONS", "ALUMNI", "HOSTEL", "TRANSPORT"] } });
const PUPIL = "czz000000000000000pupil1";
const CERT = "czz00000000000000000cert1";

beforeEach(() => {
  mockRouter.push.mockClear();
  mockRouter.params = {};
});

describe("People (OFP-1)", () => {
  const DIRECTORY = { members: [], total: 0, page: 1, pages: 1, pageSize: 50, classes: [], roleCounts: [{ role: "FACULTY", count: 4 }], suspendedCount: 0, leftCount: 0, filters: { q: "", role: null, status: "ACTIVE", classId: null, sort: "name" } };
  const chips = () => screen.getAllByRole("radio").map((r) => String(r.props.accessibilityLabel));

  it("a college's office finds its faculty, heads, accounts and warden by a chip each, and has no chip for teachers", async () => {
    const { calls } = await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": () => json(DIRECTORY) }, at("ADMIN", "COLLEGE"));
    await fireEvent.press(await screen.findByRole("radio", { name: "Faculty" }));
    await waitFor(() => expect(calls().some((c) => c.line.includes("/api/v1/admin/people") && c.line.includes("role=FACULTY"))).toBe(true));
    expect(chips()).toEqual(expect.arrayContaining(["Heads of department", "Accounts staff", "Wardens", "Alumni", "Support staff", "Students"]));
    expect(chips()).not.toContain("Teachers");
  });

  it("a school's chips are as they were", async () => {
    await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": () => json(DIRECTORY) }, at("ADMIN", "SCHOOL"));
    await screen.findByRole("radio", { name: "Teachers" });
    expect(chips().slice(0, 5)).toEqual(["Everyone", "Teachers", "Students", "Admins", "Principals"]);
    expect(chips()).not.toContain("Faculty");
  });
});

describe("Issue a certificate (OFP-2, OFP-7, OFP-21)", () => {
  const LAYOUT = { showLogo: true, showAddress: true, useBrandColour: false, signatureLeft: "Office", signatureRight: "Principal", footerNote: null, paper: "A4" };
  const template = (id: string, kind: string, name: string) => ({ id, kind, name, locale: "en", title: name, intro: "", rows: [], outro: "", layout: LAYOUT, serialPrefix: kind, active: true, issuedCount: 0, updatedAt: "2026-09-01T05:00:00.000Z" });
  const answers = (): Answers => ({
    "GET /api/v1/office/certificate-requests": () => json({ items: [], pending: 0 }),
    "GET /api/v1/office/certificate-templates": () => json({ templates: [template("czz0000000000000000tpl01", "BONAFIDE", "ZZ Bonafide"), template("czz0000000000000000tpl02", "APPOINTMENT", "ZZ Letter of appointment")], presets: [], placeholders: [] }),
    [`GET /api/v1/office/pupil-records/${PUPIL}`]: () => json({ studentMembershipId: PUPIL, studentName: "ZZ Asha", className: "ZZ 5A", studentCode: null, birthdate: null, record: null, missing: [], missingForFiling: [], complete: true, canEdit: true, penEditable: true, penChange: null }),
    "POST /api/v1/office/certificates": () => json({ error: "ZZ The student still has papers to pass: 1.", code: "BAD_REQUEST" }, 422),
  });
  const page = <ToastProvider><CertificateIssue /></ToastProvider>;

  it("offers no letter of appointment for a student", async () => {
    mockRouter.params = { membershipId: PUPIL };
    await mountStaff(page, "ADMIN", answers(), at("ADMIN", "COLLEGE"));
    await screen.findByRole("radio", { name: "ZZ Bonafide · English" });
    expect(screen.queryByRole("radio", { name: /Letter of appointment/ })).toBeNull();
  });

  it("stands a refusal beside the button that was pressed, under the last field", async () => {
    mockRouter.params = { membershipId: PUPIL };
    const { toJSON } = await mountStaff(page, "ADMIN", answers(), at("ADMIN", "COLLEGE"));
    await fireEvent.press(await screen.findByRole("radio", { name: "ZZ Bonafide · English" }));
    await fireEvent.press(screen.getByRole("button", { name: "Issue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ZZ The student still has papers to pass: 1.");
    const drawn = drawnWords(toJSON());
    expect(drawn.indexOf("ZZ The student still has papers")).toBeGreaterThan(drawn.indexOf("Remark"));
  });

  it.each([["COLLEGE", "Choose a student", "Student records"], ["SCHOOL", "Choose a pupil", "Pupil records"]] as const)("with nobody chosen, a %s is asked to choose, not told that the roll is empty", async (kind, words, records) => {
    await mountStaff(page, "ADMIN", answers(), at("ADMIN", kind));
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByText("No pupils yet")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: records }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/pupil-records");
  });

  it("the issued paper names what the record lacks in words (OFP-6)", async () => {
    mockRouter.params = { id: CERT };
    const cert = { id: CERT, kind: "TC", locale: "en", serial: "TC/1", title: "ZZ Transfer", intro: "", rows: [], outro: "", layout: LAYOUT, purpose: null, remark: null, studentMembershipId: PUPIL, studentName: "ZZ Asha", className: "ZZ 5A", school: { name: "ZZ College", code: "ZZ", logoPath: null, addressLine: null, city: null, region: null, postalCode: null, contactPhone: null, contactEmail: null, brandPrimary: null }, code: "ZZQ7-K2M9", issuedAt: "2026-09-18T05:00:00.000Z", issuedByName: "ZZ Head", revokedAt: null, revokedReason: null, missing: ["pupil.fatherName", "record.reason", "issue.remark"], canRevoke: true };
    await mountStaff(<ToastProvider><CertificateView /></ToastProvider>, "ADMIN", { [`GET /api/v1/shared/certificates/${CERT}`]: () => json(cert) }, at("ADMIN", "COLLEGE"));
    expect(await screen.findByText(/^The record has nothing for: Father's name, Reason for leaving, Remark typed at issue\./)).toBeTruthy();
  });
});

describe("the homes of a college's office and principal", () => {
  const FILINGS = { identity: { udiseCode: null, board: null, affiliationNumber: null, district: null, block: null, medium: null, managementType: null, state: null, city: null, postalCode: null }, identityMissing: ["udiseCode", "board", "medium"], pupils: { total: 12, ready: 0, missing: {}, withoutLocalName: 0 }, staff: { total: 0, ready: 0, missing: {} }, grades: [], academicYearName: null };
  const ADMIN = {
    school: { name: "ZZ College", code: "ZZ-1", timezone: "Asia/Kolkata", todayKey: "2026-12-22" }, academicYear: null, runningTerm: null, nextUp: null,
    checklist: { done: 0, total: 0, complete: true, steps: [] },
    counts: { teachers: 0, faculty: 6, students: 12, classes: 5, pendingInvites: 0, registersTakenToday: 0, examSeries: 0, examSeriesPublished: 0, reportCardsPublished: 0 },
    attendanceTakenPercent: null, staffingGap: { slots: 0, classes: 0 }, jobStory: { attention: false, entries: [] },
  };
  const HEAD = { span: 30, window: { fromDateKey: "2026-11-23", toDateKey: "2026-12-22" }, summary: { pupils: 0, classes: 0, attendancePercent: null, registersMissingToday: 0, pendingLeave: 1, concerns: 0 }, academicYear: null, runningTerm: null, concerns: [], classes: [], reviews: [] };
  const GLANCE = {
    school: { name: "ZZ College", affiliatingUniversity: null }, today: "2026-12-22", term: null, faculty: null, fees: null, scholarships: null, hostel: null, grievances: null, incidentsOpen: null, predictor: null, lectures: [],
    approvals: [{ key: "concession", count: 2, href: "/accounts/concessions" }, { key: "lateRegistration", count: 1, href: "/admin/academics/registration" }],
  };
  const answers = (): Answers => ({
    "GET /api/v1/admin/overview": () => json(ADMIN),
    "GET /api/v1/staff/principal/overview": () => json(HEAD),
    "GET /api/v1/principal/college": () => json(GLANCE),
    "GET /api/v1/office/filings": () => json(FILINGS),
    "GET /api/v1/office/admissions/cycles": () => json({ error: "That is not offered at this kind of institution.", code: "NOT_FOUND" }, 404),
  });

  it("the office's counts faculty and students (OFP-8)", async () => {
    await mountStaff(<AdminHome />, "ADMIN", answers(), at("ADMIN", "COLLEGE"));
    expect(await screen.findByText("6 Faculty · 12 Students")).toBeTruthy();
    expect(screen.queryByText(/0 teachers/)).toBeNull();
  });

  it.each([["ADMIN", <AdminHome key="a" />], ["PRINCIPAL", <PrincipalHome key="p" />]] as const)("%s: a college's home asks for no UDISE+ field (OFP-18)", async (role, home) => {
    const { calls } = await mountStaff(home, role, answers(), at(role, "COLLEGE"));
    await waitFor(() => expect(calls().some((c) => /office\/pen-changes/.test(c.line))).toBe(true));
    expect(calls().filter((c) => /office\/filings/.test(c.line))).toEqual([]);
    expect(screen.queryByText("Filings")).toBeNull();
  });

  it.each([["ADMIN", <AdminHome key="a" />], ["PRINCIPAL", <PrincipalHome key="p" />]] as const)("%s: a college's home does not ask for a school's admission cycles, and a school's does (OFP-4)", async (role, home) => {
    const cycles = (calls: () => { line: string }[]) => calls().filter((c) => /admissions\/cycles/.test(c.line)).length;
    const school = await mountStaff(home, role, answers(), at(role, "SCHOOL"));
    await waitFor(() => expect(cycles(school.calls)).toBe(1));
    const college = await mountStaff(home, role, answers(), at(role, "COLLEGE"));
    await waitFor(() => expect(college.calls().some((c) => /office\/pen-changes/.test(c.line))).toBe(true));
    expect(cycles(college.calls)).toBe(0);
  });

  it("the principal's opens a queue on the phone's own screen where it has one, and on the web only where it has none (OFP-3)", async () => {
    const web = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await mountStaff(<PrincipalHome />, "PRINCIPAL", answers(), at("PRINCIPAL", "COLLEGE"));
    await fireEvent.press(await screen.findByRole("button", { name: /Fee concessions above the office's limit/ }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/concessions" });
    expect(web).not.toHaveBeenCalled();
    // The one row still marked as the web's is the one the phone has no screen for.
    expect(screen.getAllByText("Open on the web")).toHaveLength(1);
    await fireEvent.press(screen.getByRole("button", { name: /asked by the office/ }));
    expect(web).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/academics\/registration$/));
    web.mockRestore();
  });

  it("a grace proposal and a shared payroll run open on the web, where they are decided and read (OFP-3)", async () => {
    const web = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await mountStaff(<PrincipalHome />, "PRINCIPAL", { ...answers(), "GET /api/v1/principal/college": () => json({ ...GLANCE, approvals: [{ key: "grace", count: 2, href: "/exam-cell" }, { key: "payroll", count: 2, href: "/admin/payroll" }] }) }, at("PRINCIPAL", "COLLEGE"));
    await fireEvent.press(await screen.findByRole("button", { name: /Grace-mark proposals/ }));
    await fireEvent.press(screen.getByRole("button", { name: /Payroll runs shared/ }));
    expect(web.mock.calls.map(([url]) => String(url).replace(/^https?:\/\/[^/]+/, ""))).toEqual(["/exam-cell", "/admin/payroll"]);
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(screen.getAllByText("Open on the web")).toHaveLength(2);
    web.mockRestore();
  });

  it("one late registration is counted as one (OFP-19)", async () => {
    await mountStaff(<PrincipalHome />, "PRINCIPAL", answers(), at("PRINCIPAL", "COLLEGE"));
    await screen.findByText("Waiting for your word");
    expect(screen.queryByText(/1 late registrations/)).toBeNull();
    expect(screen.getByText("Late registrations asked by the office: 1")).toBeTruthy();
  });

  it("the row of leave requests promises cover at a school and not at a college (OFP-9)", async () => {
    await mountStaff(<PrincipalHome />, "PRINCIPAL", answers(), at("PRINCIPAL", "SCHOOL"));
    await screen.findByText("1 leave request waiting");
    expect(screen.getByText("Approving arranges cover for the attendance they mark")).toBeTruthy();
    await mountStaff(<PrincipalHome />, "PRINCIPAL", answers(), at("PRINCIPAL", "COLLEGE"));
    await screen.findByText("1 leave request waiting");
    expect(screen.queryByText(/Approving arranges cover/)).toBeNull();
  });
});

describe("leave (OFP-9, OFP-10, OFP-19)", () => {
  const row = { kind: "CASUAL", fromDateKey: "2027-01-04", toDateKey: "2027-01-15", applicantName: "ZZ Dr Rao", applicantMembershipId: "m5", nominatedName: null };
  const DESK = {
    pending: [{ ...row, id: "l1", status: "PENDING", reason: "ZZ a wedding", decisionNote: null, decidedByName: null, decidedAt: null, balance: { entitlement: null, used: 1, pending: 0, remaining: null, yearName: null }, dutyClasses: 0, suggestions: { lessonCount: 0, candidates: [], groups: [], lectureCount: 2, lectures: [] } }],
    decided: [{ ...row, id: "l0", status: "APPROVED", decidedByName: "ZZ Dr Kelkar", decidedAt: "2026-12-22T08:00:00.000Z" }],
    staff: [{ membershipId: "m2", name: "ZZ Dr Iyer" }],
  };

  it.each([
    ["asks once who covers", () => expect(screen.getAllByText("Who covers their classes")).toHaveLength(1)],
    ["says who decided", () => expect(screen.getByText(/ · Decided by ZZ Dr Kelkar$/)).toBeTruthy()],
    ["counts one day as a day", () => expect(screen.getByText("No entitlement on file · 1 day approved this year")).toBeTruthy()],
  ])("the desk %s", async (_, holds) => {
    await mountStaff(<LeaveDesk />, "PRINCIPAL", { "GET /api/v1/admin/leave": () => json(DESK) }, at("PRINCIPAL", "COLLEGE"));
    await screen.findByText("ZZ a wedding");
    holds();
  });

  it("a teacher at a college is not promised that cover arranges itself; at a school the sentence is as it was", async () => {
    const mine = staffLeaveSchema.parse({ today: "2026-12-22", balance: { entitlement: null, used: 1, pending: 0, remaining: null, yearName: null }, requests: [], staff: [], decidedBy: "PRINCIPAL" });
    await mountStaff(<TeacherLeave />, "FACULTY", { "GET /api/v1/staff/leave": () => json(mine) }, at("FACULTY", "COLLEGE"));
    expect(await screen.findByText(/the head of department or the office names who takes each lecture you miss/)).toBeTruthy();
    expect(screen.queryByText(/covered automatically/)).toBeNull();
    expect(await screen.findByText("No entitlement set — 1 day approved this year")).toBeTruthy();
    await mountStaff(<TeacherLeave />, "TEACHER", { "GET /api/v1/staff/leave": () => json(mine) }, at("TEACHER", "SCHOOL"));
    expect(await screen.findByText(/your attendance duties are covered automatically/)).toBeTruthy();
  });
});

describe("the staff register (OFP-11, OFP-12)", () => {
  const PATH = "/api/v1/office/staff-attendance";
  const counts = { present: 12, late: 0, halfDay: 0, absent: 0, onLeave: 10, unmarked: 3, workingDays: 25, workingDaysInMonth: 25, percent: 100, overWorkingDays: { daysIn: 12, workingDays: 25, unmarked: 3, percent: 48 } };

  const open = () => mountStaff(<ToastProvider><StaffAttendance /></ToastProvider>, "ADMIN", {
      // As lib/staff-attendance.ts answers on a day of the week the institution never teaches: closed, with an empty name.
      [`GET ${PATH}`]: () => json({ dateKey: "2026-12-20", today: "2026-12-22", closed: true, closedName: "", checkInMinute: 540, lateGraceMinutes: 15, rows: [], counts: { total: 0, present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0, unmarked: 0 } }),
      [`GET ${PATH}/month`]: () => json({ month: "2026-11", previousMonth: "2026-10", nextMonth: "2026-12", workingDays: 25, councilMinimum: 75, rows: [{ membershipId: "m1", name: "ZZ Dr Medic", role: "FACULTY", ...counts }] }),
    }, at("ADMIN", "COLLEGE"));

  it("names a weekly closed day (OFP-12)", async () => {
    await open();
    expect(await screen.findByText("Closed: Sunday")).toBeTruthy();
  });

  it("ties the month's figure to each name in a sentence (OFP-11)", async () => {
    await open();
    await fireEvent.press(await screen.findByRole("tab", { name: "This month" }));
    expect(await screen.findByText("The figure at the right is the days in, out of all working days.")).toBeTruthy();
    expect(screen.queryByText("In, of working days")).toBeNull();
  });
});

describe("the office's reads of a college (OFP-16, OFP-19, OFP-20)", () => {
  it("terms print their days as every other day is printed", async () => {
    await mountStaff(<OfficeAcademicsScreen />, "ADMIN", { "GET /api/v1/academics/structure": () => json({ settings: { loadMinHours: 8, loadMaxHours: 20, studentsPerFaculty: 20, menteesPerMentor: 25 }, departments: [], programmes: [], programmeOutcomes: [], schemes: [], courses: [], terms: [{ id: "c3aaaaaaaaaaaaaaaaaaaaaa", name: "ZZ Odd", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2026-11-30", registrationOpensOn: "2026-06-15", registrationClosesOn: "2026-07-15", registrationOpen: false }], rooms: [], divisions: [], periods: [], faculty: [], canEdit: true }) }, at("ADMIN", "COLLEGE"));
    expect(await screen.findByText(/2026-27 · 01\/07\/2026.*30\/11\/2026/)).toBeTruthy();
    expect(screen.queryByText(/2026-07-01/)).toBeNull();
    // The empty list of departments above has not failed either.
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  it.each([
    ["admission rounds", <OfficeAdmissionsScreen key="a" />, "GET /api/v1/college/admissions/rounds", { rounds: [] }],
    ["alumni", <OfficeAlumniScreen key="b" />, "GET /api/v1/admin/alumni", { feedMode: "READ", batches: [], alumni: [], notes: [] }],
    ["routes", <OfficeTransportScreen key="d" />, "GET /api/v1/admin/transport", { todayKey: "2026-10-10", settings: { showDriverToParents: false }, routes: [], buses: [], assignments: [], drivers: [], feeHeads: [], canEdit: true }],
  ] as const)("an empty list of %s offers to refresh, not to try again", async (_, page, line, body) => {
    const { calls } = await mountStaff(page, "ADMIN", { [line]: () => json(body) }, at("ADMIN", "COLLEGE"));
    await fireEvent.press(await screen.findByRole("button", { name: "Refresh" }));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await waitFor(() => expect(calls().filter((c) => c.line === line)).toHaveLength(2));
  });

  it.each([[1, "1 mentor · 0 paused"], [2, "2 mentors · 0 paused"]])("counts %i of the alumni's mentors rightly", async (mentors, words) => {
    await mountStaff(<OfficeAlumniScreen />, "ADMIN", { "GET /api/v1/admin/alumni": () => json({ feedMode: "READ", batches: [{ year: 2024, count: 30, listed: 12 }], alumni: [], found: 30, mentors, muted: 0, notes: [] }) }, at("ADMIN", "COLLEGE"));
    expect(await screen.findByText(words)).toBeTruthy();
  });
});

/** The drawn tree as text, for the order things stand in; an icon's element is a circular object, so only words and names are kept. */
function drawnWords(node: unknown): string {
  if (typeof node === "string") return `${node}\n`;
  if (Array.isArray(node)) return node.map(drawnWords).join("");
  const el = node as { props?: { accessibilityLabel?: string }; children?: unknown[] } | null;
  return el ? `${el.props?.accessibilityLabel ?? ""}\n${drawnWords(el.children ?? [])}` : "";
}

describe("a member of staff's record (OFP-23)", () => {
  const PATH = "/api/v1/admin/people/m2/staff-record";
  const FIELDS = ["staffNumber", "designation", "qualification", "joinedOnKey", "birthdateKey", "serviceJoinedOnKey", "leaveDaysPerYear", "gender", "socialCategory", "academicQualification", "professionalQualification", "appointmentType", "appointedSubject"];
  const VIEW = staffRecordViewSchema.parse({ membershipId: "m2", name: "ZZ Teacher", role: "TEACHER", canEdit: true, record: Object.fromEntries(FIELDS.map((k) => [k, null])) });
  const page = <ToastProvider><StaffRecord /></ToastProvider>;
  /** A field's error is drawn inside the field, so what follows the label and comes before the next label is that field's. */
  const between = (drawn: string, from: string, to: string) => drawn.slice(drawn.indexOf(from), drawn.lastIndexOf(to));

  beforeEach(() => void (mockRouter.params = { membershipId: "m2" }));

  it("a month that is not one is said at its own field, before anything is sent", async () => {
    const { calls, toJSON } = await mountStaff(page, "ADMIN", { [`GET ${PATH}`]: () => json(VIEW) }, at("ADMIN", "COLLEGE"));
    await fireEvent.changeText(await screen.findByLabelText("Joined the college on"), "2019-13-01");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(screen.getAllByText("That is not a real date.")).toHaveLength(1);
    expect(between(drawnWords(toJSON()), "Joined the college on", "Date of birth")).toContain("That is not a real date.");
    expect(calls().some((c) => c.line.startsWith("POST"))).toBe(false);
  });

  it("a refusal that names its field stands at that field, and not a second time at the foot", async () => {
    const { toJSON } = await mountStaff(page, "ADMIN", { [`GET ${PATH}`]: () => json(VIEW), [`POST ${PATH}`]: () => json({ error: "That date is in the future.", code: "BAD_REQUEST", issues: { joinedOnKey: "That date is in the future." } }, 422) }, at("ADMIN", "COLLEGE"));
    await fireEvent.changeText(await screen.findByLabelText("Joined the college on"), "2099-01-01");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findAllByText("That date is in the future.")).toHaveLength(1);
    expect(between(drawnWords(toJSON()), "Joined the college on", "Date of birth")).toContain("That date is in the future.");
    expect(screen.getByLabelText("Joined the college on")).toHaveDisplayValue("2099-01-01");
  });
});
