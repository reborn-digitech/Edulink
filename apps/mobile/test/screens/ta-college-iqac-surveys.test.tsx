/**
 * TA-072 on the phone (testing analysis of 13 November 2026): the server now holds a survey's totals until
 * it closes, so an open survey with many answers comes back suppressed; the phone said "Hidden below five
 * answers." for it, which was not the reason. It now says the totals wait for the close, and keeps the
 * five-answer sentence for a closed survey with too few answers.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { SurveysDeskScreen } from "@/screens/iqac/surveys";
import { CourseFeedbackScreen } from "@/screens/iqac/feedback";
import { screenFor } from "@/lib/links";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const atCollege = (role: RoleCode) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["ACADEMICS", "IQAC"], institutionKind: "COLLEGE" });
const survey = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: "SSS", title: `ZZ Survey ${id}`, opensOn: "2026-10-01", closesOn: "2026-10-31", offeringId: null, status: "OPEN", responses: 12, anonymous: true, atrPublishedAt: null, ...over });
const hidden = (s: ReturnType<typeof survey>) => json({ survey: s, questions: [{ code: "Q01", label: "ZZ The syllabus was covered", mean: null, counts: [0, 0, 0, 0, 0] }], overall: null, suppressed: true, atr: null });

describe("WELFARE-11: an exit survey's answers from earlier years", () => {
  it("says how many will be left out on closing, how many were, and nothing on a survey with none", async () => {
    await mountStaff(<SurveysDeskScreen />, "IQAC", {
      "GET /api/v1/iqac/surveys": () => json({ items: [survey("e1", { kind: "EXIT", responses: 100, leftOut: 60 }), survey("e2", { kind: "EXIT", status: "CLOSED", responses: 40, leftOut: 59 }), survey("s1")], canEdit: false }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/^Answers here from students who are not in the last year: 60\. They will be left out when the survey closes/)).toBeTruthy();
    expect(screen.getByText(/^Answers left out, from students who were not in the last year: 59\./)).toBeTruthy();
    expect(screen.getAllByText(/^Answers .* from students/)).toHaveLength(2);
  });
});

describe("TA-072: the phone's sentence for a survey whose totals are held", () => {
  it("TA-072: an open survey with twelve answers says the results wait for the close; a closed one with three says five answers", async () => {
    const open = survey("s1");
    const few = survey("s2", { status: "CLOSED", responses: 3 });
    await mountStaff(<SurveysDeskScreen />, "IQAC", {
      "GET /api/v1/iqac/surveys": () => json({ items: [open, few], canEdit: false }),
      "GET /api/v1/iqac/surveys/s1": () => hidden(open),
      "GET /api/v1/iqac/surveys/s2": () => hidden(few),
    }, { me: atCollege("IQAC") });
    await fireEvent.press(await screen.findByText("ZZ Survey s1"));
    expect(await screen.findByText("Hidden until the survey closes.")).toBeTruthy();
    expect(screen.queryByText("Hidden below five answers.")).toBeNull();
    await fireEvent.press(screen.getByText("ZZ Survey s2"));
    expect(await screen.findByText("Hidden below five answers.")).toBeTruthy();
  });
});

describe("the survey desk on the phone (29 Dec 2026)", () => {
  it("moves the last day alone once somebody has answered, and removes only what nobody has", async () => {
    const answered = survey("s1", { version: "v1", responses: 3 });
    const mistaken = survey("s2", { version: "v2", responses: 0 });
    const { calls } = await mountStaff(<SurveysDeskScreen />, "IQAC", {
      "GET /api/v1/iqac/surveys": () => json({ items: [answered, mistaken], canEdit: true, notShown: 4 }),
      "POST /api/v1/iqac/surveys/s1": () => json({ items: [], canEdit: true }),
      "POST /api/v1/iqac/surveys/s2/remove": () => json({ items: [], canEdit: true }),
    }, { me: atCollege("IQAC") });
    await fireEvent.press(await screen.findByRole("button", { name: "Correct: ZZ Survey s1" }));
    expect(screen.queryByLabelText("Title")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Closes on"), "2026-11-05");
    await fireEvent.press(screen.getByRole("button", { name: "Save the correction" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/iqac/surveys/s1")?.body).toEqual({ title: "ZZ Survey s1", opensOn: "2026-10-01", closesOn: "2026-11-05", seen: "v1" }));
    expect(screen.getByRole("button", { name: "Older ones (4)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove: ZZ Survey s1" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Remove: ZZ Survey s2" }));
    expect(calls().some((c) => c.line.endsWith("/remove"))).toBe(false);
    await fireEvent.press(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(calls().some((c) => c.line === "POST /api/v1/iqac/surveys/s2/remove")).toBe(true));
  });

  it("shows a head the department's feedback with the teacher, and its questions once it has closed", async () => {
    const line = (id: string, over: Record<string, unknown>) => ({ id, title: "ZZ feedback", courseCode: `PHY${id}`, courseName: "ZZ Optics", term: "ZZ Autumn", division: null, teacher: "ZZ Rao", opensOn: "2026-10-01", closesOn: "2026-10-31", status: "CLOSED", responses: 5, mean: 3.2, ...over });
    const { calls } = await mountStaff(<CourseFeedbackScreen />, "HOD", {
      "GET /api/v1/iqac/feedback": () => json({ items: [line("1", {}), line("2", { status: "OPEN", mean: null })], notShown: 0 }),
      "GET /api/v1/iqac/surveys/1": () => json({ survey: survey("1", { kind: "COURSE_FEEDBACK", status: "CLOSED" }), questions: [{ code: "CLARITY", label: "ZZ Clear", mean: 2.6, counts: [0, 0, 0, 0, 0] }], overall: 3.2, suppressed: false, atr: null }),
    }, { me: atCollege("HOD") });
    expect(await screen.findByText("3.20 of 4")).toBeTruthy();
    expect(screen.getAllByText(/ZZ Autumn · ZZ Rao/)).toHaveLength(2);
    await fireEvent.press(screen.getByText("PHY1 ZZ Optics"));
    expect(await screen.findByText("ZZ Clear")).toBeTruthy();
    await fireEvent.press(screen.getByText("PHY2 ZZ Optics"));
    expect(await screen.findByText(/^The results open when the survey closes/)).toBeTruthy();
    expect(calls().filter((c) => c.line.startsWith("GET /api/v1/iqac/surveys/"))).toHaveLength(1);
  });

  it("opens each notice of a survey where it is answered", () => {
    for (const url of ["/student/voice", "/alumni/survey", "/parent/voice", "/faculty/research?survey=open#surveys", "/hod/research?survey=open#surveys"]) expect([url, screenFor(url)?.pathname]).toEqual([url, "/(app)/voice"]);
    expect(screenFor("/hod/feedback")?.pathname).toBe("/(app)/course-feedback");
  });
});
