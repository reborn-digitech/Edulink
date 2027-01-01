import { StyleSheet } from "react-native";
import { fireEvent, screen } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { GrievanceBenchScreen } from "@/screens/iqac/bench";
import { GrievancesDeskScreen } from "@/screens/iqac/grievances";
import { SurveysDeskScreen } from "@/screens/iqac/surveys";
import { json, me, mountStaff } from "./staff-harness";

/** The quality cell's screens as a walk of 30 December 2026 found them: each reader is told what they can do, who waits for an answer is who asked, and a long button stays on the screen. */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const atCollege = (role: RoleCode) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["ACADEMICS", "IQAC"], institutionKind: "COLLEGE" });
const step = (over: Record<string, unknown> = {}) => ({ id: "s1", code: "ASKED", side: "COMMITTEE", on: "2026-12-21", forOn: "2026-12-31", forTime: null, note: "ZZ which term?", paper: false, decision: false, struck: null, canTakeBack: false, ...over });
const item = (over: Record<string, unknown> = {}) => ({ id: "g1", kind: "FEES", text: "ZZ my papers", by: "ZZ Riya", status: "OPEN", filedAt: "2026-12-20T06:00:00.000Z", dueOn: "2027-01-11", overdue: false, response: "", ombudspersonNote: "", committee: "GRIEVANCE", fileId: null, hasAccount: true, open: true, committeeSits: true, version: "v1", steps: [step()], question: { text: "ZZ which term?", answerBy: "2026-12-31" }, appeal: null, withdrawnOn: null, ...over });
const mountDesk = (role: RoleCode, over: Record<string, unknown> = {}) =>
  mountStaff(<GrievancesDeskScreen />, role, { "GET /api/v1/iqac/grievances": () => json({ items: [item(over)], summary: { month: "2026-12", filed: 1, resolved: 0, withinLimit: 0, overdue: 0, escalated: 0, open: 1 }, canAct: role !== "IQAC" }) }, { me: atCollege(role) });

describe("the complaints on the phone, to each reader", () => {
  it("names the month in words, and the quality cell reads who decides and who answers", async () => {
    await mountDesk("IQAC", { aboutAsked: false });
    expect(await screen.findByText("Month December 2026")).toBeTruthy();
    expect(screen.getByText("The grievance committee decides this one, on its own page. The office and the principal can reply to the student.")).toBeTruthy();
    expect(screen.getByText("The student has not said yet whom this is about, so the committee does not see it.")).toBeTruthy();
    expect(screen.queryByText(/Here you can reply/)).toBeNull();
  });

  it("the office's reply is asked for as the reply, and its long buttons stand one below another at the screen's width", async () => {
    await mountDesk("ADMIN");
    const long = await screen.findByRole("button", { name: /^Send the college's comments to the committee/ });
    const row = StyleSheet.flatten(long.parent!.props.style as object) as { flexDirection?: string };
    expect(row.flexDirection ?? "column").toBe("column");
    await fireEvent.press(screen.getByRole("button", { name: /^Acknowledge/ }));
    expect(screen.getByLabelText("Your reply to the student")).toBeTruthy();
    expect(screen.queryByLabelText("What the evidence shows")).toBeNull();
  });

  it("who waits for the answer is the committee or the college, whichever asked", async () => {
    await mountDesk("ADMIN");
    expect(await screen.findByText("The committee waits for an answer by 31/12/2026.")).toBeTruthy();
    expect(screen.queryByText(/The college waits/)).toBeNull();
  });

  it("the committee's own page says the same, and the college where the office asked", async () => {
    await mountStaff(<GrievanceBenchScreen />, "FACULTY", { "GET /api/v1/iqac/grievances/committee": () => json({ items: [{ ...item(), maySit: [], copyOwed: false }, { ...item({ id: "g2", steps: [step(), step({ id: "s2", side: "COLLEGE" })] }), maySit: [], copyOwed: false }], needed: 3, older: 0 }) }, { me: atCollege("FACULTY") });
    expect(await screen.findByText("The committee waits for an answer by 31/12/2026.")).toBeTruthy();
    // The office asked after it.
    expect(screen.getByText("The college waits for an answer by 31/12/2026.")).toBeTruthy();
  });
});

describe("the surveys on the phone", () => {
  it("one response is one response", async () => {
    const survey = (id: string, responses: number) => ({ id, kind: "SSS", title: `ZZ Survey ${id}`, opensOn: "2026-12-01", closesOn: "2026-12-31", offeringId: null, termId: null, status: "OPEN", responses, anonymous: true, closedAt: null, atrPublishedAt: null });
    await mountStaff(<SurveysDeskScreen />, "IQAC", { "GET /api/v1/iqac/surveys": () => json({ items: [survey("a", 1), survey("b", 2)], canEdit: true }) }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/ · 1 response · /)).toBeTruthy();
    expect(screen.getByText(/ · 2 responses · /)).toBeTruthy();
  });
});
