import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { Linking } from "react-native";
import { passOverviewSchema } from "@edulink/contracts";
import { ExpertAvailability } from "@/screens/expert/availability";
import { Mentoring } from "@/screens/shared/mentoring";
import { FamilyPractice } from "@/screens/family/practice";
import { json, mountStaff, refused } from "./staff-harness";
import { calls, ID, ME_PARENT, ME_STUDENT, renderFamily } from "./family-helpers";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

/**
 * QA-18 (QA campaign of 24 October 2026, UI-15): a door whose feature is on but needs a plan the person does not
 * hold answers 402 PLAN_REQUIRED, and the phone drew a red error card with a "Try again" that could only fail
 * again; its plan card was on the Account screen alone. Now `Failed` draws the plan card in the error's place, as
 * the web's featurePageLock does: the feature needs a plan, the plan's name and why, who it is for, what it
 * includes, the price from the person's own offer, and Subscribe, which opens the web's plan page.
 */
const locked = (plan: "STUDENT" | "TEACHER" | "EXPERT", feature?: string) => () =>
  json({ error: `This needs the ${plan === "EXPERT" ? "Expert" : plan === "STUDENT" ? "Student" : "Teacher"} plan, which you do not hold yet.`, code: "PLAN_REQUIRED", plan, ...(feature ? { feature } : {}) }, 402);
const pass = (plan: "STUDENT" | "EXPERT", amountPaise: number, yearly: number, buy: "PAY" | "INCLUDED" = "PAY") =>
  passOverviewSchema.parse({
    held: [],
    gstPercent: 18,
    offers: [
      {
        plan,
        holder: { userId: "u1", name: "ZZ Person", studentMembershipId: null, self: true },
        holdsUntil: null,
        prices: [
          { period: "MONTH", amountPaise, gstPaise: Math.round(amountPaise * 0.18), totalPaise: Math.round(amountPaise * 1.18) },
          { period: "YEAR", amountPaise: yearly, gstPaise: Math.round(yearly * 0.18), totalPaise: Math.round(yearly * 1.18) },
        ],
        buy,
      },
    ],
  });

