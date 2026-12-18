import { screen } from "@testing-library/react-native";
import { GetPaidCard } from "@/screens/expert/earnings";
import { PAYOUT, SAVED_PAYEE } from "./gig-fixtures";
import { json, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }), useLocalSearchParams: () => ({}) }));

/**
 * TA-564 (the owner's decision of 14 November 2026) put a free-offer line and an off-sale line on the expert's checklist;
 * the owner's decision of 16 December 2026 dropped the rule (a mentoring session is a one-to-one, sold per seat), so the
 * checklist names identity and the payout account alone, and no off-sale line is shown.
 */
const GET = "GET /api/v1/expert/payout";

describe("16 December 2026: the expert's checklist of charging", () => {
  it("names identity and the payout account, and no free one-to-one or off-sale line", async () => {
    await mountStaff(<GetPaidCard />, "EXPERT", { [GET]: () => json(PAYOUT(SAVED_PAYEE, {}, { kycVerified: true, payoutActive: false, canCharge: false })) });
    expect(await screen.findByText(/Identity papers verified by the operator/)).toBeTruthy();
    expect(screen.getByText(/Bank account linked with Razorpay/)).toBeTruthy();
    expect(screen.queryByText(/free one-to-one/i)).toBeNull();
    expect(screen.queryByText(/off sale/)).toBeNull();
  });
});
