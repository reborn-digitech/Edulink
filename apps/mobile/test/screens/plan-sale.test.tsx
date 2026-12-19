import { fireEvent, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { passOverviewSchema } from "@edulink/contracts";
import { API_BASE } from "@/lib/api";
import { PlanLock } from "@/components/plan-lock";
import { PlanCard } from "@/screens/shared/plan-card";
import { FamilyPractice } from "@/screens/family/practice";
import { json, mountStaff } from "./staff-harness";
import { ID, ME_PARENT, child, renderFamily } from "./family-helpers";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

/**
 * THE SALE'S SIGN AND LINK ON THE PHONE (decision 0012, point 17, and its amendment to point 32, clause (e)). The plan
 * card a locked screen draws, and the account screen's plan card, say under the person's own offer that their date of
 * birth is not on record where the offer says so. Subscribe names the school and the role the phone is working in, or
 * the child a guardian's lock is about, whose own offer gives the price; with no offer for that child and none of the
 * person's own, no price line is drawn.
 */
const SENTENCE = "Your date of birth is not on your school's record. Ask your school's office to add it.";
const AFTER_CHECK = "Your school's office can do this once Shalaghar has checked your school.";
const PASS = "GET /api/v1/account/pass";
type Buy = "PAY" | "ASK_GUARDIAN" | "NOT_ON_SALE" | "NOT_ASKED";
type Sign = { college: boolean; afterCheck: boolean };
/** One offer, for oneself or a child's place, its figures in paise for a month and a year (none where 0). */
const offer = (plan: "STUDENT" | "TEACHER" | "EXPERT", buy: Buy, month: number, year: number, more: { place?: string; sign?: Sign } = {}) => ({
  plan,
  holder: { userId: `u-${more.place ?? "self"}`, name: "ZZ Person", studentMembershipId: more.place ?? null, self: !more.place },
  holdsUntil: null,
  prices:
    month > 0
      ? [
          { period: "MONTH", amountPaise: month, gstPaise: Math.round(month * 0.18), totalPaise: Math.round(month * 1.18) },
          { period: "YEAR", amountPaise: year, gstPaise: Math.round(year * 0.18), totalPaise: Math.round(year * 1.18) },
        ]
      : [],
  buy,
  ...(more.sign ? { birthdateNotOnRecord: more.sign } : {}),
});
const overview = (...offers: ReturnType<typeof offer>[]) => passOverviewSchema.parse({ held: [], gstPercent: 18, offers });
/** Where Subscribe sent the browser, the web's address taken off. */
const linkOf = (open: jest.SpyInstance) => String(open.mock.calls[0]?.[0] ?? "none").replace(API_BASE, "");
const lockedStudent = () =>
  new Response(JSON.stringify({ error: "This needs the Student plan, which you do not hold yet.", code: "PLAN_REQUIRED", plan: "STUDENT", feature: "QUESTION_BANK" }), { status: 402 });

describe("the sale's sign and link on the phone", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    // Linking.openURL is one jest.fn of react-native's mock for the whole run: each case starts with its calls cleared.
    jest.spyOn(Linking, "openURL").mockClear();
    mockRouter.params = {};
  });

  it("the lock and the account card draw the sentence for a student with no date of birth on record, and the sentence that follows where the sign says so", async () => {
    const lock = await mountStaff(<PlanLock plan="STUDENT" feature="QUESTION_BANK" />, "STUDENT", { [PASS]: () => json(overview(offer("STUDENT", "NOT_ON_SALE", 9_900, 99_900, { sign: { college: false, afterCheck: false } }))) });
    expect(await screen.findByText(SENTENCE)).toBeTruthy();
    await lock.unmount();
    await mountStaff(<PlanCard />, "STUDENT", { [PASS]: () => json(overview(offer("STUDENT", "ASK_GUARDIAN", 9_900, 99_900, { sign: { college: false, afterCheck: true } }))) });
    expect(await screen.findByText(`${SENTENCE} ${AFTER_CHECK}`)).toBeTruthy();
  });

  it("not for a student with a date of birth, nor while the plan is not asked for", async () => {
    const dated = await mountStaff(<PlanLock plan="STUDENT" feature="QUESTION_BANK" />, "STUDENT", { [PASS]: () => json(overview(offer("STUDENT", "NOT_ON_SALE", 9_900, 99_900))) });
    expect(await screen.findByText("₹99 a month · ₹999 a year")).toBeTruthy();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    await dated.unmount();
    await mountStaff(<PlanLock plan="STUDENT" feature="QUESTION_BANK" />, "STUDENT", { [PASS]: () => json(overview(offer("STUDENT", "NOT_ASKED", 0, 0))) });
    expect(await screen.findByText("The price has not been set yet.")).toBeTruthy();
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it("an offer with no sign draws as before", async () => {
    await mountStaff(<PlanLock plan="STUDENT" feature="QUESTION_BANK" />, "STUDENT", { [PASS]: () => json(overview(offer("STUDENT", "PAY", 9_900, 99_900))) });
    expect(await screen.findByText("₹99 a month · ₹999 a year")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Subscribe" })).toBeTruthy();
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it("Subscribe names the school and the role the phone is working in", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await mountStaff(<PlanLock plan="TEACHER" feature="TEACHER_SESSIONS" />, "TEACHER", { [PASS]: () => json(overview(offer("TEACHER", "PAY", 19_900, 199_900))) });
    await screen.findByText("₹199 a month · ₹1,999 a year");
    await fireEvent.press(screen.getByRole("button", { name: "Subscribe" }));
    expect(`the link: ${linkOf(open)}`).toBe("the link: /account/plan?plan=TEACHER&school=s1&role=TEACHER");
  });

  it("for a guardian the lock's link names the child", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await renderFamily(<FamilyPractice />, ME_PARENT, {
      "/api/v1/family/practice": lockedStudent,
      "/api/v1/family/children": () => ({ children: [child(ID.child, "ZZ Asha"), child(ID.child2, "ZZ Ravi")] }),
      "/api/v1/account/pass": () => overview(offer("STUDENT", "PAY", 9_900, 99_900, { place: ID.child }), offer("STUDENT", "PAY", 14_900, 149_900, { place: ID.child2 })),
    });
    await screen.findByText("₹99 a month · ₹999 a year");
    await fireEvent.press(screen.getByRole("button", { name: "Subscribe" }));
    expect(`the link: ${linkOf(open)}`).toBe(`the link: /account/plan?plan=STUDENT&child=${ID.child}`);
  });

  it("an expert's link is as before", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await mountStaff(<PlanLock plan="EXPERT" feature="EXPERT_SESSIONS" />, "EXPERT", { [PASS]: () => json(overview(offer("EXPERT", "PAY", 49_900, 499_900))) });
    await screen.findByText("₹499 a month · ₹4,999 a year");
    await fireEvent.press(screen.getByRole("button", { name: "Subscribe" }));
    expect(`the link: ${linkOf(open)}`).toBe("the link: /account/plan?plan=EXPERT");
  });

  it("for a guardian the lock prices the child it is about, of two children at two prices", async () => {
    await mountStaff(<PlanLock plan="STUDENT" feature="QUESTION_BANK" studentMembershipId={ID.child2} />, "PARENT", {
      [PASS]: () => json(overview(offer("STUDENT", "PAY", 9_900, 99_900, { place: ID.child }), offer("STUDENT", "PAY", 14_900, 149_900, { place: ID.child2 }))),
    });
    expect(await screen.findByText("₹149 a month · ₹1,499 a year")).toBeTruthy();
  });

  it("for a guardian the lock about a child whose place carries no offer draws no price line, and none of another child's", async () => {
    await mountStaff(
      <>
        <PlanLock plan="STUDENT" feature="QUESTION_BANK" studentMembershipId={ID.child2} />
        <PlanLock plan="STUDENT" feature="QUESTION_BANK" studentMembershipId={ID.child} />
      </>,
      "PARENT",
      { [PASS]: () => json(overview(offer("STUDENT", "PAY", 9_900, 99_900, { place: ID.child }))) },
    );
    await screen.findAllByText("₹99 a month · ₹999 a year");
    expect(`the price lines: ${screen.queryAllByText(/ a month · /).length}`).toBe("the price lines: 1");
  });
});
