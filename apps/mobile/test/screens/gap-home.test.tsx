/** A college student's and their guardian's first screens (22 Dec 2026): EXTRA-P01 and EXTRA-P10 on the phone. */
import { screen, waitFor } from "@testing-library/react-native";
import { calls, child, HEADER, ID, ME_PARENT, ME_STUDENT, mockParams, mockRouter, renderFamily, press } from "./family-helpers";
import { FamilyAttendance } from "@/screens/family/attendance";
import { ParentHome } from "@/screens/family/parent-home";
import { StudentHome } from "@/screens/family/student-home";
import { FamilyTimetable } from "@/screens/family/timetable";
import { StudentMoneyScreen } from "@/screens/college-office/money";
import { CollegeExamsScreen } from "@/screens/exams/mine";
import { FamilyHostelScreen } from "@/screens/hostel/family";

const NONE = { counts: { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 }, total: 0, percent: null, recent: [] };
const cuid = (n: number) => `c${String(n).padStart(24, "0")}`;
const COURSES = [["ACC201", "Accountancy", 540, "Room 12"], ["ECO202", "Economics", 600, "Room 14"], ["LAW203", "Company Law", 660, "Room 16"]] as const;
const LECTURES = COURSES.map(([courseCode, courseName, startMinute, roomName], i) => ({ slotId: cuid(i + 1), offeringId: cuid(i + 11), weekday: 1, periodId: cuid(i + 21), kind: "LECTURE", courseCode, courseName, divisionName: null, facultyName: "ZZ Faculty", roomName, startMinute, endMinute: startMinute + 50, mark: "PRESENT" }));
const ACCOUNTANCY = { offeringId: cuid(11), courseCode: "ACC201", courseName: "Accountancy", held: 50, attended: 41, percent: 82, threshold: 75, remaining: 20, canMiss: 6, condoned: false, eligible: true };
const COLLEGE = { termName: "ZZ Odd", lectures: LECTURES, attendance: [ACCOUNTANCY], nextExam: { courseCode: "ECO202", courseName: "Economics", sessionName: "ZZ Winter", dateKey: "2026-09-17", startMinute: 660, roomName: "Hall 1" } };
const STUDENT = { welcome: null, name: "ZZ Asha", avatarKey: null, today: "2026-09-07", className: null, todayStatus: null, streak: 0, attendance: NONE, closedToday: false, closedName: null, lessonsToday: [], upcoming: [], examMarks: [], college: COLLEGE };
const CHILDREN = { children: [child(ID.child, "ZZ Asha")] };
const PARENT = { ...CHILDREN, child: { ...HEADER, schoolName: "ZZ College", gradeLevel: null }, left: false, today: "2026-09-07", todayRecord: null, attendance: NONE, streak: 0, averagePercent: null, scoredCount: 0, recentGrades: [], closedToday: false, closedName: null, lessonsToday: [], upcoming: [], threads: [], awaitingConsent: [], examMarks: [] };
const home = (overview: object) => ({ "/api/v1/family/children": () => CHILDREN, "/api/v1/family/overview": () => overview });

describe("EXTRA-P01: a college student's home on the phone", () => {
  it("shows today's lectures with rooms and the marks, attendance by course and the next examination, and no school day", async () => {
    await renderFamily(<StudentHome />, ME_STUDENT, { "/api/v1/family/student/overview": () => STUDENT });
    expect(await screen.findByText("Today's lectures")).toBeTruthy();
    expect(screen.getByText("09:00–09:50 · ACC201")).toBeTruthy();
    expect(screen.getByText(/Room 16/)).toBeTruthy();
    expect(screen.getAllByText(/Present$/)).toHaveLength(3);
    expect(screen.getByText("ACC201 · 82%")).toBeTruthy();
    expect(screen.getByText(/ECO202.*Hall 1/)).toBeTruthy();
    expect(screen.queryByText("Not yet")).toBeNull();
    expect(screen.queryByText("No lessons today.")).toBeNull();
    expect(screen.queryByText(/Your teacher hasn/)).toBeNull();
  });

  it("says the college is closed: a weekly closed day with no name left hanging, a holiday by its name", async () => {
    const shut = { ...STUDENT, closedToday: true, college: { ...COLLEGE, lectures: [] } };
    const { unmount } = await renderFamily(<StudentHome />, ME_STUDENT, { "/api/v1/family/student/overview": () => shut });
    expect(await screen.findByText("The college is closed today")).toBeTruthy();
    expect(screen.queryByText(/School is closed/)).toBeNull();
    await unmount();
    await renderFamily(<StudentHome />, ME_STUDENT, { "/api/v1/family/student/overview": () => ({ ...shut, closedName: "ZZ Founders" }) });
    expect(await screen.findByText("The college is closed today · ZZ Founders")).toBeTruthy();
  });

  it("a minor's guardian reads the same", async () => {
    await renderFamily(<ParentHome />, ME_PARENT, home({ ...PARENT, college: COLLEGE }));
    expect(await screen.findByText("09:00–09:50 · ACC201")).toBeTruthy();
    expect(screen.getByText("ACC201 · 82%")).toBeTruthy();
    expect(screen.queryByText("Not marked yet today")).toBeNull();
    expect(screen.queryByText("No lessons today.")).toBeNull();
  });

  it("lists the extra classes and those not held over the coming days, a seminar by its own name (ACAD-14)", async () => {
    const extra = { lectureId: cuid(51), dateKey: "2026-09-13", startMinute: 600, endMinute: 660, courseCode: "ACC201", courseName: "Accountancy", classKind: "SEMINAR", roomName: "Room 12", held: true };
    const changes = [extra, { ...extra, lectureId: cuid(52), dateKey: "2026-09-14", courseCode: "ECO202", courseName: "Economics", classKind: "LECTURE", held: false }];
    await renderFamily(<StudentHome />, ME_STUDENT, { "/api/v1/family/student/overview": () => ({ ...STUDENT, college: { ...COLLEGE, changes } }) });
    expect(await screen.findByText("Changes to your classes")).toBeTruthy();
    expect(screen.getByText("Extra class · ACC201")).toBeTruthy();
    expect(screen.getByText(/10:00–11:00 · Accountancy · Seminar · Room 12/)).toBeTruthy();
    expect(screen.getByText("Not held · ECO202")).toBeTruthy();
  });

  it("the student's own attendance tab draws the courses, not an empty register", async () => {
    await renderFamily(<FamilyAttendance />, ME_STUDENT, { "/api/v1/family/student/overview": () => STUDENT });
    expect(await screen.findByText("ACC201 · 82%")).toBeTruthy();
    expect(screen.queryByText("No attendance recorded yet")).toBeNull();
  });
});

