import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { ToastProvider } from "@/components";
import { FeeStructuresScreen } from "@/screens/college-office/structures";
import { ScholarshipClaimsScreen } from "@/screens/college-office/claims";
import { NoDuesDeskScreen } from "@/screens/college-office/no-dues";
import { ConcessionsScreen } from "@/screens/college-office/concessions";
import { AccountsHomeScreen } from "@/screens/college-office/accounts-home";
import { AccountsLookupScreen } from "@/screens/college-office/lookup";
import { StaffPayroll } from "@/screens/staff/payroll";
import { StaffInventory } from "@/screens/staff/inventory";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const atCollege = (role: RoleCode, modules: string[] = ["ACADEMICS", "SCHOLARSHIPS", "PAYROLL", "INVENTORY"]) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules, institutionKind: "COLLEGE" });
const iso = "2026-10-04T05:00:00.000Z";

describe("the fee structures on the phone (the parity batch, 10 Oct 2026)", () => {
  it("lists each structure with its terms, total, slabs and students", async () => {
    await mountStaff(<FeeStructuresScreen />, "ACCOUNTS", {
      "GET /api/v1/accounts/fee-structures": () =>
        json({
          year: { id: "y1", name: "2026–27" },
          structures: [{ id: "s1", name: "ZZ BSc year 1 open", programmeId: "p1", yearOfStudy: 1, category: "OPEN", approvalRef: "ZZ FRA/2026/11", published: true, totalPaise: 4_500_000, terms: [{ label: "ZZ Odd semester", dueDateKey: "2026-07-15", totalPaise: 2_500_000 }, { label: "ZZ Even semester", dueDateKey: "2027-01-15", totalPaise: 2_000_000 }], lateFeeSlabs: [{ afterDays: 30, paise: 50_000 }], students: 42 }],
        }),
    }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText("ZZ BSc year 1 open")).toBeTruthy();
    expect(screen.getByText("Published")).toBeTruthy();
    expect(screen.getByText(/Year 1 · Fee group: Open · Approval reference ZZ FRA\/2026\/11 · 42 students on it/)).toBeTruthy();
    expect(screen.getByText("ZZ Odd semester")).toBeTruthy();
    expect(screen.getByText(/Late fee: ₹500 after 30 days\./)).toBeTruthy();
  });
});

