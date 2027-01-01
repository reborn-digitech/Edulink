/**
 * Mends of the second wave as walked by a teacher, on the phone: whom the yearly appraisal waits for, days as the phone
 * writes them, a day whose class was not held, one answer, and the two words that decide a claim for points.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { screen } from "@testing-library/react-native";
import { FacultyHomeScreen } from "@/screens/academics/faculty";
import { LectureScreen } from "@/screens/academics/lecture";
import { PointsDeskScreen } from "@/screens/academics/points";
import { CourseFeedbackScreen } from "@/screens/iqac/feedback";
import { YearlyAppraisalScreen } from "@/screens/shared/yearly-appraisal";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (tag: string) => `c${tag.padEnd(24, "0")}`;
const signed = { me: { ...me("FACULTY"), modules: ["ACADEMICS", "IQAC"], institutionKind: "COLLEGE" } };

const sheet = (stage: string) => ({
  id: id("zzsheet1"), version: "v1", yearLabel: "2026-27", form: "UGC_TEACHER", stage, opensOn: "2026-12-01", closesOn: "2027-01-31", roundClosed: false, left: false, name: "ZZ Neha", departmentName: "ZZ Physics",
  live: false, countedTo: "2026-12-25", teaching: [{ name: "PHY101 Optics · ZZ FY A", due: 13, held: 10 }, { name: "PHY101 Optics · ZZ FY B", due: 9, held: 9 }], leaveHalfDays: 0, papers: [], activities: [], figures: null, words: "", sentAt: "2026-12-26T06:00:00.000Z", returnedReason: null, feedback: null,
  head: null, reviewer: null, partsHidden: false, score: { parts: [{ code: "TEACHING", got: 19, of: 22, grade: "GOOD" }], total: null, outOf: null, grade: "GOOD" }, can: [], marksFrom: {},
});

describe("my yearly appraisal", () => {
  it.each([["SELF", "Now with: you"], ["HEAD", "Now with: the head of department"], ["REVIEWER", "Now with: the principal"], ["DONE", "Finished"]])("a sheet at %s says %s", async (stage, words) => {
    await mountStaff(<YearlyAppraisalScreen />, "FACULTY", { "GET /api/v1/appraisal-rounds/mine": () => json({ sheets: [sheet(stage)] }) }, signed);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.getByText("PHY101 Optics · ZZ FY A")).toBeTruthy();
    expect(screen.getByText("PHY101 Optics · ZZ FY B")).toBeTruthy();
  });

  it("a sheet nobody sent in a round since closed is with nobody", async () => {
    await mountStaff(<YearlyAppraisalScreen />, "FACULTY", { "GET /api/v1/appraisal-rounds/mine": () => json({ sheets: [{ ...sheet("SELF"), roundClosed: true }] }) }, signed);
    expect(await screen.findByText("The principal has closed this appraisal. Nothing in it can be changed.")).toBeTruthy();
    expect(screen.queryByText(/^Now with/)).toBeNull();
  });
});

const lecture = { lectureId: id("zzlecture1"), offeringId: id("zzoffering1"), dateKey: "2026-12-23", startMinute: 540, endMinute: 650, kind: "LAB", courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: "ZZ FY A", labBatchName: "Q", roomName: null, registered: 1, marked: 0, substitute: false };

describe("classes", () => {
  it("a day whose only class was not held names it and does not say that there was none", async () => {
    const term = { id: id("zzterm1"), name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-12-31", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: false };
    const home = { name: "ZZ Neha", departmentName: "ZZ Physics", term, today: { dateKey: "2026-12-23", closed: false, lectures: [], notHeld: [{ ...lecture, cancelReason: "ZZ Hall not free" }] }, offerings: [], hours: 10, settings: { loadMinHours: 4, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20 }, mentoringGroups: 0, toModerate: [{ componentId: id("zzcomp"), offeringId: id("zzoffering2"), courseCode: "PHY101", name: "ZZ Test 1", divisionName: "ZZ FY B", facultyName: "ZZ Rao" }] };
    await mountStaff(<FacultyHomeScreen />, "FACULTY", { "GET /api/v1/academics/faculty-home": () => json(home) }, signed);
    expect(await screen.findByText(/ZZ Hall not free/)).toBeTruthy();
    expect(screen.getByText(/Batch Q/)).toBeTruthy();
    expect(screen.queryByText("No lectures today.")).toBeNull();
    expect(screen.getByText(/ZZ FY B/)).toBeTruthy();
  });

  it("the register of a lab names its batch, and of one student says so", async () => {
    await mountStaff(<LectureScreen lectureId={lecture.lectureId} />, "FACULTY", { [`GET /api/v1/academics/lectures/${lecture.lectureId}`]: () => json({ lecture, threshold: 75, entries: [{ studentMembershipId: id("zzs1"), name: "ZZ Asha", rollNumber: 1, status: null, percent: 90 }], canMark: true, cancelled: false, canCancel: true, canWriteTopic: true }) }, signed);
    expect(await screen.findByText(/ZZ FY A · Batch Q/)).toBeTruthy();
    expect(screen.getByText("Register: 1 student")).toBeTruthy();
  });
});

describe("answers and claims", () => {
  it("one answer is one response", async () => {
    const item = { id: id("zzs1"), title: "ZZ", courseCode: "PHY101", courseName: "ZZ Optics", term: "ZZ Term", division: null, teacher: "ZZ Neha", opensOn: "2026-12-01", closesOn: "2026-12-31", status: "OPEN", responses: 1, mean: null };
    await mountStaff(<CourseFeedbackScreen />, "FACULTY", { "GET /api/v1/iqac/feedback": () => json({ items: [item], total: 1, notShown: 0 }), "GET /api/v1/iqac/feedback?page=1": () => json({ items: [item], total: 1, notShown: 0 }) }, signed);
    expect(await screen.findByText(/· 1 response$/)).toBeTruthy();
  });

  it("the buttons that decide a claim show one word each and name the student to a screen reader", async () => {
    const claim = { id: id("zzpoint1"), kind: "WATER", title: "ZZ Tree planting", onDay: "2026-10-10", hours: 8, asked: 10, given: null, status: "CLAIMED", decisionNote: null, decidedAt: null, teacherName: "ZZ Neha", fileId: null, studentMembershipId: id("zzs1"), studentName: "ZZ Ishaan", studentCode: "ZZ01", programmeCode: "BTECH", mayDecide: true, version: "2026-10-20T06:30:00.000Z", hasProof: false, teacherMembershipId: id("zzteacher") };
    await mountStaff(<PointsDeskScreen />, "FACULTY", { "GET /api/v1/academics/points": () => json({ items: [claim], total: 1, page: 1, pageSize: 25 }) }, signed);
    expect(await screen.findByText("Approve")).toBeTruthy();
    expect(screen.getByText("Refuse")).toBeTruthy();
    for (const name of ["Approve the claim of ZZ Ishaan", "Refuse the claim of ZZ Ishaan"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });
});

/** A day as the server sends it (2026-10-01) is put into a sentence by the phone's formatter. */
it("no sentence of the phone is handed a day as the server writes it", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
  const RAW = /\bt\((?:[^()\n]|\([^()\n]*\))*?\{[^}\n]*?:\s*[\w.!?]+\.(?:\w+On|until|dateKey|\w+DateKey)\s*[,}]/;
  expect(RAW.test('t("x.y", { filed: c.filedOn, due: c.dueOn })')).toBe(true);
  expect(files(join(__dirname, "../../src")).flatMap((file) => readFileSync(file, "utf8").split("\n").flatMap((line, i) => (RAW.test(line) ? [`${file.split("/src/")[1]}:${i + 1}`] : [])))).toEqual([]);
});
