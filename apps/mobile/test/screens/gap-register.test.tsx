import { screen } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { FacultyHomeScreen } from "@/screens/academics/faculty";
import { PracticalsScreen } from "@/screens/college/duty-desks";
import { json, me, mountStaff } from "./staff-harness";

/**
 * A laboratory hour whose batches have teachers of their own (ACAD-15, 29 December 2026): whoever takes a batch of a
 * colleague's course finds it on their day and in their week, and records that batch's practicals alone.
 */
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (tag: string) => `c${tag.toLowerCase().padEnd(24, "0")}`;
const meAs = (role: RoleCode) => ({ ...me(role), modules: ["ACADEMICS"], institutionKind: "COLLEGE", streams: ["ENGINEERING"] });
const term = { id: id("zzterm1"), name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };

it("ACAD-15: the batch is named on the day, and the week holds the hour of a colleague's course", async () => {
  const lab = { offeringId: id("zzoffering1"), startMinute: 600, endMinute: 710, kind: "LAB", courseCode: "OSLAB", courseName: "ZZ Operating systems laboratory", divisionName: "ZZ A", labBatchName: "B" };
  const home = { name: "ZZ Neha", departmentName: "ZZ Computing", term, today: { dateKey: "2026-10-05", closed: false, lectures: [{ ...lab, lectureId: id("zzlecture1"), dateKey: "2026-10-05", roomName: "ZZ Lab 1", registered: 2, marked: 0, substitute: false }] }, offerings: [], hours: 2, settings: { loadMinHours: 4, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20 }, mentoringGroups: 0, toModerate: [] };
  const cell = { ...lab, slotId: id("zzslot1"), weekday: 4, periodId: id("zzperiod1"), periodName: "P1", roomName: "ZZ Lab 2", facultyName: "ZZ Neha" };
  await mountStaff(<FacultyHomeScreen />, "FACULTY", { "GET /api/v1/academics/faculty-home": () => json(home), "GET /api/v1/academics/timetable": () => json({ termId: term.id, termName: term.name, weekdays: [1, 2, 3, 4, 5], periods: [], cells: [cell] }) }, { me: meAs("FACULTY") });
  expect(await screen.findByText(/ZZ A · Batch B · ZZ Lab 1/)).toBeTruthy();
  expect(await screen.findByText("My week")).toBeTruthy();
  expect(screen.getByText(/^Thursday · 10:00/)).toBeTruthy();
  expect(screen.getByText(/^OSLAB · .*ZZ A · Batch B · ZZ Lab 2$/)).toBeTruthy();
});

it("ACAD-15: the practical form lists only the batch the teacher takes", async () => {
  const student = (n: number, name: string, batchName: string) => ({ studentMembershipId: id(`zzstu${n}`), name, rollNumber: n, batchName });
  const sheet = { offerings: [{ offeringId: id("zzoff1"), courseCode: "OSLAB", courseName: "ZZ Laboratory", divisionName: "ZZ A", facultyName: "ZZ Ravi", practicalHours: 2, mine: false }], offeringId: id("zzoff1"), students: [student(1, "ZZ Asha", "A"), student(2, "ZZ Bilal", "B")], records: [], canWrite: true, canSign: false, writeFor: [id("zzstu2")] };
  await mountStaff(<PracticalsScreen />, "FACULTY", { "GET /api/v1/stream-records/practicals": () => json(sheet) }, { me: meAs("FACULTY") });
  expect(await screen.findByLabelText("Marks for ZZ Bilal")).toBeTruthy();
  expect(screen.queryByLabelText("Marks for ZZ Asha")).toBeNull();
});
