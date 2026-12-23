/**
 * The practice-teaching desk on the phone (STREAMS-01 and STREAMS-02, the owner's "Change both" of 22 December 2026): a
 * cancelled posting says so and takes no lesson, and each course is shown with what its own rule asks.
 */
import { screen } from "@testing-library/react-native";
import { TeachingPracticeScreen } from "@/screens/college/duty-desks";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const id = (tag: string) => `c${tag}`.padEnd(25, "0");
const course = { source: "NCTE Regulations 2014, Appendix 5, field attachment", minimumWeeks: null, fieldWorkWeeks: null, lessonsInSchools: null, lessonsInCoaching: null, meeting: null, lessonsOnRecord: 0 };
const desk = {
  offered: true,
  canManage: true,
  canObserve: true,
  schools: [],
  students: [],
  postings: [{ id: id("post"), studentMembershipId: id("stu"), studentName: "ZZ Asha", practiceSchoolId: id("sch"), practiceSchoolName: "ZZ School", from: "2026-07-01", to: "2026-11-17", weeks: 0, lessonsPlanned: 30, cancelled: { on: "2026-12-22", byName: "ZZ Neha", reason: "Fell ill" }, observations: [] }],
  summary: {
    year: 2026, practiceSchools: 1, postings: 0, students: 24, lessonsPlanned: 0, lessonsObserved: 0, weeks: 0, minimumWeeks: 20, meetingMinimum: 20, studentsJudged: 20, bySchool: [],
    courses: [
      { ...course, programmeId: id("med"), programmeCode: "MED", programmeName: "M.Ed.", course: "MED", minimumWeeks: 4, students: 20, meeting: 20 },
      { ...course, programmeId: id("bped"), programmeCode: "BPED", programmeName: "B.P.Ed.", course: "BPED", lessonsInSchools: 20, lessonsInCoaching: 10, students: 1, lessonsOnRecord: 28 },
      { ...course, programmeId: id("other"), programmeCode: "BABED", programmeName: "B.A. B.Ed.", course: null, source: null, students: 3 },
    ],
    perStudent: [{ studentMembershipId: id("bp"), name: "ZZ Ravi", weeks: 4, lessonsPlanned: 0, lessonsObserved: 28, meets: false, programmeId: id("bped"), minimumWeeks: null, lessonsOnRecord: 28 }],
  },
};

it("STREAMS-01, STREAMS-02: a cancelled posting takes no lesson, and each course has its own figure", async () => {
  await mountStaff(<TeachingPracticeScreen />, "FACULTY", { "GET /api/v1/duties/teaching-practice": () => json(desk) }, { me: { ...me("FACULTY"), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role: "FACULTY", institutionKind: "COLLEGE" }], modules: ["ACADEMICS"], institutionKind: "COLLEGE", streams: ["EDUCATION"], duties: ["PRACTICE_TEACHING_COORDINATOR"] } });
  expect(await screen.findByText(/^Cancelled on .* by ZZ Neha\. Reason: Fell ill$/)).toBeTruthy();
  expect(screen.queryByText("Record the lesson")).toBeNull();
  expect(screen.getByText("20 / 20")).toBeTruthy();
  expect(screen.getByText("Weeks asked of each student: 4. Final-year students who have served them: 20 of 20.")).toBeTruthy();
  expect(screen.getByText("Lessons watched on record: ZZ Ravi 28.")).toBeTruthy();
  expect(screen.getByText(/do not say which course it is\. Its final-year students \(3\) are not judged/)).toBeTruthy();
});
