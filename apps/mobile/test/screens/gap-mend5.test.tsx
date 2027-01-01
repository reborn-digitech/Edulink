/**
 * What the last look at the pages found on the phone (31 December 2026): everybody who is shown their own data at the
 * college, or a notice to answer, is let through its door; words that are asked for are asked for at their box; a card
 * with nothing to show offers no second try; and a concession waiting for the principal reads as it was given.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { COLLEGE_ROLES, LIMITED_ROLES, NOTICE_VERSION } from "@edulink/contracts";
import { ConcessionsScreen } from "@/screens/college-office/concessions";
import { TeacherCredentialsCard } from "@/screens/iqac/teacher-credentials";
import { PrivacyScreen } from "@/screens/shared/privacy";
import { allowed, type Doc } from "../contract/role-matrix";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const doc = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "..", "docs", "api", "openapi.json"), "utf8")) as Doc;
const LIMITED = [...LIMITED_ROLES] as string[];
const at = (role: Parameters<typeof me>[0]) => ({ me: { ...me(role), institutionKind: "COLLEGE", modules: ["ACADEMICS", "IQAC"] } });

it("the doors of one's own data open to every role, and a notice's answer to a college's staff", () => {
  const verdict = (method: string, path: string, role: string) => allowed(doc.paths[path]![method]!, role, LIMITED);
  for (const role of [...LIMITED, "ADMIN", "PRINCIPAL", "TEACHER", "STUDENT", "PARENT"]) {
    for (const [method, path] of [["get", "mine"], ["post", "requests"], ["post", "requests/{requestId}/withdraw"], ["post", "notice"]]) expect([role, path, verdict(method!, `/api/v1/privacy/${path}`, role)]).toEqual([role, path, "2xx"]);
  }
  const ack = "/api/v1/shared/bulletin/{postId}/ack";
  for (const role of COLLEGE_ROLES) expect([role, verdict("post", ack, role)]).toEqual([role, "2xx"]);
  // A module's staff read the notices and answer none: the server offers them no button (bulletin.ts).
  expect(verdict("post", ack, "LIBRARIAN")).toBe(403);
});

it("a request sent without the words it needs is refused at the box for them, until something is typed", async () => {
  const mine = { noticeVersion: NOTICE_VERSION, colleges: [{ schoolId: "s1", name: "ZZ Vidya College", children: [], seenAt: "2027-03-01T05:00:00.000Z" }], requests: [] };
  await mountStaff(<PrivacyScreen />, "FACULTY", {
    "GET /api/v1/privacy/mine": () => json(mine),
    "POST /api/v1/privacy/requests": () => json({ error: "ZZ needs another look", code: "BAD_REQUEST", issues: { words: "ZZ say what it is about" } }, 422),
  }, at("FACULTY"));
  await fireEvent.press(await screen.findByRole("radio", { name: "Correct the data" }));
  await fireEvent.press(screen.getByRole("button", { name: "Send to the college" }));
  expect(await screen.findByText("ZZ say what it is about")).toBeTruthy();
  expect(screen.queryByText("ZZ needs another look")).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(/^Say what it is about/), "ZZ my name");
  await waitFor(() => expect(screen.queryByText("ZZ say what it is about")).toBeNull());
});

it("a teacher with no approval on record is told so, and is offered no second try", async () => {
  await mountStaff(<TeacherCredentialsCard />, "FACULTY", { "GET /api/v1/iqac/faculty-records/credentials": () => json({ canWrite: false, university: null, items: [{ membershipId: "m1", name: "ZZ Asha", leftOn: null, approved: false, rows: [] }], left: [], counts: null }) }, at("FACULTY"));
  expect(await screen.findByText("The office has not written anything here yet.")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("an amount given for each term is read so, beside what it is worth in all", async () => {
  const waiting = { id: "c1", studentMembershipId: "m7", studentName: "ZZ Neha", kind: "AMOUNT", value: 50_000, valuePaise: 200_000, reason: "ZZ hardship", authority: "ZZ order 4", grantedBy: "ZZ Accounts", createdAt: "2027-01-01T05:00:00.000Z" };
  await mountStaff(<ConcessionsScreen />, "PRINCIPAL", {
    "GET /api/v1/accounts/concessions": () => json({ items: [waiting] }),
    "GET /api/v1/accounts/settings": () => json({ concessionLimitPaise: 100_000 }),
  }, at("PRINCIPAL"));
  expect(await screen.findByText("ZZ Neha")).toBeTruthy();
  expect(screen.getByText(/^₹500 · Worth ₹2,000/)).toBeTruthy();
});
