import { screen } from "@testing-library/react-native";
import { OfferingScreen } from "@/screens/academics/offering";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

/** NBA-02 (22 December 2026): the phone says what a course outcome's level is made of, and reads an older answer without it. */
const OFFERING = "czzoffering1000000000000";
const fileWith = (attainment: Record<string, unknown>) => ({ offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", facultyName: "ZZ Neha", outcomes: [{ code: "CO1", text: "ZZ Apply laws" }], plan: [], taught: 0, expected: 0, behind: false, termElapsedPercent: 60, items: [], review: null, attainment, canEdit: false, canReview: false });
const mount = (attainment: Record<string, unknown>) => mountStaff(<OfferingScreen offeringId={OFFERING} />, "FACULTY", { [`GET /api/v1/academics/offerings/${OFFERING}/course-file`]: () => json(fileWith(attainment)) }, { me: { ...me("FACULTY"), modules: ["ACADEMICS"], institutionKind: "COLLEGE" } });

describe("a course's outcome attainment on the phone", () => {
  it("shows the final examination beside the internal marks, with each one's share", async () => {
    await mount({ targetPercent: 60, cos: [{ code: "CO1", text: "ZZ Apply laws", assessed: 20, reached: 15, direct: 3, final: 0, finalAssessed: 20, finalReached: 8, indirect: null, level: 0.9 }], pos: [], basis: "BOTH", rules: { finalPercent: 70, targetPercent: 60, level3: 70, level2: 60, level1: 50, surveyPercent: 20 } });
    expect(await screen.findByText("The level is made of the internal marks for 30% and the final examination for 70%, where both test the outcome.")).toBeTruthy();
    expect(screen.getByText(/Internal marks 15 of 20.*Final examination 8 of 20.*0\.9/)).toBeTruthy();
    expect(screen.getByText("This is the college's own assessment, not a claimed result.")).toBeTruthy();
  });

  it("names the course feedback's share where the survey is in the level", async () => {
    await mount({ targetPercent: 60, cos: [{ code: "CO1", text: "ZZ Apply laws", assessed: 20, reached: 15, direct: 3, final: null, finalAssessed: 0, finalReached: 0, indirect: 2, level: 2.8 }], pos: [], basis: "UNSET", rules: { finalPercent: null, targetPercent: 60, level3: 70, level2: 60, level1: 50, surveyPercent: 20 } });
    expect(await screen.findByText("The course feedback, once it is in, counts for 20% of the level and the marks for the rest.")).toBeTruthy();
  });

  it("reads an answer that does not say what the level is made of", async () => {
    await mount({ targetPercent: 60, cos: [{ code: "CO1", text: "ZZ Apply laws", assessed: 20, reached: 15, direct: 3, indirect: null, level: 3 }], pos: [] });
    expect(await screen.findByText(/Internal marks 15 of 20/)).toBeTruthy();
    expect(screen.queryByText(/Final examination/)).toBeNull();
  });
});
