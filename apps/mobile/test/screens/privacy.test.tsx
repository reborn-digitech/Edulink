/**
 * My data at the college on the phone (ADMIT-20, 29 December 2026): the notice said once in the language it was drawn in, a
 * request about oneself or a child, what the college answered, and taking one back. apps/web/tests/gap-shelf.test.ts holds
 * what the real doors answer.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { COLLEGE_KINDS, NOTICE_VERSION, type RoleCode } from "@edulink/contracts";
import { PrivacyScreen } from "@/screens/shared/privacy";
import { screenFor, webPageFor } from "@/lib/links";
import { HIDDEN_SCREENS, MENU, menuFor } from "@/lib/nav";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const MINE = "GET /api/v1/privacy/mine";
const NOTICE = "POST /api/v1/privacy/notice";
const ASK = "POST /api/v1/privacy/requests";
const at = (role: RoleCode) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["ACADEMICS"], institutionKind: COLLEGE_KINDS[0] });
const request = (id: string, over: Record<string, unknown> = {}) => ({ id, schoolId: "s1", college: "ZZ Vidya College", kind: "CORRECTION", about: null, words: "ZZ my name is misspelt", receivedOn: "2027-03-08", dueOn: null, answeredOn: null, status: "OPEN", note: "", ...over });
const mine = (over: Record<string, unknown> = {}) => ({ noticeVersion: NOTICE_VERSION, colleges: [{ schoolId: "s1", name: "ZZ Vidya College", children: [], seenAt: "2027-03-01T05:00:00.000Z" }], requests: [], ...over });

describe("my data at the college", () => {
  it("shows the notice and says once that it was shown, and says nothing when it was shown before", async () => {
    const { calls, unmount } = await mountStaff(<PrivacyScreen />, "STUDENT", { [MINE]: () => json(mine({ colleges: [{ schoolId: "s1", name: "ZZ Vidya College", children: [], seenAt: null }] })), [NOTICE]: () => json(mine()) }, { me: at("STUDENT") });
    expect(await screen.findByText("What you can ask for")).toBeTruthy();
    await waitFor(() => expect(calls().filter((c) => c.line === NOTICE).map((c) => c.body)).toEqual([{ version: NOTICE_VERSION, language: "en" }]));
    await unmount();
    const again = await mountStaff(<PrivacyScreen />, "STUDENT", { [MINE]: () => json(mine()) }, { me: at("STUDENT") });
    expect(await screen.findByText("Nothing yet.")).toBeTruthy();
    expect(again.calls().some((c) => c.line === NOTICE)).toBe(false);
  });

  it("a guardian asks about a child of theirs, and reads the refusal beside what they typed", async () => {
    const own = mine({ colleges: [{ schoolId: "s1", name: "ZZ Vidya College", children: [{ studentMembershipId: "m7", name: "ZZ Fresh" }], seenAt: "2027-03-01T05:00:00.000Z" }] });
    let first = true;
    const { calls } = await mountStaff(<PrivacyScreen />, "PARENT", {
      [MINE]: () => json(own),
      [ASK]: () => {
        if (first) {
          first = false;
          return json({ error: "ZZ too many are waiting", code: "CONFLICT" }, 409);
        }
        return json({ ...own, requests: [request("r1", { about: "ZZ Fresh", dueOn: "2027-04-01" })] });
      },
    }, { me: at("PARENT") });
    await fireEvent.press(await screen.findByRole("radio", { name: "ZZ Fresh" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Correct the data" }));
    await fireEvent.changeText(screen.getByLabelText("Say what it is about"), "ZZ her name is misspelt ");
    await fireEvent.press(screen.getByRole("button", { name: "Send to the college" }));
    expect(await screen.findByText("ZZ too many are waiting")).toBeTruthy();
    expect(screen.getByLabelText("Say what it is about").props.value).toBe("ZZ her name is misspelt ");
    await fireEvent.press(screen.getByRole("button", { name: "Send to the college" }));
    expect(await screen.findByText("Sent. The college's answer will stand below.")).toBeTruthy();
    expect(calls().filter((c) => c.line === ASK).at(-1)!.body).toEqual({ schoolId: "s1", studentMembershipId: "m7", kind: "CORRECTION", words: "ZZ her name is misspelt" });
    expect(screen.getByText(/The college means to answer by 01\/04\/2027/)).toBeTruthy();
    expect(screen.getByLabelText("Say what it is about").props.value).toBe("");
  });

  it("reads the college's answer, or that it is the grown student's, and takes an open one back", async () => {
    const asked = [request("r1"), request("r2", { kind: "ACCESS", status: "ANSWERED", answeredOn: "2027-03-09", note: "ZZ handed over at the counter" }), request("r3", { kind: "ERASURE", about: "ZZ Asha", status: "REFUSED", answeredOn: "2027-03-09", note: null })];
    const { calls } = await mountStaff(<PrivacyScreen />, "STUDENT", {
      [MINE]: () => json(mine({ requests: asked })),
      "POST /api/v1/privacy/requests/r1/withdraw": () => json(mine({ requests: [{ ...asked[0], status: "WITHDRAWN", answeredOn: "2027-03-10" }, asked[1], asked[2]] })),
    }, { me: at("STUDENT") });
    expect(await screen.findByText("Answer: ZZ handed over at the counter")).toBeTruthy();
    expect(screen.getByText(/The student is 18 or older now/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Take it back" })).toBeNull());
    expect(calls().map((c) => c.line)).toContain("POST /api/v1/privacy/requests/r1/withdraw");
  });

  it("shows a student of eighteen what a guardian asked before, with the answer and without taking it back", async () => {
    const theirs = [request("g1", { status: "ANSWERED", answeredOn: "2027-03-09", note: "ZZ the address is right now", askedBy: "ZZ Mother" }), request("g2", { kind: "ACCESS", askedBy: null })];
    await mountStaff(<PrivacyScreen />, "STUDENT", { [MINE]: () => json(mine({ askedAboutMe: theirs })) }, { me: at("STUDENT") });
    expect(await screen.findByText("What a guardian asked")).toBeTruthy();
    expect(screen.getByText(/Asked by ZZ Mother/)).toBeTruthy();
    expect(screen.getByText("Answer: ZZ the address is right now")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take it back" })).toBeNull();
  });

  it("stands under Me for everybody at a college, not at a school, and the notice of an answer opens it", () => {
    for (const role of Object.keys(MENU) as RoleCode[]) {
      const has = (modules: string[]) => menuFor(role, modules).some((g) => g.items.some((i) => i.screen === "/(app)/privacy"));
      expect({ role, college: has(["ACADEMICS"]), school: has([]) }).toEqual({ role, college: !["TEACHER", "EXPERT", "RECRUITER"].includes(role), school: false });
    }
    expect(HIDDEN_SCREENS).toContain("privacy");
    expect(screenFor("/account/privacy")).toEqual({ pathname: "/(app)/privacy" });
    expect(webPageFor("/privacy", "/student")).toBe("/account/privacy");
  });
});
