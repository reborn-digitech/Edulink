import "server-only";
import { FEE_PROPOSAL_ADMISSIONS, FEE_PROPOSAL_PAPER_TEXT as W } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { audit } from "./audit";
import { feeProposal, sessionName } from "./fee-proposal";
import { translator, type TranslationKey } from "./i18n/dictionary";
import type { FilingDocument, FilingSection } from "./iqac-filings";
import type { ActiveContext } from "./session";
import { db } from "./db";

/**
 * A SESSION'S FEE PROPOSAL AS A PAPER to work from when the authority's own form is filled: the amounts asked by course, the
 * cost sheet and the student numbers as they are typed. In English, as the form is. It says of itself that it is not the
 * authority's form, whose format was not checked.
 */
const t = translator("en", "COLLEGE");
const NONE = W.none;
const rupees = (paise: number | null) => (paise === null ? NONE : formatPaise(paise, "en"));
/** The width of each kind of admission, in points of a page 500 wide: its longest word, "Management" the longest, on one line, and air before the next. */
const KIND_WIDTH: Record<(typeof FEE_PROPOSAL_ADMISSIONS)[number], number> = { CAP: 26, INSTITUTE: 40, MANAGEMENT: 54, NRI: 26, MINORITY: 40, TFWS: 36, NOT_RECORDED: 46 };
const dayOf = (key: string | null) => (key ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`)) : NONE);

export async function feeProposalDocument(ctx: ActiveContext, year: number): Promise<FilingDocument> {
  const [p, school] = await Promise.all([feeProposal(ctx, year), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId! }, select: { name: true, affiliatingUniversity: true, aicteApprovalRef: true } })]);
  const studyYear = (n: number | null) => (n === null ? t("collegeOffice.proposalEveryYear") : String(n));
  const lines = (side: "INCOME" | "SPENDING" | "APART"): FilingSection["table"] => ({
    head: [W.line, W.amount, W.from],
    rows: p.lines.filter((l) => l.side === side).map((l) => [t(`collegeOffice.${side === "APART" ? "proposalLine" : "yearHead"}_${l.code}` as TranslationKey), rupees(l.paise), l.paise === null ? "" : l.from === "YEAR_ACCOUNT" ? W.fromAccounts : W.typed]),
    wide: 0,
  });
  const typed = p.students.filter((s) => s.students !== null);
  const kinds = FEE_PROPOSAL_ADMISSIONS.filter((k) => typed.some((s) => s.admissionKind === k));
  const rowsOf = [...new Set(typed.map((s) => `${s.year}|${s.programmeId}`))];
  const accounts = W.accounts(p.accountYear);
  const costs: FilingSection[] = [
    { heading: `${W.income}, ${accounts}`, table: lines("INCOME") },
    { heading: `${W.spending}, ${accounts}`, table: lines("SPENDING") },
    { heading: W.apart, table: lines("APART"), paragraphs: [W.apartNote] },
    {
      heading: W.students,
      ...(typed.length
        ? {
            table: {
              head: [W.session, W.course, ...kinds.map((k) => t((k === "NOT_RECORDED" ? "collegeOffice.proposalKindNone" : `collegeOffice.quota${k}`) as TranslationKey)), W.total],
              rows: rowsOf.map((key) => {
                const mine = typed.filter((s) => `${s.year}|${s.programmeId}` === key);
                return [sessionName(mine[0]!.year), mine[0]!.programmeName, ...kinds.map((k) => mine.find((s) => s.admissionKind === k)?.students ?? "—"), mine.reduce((a, s) => a + s.students!, 0)];
              }),
              widths: [42, 156, ...kinds.map((k) => KIND_WIDTH[k]), 34],
            },
            paragraphs: [W.studentsNote],
          }
        : { paragraphs: [NONE] }),
    },
  ];
  return {
    title: W.title(sessionName(year)),
    subtitle: W.working,
    school: school.name,
    sections: [
      {
        heading: W.college,
        rows: [
          [W.name, school.name],
          [W.state, p.state ?? NONE],
          [W.university, school.affiliatingUniversity ?? NONE],
          [W.council, school.aicteApprovalRef ?? NONE],
          [W.sentOn, dayOf(p.sentOn)],
          [W.application, p.applicationNumber ?? NONE],
          ...(p.lateCause ? ([[W.late, p.lateCause]] as [string, string][]) : []),
          [W.interimOf, dayOf(p.interimOrderOn)],
          [W.finalOf, dayOf(p.finalOrderOn)],
          [W.reviewOn, dayOf(p.reviewAskedOn)],
          ...(p.bound ? ([[W.auditedOn, dayOf(p.accountAuditedOn)]] as [string, string][]) : []),
        ],
      },
      {
        heading: W.tuition,
        ...(p.courses.length ? { table: { head: [W.course, W.yearOfStudy, W.asked, W.interim, W.final], rows: p.courses.map((c) => [c.programmeName, studyYear(c.yearOfStudy), rupees(c.askedPaise), rupees(c.interimPaise), rupees(c.finalPaise)]), wide: 0 } } : { paragraphs: [NONE] }),
      },
      ...(p.bound ? costs : []),
    ],
    footer: `${school.name} · ${W.short(sessionName(year))}`,
  };
}

export async function feeProposalPdf(ctx: ActiveContext, year: number): Promise<{ filename: string; bytes: Buffer }> {
  const doc = await feeProposalDocument(ctx, year);
  await audit({ schoolId: ctx.schoolId!, actorUserId: ctx.user.id, action: "college.fees.proposalPaper", targetType: "FeeProposal", targetId: String(year), meta: { year } });
  const { renderFilingPdf } = await import("./iqac-pdf");
  return { filename: `fee-proposal-${sessionName(year)}.pdf`, bytes: await renderFilingPdf(doc) };
}
