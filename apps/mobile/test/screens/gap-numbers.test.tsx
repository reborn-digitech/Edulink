import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import type { CollegeNumbers } from "@edulink/contracts";
import { ToastProvider } from "@/components";
import { FamilyRecord } from "@/screens/family/record";
import { OfficePupilRecord } from "@/screens/staff/pupil-record";
import { json, mountStaff } from "./staff-harness";

/** RANK-07, ADMIT-15 and ADMIT-17 on the phone (24 December 2026): the student reads the numbers and the university's objection; the office writes the two numbers. */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

const WHO = "czz000000000000000pupil1";
const numbers = (over: Partial<CollegeNumbers> = {}): CollegeNumbers => ({
  prn: "ZZU-44",
  apaarId: null,
  abcId: "123412341234",
  otherProgramme: { name: "BA", institution: "ZZ Open University", mode: "DISTANCE", hoursClearOn: "2026-12-24" },
  university: { state: "OBJECTION", sentOn: "2026-08-10", reference: "ZZ/12", objections: [{ on: "2026-09-01", text: "The marksheet is not certified", repliedOn: null, reply: "" }], result: null, resultOn: null, updatedAt: "2026-09-01T05:00:00.000Z" },
  canEdit: false,
  ...over,
});
const view = (collegeNumbers?: CollegeNumbers) => ({ studentMembershipId: WHO, studentName: "ZZ Asha", className: "ZZ BSc A", studentCode: null, birthdate: null, record: null, missing: [], missingForFiling: [], complete: true, canEdit: collegeNumbers?.canEdit ?? false, penEditable: true, penChange: null, ...(collegeNumbers ? { collegeNumbers } : {}) });

it("the student reads the numbers, the objection and the second programme, and has nothing to type", async () => {
  await mountStaff(<ToastProvider><FamilyRecord /></ToastProvider>, "STUDENT", { "GET /api/v1/family/record": () => json(view(numbers())), "GET /api/v1/family/record/changes": () => json({ items: [], pending: 0 }) });
  await screen.findByText("ZZU-44");
  screen.getByText(/The marksheet is not certified/);
  screen.getByText("Not answered yet");
  screen.getByText(/ZZ Open University/);
  screen.getByText("Not on record");
  expect(screen.queryByText("Save the numbers")).toBeNull();
});

it("a decision that an objection came after is named with its day, and not read as the answer to the objection", async () => {
  const university = { ...numbers().university, state: "OBJECTION" as const, result: "PROVISIONAL" as const, resultOn: "2026-08-20" };
  await mountStaff(<ToastProvider><FamilyRecord /></ToastProvider>, "STUDENT", { "GET /api/v1/family/record": () => json(view(numbers({ university }))), "GET /api/v1/family/record/changes": () => json({ items: [], pending: 0 }) });
  await screen.findByText(/Objection to answer.*The university's decision: Eligible for now, 20/);
  expect(screen.queryByText(/Answered on/)).toBeNull();
});

it("the office adds the missing number, and a number another student has is refused in the server's words", async () => {
  mockRouter.params = { membershipId: WHO };
  let taken = true;
  const { calls } = await mountStaff(<ToastProvider><OfficePupilRecord /></ToastProvider>, "ADMIN", {
    [`GET /api/v1/office/pupil-records/${WHO}`]: () => json(view(numbers({ canEdit: true }))),
    [`POST /api/v1/admin/records/numbers/${WHO}`]: () => (taken ? json({ error: "ZZ It is on the record of ZZ Bela.", code: "CONFLICT" }, 409) : json(numbers({ canEdit: true, apaarId: "999912341234" }))),
  });
  await fireEvent.changeText(await screen.findByLabelText(/^APAAR id/), "999912341234");
  await fireEvent.press(screen.getByText("Save the numbers"));
  await screen.findByText("ZZ It is on the record of ZZ Bela.");
  taken = false;
  await fireEvent.press(screen.getByText("Save the numbers"));
  await waitFor(() => expect(screen.queryByText("ZZ It is on the record of ZZ Bela.")).toBeNull());
  // Sent with the two numbers as this screen read them, so that a screen left open writes over nobody.
  expect(calls().find((c) => c.line.includes(`/api/v1/admin/records/numbers/${WHO}`))?.body).toEqual({ apaarId: "999912341234", abcId: "123412341234", was: { apaarId: null, abcId: "123412341234" } });
});

it("what the university said for the programme before is read under its name", async () => {
  const earlier = [{ programmeCode: "ZZBSC", sentOn: "2026-08-01", reference: "ZZ1", objections: [{ on: "2026-08-10", text: "ZZ no certificate", repliedOn: null, reply: "" }], result: "NOT_ELIGIBLE" as const, resultOn: "2026-09-01" }];
  const university = { state: "NOT_SENT" as const, sentOn: null, reference: null, objections: [], result: null, resultOn: null, updatedAt: "2026-12-01T05:00:00.000Z", earlier };
  await mountStaff(<ToastProvider><FamilyRecord /></ToastProvider>, "STUDENT", { "GET /api/v1/family/record": () => json(view(numbers({ university }))), "GET /api/v1/family/record/changes": () => json({ items: [], pending: 0 }) });
  await screen.findByText("Not sent to the university");
  screen.getByText("What the university said for ZZBSC, the programme before");
  screen.getByText(/ZZ1.*ZZ no certificate.*Not eligible/);
});

it("a school's pupil has no such part", async () => {
  mockRouter.params = { membershipId: WHO };
  await mountStaff(<ToastProvider><OfficePupilRecord /></ToastProvider>, "ADMIN", { [`GET /api/v1/office/pupil-records/${WHO}`]: () => json(view()) });
  await screen.findByText("ZZ BSc A");
  expect(screen.queryByTestId("college-numbers")).toBeNull();
});
