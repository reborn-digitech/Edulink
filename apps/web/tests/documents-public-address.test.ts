/**
 * The four downloaded documents that carry an address carry the product's public address (4 December 2026).
 *
 * Certificates and appointment letters print "Verify this certificate at <address>/certificates/check"
 * (src/lib/certificate-pdf.tsx); hall tickets and exam documents (grade cards, transcripts, degree certificates) put the
 * address into their QR code only (src/lib/exam-cell-pdf.tsx, through checkUrl). Each route took that address from its
 * request's own URL, which names the server's binding (0.0.0.0 in the packaged image), not the product's address. Each
 * now takes cardOrigin(request.url) (src/lib/id-card.ts), as ID cards do: NEXT_PUBLIC_APP_URL, and the request's own
 * origin only where that is unset, which a deployed server refuses at start-up.
 *
 * No test reads a PDF's text or decodes a QR code, so each case stands in for the renderer and records the address the
 * route hands it. The session, the access check, the budget and the document's data are stood in for too, so that each
 * case holds the route's choice of address and nothing else; the routes' access and data have their own cases. Each
 * case puts NEXT_PUBLIC_APP_URL back as it found it (CI sets it for the whole workflow).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as certificatePdf } from "@/app/api/v1/shared/certificates/[certificateId]/pdf/route";
import { GET as letterPdf } from "@/app/api/v1/account/appointment-letters/[certificateId]/pdf/route";
import { GET as hallTicketPdf } from "@/app/api/v1/exam-cell/hall-tickets/[ticketId]/pdf/route";
import { GET as examDocumentPdf } from "@/app/api/v1/exam-cell/documents/[documentId]/pdf/route";

/** What each route handed its renderer, in order. */
const handed = vi.hoisted(() => ({ certificate: [] as string[], hallTicket: [] as string[], examDocument: [] as string[] }));

vi.mock("@/lib/certificate-pdf", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/certificate-pdf")>()),
  renderCertificatePdf: vi.fn(async (_cert: unknown, verifyUrl: string) => {
    handed.certificate.push(verifyUrl);
    return Buffer.from("%PDF-stand-in");
  }),
}));
vi.mock("@/lib/exam-cell-pdf", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/exam-cell-pdf")>()),
  renderHallTicketPdf: vi.fn(async (_doc: unknown, _t: unknown, origin: string) => {
    handed.hallTicket.push(origin);
    return Buffer.from("%PDF-stand-in");
  }),
  renderExamDocumentPdf: vi.fn(async (_doc: unknown, _t: unknown, origin: string) => {
    handed.examDocument.push(origin);
    return Buffer.from("%PDF-stand-in");
  }),
}));
// A pupil reads their own certificate without the staff check (the certificate route); the other three ask requireApiRoles.
vi.mock("@/lib/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/session")>()),
  getSession: vi.fn(async () => ({ role: "STUDENT", user: { id: "zz-docaddr-pupil" } })),
}));
vi.mock("@/lib/api-roles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-roles")>()),
  requireApiRoles: vi.fn(async () => ({ role: "TEACHER", user: { id: "zz-docaddr-staff" } })),
}));
vi.mock("@/lib/api-v1", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-v1")>()),
  budget: vi.fn(async () => null),
}));
// An appointment letter is a certificate of a staff kind (the letter route refuses any other kind).
vi.mock("@/lib/certificates", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/certificates")>()),
  certificateView: vi.fn(async (_ctx: unknown, id: string) => ({ id, serial: "ZZ-1", studentName: "ZZ Stand-in", kind: id === "zz-letter" ? "APPOINTMENT" : "BONAFIDE" })),
}));
vi.mock("@/lib/exam-cell-after", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/exam-cell-after")>()),
  hallTicketForPdf: vi.fn(async () => ({ ticket: { number: "ZZ-HT-1" } })),
  documentForPdf: vi.fn(async () => ({ row: { serial: "ZZ-DOC-1" } })),
}));
vi.mock("@/lib/i18n/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/i18n/server")>()),
  getT: vi.fn(async () => (key: string) => key),
}));

/** The product's public address, as a hosted server is given it in NEXT_PUBLIC_APP_URL. */
const PUBLIC = "https://app.example.test";
/** The origin the packaged image's route handlers see: it is started under 0.0.0.0 on port 3000 (apps/web/Dockerfile). */
const IMAGE = "http://0.0.0.0:3000";
const savedAppUrl = process.env.NEXT_PUBLIC_APP_URL;

beforeEach(() => {
  process.env.NEXT_PUBLIC_APP_URL = PUBLIC;
  handed.certificate.length = 0;
  handed.hallTicket.length = 0;
  handed.examDocument.length = 0;
});

afterEach(() => {
  if (savedAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = savedAppUrl;
});

describe("a downloaded document carries the product's public address, not the one its request names", () => {
  it("a certificate's verify line names the public address", async () => {
    const res = await certificatePdf(new Request(`${IMAGE}/api/v1/shared/certificates/zz-cert/pdf`), { params: Promise.resolve({ certificateId: "zz-cert" }) });
    expect(res.status).toBe(200);
    expect(handed.certificate).toEqual([`${PUBLIC}/certificates/check`]);
  });

  it("an appointment letter's verify line names the public address", async () => {
    const res = await letterPdf(new Request(`${IMAGE}/api/v1/account/appointment-letters/zz-letter/pdf`), { params: Promise.resolve({ certificateId: "zz-letter" }) });
    expect(res.status).toBe(200);
    expect(handed.certificate).toEqual([`${PUBLIC}/certificates/check`]);
  });

  it("a hall ticket's QR code is given the public address", async () => {
    const res = await hallTicketPdf(new Request(`${IMAGE}/api/v1/exam-cell/hall-tickets/zz-ticket/pdf`), { params: Promise.resolve({ ticketId: "zz-ticket" }) });
    expect(res.status).toBe(200);
    expect(handed.hallTicket).toEqual([PUBLIC]);
  });

  it("an exam document's QR code is given the public address", async () => {
    const res = await examDocumentPdf(new Request(`${IMAGE}/api/v1/exam-cell/documents/zz-document/pdf`), { params: Promise.resolve({ documentId: "zz-document" }) });
    expect(res.status).toBe(200);
    expect(handed.examDocument).toEqual([PUBLIC]);
  });
});
