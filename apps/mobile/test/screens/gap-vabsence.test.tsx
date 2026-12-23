/**
 * A college student's absence note on the phone (23 Dec 2026): the card speaks of the college and its lecturers, the
 * lecture register shows the note by the name (FAM-0), a college's empty week speaks of the college (FAM-16), and the
 * register writes its day as the rest of the app does (FAM-18). A school's words stay the school's.
 */
import { fireEvent, screen, within } from "@testing-library/react-native";
import { child, HEADER, ID, ME_PARENT, ME_STUDENT, press, renderFamily, SUMMARY } from "./family-helpers";
import { FamilyAttendance } from "@/screens/family/attendance";
import { FamilyTimetable } from "@/screens/family/timetable";
import { LectureScreen } from "@/screens/academics/lecture";
import { json, me, mountStaff } from "./staff-harness";

const cuid = (n: number) => `c${String(n).padStart(24, "0")}`;
const NONE = { counts: { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 }, total: 0, percent: null, recent: [] };
const OVERVIEW = { welcome: null, name: "ZZ Asha", avatarKey: null, today: "2026-09-07", className: null, todayStatus: null, streak: 0, attendance: NONE, closedToday: false, closedName: null, lessonsToday: [], upcoming: [], examMarks: [], college: { termName: "ZZ Odd", lectures: [], attendance: [], nextExam: null } };
const notes = (membershipId: string) => ({ studentMembershipId: membershipId, childName: "ZZ Asha", today: "2026-09-07", notes: [] });

describe("FAM-0: the card at a college", () => {
  it("tells a student that their lecturers see the note, and that the college has been told", async () => {
    await renderFamily(<FamilyAttendance />, ME_STUDENT, { "/api/v1/family/student/overview": () => OVERVIEW, "/api/v1/family/students/m-pupil/absence-notes": () => notes("m-pupil") });
    expect(await screen.findByText(/^Tell the college ahead of a day you will be away. Your lecturers see it on that day's registers/)).toBeTruthy();
    expect(screen.getByText("A note you file here shows on that day's lecture registers.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Day away"), "2026-09-08");
    expect(screen.getByLabelText("A line for the lecturers (optional)")).toBeTruthy();
    await press(screen.getAllByRole("button", { name: "Tell the college" })[1]!);
    expect(await screen.findByText("The college has been told.")).toBeTruthy();
    expect(within(screen.getByTestId("absence-notes")).queryByText(/school|teacher/i)).toBeNull();
  });

  it("tells a guardian the same, with no word of an absence notice a college does not send", async () => {
    const month = { children: [child(ID.child, "ZZ Asha")], child: HEADER, month: "2026-09", thisMonth: "2026-09", previousMonth: "2026-08", nextMonth: null, summary: SUMMARY, days: [], lectures: [] };
    await renderFamily(<FamilyAttendance />, ME_PARENT, { "/api/v1/family/attendance": () => month, [`/api/v1/family/students/${ID.child}/absence-notes`]: () => notes(ID.child) });
    expect(await screen.findByText(/^Tell the college ahead of a day ZZ Asha will be away/)).toBeTruthy();
    expect(within(screen.getByTestId("absence-notes")).queryByText(/school|teacher|notice/i)).toBeNull();
  });
});

describe("the lecture register", () => {
  const LECTURE = cuid(1);
  const lecture = { lectureId: LECTURE, offeringId: cuid(2), dateKey: "2026-12-23", startMinute: 540, endMinute: 590, kind: "LECTURE", courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: null, roomName: null, registered: 3, marked: 0, substitute: false };
  const entry = (n: number, name: string, more: object = {}) => ({ studentMembershipId: cuid(n), name, rollNumber: n, status: null, percent: 85, ...more });
  const entries = [
    entry(3, "ZZ Asha", { absenceNote: { reason: "ILLNESS", text: "ZZ At the dentist.", byFamily: false } }),
    entry(4, "ZZ Bela", { closed: { sentOn: "2026-12-23" }, absenceNote: { reason: "FAMILY", text: "", byFamily: true } }),
    entry(5, "ZZ Chirag"),
  ];
  const open = () => mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json({ lecture, threshold: 75, canMark: true, frozen: false, entries }) }, { me: { ...me("FACULTY"), modules: ["ACADEMICS"], institutionKind: "COLLEGE" } });

  it("FAM-0: shows a note filed for the day by the student's name, and leaves the mark to the lecturer", async () => {
    await open();
    expect(await screen.findByText("Absent — Illness, told by the student · “ZZ At the dentist.”")).toBeTruthy();
    expect(screen.getByText("Absent — Family matter, told by the family")).toBeTruthy();
    expect(screen.getAllByTestId("absence-note-line")).toHaveLength(2);
    for (const r of screen.getAllByRole("radio", { name: "Present" })) expect(r).toBeChecked();
  });

  it("FAM-18: writes the day as 23/12/2026", async () => {
    await open();
    expect(await screen.findByText("23/12/2026 · 09:00–09:50 · Lecture")).toBeTruthy();
  });
});

describe("FAM-16: a week with no lecture times set", () => {
  const week = (more: object) => ({ child: null, children: [], today: "2026-09-07", weekOf: "2026-09-07", previous: "2026-08-31", next: "2026-09-14", isThisWeek: true, spansClasses: false, grid: { periods: [], days: [], slots: [] }, ...more });
  const at = (body: object) => ({ "/api/v1/family/timetable": () => body });
  const COLLEGE = "The college has not set its lecture times yet.";

  it("speaks of the college to its student and to a guardian", async () => {
    const { unmount } = await renderFamily(<FamilyTimetable />, ME_STUDENT, at(week({ termName: null })));
    expect(await screen.findByText(COLLEGE)).toBeTruthy();
    await unmount();
    await renderFamily(<FamilyTimetable />, ME_PARENT, at(week({ termName: null, child: HEADER, children: [child(ID.child, "ZZ Asha")] })));
    expect(await screen.findByText(COLLEGE)).toBeTruthy();
  });

  it("keeps a school's words at a school", async () => {
    await renderFamily(<FamilyTimetable />, ME_STUDENT, at(week({})));
    expect(await screen.findByText("This school has not set its day up. Nothing to show until it does.")).toBeTruthy();
  });
});
