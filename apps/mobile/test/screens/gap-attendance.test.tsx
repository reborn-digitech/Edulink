import { screen } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { HodHomeScreen } from "@/screens/academics/hod";
import { FamilyAcademicsScreen } from "@/screens/academics/family";
import { FacultyHomeScreen } from "@/screens/academics/faculty";
import { StudentAcademicsScreen } from "@/screens/academics/student";
import { json, me, mountStaff } from "./staff-harness";

/**
 * Attendance and the shortage rules on the phone (22 December 2026): theory and practical each with its figure
 * (EXAM-06), a department's shortages counted by student (EXTRA-X14), and the Bar Council's rule beside a law
 * student's ask (EXAM-10).
 */
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (tag: string) => `c${tag.toLowerCase().padEnd(24, "0")}`;
const meAs = (role: RoleCode) => ({ ...me(role), modules: ["ACADEMICS"], institutionKind: "COLLEGE" });
const term = { id: id("zzterm1"), name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };

it("EXAM-06: a course whose council judges theory and practical apart shows both", async () => {
  const course = {
    offeringId: id("zzoffering1"), courseCode: "ANAT", courseName: "ZZ Anatomy", held: 20, attended: 11, percent: 55, threshold: 80, remaining: 5, canMiss: -4, condoned: false, eligible: false,
    parts: [{ kind: "THEORY", held: 40, attended: 36, percent: 90, threshold: 75, remaining: 10, canMiss: 8 }, { kind: "PRACTICAL", held: 20, attended: 11, percent: 55, threshold: 80, remaining: 5, canMiss: -4 }],
  };
  const parent = { ...meAs("PARENT"), active: { schoolId: null, role: "PARENT", membershipId: null }, contexts: [{ schoolId: null, schoolName: null, role: "PARENT" }] };
  await mountStaff(<FamilyAcademicsScreen />, "PARENT", { "GET /api/v1/academics/family": () => json({ children: [{ studentMembershipId: id("zzstudent2"), name: "ZZ Ananya" }], childId: id("zzstudent2"), allowed: true, attendance: [course] }) }, { me: parent });
  expect(await screen.findByText(/Theory: 36 of 40, 90%.*Practical: 11 of 20, 55%.*Below 80%/)).toBeTruthy();
});

it("EXTRA-X14 and EXAM-10: the head reads students and courses apart, and the Council's rule beside a law student's ask", async () => {
  await mountStaff(
    <HodHomeScreen />,
    "HOD",
    {
      "GET /api/v1/academics/hod-home": () => json({ department: { id: id("zzdept1"), code: "LAW", name: "ZZ Law" }, term, load: [], ratio: [], offerings: [], defaulters: 12, defaulterCourses: 60, condonationsWaiting: 1, mentoringGroups: 0, mentees: 0, resultsAvailable: false, projects: [] }),
      "GET /api/v1/academics/condonations": () => json({ canDecide: true, items: [{ id: id("zzcondonation1"), studentMembershipId: id("zzstudent2"), studentName: "ZZ Omkar", termId: term.id, termName: term.name, offeringId: id("zzoffering1"), courseCode: "CONT", ground: "MEDICAL", note: "ZZ Dengue", hasDocument: false, documentFileId: null, status: "ASKED", percent: 66, floor: 65, council: { subject: 65, overall: 70, overallPercent: 68, met: false }, createdAt: "2026-10-05T04:00:00.000Z", decidedAt: null, decisionNote: null }] }),
    },
    { me: meAs("HOD") },
  );
  expect(await screen.findByText("Courses they are short in, added together: 60")).toBeTruthy();
  expect(screen.getByText("12")).toBeTruthy();
  expect(await screen.findByText(/70% over all subjects together\. Over all subjects this student has 68%\. This student does not meet it, so nobody at the college can excuse the shortage\./)).toBeTruthy();
  // The owner, 22 December 2026: "No, stop it". The head can refuse, and has no Approve.
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.getByRole("button", { name: "Refuse" })).toBeTruthy();
});

it("EXAM-10: a moot court on a closed day is listed by its own name, to be marked", async () => {
  const moot = { lectureId: id("zzlecture1"), offeringId: id("zzoffering1"), dateKey: "2026-10-04", startMinute: 600, endMinute: 660, kind: "TUTORIAL", classKind: "MOOT_COURT", courseCode: "CONT", courseName: "ZZ Contract", divisionName: null, roomName: null, registered: 2, marked: 0, substitute: false };
  const home = { name: "ZZ Neha", departmentName: "ZZ Law", term, today: { dateKey: "2026-10-04", closed: true, lectures: [moot] }, offerings: [], hours: 0, settings: { loadMinHours: 4, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20 }, mentoringGroups: 0, toModerate: [] };
  await mountStaff(<FacultyHomeScreen />, "FACULTY", { "GET /api/v1/academics/faculty-home": () => json(home) }, { me: meAs("FACULTY") });
  expect(await screen.findByText(/^Moot court/)).toBeTruthy();
  expect(screen.queryByText("The college is closed today")).toBeNull();
});

it("ATTEND-3: a student in no batch reads whose practical each is", async () => {
  const cell = (n: number, batch: string) => ({ slotId: id(`zzslot${n}`), offeringId: id("zzoffering1"), courseCode: "CHEM", courseName: "ZZ Chemistry", weekday: 1, periodId: id(`zzperiod${n}`), periodName: `P${n}`, startMinute: 600 + n * 60, endMinute: 650 + n * 60, kind: "LAB", divisionName: "ZZ A", roomName: null, facultyName: null, labBatchName: batch });
  const today = [cell(1, "B1"), cell(2, "B2")];
  const registration = { studentMembershipId: id("zzstudent2"), name: "ZZ Ishaan", programme: { code: "BSC", name: "ZZ BSc", schemeName: "ZZ NEP", semester: 1, yearOfStudy: 1, divisionName: "ZZ A", rollNumber: 1, prn: null }, term, open: true, lateUntil: null, minCredits: 14, maxCredits: 26, chosenCredits: 0, offerings: [], exitPoints: [], creditsEarned: 0 };
  await mountStaff(<StudentAcademicsScreen />, "STUDENT", { "GET /api/v1/academics/mine": () => json({ registration, today, week: { termId: term.id, termName: term.name, weekdays: [1], periods: [], cells: [] }, attendance: [], condonations: [], marks: [], mentor: null }) }, { me: meAs("STUDENT") });
  expect(await screen.findByText(/Batch B1/)).toBeTruthy();
  expect(screen.getByText(/Batch B2/)).toBeTruthy();
});
