import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@/components";
import { FacultyRecordsScreen } from "@/screens/iqac/faculty-records";
import { Person } from "@/screens/staff/person";
import { StaffAttendance } from "@/screens/staff/staff-attendance";
import { StaffRecord } from "@/screens/staff/staff-record";
import { MyAttendance } from "@/screens/teacher/my-attendance";
import { json, me, mountStaff } from "./staff-harness";

/**
 * A college's staff record and staff clock on the phone (gap review of 22 December 2026): the two records' joining days
 * (STAFF-05), part-time, a person's own starting time and duty on a closed day (STAFF-07), the added subjects
 * (COUNCIL-17), and the sentence on a leaver's pay (STAFF-3).
 */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

const at = (kind: "COLLEGE" | "SCHOOL", role: Parameters<typeof me>[0]) => ({ me: { ...me(role), institutionKind: kind, modules: ["IQAC"] } });
const BLANK = { staffNumber: null, designation: null, qualification: null, joinedOnKey: "2016-06-01", birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null };

describe("the staff record (STAFF-05, COUNCIL-17)", () => {
  const PATH = "/api/v1/admin/people/m2/staff-record";
  const mount = (kind: "COLLEGE" | "SCHOOL", extra: object) => {
    mockRouter.params = { membershipId: "m2" };
    return mountStaff(<ToastProvider><StaffRecord /></ToastProvider>, "ADMIN", { [`GET ${PATH}`]: () => json({ membershipId: "m2", name: "ZZ Dr Rao", role: "FACULTY", canEdit: true, record: BLANK, ...extra }), [`POST ${PATH}`]: () => json({ ok: true }) }, at(kind, "ADMIN"));
  };

  it("a college is offered its added subjects, reads what the faculty record says and that the days differ, and sends no starting time", async () => {
    const { calls } = await mount("COLLEGE", { facultyRecord: { designation: "ASSISTANT_PROFESSOR", joinedOn: "2018-06-01" } });
    await fireEvent.press(await screen.findByRole("radio", { name: "Foundations of education" }));
    expect(screen.getByText(/^The faculty record, which the returns read, says: Assistant professor · .*2018/)).toBeTruthy();
    expect(screen.getByText(/^The two records give different joining days\./)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls().find((c) => c.line === `POST ${PATH}`)?.body).toMatchObject({ appointedSubject: "FOUNDATIONS_OF_EDUCATION", joinedOnKey: "2016-06-01" }));
    // The phone does not ask it, so it does not say it: the server keeps what stands.
    expect(calls().find((c) => c.line === `POST ${PATH}`)?.body).not.toHaveProperty("checkInMinute");
  });

  it("a school's list is as it was", async () => {
    await mount("SCHOOL", {});
    await screen.findByRole("radio", { name: "Mathematics" });
    expect(screen.queryByRole("radio", { name: "Foundations of education" })).toBeNull();
  });
});

it("a part-time teacher is shown as part-time, not as visiting (STAFF-05)", async () => {
  const item = { membershipId: "m2", name: "ZZ Guest", designation: "ASSISTANT_PROFESSOR", appointment: "VISITING", appointmentExact: "PART_TIME", highestQualification: "PG", netSetQualified: false, joinedOn: "2024-06-03", experienceYears: 2.5, experienceBeforeYears: 0, apiScoreInputs: { teaching: 0, research: 0, service: 0 }, panLast4: null, apaarFacultyId: null, departmentId: null, apiScore: 0, role: "FACULTY", fdps: 0, publications: 0, complete: true };
  await mountStaff(<FacultyRecordsScreen />, "IQAC", { "GET /api/v1/iqac/faculty-records": () => json({ canEdit: false, items: [item], ratio: { students: 0, fullTime: 0, value: null } }) }, at("COLLEGE", "IQAC"));
  expect(await screen.findByText(/Part-time/)).toBeTruthy();
  expect(screen.queryByText(/Visiting/)).toBeNull();
});