describe("EXTRA-P10: a college child's guardian on the phone", () => {
  it("the attendance tab draws the lecture figures: 82 per cent in Accountancy, and not that nothing is recorded", async () => {
    await renderFamily(<FamilyAttendance />, ME_PARENT, { "/api/v1/family/attendance": () => ({ ...CHILDREN, child: PARENT.child, month: "2026-09", thisMonth: "2026-09", previousMonth: "2026-08", nextMonth: null, summary: NONE, days: [], lectures: [ACCOUNTANCY] }) });
    expect(await screen.findByText("ACC201 · 82%")).toBeTruthy();
    expect(screen.queryByText("No attendance recorded yet")).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous month" })).toBeNull();
  });

  it("an adult's guardian reads what is shared, line by line, with the attendance; what is not shared says so", async () => {
    await renderFamily(<ParentHome />, ME_PARENT, home({ ...PARENT, shares: ["ATTENDANCE"], college: { ...COLLEGE, nextExam: null } }));
    expect(await screen.findByText("What ZZ Asha shares with you")).toBeTruthy();
    expect(screen.getAllByText("Shared")).toHaveLength(1);
    expect(screen.getAllByText("Not shared")).toHaveLength(5);
    expect(screen.getByText("ACC201 · 82%")).toBeTruthy();
    expect(screen.queryByText(/Homework average/)).toBeNull();
  });

  it("with nothing shared the home still opens and draws no figure", async () => {
    await renderFamily(<ParentHome />, ME_PARENT, home({ ...PARENT, shares: [] }));
    expect(await screen.findByText("What ZZ Asha shares with you")).toBeTruthy();
    expect(screen.getAllByText("Not shared")).toHaveLength(6);
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("a shared line opens its page on that student, not on the guardian's first child", async () => {
    const { unmount } = await renderFamily(<ParentHome />, ME_PARENT, home({ ...PARENT, shares: ["MONEY"] }));
    await press(await screen.findByText("Shared"));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/money", params: { child: PARENT.child.studentMembershipId } });
    await unmount();
    mockParams.child = PARENT.child.studentMembershipId;
    try {
      for (const [ui, door] of [[<StudentMoneyScreen key="m" />, "/api/v1/student/ledger"], [<CollegeExamsScreen key="e" />, "/api/v1/exam-cell/mine"], [<FamilyHostelScreen key="h" />, "/api/v1/family/hostel"]] as const) {
        const { fetch, unmount: close } = await renderFamily(ui, ME_PARENT, { "/api/v1/family/children": () => CHILDREN, [door]: () => ({}) });
        await waitFor(() => expect(calls(fetch, door)[0]?.url.searchParams.get("childId")).toBe(PARENT.child.studentMembershipId));
        await close();
      }
    } finally {
      delete mockParams.child;
    }
  });

  it("the week says it is the term's lectures, and names a practical and its batch", async () => {
    const slot = { id: cuid(1), classId: cuid(11), className: "", periodId: "p1", weekday: 2, subject: "ACC201 · Accountancy", room: "Room 12", teacherMembershipId: null, teacherName: "ZZ Faculty", coveringMembershipId: null, coveringName: null, uncovered: false, borrowed: false, lectureKind: "LAB", batchName: "A1" };
    const week = { child: null, children: [], today: "2026-09-07", weekOf: "2026-09-07", previous: "2026-08-31", next: "2026-09-14", isThisWeek: true, spansClasses: false, termName: "ZZ Odd", grid: { periods: [{ id: "p1", name: "P1", startMinute: 540, endMinute: 590, kind: "LESSON", position: 1 }], days: [{ weekday: 2, dateKey: "2026-09-08", closed: false, closedName: null, isToday: false }], slots: [slot] } };
    const { fetch } = await renderFamily(<FamilyTimetable />, ME_STUDENT, { "/api/v1/family/timetable": () => week });
    expect(await screen.findByText("ACC201 · Accountancy")).toBeTruthy();
    expect(screen.getByText("The lectures of the courses you are registered on this term.")).toBeTruthy();
    expect(screen.getByText(/A1/)).toBeTruthy();
    await press(screen.getByRole("button", { name: "Next →" }));
    await waitFor(() => expect(calls(fetch, "/api/v1/family/timetable")).toHaveLength(2));
  });
});
