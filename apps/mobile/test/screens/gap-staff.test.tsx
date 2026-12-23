import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { LeaveDesk } from "@/screens/staff/leave";
import { MultiChips } from "@/screens/staff/shared";
import { StaffAttendance } from "@/screens/staff/staff-attendance";
import { MyAttendance } from "@/screens/teacher/my-attendance";
import { LectureSubstitutionsScreen } from "@/screens/academics/substitutions";
import { ToastProvider } from "@/components";
import { json, mountStaff } from "./staff-harness";

/**
 * A college's staff on the phone (gap review of 22 December 2026): the leave desk says which lectures are missed
 * (EXTRA-P02), the lecture board shows who was suggested, and an attendance figure says what it is a percentage of (STAFF-08).
 */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

const IYER = "czz0000000000000000iy1";
const NAIR = "czz0000000000000000na1";
const LECTURE = "czz0000000000000000le1";
const REQUEST = {
  id: "l1",
  status: "PENDING",
  kind: "CASUAL",
  fromDateKey: "2026-12-29",
  toDateKey: "2026-12-30",
  reason: "ZZ reason",
  decisionNote: null,
  applicantName: "ZZ Dr Rao",
  applicantMembershipId: "m5",
  nominatedName: "ZZ Dr Iyer",
  nominatedMembershipId: IYER,
  decidedByName: null,
  decidedAt: null,
  balance: null,
  dutyClasses: 0,
  suggestions: {
    lessonCount: 5,
    candidates: [
      { membershipId: NAIR, name: "ZZ Dr Nair", clashes: 0, load: 0, teachesSubject: false },
      { membershipId: IYER, name: "ZZ Dr Iyer", clashes: 1, load: 1, teachesSubject: false },
    ],
    groups: [],
    lectureCount: 5,
    lectures: [{ dateKey: "2026-12-29", startMinute: 540, endMinute: 590, courseCode: "ANA", courseName: "ZZ Anatomy", divisionName: "ZZ FY A" }],
  },
};