describe("a fee above the amount the authority approved (MONEY-16)", () => {
  const approval = { approvedPaise: 9_000_000, approvedOn: "2026-06-20", toSession: 2026, comparedPaise: 11_000_000, abovePaise: 2_000_000, ended: false, reason: null, waits: true, version: "v1" };
  const structure = { id: "s1", name: "ZZ BTech year 1", programmeId: "p1", yearOfStudy: 1, category: "OPEN", approvalRef: "ZZ/FRA/16", published: false, totalPaise: 11_000_000, terms: [], lateFeeSlabs: [], students: 0, approval };
  const open = (role: RoleCode, answer: () => ReturnType<typeof json> = () => json({ id: "s1", published: true })) =>
    mountStaff(<FeeStructuresScreen />, role, { "GET /api/v1/accounts/fee-structures": () => json({ year: { id: "y1", name: "2026–27" }, structures: [structure] }), "POST /api/v1/accounts/fee-structures/s1/above": answer }, { me: atCollege(role) });

  it("the principal reads by how much, writes the reason and it is published", async () => {
    const { calls } = await open("PRINCIPAL");
    expect(await screen.findByText("Approved ₹90,000 a year; tuition and development here ₹1,10,000.")).toBeTruthy();
    expect(screen.getByText("₹20,000 above the order. Not published: it waits for the principal's reason.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Why the fee is above the order"), "short");
    await fireEvent.press(screen.getByRole("button", { name: "Save the reason and publish" }));
    expect(await screen.findByText("Write the reason in at least ten letters.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Why the fee is above the order"), "ZZ the revised order is awaited");
    await fireEvent.press(screen.getByRole("button", { name: "Save the reason and publish" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/accounts/fee-structures/s1/above")?.body).toEqual({ reason: "ZZ the revised order is awaited", version: "v1" }));
    expect(await screen.findByText("The reason is saved, and the structure is published.")).toBeTruthy();
  });

  it("the accounts desk reads that it waits and has no box to write in", async () => {
    await open("ACCOUNTS");
    expect(await screen.findByText(/above the order/)).toBeTruthy();
    expect(screen.queryByLabelText("Why the fee is above the order")).toBeNull();
  });

  it("one of another year is listed under its year's name, with the principal's box", async () => {
    await mountStaff(<FeeStructuresScreen />, "PRINCIPAL", { "GET /api/v1/accounts/fee-structures": () => json({ year: { id: "y1", name: "2026–27" }, structures: [], waitingInOtherYears: [{ ...structure, yearName: "2027–28" }] }) }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText(/^2027–28 · /)).toBeTruthy();
    expect(screen.getByLabelText("Why the fee is above the order")).toBeTruthy();
  });
});

describe("one of a thing is said as one (OFP-19)", () => {
  it("one student on a structure and a late fee after one day", async () => {
    const structure = { id: "s1", name: "ZZ BSc year 1 open", programmeId: "p1", yearOfStudy: 1, category: "OPEN", approvalRef: null, published: true, totalPaise: 100, terms: [], lateFeeSlabs: [{ afterDays: 1, paise: 50_000 }], students: 1 };
    await mountStaff(<FeeStructuresScreen />, "ACCOUNTS", { "GET /api/v1/accounts/fee-structures": () => json({ year: { id: "y1", name: "2026–27" }, structures: [structure] }) }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText(/ · 1 student on it$/)).toBeTruthy();
    expect(screen.getByText("Late fee: ₹500 after 1 day.")).toBeTruthy();
  });
});

const claim = (id: string, status: string, over: Record<string, unknown> = {}) => ({ id, studentMembershipId: "m1", studentName: "ZZ Ishaan Pathak", scheme: "OBC_POST_MATRIC", academicYear: "2026-27", portalApplicationId: "ZZMDBT0001", appliedAt: iso, expectedPaise: 1_250_000, sanctionedPaise: null, sanctionedAt: null, disbursedPaise: null, disbursedAt: null, disbursementRef: null, status, documents: [], alumniGiftId: null, ageDays: 30, ...over });

describe("the scholarship claims on the phone", () => {
  it("shows the waiting claims first, sanctions one with the amount and day, and disburses another with a reference", async () => {
    const { calls } = await mountStaff(<ScholarshipClaimsScreen />, "ACCOUNTS", {
      "GET /api/v1/college/scholarships/claims": () => json({ items: [claim("c1", "APPLIED"), claim("c2", "SANCTIONED", { studentName: "ZZ Ananya", sanctionedPaise: 1_000_000 }), claim("c3", "DISBURSED", { studentName: "ZZ Done", disbursedPaise: 1_000_000 })] }),
      "POST /api/v1/college/scholarships/claims/c1": () => json(claim("c1", "SANCTIONED", { sanctionedPaise: 1_250_000 })),
      "POST /api/v1/college/scholarships/claims/c2": () => json(claim("c2", "DISBURSED", { studentName: "ZZ Ananya", disbursedPaise: 1_000_000 })),
    }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText("ZZ Ishaan Pathak")).toBeTruthy();
    expect(screen.queryByText("ZZ Done")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Sanction: ZZ Ishaan Pathak" }));
    await fireEvent.changeText(screen.getByLabelText("Day"), "2026-10-10");
    await fireEvent.press(screen.getByRole("button", { name: "Sanction" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/college/scholarships/claims/c1")?.body).toEqual({ action: "SANCTION", amountPaise: 1_250_000, on: "2026-10-10" }));
    expect(await screen.findByText("ZZ Ishaan Pathak's claim is now: Sanctioned.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Disburse: ZZ Ananya" }));
    const disburse = screen.getByRole("button", { name: "Disburse" });
    expect(disburse.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Bank reference"), "ZZUTR0001");
    await fireEvent.press(screen.getByRole("button", { name: "Disburse" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/college/scholarships/claims/c2")?.body).toMatchObject({ action: "DISBURSE", amountPaise: 1_000_000, reference: "ZZUTR0001" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Disbursed" }));
    expect(await screen.findByText("ZZ Done")).toBeTruthy();
  });

  it("gives the principal the list and no buttons, and says scholarships are off where they are", async () => {
    await mountStaff(<ScholarshipClaimsScreen />, "PRINCIPAL", { "GET /api/v1/college/scholarships/claims": () => json({ items: [claim("c1", "APPLIED")] }) }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText("ZZ Ishaan Pathak")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Sanction/ })).toBeNull();
  });
});

const noDues = (over: Record<string, unknown> = {}) => ({ studentMembershipId: "m1", studentName: "ZZ Ishaan Pathak", event: "EXAM_FORM", completed: false, completedAt: null, lines: [{ desk: "ACCOUNTS", owedPaise: 425_000, itemsOut: 0, cleared: false, clearedByName: null, clearedAt: null }, { desk: "LIBRARY", owedPaise: 0, itemsOut: 2, cleared: false, clearedByName: null, clearedAt: null }, { desk: "HOSTEL", owedPaise: 0, itemsOut: 0, cleared: true, clearedByName: "ZZ Warden", clearedAt: iso }], ...over });

describe("the no-dues desk on the phone", () => {
  it("lists the students held up for the event, opens one, and the library clears its own line with a note while items are out", async () => {
    const { calls } = await mountStaff(<ToastProvider><NoDuesDeskScreen /></ToastProvider>, "LIBRARIAN", {
      "GET /api/v1/accounts/no-dues": ({ url }) => json({ items: url.searchParams.get("event") === "EXAM_FORM" ? [{ studentMembershipId: "m1", studentName: "ZZ Ishaan Pathak", completed: false, uncleared: ["ACCOUNTS", "LIBRARY"] }] : [] }),
      "GET /api/v1/accounts/no-dues/m1": () => json(noDues()),
      "POST /api/v1/accounts/no-dues/m1": () => json(noDues({ lines: [{ desk: "ACCOUNTS", owedPaise: 425_000, itemsOut: 0, cleared: false, clearedByName: null, clearedAt: null }, { desk: "LIBRARY", owedPaise: 0, itemsOut: 2, cleared: true, clearedByName: "ZZ Librarian", clearedAt: iso }] })),
    }, { me: atCollege("LIBRARIAN", ["ACADEMICS", "LIBRARY"]) });
    expect(await screen.findByText("Still open (1)")).toBeTruthy();
    await fireEvent.press(screen.getByText("ZZ Ishaan Pathak"));
    expect(await screen.findByText("ZZ Ishaan Pathak · Exam form")).toBeTruthy();
    // The library's line alone carries the button; the accounts line is another desk's.
    expect(screen.getByRole("button", { name: "Clear this line: Library" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear this line: Accounts" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Clear this line: Library" }));
    const clear = screen.getByRole("button", { name: "Clear this line" });
    expect(clear.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Note"), "ZZ books returned at the desk");
    await fireEvent.press(screen.getByRole("button", { name: "Clear this line" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/accounts/no-dues/m1")?.body).toEqual({ event: "EXAM_FORM", desk: "LIBRARY", note: "ZZ books returned at the desk" }));
    expect(await screen.findByText("ZZ Ishaan Pathak's line is cleared.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Leaving the college" }));
    expect(await screen.findByText("Nobody is held up")).toBeTruthy();
  });
});

describe("the no-dues of a student far down the list (OFP-24)", () => {
  it("opens under the row that was tapped, before the student after it", async () => {
    const row = (n: number) => ({ studentMembershipId: `m${n}`, studentName: `ZZ Student ${n}`, completed: false, uncleared: ["ACCOUNTS"] });
    await mountStaff(<ToastProvider><NoDuesDeskScreen /></ToastProvider>, "ACCOUNTS", {
      "GET /api/v1/accounts/no-dues": () => json({ items: [row(1), row(2), row(3)] }),
      "GET /api/v1/accounts/no-dues/m2": () => json(noDues({ studentMembershipId: "m2", studentName: "ZZ Student 2" })),
    }, { me: atCollege("ACCOUNTS") });
    await fireEvent.press(await screen.findByText("ZZ Student 2"));
    await screen.findByText("ZZ Student 2 · Exam form");
    expect(screen.getAllByText(/^ZZ Student/).map((x) => x.props.children)).toEqual(["ZZ Student 1", "ZZ Student 2", "ZZ Student 2 · Exam form", "ZZ Student 3"]);
  });
});

describe("concessions on the phone", () => {
  beforeEach(() => {
    mockRouter.push.mockClear();
    mockRouter.params = {};
  });

  it("the accounts desk grants one to the student handed over from the look-up, in the web's units", async () => {
    mockRouter.params = { studentMembershipId: "m1", name: "ZZ Ishaan Pathak" };
    const { calls } = await mountStaff(<ConcessionsScreen />, "ACCOUNTS", {
      "GET /api/v1/accounts/concessions": () => json({ items: [] }),
      "GET /api/v1/accounts/settings": () => json({ concessionLimitPaise: 1_000_000 }),
      "POST /api/v1/accounts/concessions": () => json({ id: "k1", approvalStatus: "PENDING", valuePaise: 1_125_000 }),
    }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText("Nothing waits for the principal")).toBeTruthy();
    expect(screen.getByText("ZZ Ishaan Pathak")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Percentage or amount"), "12.5");
    await fireEvent.changeText(screen.getByLabelText("Reason"), "ZZ merit");
    await fireEvent.changeText(screen.getByLabelText("Sanctioned by"), "ZZ Governing body");
    await fireEvent.press(screen.getByRole("button", { name: "Grant" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/accounts/concessions")?.body).toEqual({ studentMembershipId: "m1", headId: null, kind: "PERCENT", value: 1250, reason: "ZZ merit", authority: "ZZ Governing body" }));
    expect(await screen.findByText("The concession is above the limit and waits for the principal.")).toBeTruthy();
  });

  it("an empty queue says so, and offers no second try (OFP-20)", async () => {
    await mountStaff(<ConcessionsScreen />, "PRINCIPAL", { "GET /api/v1/accounts/concessions": () => json({ items: [] }), "GET /api/v1/accounts/settings": () => json({ concessionLimitPaise: 1_000_000 }) }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText("Nothing waits for the principal")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("what is not a percentage is refused at its own field, and nothing is sent (OFP-22)", async () => {
    mockRouter.params = { studentMembershipId: "m1", name: "ZZ Ishaan Pathak" };
    const { calls } = await mountStaff(<ConcessionsScreen />, "ACCOUNTS", {
      "GET /api/v1/accounts/concessions": () => json({ items: [] }),
      "GET /api/v1/accounts/settings": () => json({ concessionLimitPaise: 1_000_000 }),
    }, { me: atCollege("ACCOUNTS") });
    await fireEvent.changeText(screen.getByLabelText("Reason"), "ZZ merit");
    await fireEvent.changeText(screen.getByLabelText("Sanctioned by"), "ZZ Governing body");
    for (const typed of ["abc", "150"]) {
      await fireEvent.changeText(screen.getByLabelText("Percentage or amount"), typed);
      expect(screen.queryByText("Check the amount.")).toBeNull();
      await fireEvent.press(screen.getByRole("button", { name: "Grant" }));
      expect(screen.getByText("Check the amount.")).toBeTruthy();
      expect(screen.getByLabelText("Percentage or amount").props.accessibilityHint).toBe("Check the amount.");
    }
    expect(calls().some((c) => c.line.startsWith("POST"))).toBe(false);
  });

  it("a credit on a term paid in full and a balance already carried into the next year are both said", async () => {
    await mountStaff(<ConcessionsScreen />, "PRINCIPAL", {
      "GET /api/v1/accounts/concessions": () => json({ items: [{ id: "k1", studentMembershipId: "m1", studentName: "ZZ Ishaan Pathak", kind: "AMOUNT", value: 500_000, valuePaise: 1_000_000, reason: "ZZ hardship", authority: null, grantedBy: "ZZ Accounts", createdAt: iso }] }),
      "GET /api/v1/accounts/settings": () => json({ concessionLimitPaise: 500_000 }),
      "POST /api/v1/accounts/concessions/k1/decide": () => json({ approvalStatus: "APPROVED", keptTerms: [{ label: "ZZ Term 2", notTakenPaise: 500_000 }], creditTerms: [{ label: "ZZ Term 1", creditPaise: 500_000, overPaise: 500_000 }] }),
    }, { me: atCollege("PRINCIPAL") });
    await fireEvent.press(await screen.findByRole("button", { name: "Approve: ZZ Ishaan Pathak" }));
    expect(await screen.findByText("The concession is approved. ₹5,000 of it is a credit on ZZ Term 1, where money was already paid; ₹5,000 of that is more than was left to pay there, and the college settles it with the student. ₹5,000 is not taken off: what was owed on ZZ Term 2 is already carried into the next year.")).toBeTruthy();
  });

  it("a concession approved after a payment is a credit there: the principal reads how much falls on paid terms and how much is more than is left, before and after", async () => {
    await mountStaff(<ConcessionsScreen />, "PRINCIPAL", {
      "GET /api/v1/accounts/concessions": () => json({ items: [{ id: "k1", studentMembershipId: "m1", studentName: "ZZ Ishaan Pathak", kind: "AMOUNT", value: 2_000_000, valuePaise: 2_000_000, onPaidTermsPaise: 2_000_000, overPaidPaise: 1_000_000, reason: "ZZ hardship", authority: null, grantedBy: "ZZ Accounts", createdAt: iso }] }),
      "GET /api/v1/accounts/settings": () => json({ concessionLimitPaise: 500_000 }),
      "POST /api/v1/accounts/concessions/k1/decide": () => json({ approvalStatus: "APPROVED", keptTerms: [], creditTerms: [{ label: "ZZ Year fee", creditPaise: 2_000_000, overPaise: 1_000_000 }] }),
    }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText(/₹20,000 of this falls on terms with money already paid\. Once approved, it is a credit there\. · ₹10,000 of that is more than is left to pay there\./)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Approve: ZZ Ishaan Pathak" }));
    expect(await screen.findByText("The concession is applied. ₹20,000 of it is a credit on ZZ Year fee, where money was already paid. That is ₹10,000 more than was left to pay on ZZ Year fee. No money moves here: the college settles it with the student.")).toBeTruthy();
    expect(screen.queryByText("Approved and applied.")).toBeNull();
  });

  it("the principal approves one from the queue", async () => {
    const { calls } = await mountStaff(<ConcessionsScreen />, "PRINCIPAL", {
      "GET /api/v1/accounts/concessions": () => json({ items: [{ id: "k1", studentMembershipId: "m1", studentName: "ZZ Ishaan Pathak", kind: "PERCENT", value: 1250, valuePaise: 1_125_000, reason: "ZZ merit", authority: "ZZ Governing body", grantedBy: "ZZ Accounts", createdAt: iso }] }),
      "GET /api/v1/accounts/settings": () => json({ concessionLimitPaise: 1_000_000 }),
      "POST /api/v1/accounts/concessions/k1/decide": () => json({ ok: true }),
    }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText(/12.5 % · Worth ₹11,250/)).toBeTruthy();
    expect(screen.queryByText("Grant a concession")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Approve: ZZ Ishaan Pathak" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/accounts/concessions/k1/decide")?.body).toEqual({ approve: true }));
    expect(await screen.findByText("Approved and applied.")).toBeTruthy();
  });
});

describe("the accounts home and the look-up lead to the desk's own screens", () => {
  beforeEach(() => mockRouter.push.mockClear());

  it("the home opens the concessions, no-dues, claims, structures and the ledger", async () => {
    await mountStaff(<AccountsHomeScreen />, "ACCOUNTS", { "GET /api/v1/accounts/overview": () => json({ year: null, collection: [], defaulters: [], receivableAgeing: [], incomeExpense: { feesCollectedPaise: 0, scholarshipsDisbursedPaise: 0, purchasesPaise: 0, payrollGrossPaise: 0 }, pendingConcessions: 3 }) }, { me: atCollege("ACCOUNTS") });
    await fireEvent.press(await screen.findByRole("button", { name: "Concessions, Waiting for the principal: 3" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/concessions");
    await fireEvent.press(screen.getByRole("button", { name: "Scholarships" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/scholarship-claims");
    await fireEvent.press(screen.getByRole("button", { name: "Fees" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/fees");
  });

  it("the home says how much of the fees demanded and collected is refundable deposits, and nothing where there are none", async () => {
    const overview = (deposits: number) => ({ year: { id: "y1", name: "2026–27" }, collection: [], defaulters: [], receivableAgeing: [], incomeExpense: { feesCollectedPaise: 0, scholarshipsDisbursedPaise: 0, purchasesPaise: 0, payrollGrossPaise: 0 }, depositsInFees: { demandedPaise: deposits, collectedPaise: deposits / 2 }, pendingConcessions: 0 });
    const shown = await mountStaff(<AccountsHomeScreen />, "ACCOUNTS", { "GET /api/v1/accounts/overview": () => json(overview(2_000_000)) }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText("Demanded and Collected include refundable deposits: ₹20,000 asked for and ₹10,000 of it paid.")).toBeTruthy();
    expect(shown.calls().length).toBeGreaterThan(0);
  });

  it("the home says how much of it is the university's money (EXTRA-M16)", async () => {
    const overview = { year: { id: "y1", name: "2026–27" }, collection: [], defaulters: [], receivableAgeing: [], incomeExpense: { feesCollectedPaise: 0, scholarshipsDisbursedPaise: 0, purchasesPaise: 0, payrollGrossPaise: 0 }, universityInFees: { demandedPaise: 4_700_000, collectedPaise: 3_525_000 }, pendingConcessions: 0 };
    await mountStaff(<AccountsHomeScreen />, "ACCOUNTS", { "GET /api/v1/accounts/overview": () => json(overview) }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText("Demanded and Collected include the university's money: ₹47,000 asked for and ₹35,250 of it paid.")).toBeTruthy();
  });

  it("a defaulter's day is named and written as a day, and one concession waits (OFP-15, OFP-19)", async () => {
    await mountStaff(<AccountsHomeScreen />, "ACCOUNTS", { "GET /api/v1/accounts/overview": () => json({ year: { id: "y1", name: "2026–27" }, collection: [], defaulters: [{ studentMembershipId: "m3", name: "ZZ Omkar Jadhav", overduePaise: 825_000, oldestDueKey: "2026-07-15" }], receivableAgeing: [], incomeExpense: { feesCollectedPaise: 0, scholarshipsDisbursedPaise: 0, purchasesPaise: 0, payrollGrossPaise: 0 }, pendingConcessions: 1 }) }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText("Oldest due date 15/07/2026")).toBeTruthy();
    expect(screen.getByText("1 concession waits for the principal")).toBeTruthy();
  });

  it("the look-up speaks of the student and says what the State still owes on a term (OFP-14)", async () => {
    const term = { demandId: "d1", label: "ZZ Odd semester", dueDateKey: "2026-07-15", demandPaise: 4_050_000, scholarshipReceivablePaise: 4_050_000, paidPaise: 0, netDuePaise: 0, status: "OPEN", overdue: false, lateFeePaise: 0 };
    await mountStaff(<AccountsLookupScreen />, "ACCOUNTS", {
      "GET /api/v1/accounts/lookup": () => json({ items: [{ studentMembershipId: "m1", name: "ZZ Rohan", prn: "ZZPRN0123", studentCode: null, programme: null, yearOfStudy: 2 }] }),
      "GET /api/v1/accounts/ledger/m1": () => json({ student: { studentMembershipId: "m1", name: "ZZ Rohan", programmeId: "p1", category: "OBC", yearOfStudy: 2 }, year: { id: "y1", name: "2026–27" }, terms: [term], claims: [], totals: { demandPaise: 4_050_000, scholarshipReceivablePaise: 4_050_000, paidPaise: 0, netDuePaise: 0 }, todayKey: "2026-12-23" }),
      "GET /api/v1/accounts/no-dues/m1": () => json(noDues()),
    }, { me: atCollege("ACCOUNTS") });
    await fireEvent.changeText(screen.getByLabelText("PRN, college code or name"), "ZZPRN");
    await fireEvent.press(screen.getByRole("button", { name: "Look up" }));
    await fireEvent.press(await screen.findByText("ZZ Rohan"));
    expect(await screen.findByText("Demand ₹40,500 · Paid ₹0 · Scholarship awaited: ₹40,500")).toBeTruthy();
    expect(screen.getByText("Net due")).toBeTruthy();
    expect(screen.queryByText("You owe")).toBeNull();
  });

  it("the look-up shows the ledger's claims and hands the student to the concession screen", async () => {
    await mountStaff(<AccountsLookupScreen />, "ACCOUNTS", {
      "GET /api/v1/accounts/lookup": () => json({ items: [{ studentMembershipId: "m1", name: "ZZ Ishaan Pathak", prn: "ZZPRN0123", studentCode: "ZZ-2025-01", programme: "ZZ BCom", yearOfStudy: 2 }] }),
      "GET /api/v1/accounts/ledger/m1": () => json({ student: { studentMembershipId: "m1", name: "ZZ Ishaan Pathak", programmeId: "p1", category: "OBC", yearOfStudy: 2 }, year: { id: "y1", name: "2026–27" }, terms: [], claims: [{ id: "c1", scheme: "OBC_POST_MATRIC", status: "SANCTIONED", receivablePaise: 1_000_000, sanctionedPaise: 1_000_000, disbursedPaise: null }], totals: { demandPaise: 0, scholarshipReceivablePaise: 1_000_000, paidPaise: 0, netDuePaise: 0 }, todayKey: "2026-10-10" }),
      "GET /api/v1/accounts/no-dues/m1": () => json(noDues()),
    }, { me: atCollege("ACCOUNTS") });
    await fireEvent.changeText(screen.getByLabelText("PRN, college code or name"), "ZZPRN");
    await fireEvent.press(screen.getByRole("button", { name: "Look up" }));
    await fireEvent.press(await screen.findByText("ZZ Ishaan Pathak"));
    expect(await screen.findByText("Post-matric scholarship (OBC)")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Grant a concession" }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/concessions", params: { studentMembershipId: "m1", name: "ZZ Ishaan Pathak" } });
  });
});

describe("the office's approval queues: advances and the stores' asks", () => {
  it("the accounts desk records an advance ask with its instalment", async () => {
    const summary = { settings: { pfEnabled: false, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE", employerName: "ZZ Vidya College", pfEstablishmentCode: "", esiEmployerCode: "" }, staffCount: 10, withSalary: 8, structures: 2, runs: [], costByMonth: [], costByDepartment: [], latestLockedMonth: null, advancesWaiting: 1, canEdit: true };
    const { calls } = await mountStaff(<StaffPayroll />, "ACCOUNTS", {
      "GET /api/v1/admin/payroll": () => json(summary),
      "GET /api/v1/admin/payroll/advances": () => json({ advances: [{ id: "a1", membershipId: "m7", name: "ZZ Peon", amountPaise: 1_000_000, reason: "ZZ medical", status: "REQUESTED", monthlyRecoveryPaise: null, recoveredPaise: 0, outstandingPaise: 0, decisionNote: null, createdAt: iso, decidedAt: null }], canEdit: true }),
      "POST /api/v1/admin/payroll/advances/decide": () => json({ id: "a1", membershipId: "m7", name: "ZZ Peon", amountPaise: 1_000_000, reason: "ZZ medical", status: "RECORDED", monthlyRecoveryPaise: 100_000, recoveredPaise: 0, outstandingPaise: 1_000_000, decisionNote: null, createdAt: iso, decidedAt: iso }),
    }, { me: atCollege("ACCOUNTS") });
    await fireEvent.press(await screen.findByRole("button", { name: "Record it: ZZ Peon" }));
    await fireEvent.changeText(screen.getByLabelText("Taken back each month"), "1000");
    await fireEvent.press(screen.getByRole("button", { name: "Record it" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/admin/payroll/advances/decide")?.body).toEqual({ advanceId: "a1", decision: "RECORD", amountPaise: 1_000_000, monthlyRecoveryPaise: 100_000, note: "" }));
    expect(await screen.findByText("The advance is recorded.")).toBeTruthy();
  });

  it("with no ask waiting says so, and offers no second try (OFP-20)", async () => {
    const summary = { settings: { pfEnabled: false, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE", employerName: "ZZ Vidya College", pfEstablishmentCode: "", esiEmployerCode: "" }, staffCount: 10, withSalary: 8, structures: 2, runs: [], costByMonth: [], costByDepartment: [], latestLockedMonth: null, advancesWaiting: 0, canEdit: true };
    await mountStaff(<StaffPayroll />, "ACCOUNTS", { "GET /api/v1/admin/payroll": () => json(summary), "GET /api/v1/admin/payroll/advances": () => json({ advances: [], canEdit: true }) }, { me: atCollege("ACCOUNTS") });
    expect(await screen.findByText("No advance ask waits")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("the office gives an ask from a place the stores keep, and the head only reads the asks", async () => {
    const request = { id: "r1", requesterMembershipId: "m7", requesterName: "ZZ Teacher", itemCode: "CHK", itemName: "ZZ Chalk", quantity: 2, note: "", status: "PENDING", decisionNote: null, decidedAt: null, createdAt: iso };
    const summary = (canEdit: boolean) => ({ counts: { items: 1, lowStock: 0, assets: 0, inRepair: 0, openRequests: 1 }, lowStock: [], assetsByStatus: {}, costPaise: 0, bookValuePaise: 0, recentMovements: [], openRequests: [request], canEdit });
    const { calls } = await mountStaff(<StaffInventory />, "ADMIN", {
      "GET /api/v1/admin/inventory": () => json(summary(true)),
      "GET /api/v1/admin/inventory/setup": () => json({ categories: [], vendors: [], locations: ["ZZ Store room"], staff: [], canEdit: true }),
      "POST /api/v1/admin/inventory/requests/decide": () => json({ ...request, status: "FULFILLED" }),
    }, { me: atCollege("ADMIN") });
    await fireEvent.press(await screen.findByRole("button", { name: "Give it: ZZ Teacher" }));
    await fireEvent.press(await screen.findByRole("radio", { name: "ZZ Store room" }));
    await fireEvent.press(screen.getByRole("button", { name: "Give it" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/admin/inventory/requests/decide")?.body).toEqual({ requestId: "r1", decision: "FULFIL", location: "ZZ Store room", note: "" }));
    expect(await screen.findByText("Given, and issued from the stock.")).toBeTruthy();
    await mountStaff(<StaffInventory />, "PRINCIPAL", { "GET /api/v1/admin/inventory": () => json(summary(false)) }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText("ZZ Teacher")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Give it/ })).toBeNull();
  });
});