describe("own starting time and duty (STAFF-07)", () => {
  const counts = { present: 1, late: 0, halfDay: 0, absent: 0, onLeave: 0, unmarked: 0, workingDays: 1, workingDaysInMonth: 25, percent: 100, dutyDays: 2 };

  it("the person's own page names their own start, and on a closed day offers the check-in and says what it is", async () => {
    let done = false;
    const today = () => ({ dateKey: "2026-11-08", status: done ? "PRESENT" : null, source: done ? "SELF" : null, onLeave: false, checkedInAt: done ? "2026-11-08T13:00:00.000Z" : null, note: null, closed: true, ...(done ? { duty: true, lastOutAt: "2026-11-08T16:00:00.000Z" } : {}) });
    await mountStaff(<ToastProvider><MyAttendance /></ToastProvider>, "WARDEN", {
      "GET /api/v1/staff/attendance/me": () => json({ month: "2026-11", previousMonth: "2026-10", nextMonth: null, today: "2026-11-08", todayStatus: done ? "PRESENT" : null, canCheckIn: !done, checkInMinute: 540, ownCheckInMinute: 780, lateGraceMinutes: 10, summary: counts, days: [today()] }),
      "POST /api/v1/staff/attendance/check-in": () => {
        done = true;
        return json({ ok: true, status: "PRESENT", checkedInAt: "2026-11-08T13:00:00.000Z", late: false, duty: true });
      },
    }, at("COLLEGE", "WARDEN"));
    expect(await screen.findByText(/13:00 · Late after 13:10$/)).toBeTruthy();
    expect(screen.getByText(/^The college is closed today\. If you are on duty, check in/)).toBeTruthy();
    expect(screen.getByText("Duty on closed days: 2")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "I'm in" }));
    expect(await screen.findByText(/^Checked in\. The college is closed today, so it is kept as duty\./)).toBeTruthy();
    expect(await screen.findByText(/Closed · On duty · .* · last out /)).toBeTruthy();
  });

  it("the office's register names the start, the duty and the last one out", async () => {
    const row = { membershipId: "m1", name: "ZZ Warden", role: "WARDEN", avatarKey: null, status: "PRESENT", source: "SELF", onLeave: false, checkedInAt: "2026-11-08T13:00:00.000Z", note: null, duty: true, lastOutAt: "2026-11-08T16:00:00.000Z", ownCheckInMinute: 780 };
    await mountStaff(<ToastProvider><StaffAttendance /></ToastProvider>, "ADMIN", {
      "GET /api/v1/office/staff-attendance": () => json({ dateKey: "2026-11-08", today: "2026-11-08", closed: true, closedName: null, checkInMinute: 540, lateGraceMinutes: 10, rows: [row], counts: { total: 1, present: 1, late: 0, halfDay: 0, absent: 0, onLeave: 0, unmarked: 0 } }),
    }, at("COLLEGE", "ADMIN"));
    expect(await screen.findByText(/starts 13:00 · On duty · .*last out /)).toBeTruthy();
  });
});

describe("what a leaver is paid, and whom the rule reaches (STAFF-3)", () => {
  const LAW = /By law, somebody who resigns or is dismissed is paid in full within two working days; an institution of the Government is outside this rule\./;
  const mount = (government?: boolean) => {
    mockRouter.params = { membershipId: "m2", name: "ZZ Clerk", role: "ACCOUNTS" };
    const row = { membershipId: "m2", role: "ACCOUNTS", status: "ACTIVE", name: "ZZ Clerk", preferredName: null, email: null, avatarKey: null, birthdateKey: null, studentCode: null, title: null, subjects: [], joinedAt: "2026-06-01T00:00:00.000Z", leftAt: null, suspendedAt: null, suspendedReason: null, enrolledIn: [], teaches: [], staffRecord: null, schoolRecord: null, scheduledDeparture: null, pendingParentInvites: [] };
    return mountStaff(<ToastProvider><Person /></ToastProvider>, "ADMIN", {
      "GET /api/v1/admin/people": () => json({ members: [row], total: 1, page: 1, pages: 1, pageSize: 50, classes: [], roleCounts: [], suspendedCount: 0, leftCount: 0, ...(government === undefined ? {} : { government }), filters: { q: "", role: null, status: "ACTIVE", classId: null, sort: "name" } }),
    }, at("COLLEGE", "ADMIN"));
  };

  it("is said with whom it leaves out, also by a server that does not say whose the institution is", async () => {
    await mount();
    expect(await screen.findByText(LAW)).toBeTruthy();
  });

  it("is not said at an institution of the Government", async () => {
    await mount(true);
    await screen.findByText(/^Their last working day and why/);
    expect(screen.queryByText(/two working days/)).toBeNull();
  });
});