describe("a lecturer's leave on the desk (EXTRA-P02)", () => {
  it("says how many lectures are missed, lists them, and sends the colleague chosen", async () => {
    const { calls } = await mountStaff(<LeaveDesk />, "PRINCIPAL", {
      "GET /api/v1/admin/leave": () => json({ pending: [REQUEST], decided: [], staff: [] }),
      "POST /api/v1/admin/leave/l1/decide": () => json({ ok: true, coversCreated: 0 }),
    });
    await screen.findByText("They have 5 lectures on the leave days. They suggested ZZ Dr Iyer.");
    expect(screen.queryByText(/no cover is needed/)).toBeNull();
    expect(screen.getByText(/ANA ZZ Anatomy · ZZ FY A$/)).toBeTruthy();
    expect(screen.getByText("The first 1 of 5 are listed.")).toBeTruthy();
    const chosen = screen.getByRole("radio", { name: "ZZ Dr Iyer — already teaching through 1 of 5 lessons" });
    expect(chosen).toBeChecked();
    expect(chosen).toBeEnabled();
    await fireEvent.press(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/admin/leave/l1/decide")?.body).toMatchObject({ decision: "APPROVED", coverMembershipId: IYER }));
  });

  it("the lecture board shows the suggestion and marks who teaches at that hour, last", async () => {
    await mountStaff(<LectureSubstitutionsScreen />, "HOD", {
      "GET /api/v1/academics/substitutions": () =>
        json({
          dateKey: "2026-12-29",
          lectures: [{ lectureId: LECTURE, courseCode: "ANA", courseName: "ZZ Anatomy", divisionName: null, startMinute: 540, endMinute: 590, facultyName: "ZZ Dr Rao", reason: "ON_LEAVE", substituteMembershipId: null, substituteName: null, suggestedMembershipId: IYER, suggestedName: "ZZ Dr Iyer", busyMembershipIds: [IYER] }],
          candidates: [{ membershipId: IYER, name: "ZZ Dr Iyer", departmentId: null, lectures: 1 }, { membershipId: NAIR, name: "ZZ Dr Nair", departmentId: null, lectures: 1 }],
        }),
    });
    await screen.findByText("Suggested on the leave request: ZZ Dr Iyer");
    expect(screen.getAllByRole("radio").map((r) => r.props.accessibilityLabel)).toEqual(["ZZ Dr Nair", "ZZ Dr Iyer · suggested · has a lecture at this hour"]);
  });
});

describe("what an attendance figure is a percentage of (STAFF-08)", () => {
  const counts = { present: 12, late: 0, halfDay: 0, absent: 0, onLeave: 10, unmarked: 3, workingDays: 25, workingDaysInMonth: 25, percent: 100, overWorkingDays: { daysIn: 12, workingDays: 25, unmarked: 3, percent: 48 } };
  const NOTE = /ask teachers for 75% of working days\. .* an unmarked day is not an absence\./;

  it("the office's month shows 48% of working days, with the unmarked days and the marked-days figure named", async () => {
    const PATH = "/api/v1/office/staff-attendance";
    await mountStaff(<ToastProvider><StaffAttendance /></ToastProvider>, "ADMIN", {
      [`GET ${PATH}`]: () => json({ dateKey: "2026-12-22", today: "2026-12-22", closed: false, closedName: null, checkInMinute: 540, lateGraceMinutes: 15, rows: [], counts: { total: 0, present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0, unmarked: 0 } }),
      [`GET ${PATH}/month`]: () => json({ month: "2026-11", previousMonth: "2026-10", nextMonth: "2026-12", workingDays: 25, councilMinimum: 75, rows: [{ membershipId: "m1", name: "ZZ Dr Medic", role: "FACULTY", ...counts }, { membershipId: "m2", name: "ZZ Clerk", role: "ACCOUNTS", ...counts, overWorkingDays: { daysIn: 10, workingDays: 25, unmarked: 0, percent: 40 } }] }),
    });
    await fireEvent.press(await screen.findByRole("tab", { name: "This month" }));
    expect(await screen.findByText("48%")).toBeTruthy();
    // The councils ask it of teachers, so the clerk's figure is not in the danger colour.
    const colour = (word: string) => StyleSheet.flatten(screen.getByText(word).props.style).color;
    expect(colour("40%")).not.toBe(colour("48%"));
    expect(screen.getAllByText(/Leave 10 · Unmarked 3 · In, of days marked 100%$/)).toHaveLength(2);
    expect(screen.getByText("The figure at the right is the days in, out of all working days.")).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it("the person's own page shows both figures", async () => {
    await mountStaff(<ToastProvider><MyAttendance /></ToastProvider>, "FACULTY", {
      "GET /api/v1/staff/attendance/me": () => json({ month: "2026-11", previousMonth: "2026-10", nextMonth: "2026-12", today: "2026-12-22", todayStatus: null, canCheckIn: false, checkInMinute: 540, lateGraceMinutes: 15, councilMinimum: 75, summary: counts, days: [] }),
    });
    expect(await screen.findByText("48%")).toBeTruthy();
    expect(screen.getByText("In, of working days")).toBeTruthy();
    expect(screen.getByText("In, of days marked")).toBeTruthy();
    expect(screen.getByText("Working days: 25. In: 12. Not marked: 3.")).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
  });
});

describe("a choice with a long name", () => {
  it("wraps inside its box, and the box inside the card", async () => {
    const long = "The officer in charge, the police station, Police, Entered by name";
    await mountStaff(<MultiChips label="Who was there" values={[]} options={[{ value: "a", label: long }]} onToggle={() => undefined} />, "PRINCIPAL", {});
    expect(StyleSheet.flatten((await screen.findByRole("checkbox", { name: long })).props.style)).toMatchObject({ maxWidth: "100%" });
    expect(StyleSheet.flatten(screen.getByText(long).props.style)).toMatchObject({ flexShrink: 1 });
  });
});
