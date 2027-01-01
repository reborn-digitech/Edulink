import { screen } from "@testing-library/react-native";
import { ToastProvider } from "@/components";
import { json, me, mountStaff, type Answers } from "./staff-harness";
import { FamilyCertificates } from "@/screens/family/certificates";
import { CertificateView } from "@/screens/shared/certificate";
import { CertificateIssue } from "@/screens/staff/certificate-issue";
import { StaffCertificates } from "@/screens/staff/certificates";
import { Signatures } from "@/screens/staff/signatures";
import type { ReactElement } from "react";

/**
 * The day on a paper is the day at the institution that issued it, as its PDF and the public check have it, and not the
 * first ten letters of the instant, which are the day by UTC. The college here is in New York, so that the day differs
 * from UTC's and from the zone of the machine that runs this: 02:00 by UTC is ten in the evening of the day before there.
 */
const CERT = "czz00000000000000000cert1";
const PUPIL = "czz0000000000000000child1";
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: { id: "czz00000000000000000cert1" } as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

const ISSUED = "2026-08-11T02:00:00.000Z";
const TAKEN_BACK = "2026-09-01T02:00:00.000Z";
const ASKED = "2026-07-21T02:00:00.000Z";
const row = { id: CERT, kind: "BONAFIDE", locale: "en", serial: "ZZ/1", title: "ZZ Bonafide", studentMembershipId: PUPIL, studentName: "ZZ Asha", issuedAt: ISSUED, revokedAt: TAKEN_BACK };
const request = { id: "czz000000000000000000req1", studentMembershipId: PUPIL, studentName: "ZZ Asha", className: null, kind: "BONAFIDE", purpose: "ZZ", status: "ISSUED", requestedByName: "ZZ Asha", certificateId: CERT, serial: "ZZ/1", declineReason: null, decidedAt: ISSUED, createdAt: ASKED, revokedAt: TAKEN_BACK };
const paper = {
  ...row,
  intro: "ZZ",
  rows: [],
  outro: "ZZ",
  layout: { showLogo: false, showAddress: false, useBrandColour: false, signatureLeft: "", signatureRight: "", footerNote: "", paper: "A4" },
  purpose: null,
  remark: null,
  className: null,
  school: { name: "ZZ College", code: "ZZ", logoPath: null, addressLine: null, city: null, region: null, postalCode: null, contactPhone: null, contactEmail: null, brandPrimary: null },
  code: "ZZQ7-K2M9",
  issuedByName: "ZZ Office",
  revokedReason: "ZZ",
  missing: [],
  canRevoke: false,
};

const open = (ui: ReactElement, role: "ADMIN" | "STUDENT", answers: Answers) =>
  mountStaff(<ToastProvider>{ui}</ToastProvider>, role, answers, { me: { ...me(role), timeZone: "America/New_York" } });

describe("the day on a paper", () => {
  it("is the institution's on the paper itself, taken back included", async () => {
    await open(<CertificateView />, "STUDENT", { [`GET /api/v1/shared/certificates/${CERT}`]: () => json(paper) });
    expect(await screen.findByText(/10\/08\/2026/)).toBeTruthy();
    expect(screen.getByText(/31\/08\/2026/)).toBeTruthy();
    expect(screen.queryByText(/11\/08\/2026|01\/09\/2026/)).toBeNull();
  });

  it("is the institution's on the student's list and on what they asked for", async () => {
    await open(<FamilyCertificates />, "STUDENT", { "GET /api/v1/family/certificates": () => json({ items: [row] }), "GET /api/v1/family/certificate-requests": () => json({ items: [request], kinds: ["BONAFIDE"] }) });
    expect(await screen.findByText(/ZZ\/1 · Issued .*10\/08\/2026/)).toBeTruthy();
    expect(await screen.findByText(/20\/07\/2026/)).toBeTruthy();
    expect(screen.getByText(/31\/08\/2026/)).toBeTruthy();
    expect(screen.queryByText(/11\/08\/2026|21\/07\/2026|01\/09\/2026/)).toBeNull();
  });

  it("is the institution's on the office's queue of what was asked for", async () => {
    mockRouter.params = {};
    await open(<CertificateIssue />, "ADMIN", { "GET /api/v1/office/certificate-requests": () => json({ items: [request], pending: 0 }), "GET /api/v1/office/certificate-templates": () => json({ templates: [], presets: [], placeholders: [] }) });
    expect(await screen.findByText(/20\/07\/2026/)).toBeTruthy();
    expect(screen.getByText(/31\/08\/2026/)).toBeTruthy();
  });

  it("is the institution's on the office's list and on the papers that wait for a signature", async () => {
    const list = await open(<StaffCertificates />, "ADMIN", { "GET /api/v1/office/certificates": () => json({ items: [row] }) });
    expect(await screen.findByText(/ZZ\/1 · Issued .*10\/08\/2026/)).toBeTruthy();
    await list.unmount();
    await open(<Signatures />, "ADMIN", { "GET /api/v1/office/signatures": () => json({ mine: { image: null, updatedAt: null }, seal: { image: null, updatedAt: null }, canSetSeal: true, waiting: [{ id: "ps1", paperKind: "CERTIFICATE", paperId: CERT, count: 1, title: "ZZ Bonafide", serial: "ZZ/1", studentName: "ZZ Asha", requestedByName: "ZZ Office", createdAt: ISSUED }] }) });
    expect(await screen.findByText(/ZZ Office.*10\/08\/2026/)).toBeTruthy();
  });
});
