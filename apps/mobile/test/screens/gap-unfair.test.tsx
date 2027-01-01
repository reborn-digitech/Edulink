/**
 * EXAM-24 on the phone: a student reads their own case of unfair means above their exams, replies and appeals; a guardian
 * is not even asked for it; and the flying squad names who something was found on.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import type { RoleCode } from "@edulink/contracts";
import { ExamSquadScreen } from "@/screens/college/duty-desks";
import { CollegeExamsScreen } from "@/screens/exams/mine";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (s: string) => `c${s.padEnd(24, "0")}`;
const at = "2026-12-01T05:00:00.000Z";
const atCollege = (role: RoleCode, extra: Record<string, unknown> = {}) => ({ ...me(role), modules: ["ACADEMICS", "EXAMS"], institutionKind: "COLLEGE", streams: ["SCIENCE"], ...extra });
const exams = { name: "ZZ Asha", canAct: true, forms: [], tickets: [], seating: [], results: [], cgpa: null, creditsEarned: 0, documents: [], revaluations: [], backlogs: [], credits: [] };
const MINE = "/api/v1/exam-cell/mine/unfair-means";
const theCase = {
  id: id("case1"), number: "UM/2026/001", offenceCode: "CHIT", sessionName: "ZZ Winter", courseCode: "PHY101", courseName: "ZZ Mechanics", paperOn: "2026-12-01", note: "ZZ a chit under the answer book", emptied: false, decision: null, decidedOn: null,
  steps: [{ id: id("step1"), kind: "NOTICE", onDay: "2026-12-03", text: "ZZ say what it was", decision: null, hasFile: true }],
  mayReply: true, mayAppeal: false,
};
const decided = { ...theCase, decision: "WARNING", decidedOn: "2026-12-08", mayReply: false, mayAppeal: true };

describe("a student's own case of unfair means", () => {
  it("is read above the exams, answered, and appealed against once it is decided", async () => {
    const web = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    let now: object = theCase;
    const { calls } = await mountStaff(<CollegeExamsScreen />, "STUDENT", {
      "GET /api/v1/exam-cell/mine": () => json(exams),
      [`GET ${MINE}`]: () => json({ items: [now] }),
      [`POST ${MINE}`]: () => json({ ok: true, id: id("case1"), count: null }),
    }, { me: atCollege("STUDENT") });
    expect(await screen.findByText("ZZ a chit under the answer book")).toBeTruthy();
    expect(screen.getByText("UM/2026/001 · PHY101 · ZZ Mechanics · 01/12/2026")).toBeTruthy();
    expect(screen.getByText("Notice to the student · 03/12/2026")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Open the paper: Notice to the student · 03/12/2026" }));
    expect(web).toHaveBeenCalledWith(expect.stringMatching(/\/student\/exams$/));
    expect(screen.getByRole("button", { name: "Send the reply" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Your reply"), "ZZ my timetable");
    now = decided;
    await fireEvent.press(screen.getByRole("button", { name: "Send the reply" }));
    expect(await screen.findByText("Your reply is sent.")).toBeTruthy();
    await fireEvent.changeText(await screen.findByLabelText("Your appeal"), "ZZ please look again");
    await fireEvent.press(screen.getByRole("button", { name: "Send the appeal" }));
    expect(await screen.findByText("Your appeal is sent.")).toBeTruthy();
    expect(calls().filter((c) => c.line === `POST ${MINE}`).map((c) => c.body)).toEqual([
      { malpracticeId: id("case1"), act: "REPLY", text: "ZZ my timetable" },
      { malpracticeId: id("case1"), act: "APPEAL", text: "ZZ please look again" },
    ]);
  });

  it("is never asked for on a guardian's phone", async () => {
    const { calls } = await mountStaff(<CollegeExamsScreen />, "PARENT", { "GET /api/v1/family/children": () => json({ children: [] }), "GET /api/v1/exam-cell/mine": () => json({ ...exams, canAct: false }) }, { me: atCollege("PARENT") });
    await waitFor(() => expect(calls().some((c) => c.line.startsWith("GET /api/v1/exam-cell/mine"))).toBe(true));
    expect(calls().filter((c) => c.line.includes("unfair-means"))).toEqual([]);
  });
});

describe("the flying squad names who it was found on", () => {
  const desk = {
    papers: [{ scheduleId: id("sch1"), sessionName: "ZZ Winter", courseCode: "PHY101", courseName: "ZZ Mechanics", at, durationMin: 180, halls: [{ id: id("hall1"), name: "ZZ Hall 1", seats: [{ membershipId: id("stu1"), seatNo: 1, name: "ZZ Asha" }, { membershipId: id("stu2"), seatNo: 3, name: "ZZ Bilal" }] }], visits: 0 }],
    visits: [],
    cases: [{ id: id("case1"), number: "UM/2026/001", courseCode: "PHY101", sessionName: "ZZ Winter", reportedOn: "2026-12-01", studentName: "ZZ Bilal", decided: false, decision: null }],
  };
  it("sends the students ticked in that hall, and only when something was found", async () => {
    const { calls } = await mountStaff(<ExamSquadScreen />, "FACULTY", { "GET /api/v1/duties/exam-squad": () => json(desk), "POST /api/v1/duties/exam-squad/visits": () => json({ id: id("vis1") }) }, { me: atCollege("FACULTY", { duties: ["EXAM_SQUAD"] }) });
    expect(await screen.findByText("UM/2026/001 · Waiting for the committee")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Seat 3: ZZ Bilal" })).toBeNull();
    await fireEvent.press(screen.getByRole("switch", { name: "Something was found (the exam controllers are told)" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "Seat 3: ZZ Bilal" }));
    await fireEvent.changeText(screen.getByLabelText("Note"), "ZZ a phone");
    await fireEvent.press(screen.getByRole("button", { name: "Log the visit" }));
    await waitFor(() => expect(calls().find((c) => c.line.startsWith("POST"))?.body).toEqual({ scheduleId: id("sch1"), examRoomId: id("hall1"), members: "", flagged: true, note: "ZZ a phone", studentMembershipIds: [id("stu2")] }));
  });

  it("says that what was written stands on a case that was open already, by its number for the controller alone", async () => {
    const visit = { id: id("vis1"), scheduleId: id("sch1"), sessionId: id("ses1"), courseCode: "PHY101", hallName: "ZZ Hall 1", at, byName: "ZZ Ravi", members: "", flagged: true, note: "", cases: 0 };
    const shows = async (role: RoleCode, numbers: string[], extra: Record<string, unknown> = {}) => mountStaff(<ExamSquadScreen />, role, { "GET /api/v1/duties/exam-squad": () => json({ ...desk, visits: [{ ...visit, onCase: { numbers } }] }) }, { me: atCollege(role, extra) });
    await shows("FACULTY", [], { duties: ["EXAM_SQUAD"] });
    expect(await screen.findByText("Something found · A case was open already: what was written stands there.")).toBeTruthy();
    await screen.unmount();
    await shows("EXAM_CONTROLLER", ["UM/2026/001"]);
    expect(await screen.findByText("Something found · What was written stands on a case that was open already: UM/2026/001.")).toBeTruthy();
  });

  it("lets the controller open a case from a visit that named nobody, and from none that was taken back", async () => {
    const opened = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const seats = desk.papers[0]!.halls[0]!.seats;
    const visit = { id: id("vis1"), scheduleId: id("sch1"), sessionId: id("ses1"), courseCode: "PHY101", hallName: "ZZ Hall 1", at, byName: "ZZ Ravi", members: "", flagged: true, note: "ZZ a voice", cases: 0, seats };
    const back = { ...visit, id: id("vis2"), note: "", seats: undefined, takenBack: { reason: "ZZ it was a ruler" } };
    const POST = `POST /api/v1/exam-cell/sessions/${id("ses1")}/malpractice`;
    const { calls } = await mountStaff(<ExamSquadScreen />, "EXAM_CONTROLLER", { "GET /api/v1/duties/exam-squad": () => json({ ...desk, visits: [visit, back] }), [POST]: () => json({ ok: true, id: id("case2"), count: null }) }, { me: atCollege("EXAM_CONTROLLER") });
    expect(await screen.findByText("Something found · What was written was taken back, so no case is opened from it. Reason: ZZ it was a ruler")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Open a case" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Seat 3: ZZ Bilal" }));
    await fireEvent.press(screen.getByRole("button", { name: "Open a case" }));
    await waitFor(() => expect(calls().find((c) => c.line === POST)?.body).toEqual({ scheduleId: id("sch1"), studentMembershipId: id("stu2"), squadVisitId: id("vis1") }));
    await waitFor(() => expect(opened).toHaveBeenCalledWith(expect.stringContaining(`/exam-cell/unfair-means/${id("case2")}`)));
  });

  it("takes the controller from a case to its page on the web", async () => {
    const opened = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await mountStaff(<ExamSquadScreen />, "EXAM_CONTROLLER", { "GET /api/v1/duties/exam-squad": () => json(desk) }, { me: atCollege("EXAM_CONTROLLER") });
    await fireEvent.press(await screen.findByText("UM/2026/001 · Waiting for the committee"));
    expect(opened).toHaveBeenCalledWith(expect.stringContaining(`/exam-cell/unfair-means/${id("case1")}`));
  });
});
