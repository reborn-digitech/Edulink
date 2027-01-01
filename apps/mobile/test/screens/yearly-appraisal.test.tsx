/**
 * One's own yearly appraisal on the phone (26 December 2026): the records' figures, one's part kept, sent and fetched
 * back, and what the head and the principal wrote. The door is answered here as apps/web/tests/gap-posts.test.ts holds
 * the real one to answer.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { COLLEGE_KINDS, type RoleCode } from "@edulink/contracts";
import { YearlyAppraisalScreen } from "@/screens/shared/yearly-appraisal";
import { screenFor } from "@/lib/links";
import { HIDDEN_SCREENS, menuFor } from "@/lib/nav";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const DOOR = "GET /api/v1/appraisal-rounds/mine";
const STEP = "POST /api/v1/appraisal-rounds/mine";
const atCollege = (role: RoleCode) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["ACADEMICS"], institutionKind: COLLEGE_KINDS[0] });
const sheet = (over: Record<string, unknown> = {}) => ({
  id: "czzsheet000000000000000001", version: "v1", yearLabel: "2026-27", form: "UGC_TEACHER", stage: "SELF", opensOn: "2026-12-01", closesOn: "2027-01-31", roundClosed: false, left: false, name: "ZZ Teacher", departmentName: "ZZ Physics",
  live: true, countedTo: "2026-12-25", teaching: [{ name: "PHY101 Optics", due: 13, held: 10 }], leaveHalfDays: 5, papers: [{ title: "ZZ Paper on optics", year: 2026 }], activities: [], figures: null, words: "", sentAt: null, returnedReason: null, feedback: null,
  head: null, reviewer: null, partsHidden: false, score: { parts: [{ code: "TEACHING", got: 10, of: 13, grade: "SATISFACTORY" }, { code: "ACTIVITIES", got: 1, of: 3, grade: "SATISFACTORY" }], total: null, outOf: null, grade: "SATISFACTORY" }, can: ["SAVE", "SEND"], marksFrom: {}, ...over,
});

describe("my yearly appraisal", () => {
  it("shows the records' figures with their share, and too few answers in words", async () => {
    await mountStaff(<YearlyAppraisalScreen />, "FACULTY", { [DOOR]: () => json({ sheets: [sheet({ returnedReason: "ZZ name the committee" })] }) }, { me: atCollege("FACULTY") });
    expect(await screen.findByText("10 of 13 taken (76.9%)")).toBeTruthy();
    expect(screen.getByText("Working days on approved leave: 2.5")).toBeTruthy();
    expect(screen.getByText("ZZ Paper on optics (2026)")).toBeTruthy();
    expect(screen.getByText(/fewer are too few to show/)).toBeTruthy();
    expect(screen.getByText("This came back to you. Reason: ZZ name the committee")).toBeTruthy();
    expect(screen.getByText("Overall: Satisfactory")).toBeTruthy();
  });

  it("asks before it sends, a line each is an activity each, and a refusal keeps what was typed", async () => {
    const sent: unknown[] = [];
    let answer: "refuse" | "take" = "refuse";
    await mountStaff(<YearlyAppraisalScreen />, "FACULTY", {
      [DOOR]: () => json({ sheets: [sheet()] }),
      [STEP]: ({ init }) => {
        sent.push(JSON.parse(String(init.body)));
        return answer === "refuse" ? json({ error: "ZZ this sheet has changed", code: "CONFLICT" }, 409) : json({ sheets: [sheet({ version: "v2", stage: "HEAD", live: false, sentAt: "2026-12-26T06:00:00.000Z", partsHidden: true, can: ["TAKE_BACK_OWN"], activities: [{ code: "EXAMINATION", text: "Set a paper" }] })] });
      },
    }, { me: atCollege("FACULTY") });
    await fireEvent.changeText(await screen.findByLabelText("Examination and evaluation work"), "Set a paper\n\n Marked two bundles ");
    await fireEvent.press(screen.getByText("Send it"));
    expect(sent).toEqual([]);
    expect(screen.getByText("Send your appraisal? You can take it back until somebody has written on it.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send it"));
    expect(await screen.findByText("ZZ this sheet has changed")).toBeTruthy();
    expect(sent[0]).toMatchObject({ sheetId: "czzsheet000000000000000001", version: "v1", step: "SEND", activities: [{ code: "EXAMINATION", text: "Set a paper" }, { code: "EXAMINATION", text: "Marked two bundles" }] });
    expect(screen.getByLabelText("Examination and evaluation work").props.value).toContain("Marked two bundles");
    answer = "take";
    await fireEvent.press(screen.getByText("Send it"));
    expect(await screen.findByText("Take it back")).toBeTruthy();
    await fireEvent.press(screen.getByText("Take it back"));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toMatchObject({ step: "TAKE_BACK", version: "v2" });
  });

  it("a librarian's figures are held to a percentage, and a finished one shows both parts", async () => {
    const sent: unknown[] = [];
    const figures = { DATABASE_PERCENT: null, CATALOGUE_PERCENT: null, MISSING_PERCENT: null };
    const mine = [sheet({ form: "LIBRARIAN", teaching: [], figures, score: { parts: [{ code: "ATTENDANCE", got: 3.5, of: 4, grade: "SATISFACTORY" }], total: null, outOf: null, grade: null } }), sheet({ id: "czzsheet000000000000000002", yearLabel: "2025-26", form: "LIBRARIAN", figures, teaching: [], stage: "DONE", live: false, sentAt: "2026-01-01T00:00:00.000Z", can: [], reviewer: { marks: {}, words: "ZZ well kept", name: "ZZ Principal", at: "2026-01-02T00:00:00.000Z" } })];
    await mountStaff(<YearlyAppraisalScreen />, "LIBRARIAN", { [DOOR]: () => json({ sheets: mine }), [STEP]: ({ init }) => { sent.push(JSON.parse(String(init.body))); return json({ sheets: mine }); } }, { me: atCollege("LIBRARIAN") });
    expect(await screen.findByText("Days present: 3.5 of 4 (87.5%)")).toBeTruthy();
    expect(screen.getByText("ZZ well kept")).toBeTruthy();
    const missing = screen.getByLabelText("Books missing at the yearly check (%)");
    await fireEvent.changeText(missing, "0.455");
    await fireEvent.press(screen.getByText("Keep as a draft"));
    expect(await screen.findByText("Give a percentage from 0 to 100, with two decimals at most.")).toBeTruthy();
    expect(sent).toEqual([]);
    await fireEvent.changeText(missing, "0.4%");
    await fireEvent.press(screen.getByText("Keep as a draft"));
    expect(sent[0]).toMatchObject({ step: "SAVE", figures: { DATABASE_PERCENT: null, CATALOGUE_PERCENT: null, MISSING_PERCENT: 0.4 } });
  });

  it("is in the menu of a college's teacher, head of department and librarian alone, and a notice opens it", () => {
    const has = (role: RoleCode, modules: string[]) => menuFor(role, modules as never).flatMap((g) => g.items).some((i) => i.screen === "/(app)/yearly-appraisal");
    expect((["FACULTY", "HOD", "LIBRARIAN", "TEACHER", "ADMIN", "PRINCIPAL", "WARDEN"] as RoleCode[]).filter((r) => has(r, ["ACADEMICS"]))).toEqual(["FACULTY", "HOD", "LIBRARIAN"]);
    expect(has("LIBRARIAN", [])).toBe(false);
    expect(HIDDEN_SCREENS).toContain("yearly-appraisal");
    expect(screenFor("/account/appraisal")).toEqual({ pathname: "/(app)/yearly-appraisal" });
  });
});
