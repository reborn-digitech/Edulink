/** ACAD-02 on the phone: one closed internal mark asked to be put right by the course's teacher, and answered by a second person. */
import { screen, userEvent, waitFor } from "@testing-library/react-native";
import type { InternalCorrection, RoleCode } from "@edulink/contracts";
import { screenFor } from "@/lib/links";
import { CorrectionsCard } from "@/screens/academics/corrections";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (tag: string) => `c${tag.padEnd(24, "0")}`;
const meAs = (role: RoleCode) => ({ ...me(role), modules: ["ACADEMICS", "EXAMS"], institutionKind: "COLLEGE" });
const OFFERING = id("zzoffering");
const item: InternalCorrection = {
  id: id("zzone"), offeringId: OFFERING, courseCode: "PHY102", courseName: "ZZ Optics", divisionName: "FYBSc A", test: "Test 2", maxMarks: 30, studentMembershipId: id("zzasha"), studentName: "ZZ Asha", from: 12, to: 21,
  reason: "ZZ the answer book says 21", status: "PENDING", askedAt: "2026-10-05T06:00:00.000Z", askedByName: "ZZ Joshi", waitsFor: "HOD", canDecide: true, canWithdraw: false, decidedAt: null, decidedByName: null, decisionNote: null, results: [],
};
const student = (n: number) => ({ studentMembershipId: id(`zzst${n}`), name: `ZZ Student ${n}`, rollNumber: n, marks: {} });
const PATH = "/api/v1/academics/internal/corrections";

describe("corrections of internal marks (ACAD-02)", () => {
  it("the teacher finds the student in a long class and asks, with the mark and the reason", async () => {
    const user = userEvent.setup();
    const { calls } = await mountStaff(
      <CorrectionsCard offeringId={OFFERING} />,
      "FACULTY",
      { [`GET ${PATH}`]: () => json({ items: [], ask: { tests: [{ componentId: id("zzt1"), name: "Test 1", maxMarks: 10 }, { componentId: id("zzt2"), name: "Test 2", maxMarks: 30 }], students: Array.from({ length: 20 }, (_, i) => student(i + 1)) } }), [`POST ${PATH}`]: () => json({ id: id("zznew") }) },
      { me: meAs("FACULTY") },
    );
    await user.type(await screen.findByLabelText("Type the name or the roll number."), "7");
    await user.press(screen.getByRole("radio", { name: "7 ZZ Student 7" }));
    await user.press(screen.getByRole("radio", { name: "Test 2 (30)" }));
    await user.type(screen.getByLabelText("The right mark"), "21");
    await user.type(screen.getByLabelText("What went wrong"), "ZZ typed 12 for 21");
    await user.press(screen.getByRole("button", { name: "Ask for the correction" }));
    expect(await screen.findByText("Asked. The mark changes once somebody else agrees.")).toBeTruthy();
    expect(calls().find((c) => c.line === `POST ${PATH}`)!.body).toEqual({ componentId: id("zzt2"), studentMembershipId: id("zzst7"), marks: 21, reason: "ZZ typed 12 for 21" });
  });

  it("the head reads both marks and the reason, and refuses with a note only after a second press", async () => {
    const user = userEvent.setup();
    const { calls } = await mountStaff(<CorrectionsCard />, "HOD", { [`GET ${PATH}`]: () => json({ items: [item], ask: null }), [`POST ${PATH}/${item.id}/decide`]: () => json({ changed: true }) }, { me: meAs("HOD") });
    expect(await screen.findByText("ZZ Asha, PHY102 FYBSc A, Test 2: from 12 to 21, out of 30")).toBeTruthy();
    expect(screen.getByText(/ZZ the answer book says 21/)).toBeTruthy();
    await user.type(screen.getByLabelText("Your note (needed to refuse)"), "ZZ the book says 12");
    await user.press(screen.getByRole("button", { name: "Refuse" }));
    expect(calls().some((c) => c.line.startsWith("POST"))).toBe(false);
    await user.press(screen.getByRole("button", { name: "Refuse" }));
    await waitFor(() => expect(calls().find((c) => c.line === `POST ${PATH}/${item.id}/decide`)?.body).toEqual({ approve: false, note: "ZZ the book says 12" }));
  });

  it("a published result that lacks the correction says so, and the notice opens the marks of the course", async () => {
    await mountStaff(<CorrectionsCard />, "EXAM_CONTROLLER", { [`GET ${PATH}`]: () => json({ items: [{ ...item, status: "AGREED", waitsFor: null, canDecide: false, decidedAt: "2026-11-21T06:00:00.000Z", decidedByName: "ZZ Rao", results: [{ sessionId: id("zzwinter"), sessionName: "Winter 2026", state: "RERUN" }, { sessionId: id("zzsummer"), sessionName: "Summer 2027", state: "RERUN", computed: true }] }], ask: null }) }, { me: meAs("EXAM_CONTROLLER") });
    expect(await screen.findByText(/The published result of Winter 2026 was worked out before this correction/)).toBeTruthy();
    // Worked out again since, and waiting for the principal: a sentence of its own.
    expect(screen.getByText("The corrected run of Summer 2027 is computed with this correction. It waits to be published by the principal.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Agree" })).toBeNull();
    expect(screenFor(`/faculty/offerings/${OFFERING}?tab=marks`, "HOD")).toEqual({ pathname: "/(app)/offering", params: { tab: "marks", id: OFFERING } });
  });
});
