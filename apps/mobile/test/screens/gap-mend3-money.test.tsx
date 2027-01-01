/**
 * A member of a college's staff takes their own data from "Your data at the college" on the phone too (29 December 2026);
 * a student and a guardian are sent to where theirs is. apps/web/tests/gap-mend3-money.test.ts holds what the door answers.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { COLLEGE_KINDS, NOTICE_VERSION, type RoleCode } from "@edulink/contracts";
import { PrivacyScreen } from "@/screens/shared/privacy";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const COPY = "GET /api/v1/privacy/copy";
const at = (role: RoleCode, kind: string = COLLEGE_KINDS[0]) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["ACADEMICS"], institutionKind: kind });
const mine = { noticeVersion: NOTICE_VERSION, colleges: [{ schoolId: "s1", name: "ZZ Vidya College", children: [], seenAt: "2027-03-01T05:00:00.000Z" }], requests: [] };
const doors = { "GET /api/v1/privacy/mine": () => json(mine), [COPY]: () => json({ format: "relay-person-export" }) };

describe("a member of staff's own copy", () => {
  it("is asked for by the button, once", async () => {
    const { calls } = await mountStaff(<PrivacyScreen />, "FACULTY", doors, { me: at("FACULTY") });
    await fireEvent.press(await screen.findByRole("button", { name: "Download" }));
    await waitFor(() => expect(calls().filter((c) => c.line === COPY)).toHaveLength(1));
    expect(screen.getByText(/your seats on committees/)).toBeTruthy();
  });

  it("is not offered to a student, who has their own under Me, nor at a school", async () => {
    const student = await mountStaff(<PrivacyScreen />, "STUDENT", doors, { me: at("STUDENT") });
    expect(await screen.findByText("Take a copy yourself")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    await student.unmount();
    await mountStaff(<PrivacyScreen />, "ADMIN", doors, { me: at("ADMIN", "SCHOOL") });
    expect(await screen.findByText("Nothing yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
  });
});