describe("a plan-locked screen on the phone (QA-18)", () => {
  beforeEach(() => jest.restoreAllMocks());

  it("the expert's availability shows the plan card, not an error with Try again, and Subscribe opens the web's plan page", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await mountStaff(<ExpertAvailability />, "EXPERT", {
      "GET /api/v1/shared/expert/availability": locked("EXPERT", "EXPERT_SESSIONS"),
      "GET /api/v1/account/pass": () => json(pass("EXPERT", 49900, 499000)),
    });
    expect(await screen.findByText("Expert sessions needs a plan")).toBeTruthy();
    expect(screen.getByText("Expert plan")).toBeTruthy();
    expect(screen.getByText("Expert sessions is part of the Expert plan, which you do not hold yet.")).toBeTruthy();
    expect(screen.getByText("For an expert, who subscribes for themselves before offering any time to schools.")).toBeTruthy();
    expect(screen.getByText("What the plan includes")).toBeTruthy();
    expect(screen.getByText("Expert sessions")).toBeTruthy();
    expect(await screen.findByText(/₹499 a month · ₹4,990 a year/)).toBeTruthy();
    expect(screen.queryByText("This needs the Expert plan, which you do not hold yet.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Subscribe" }));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/account\/plan\?plan=EXPERT$/));
  });

  it("the mentoring list does the same, and a price not set yet is said so", async () => {
    await mountStaff(<Mentoring />, "EXPERT", {
      "GET /api/v1/shared/mentoring": locked("EXPERT", "EXPERT_SESSIONS"),
      "GET /api/v1/account/pass": () => json(pass("EXPERT", 0, 0)),
    });
    expect(await screen.findByText("Expert sessions needs a plan")).toBeTruthy();
    expect(await screen.findByText("The price has not been set yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("a pupil's practice shows the Student plan with both of its features", async () => {
    await renderFamily(<FamilyPractice />, ME_STUDENT, {
      "/api/v1/family/student/practice": locked("STUDENT", "QUESTION_BANK"),
      "/api/v1/account/pass": () => pass("STUDENT", 9900, 99000),
    });
    expect(await screen.findByText("Question bank practice needs a plan")).toBeTruthy();
    expect(screen.getByText("Student plan")).toBeTruthy();
    expect(screen.getByText("Vidura (assistant)")).toBeTruthy();
    expect(screen.getByText("Question bank practice")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("a pupil whose school's premium covers the plan meets no price and no Subscribe: the plan is included (decision 0010 decision 12)", async () => {
    await renderFamily(<FamilyPractice />, ME_STUDENT, {
      "/api/v1/family/student/practice": locked("STUDENT", "QUESTION_BANK"),
      "/api/v1/account/pass": () => pass("STUDENT", 9900, 99000, "INCLUDED"),
    });
    expect(await screen.findByText("Included by your school.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Subscribe" })).toBeNull();
    expect(screen.queryByText(/a month/)).toBeNull();
  });

  it("a guardian whose first child's school covers the plan still meets the price and Subscribe for the child the lock is about (the reader's finding on C4 (iii))", async () => {
    const offer = (studentMembershipId: string, name: string, buy: "PAY" | "INCLUDED") => ({
      plan: "STUDENT",
      holder: { userId: `u-${studentMembershipId}`, name, studentMembershipId, self: false },
      holdsUntil: null,
      prices: [
        { period: "MONTH", amountPaise: 9_900, gstPaise: 1_782, totalPaise: 11_682 },
        { period: "YEAR", amountPaise: 99_900, gstPaise: 17_982, totalPaise: 117_882 },
      ],
      buy,
    });
    await renderFamily(<FamilyPractice />, ME_PARENT, {
      "/api/v1/family/practice": locked("STUDENT", "QUESTION_BANK"),
      "/api/v1/account/pass": () => passOverviewSchema.parse({ held: [], gstPercent: 18, offers: [offer("c-covered", "ZZ Covered", "INCLUDED"), offer("c-other", "ZZ Other", "PAY")] }),
    });
    expect(await screen.findByRole("button", { name: "Subscribe" })).toBeTruthy();
    expect(screen.queryByText("Included by your school.")).toBeNull();
  });

  it("an older server's 402 naming only the plan still draws the card, headed by the plan with the server's sentence; no price line without an offer", async () => {
    await mountStaff(<ExpertAvailability />, "EXPERT", { "GET /api/v1/shared/expert/availability": locked("EXPERT") });
    expect(await screen.findAllByText("Expert plan")).toHaveLength(2);
    expect(screen.getByText("This needs the Expert plan, which you do not hold yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await waitFor(() => expect(screen.queryByText(/a month/)).toBeNull());
    expect(screen.queryByText("The price has not been set yet.")).toBeNull();
  });

  it("any other failure is still the error with Try again", async () => {
    await mountStaff(<ExpertAvailability />, "EXPERT", { "GET /api/v1/shared/expert/availability": refused("ZZ server fell over") });
    expect(await screen.findByText("ZZ server fell over")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByTestId("plan-lock")).toBeNull();
  });

  // What the plan gives there (decision 0012, decision 9): the lock draws the reading on the offer of the holder it is
  // about, each feature included or not, and the plan's own features where that offer carries none.
  const offerOf = (studentMembershipId: string | null, month: number, year: number, features?: { included: string[]; notIncluded: string[] }) => ({
    plan: "STUDENT",
    holder: { userId: `u-${studentMembershipId ?? "self"}`, name: "ZZ Person", studentMembershipId, self: studentMembershipId === null },
    holdsUntil: null,
    prices: [
      { period: "MONTH", amountPaise: month, gstPaise: Math.round(month * 0.18), totalPaise: Math.round(month * 1.18) },
      { period: "YEAR", amountPaise: year, gstPaise: Math.round(year * 0.18), totalPaise: Math.round(year * 1.18) },
    ],
    buy: "PAY",
    ...(features ? { features } : {}),
  });
  const overviewOf = (...offers: ReturnType<typeof offerOf>[]) => passOverviewSchema.parse({ held: [], gstPercent: 18, offers });
  const LEAVES_THE_ASSISTANT = { included: ["QUESTION_BANK", "COMPETITIONS", "EXPERT_SESSIONS"], notIncluded: ["ASSISTANT"] };
  const LEAVES_NOTHING = { included: ["ASSISTANT", "QUESTION_BANK", "COMPETITIONS", "EXPERT_SESSIONS"], notIncluded: [] };
  const TWO_CHILDREN = () => overviewOf(offerOf(ID.child, 5_000, 50_000, LEAVES_THE_ASSISTANT), offerOf(ID.child2, 9_900, 99_900, LEAVES_NOTHING));
  const group = () => (screen.queryByTestId("plan-features-not-included") ? "drawn" : "absent");

  it("the lock draws what the pupil's offer says the plan gives at the pupil's school, the rest named as not included now", async () => {
    await renderFamily(<FamilyPractice />, ME_STUDENT, {
      "/api/v1/family/student/practice": locked("STUDENT", "QUESTION_BANK"),
      "/api/v1/account/pass": () => overviewOf(offerOf(null, 5_000, 50_000, LEAVES_THE_ASSISTANT)),
    });
    expect(await screen.findByText(/₹50 a month/)).toBeTruthy();
    expect(`the group: ${group()}`).toBe("the group: drawn");
    expect(within(screen.getByTestId("plan-features-not-included")).getByText("Vidura (assistant)")).toBeTruthy();
    expect(screen.getByText("Included now")).toBeTruthy();
    expect(screen.getByText("Not included now")).toBeTruthy();
    expect(screen.getByText("Question bank practice")).toBeTruthy();
    expect(screen.queryByText("What the plan includes")).toBeNull();
  });

  it("an older server's offer, which says nothing of what the plan gives, draws the plan's own features as before", async () => {
    await renderFamily(<FamilyPractice />, ME_STUDENT, {
      "/api/v1/family/student/practice": locked("STUDENT", "QUESTION_BANK"),
      "/api/v1/account/pass": () => overviewOf(offerOf(null, 9_900, 99_900)),
    });
    expect(await screen.findByText(/₹99 a month/)).toBeTruthy();
    expect(`the plan's features: ${screen.queryByText("Question bank practice") ? "drawn" : "absent"}`).toBe("the plan's features: drawn");
    expect(screen.getByText("What the plan includes")).toBeTruthy();
    expect(screen.getByText("Vidura (assistant)")).toBeTruthy();
    expect(`the group: ${group()}`).toBe("the group: absent");
  });

  it("a guardian of two children at two schools: each child's lock draws what the plan gives at that child's school, and that child's price", async () => {
    const answers = { "/api/v1/family/practice": locked("STUDENT", "QUESTION_BANK"), "/api/v1/account/pass": TWO_CHILDREN };
    try {
      mockRouter.params = { child: ID.child };
      const first = await renderFamily(<FamilyPractice />, ME_PARENT, answers);
      expect(await screen.findByText(/₹50 a month/)).toBeTruthy();
      expect(`the first child's group: ${group()}`).toBe("the first child's group: drawn");
      expect(within(screen.getByTestId("plan-features-not-included")).getByText("Vidura (assistant)")).toBeTruthy();
      await first.unmount();
      mockRouter.params = { child: ID.child2 };
      await renderFamily(<FamilyPractice />, ME_PARENT, answers);
      expect(await screen.findByText(/₹99 a month/)).toBeTruthy();
      expect(`the second child's group: ${group()}`).toBe("the second child's group: absent");
      expect(screen.getByText("What the plan includes")).toBeTruthy();
    } finally {
      mockRouter.params = {};
    }
  });

  it("a guardian's lock about a child whose place carries no offer draws the plan's own features, nothing named as not included, and no price line", async () => {
    try {
      mockRouter.params = { child: "czz0000000000000000child3" };
      const { fetch } = await renderFamily(<FamilyPractice />, ME_PARENT, { "/api/v1/family/practice": locked("STUDENT", "QUESTION_BANK"), "/api/v1/account/pass": TWO_CHILDREN });
      expect(await screen.findByText("Question bank practice needs a plan")).toBeTruthy();
      await waitFor(() => expect(calls(fetch, "/api/v1/account/pass").length).toBeGreaterThan(0));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(`the plan's own features: ${screen.queryByText("Question bank practice") ? "drawn" : "absent"}`).toBe("the plan's own features: drawn");
      expect(`the group: ${group()}`).toBe("the group: absent");
      expect(screen.queryByText(/a month/)).toBeNull();
    } finally {
      mockRouter.params = {};
    }
  });

  it("an offer whose reading includes nothing draws what is not included alone", async () => {
    const none = { included: [], notIncluded: ["ASSISTANT", "QUESTION_BANK", "COMPETITIONS", "EXPERT_SESSIONS"] };
    await renderFamily(<FamilyPractice />, ME_STUDENT, {
      "/api/v1/family/student/practice": locked("STUDENT", "QUESTION_BANK"),
      "/api/v1/account/pass": () => overviewOf(offerOf(null, 9_900, 99_900, none)),
    });
    expect(await screen.findByText(/₹99 a month/)).toBeTruthy();
    expect(`the group: ${group()}`).toBe("the group: drawn");
    expect(`the heading of what is included: ${screen.queryByText("Included now") ? "drawn" : "none"}`).toBe("the heading of what is included: none");
    expect(screen.queryByText("What the plan includes")).toBeNull();
  });

  it("a lock whose offer is not on sale says so in place of Subscribe", async () => {
    await renderFamily(<FamilyPractice />, ME_STUDENT, {
      "/api/v1/family/student/practice": locked("STUDENT", "QUESTION_BANK"),
      "/api/v1/account/pass": () => overviewOf({ ...offerOf(null, 9_900, 99_900), buy: "NOT_ON_SALE" }),
    });
    expect(await screen.findByText(/₹99 a month/)).toBeTruthy();
    expect(`the sentence: ${screen.queryByText("This plan cannot be bought here yet.") ? "drawn" : "absent"}`).toBe("the sentence: drawn");
    expect(screen.queryByText("Subscribe")).toBeNull();
    expect(screen.queryByText("Payment opens in your browser, on the web.")).toBeNull();
  });
});
