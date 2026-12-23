import "server-only";
import { CASE_KINDS, CASE_COMMITTEE, caseDays, isRelief, type CaseDetail, type CaseKind, type CasePrintQuery } from "@edulink/contracts";
import { AccessError } from "../access-error";
import { dateKeyInZone, formatDateKey, todayKey } from "../dates";
import { db } from "../db";
import { translator, type Translate, type TranslationKey } from "../i18n/dictionary";
import type { Locale } from "../i18n/locales";
import { RuleRefusal } from "../rule-refusal";
import type { ActiveContext } from "../session";
import { forCaseDesk } from "../tenant-context";
import { casePersonOf, openCase } from "./access";
import { namesLeftOut, paperFor, printable, toldWords, withoutNames, wordsOfOrder, type CasePaper } from "./paper-list";
import { drawSheet, type Sheet } from "./paper-sheet";
import { caseDetail } from "./work";

/**
 * THE PAPERS OF A CASE (24 Dec 2026): the copy of the complaint for the other side, or in ragging what the committee tells them in its place, the call to a hearing, the cover of the
 * committee's report, the notice to show cause, an order, and the reply where ragging was not upheld, each in English,
 * Hindi or Marathi. The opening is written down as a print before anything of the case is read, so every request writes one
 * and no page fetches a paper by itself. A paper is worked out from the case as the reader's own seat is given it
 * (paper-list.ts), is addressed to one person, and names no witness and nobody else complained of, nor whoever reported ragging.
 */
export async function casePaper(ctx: ActiveContext, caseId: string, q: Pick<CasePrintQuery, "paper" | "about" | "to">, locale: Locale, now: Date = new Date()): Promise<{ bytes: Buffer; filename: string }> {
  const { sheet, reference } = await casePaperSheet(ctx, caseId, q, locale, now);
  return { bytes: await drawSheet(sheet), filename: `${reference}.pdf` };
}

/** What stands on the paper, before it is drawn. */
export async function casePaperSheet(ctx: ActiveContext, caseId: string, q: Pick<CasePrintQuery, "paper" | "about" | "to">, locale: Locale, now: Date = new Date()): Promise<{ sheet: Sheet; reference: string }> {
  const person = casePersonOf(ctx);
  const seat = person && (await openCase(person, caseId, "PRINT", null, now));
  // Named in it, of another committee, not on it any more, or no such case: one answer. The office that may only enter the police report has nothing to print.
  if (!person || !seat || seat.policeAlone) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const d = await caseDetail(ctx, caseId, now, seat, CASE_KINDS);
  const found = paperFor(d, q);
  if (found === "POLICE_FIRST") throw new RuleRefusal("caseWork.refusePoliceFirst", 409);
  if (found === "WHICH") throw new RuleRefusal("casePapers.refuseWhich", 422);
  if (found === "NONE") throw new RuleRefusal("casePapers.refuseNone", 409);

  const [school, parties] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: seat.schoolId }, select: { name: true, addressLine: true, city: true, region: true, postalCode: true, timezone: true } }),
    // Asked of the case itself: a witness's name is left out of what the head prints too, who is not told who the witnesses are.
    forCaseDesk(() => db.caseParty.findMany({ where: { caseId, schoolId: seat.schoolId }, select: { id: true, part: true, typedName: true, member: { select: { user: { select: { name: true, preferredName: true } } } } } })),
  ]);
  const t = translator(locale);
  const { hidden, others } = namesLeftOut(d.kind, parties, found.to);

  let lacks = false;
  const fit = (text: string) => {
    const p = printable(text.trim());
    lacks ||= p.lacks;
    return p.text;
  };
  const typed = (text: string) => fit(withoutNames(text, hidden, others, t("casePapers.leftOut")));
  const to = d.people.find((p) => p.id === found.to) ?? null;
  const body = bodyOf({ d, found, to, t, locale, zone: school.timezone, now, typed });
  const sheet: Sheet = {
    fileTitle: d.reference,
    college: fit(school.name),
    address: fit([school.addressLine, school.city, school.region, school.postalCode].filter(Boolean).join(", ")),
    title: t(found.paper === "COPY" && d.kind === "RAGGING" ? "casePapers.toldHead" : `casePapers.title.${found.paper}`),
    facts: [
      [t("casePapers.reference"), d.reference],
      [t("casePapers.date"), formatDateKey(body.on, { day: "numeric", month: "long", year: "numeric" }, locale)],
      // The report is the college's own; every other paper goes to one person, or waits for a name by hand.
      [t("casePapers.to"), found.paper === "REPORT_COVER" ? t("casePapers.toHead") : to ? fit(to.name) : BLANK],
    ],
    sections: body.sections,
    sign: [t("casePapers.signFor", { who: body.from }), t("casePapers.signName")],
    footer: `${d.reference} · ${t("casePapers.confidential")}`,
    pageOf: (page, pages) => t("casePapers.pageOf", { page, pages }),
  };
  if (lacks) sheet.sections.push({ paragraphs: [t("casePapers.cannotPrint")] });
  return { sheet, reference: d.reference };
}

const BLANK = "........................................................";

type Making = { d: CaseDetail; found: CasePaper; to: CaseDetail["people"][number] | null; t: Translate; locale: Locale; zone: string; now: Date; typed: (text: string) => string };
type Body = { on: string; from: string; sections: Sheet["sections"] };

function bodyOf({ d, found, to, t, locale, zone, now, typed }: Making): Body {
  const say = (path: string, vars?: Record<string, string | number>) => t(path as TranslationKey, vars);
  const day = (key: string) => formatDateKey(key, { day: "numeric", month: "long", year: "numeric" }, locale);
  const dayIn = (iso: string) => dateKeyInZone(new Date(iso), zone);
  const discipline = d.kind === "DISCIPLINE";
  const committee = CASE_COMMITTEE[d.kind as CaseKind];
  const ofCommittee = committee ? say(`casePages.seat.${committee}`) : t("casePapers.fromCollege");
  const steps = d.steps.filter((s) => !s.struck && !s.withheld);
  /** The latest such step that is this person's or names nobody. */
  const last = (code: string) => steps.filter((s) => s.code === code && (!s.partyId || s.partyId === found.to)).at(-1);
  const theStep = steps.find((s) => s.id === found.about);
  const today = todayKey(zone, now);
  const action = (code: string) => say(`${discipline ? "discipline" : "casePages"}.action.${code}`);
  const lasts = (o: CaseDetail["orders"][number]) => (o.fromOn && o.toOn ? t("casePapers.period", { from: day(o.fromOn), to: day(o.toOn) }) : null);
  const words = (heading: string, text: string): Sheet["sections"] => (text.trim() ? [{ heading, paragraphs: [typed(text)] }] : []);

  switch (found.paper) {
    case "COPY": {
      const on = last("COPY_SENT") ? dayIn(last("COPY_SENT")!.at) : today;
      // Neither the complaint nor its paper: both can show who reported it.
      if (d.kind === "RAGGING")
        return {
          on,
          from: ofCommittee,
          sections: [{ paragraphs: [t("casePapers.toldIntro", { date: day(d.receivedOn) })] }, ...words(t("casePapers.causeCharge"), toldWords(steps, (s) => !s.partyId || s.partyId === found.to)), { paragraphs: [t("casePapers.copyReplyRagging")] }],
        };
      const by = d.people.filter((p) => p.part === "COMPLAINANT").map((p) => p.name).join(", ");
      return {
        on,
        from: ofCommittee,
        sections: [
          { paragraphs: [t("casePapers.copyIntro", { date: day(d.receivedOn) }), ...(by ? [t("casePapers.copyBy", { name: typed(by) })] : [])] },
          ...words(t("casePapers.copyWords"), d.text),
          { paragraphs: [...(d.attachmentFileId ? [t("casePapers.copyAttachment")] : []), t("casePapers.copyReply")] },
        ],
      };
    }
    case "HEARING_NOTICE":
      return {
        on: dayIn(theStep!.at),
        from: ofCommittee,
        sections: [
          { paragraphs: [t("casePapers.hearingIntro")] },
          theStep!.note.trim() ? { heading: t("casePapers.hearingWhen"), paragraphs: [typed(theStep!.note)] } : { heading: t("casePapers.hearingWhen"), rows: [[t("casePapers.hearingDay"), BLANK], [t("casePapers.hearingPlace"), BLANK]] },
          { paragraphs: [t("casePapers.hearingSpeak"), ...(d.kind === "HARASSMENT" ? [t("casePapers.hearingNoLawyer"), ...(to?.part === "WITNESS" ? [] : [t("casePapers.hearingMissed")])] : [])] },
        ],
      };
    case "REPORT_COVER": {
      const on = (code: string) => steps.filter((s) => s.code === code).map((s) => day(dayIn(s.at)));
      const row = (label: string, days: string[]): [string, string][] => (days.length > 0 ? [[label, days.join(", ")]] : []);
      const report = steps.filter((s) => s.code === "REPORT").at(-1)!;
      const appeal = lastDays(d, zone);
      // What the committee recommends is what it proposed, whatever was decided on it since, on appeal too; nobody is named beside it.
      // A proposal its proposer took back was decided in nobody's name (orders.ts, takeBackOrder), and was never asked for.
      const asked = d.orders.filter((o) => !o.relief && !(o.state === "SET_ASIDE" && o.decidedAt && !o.inNameOf));
      return {
        on: dayIn(report.at),
        from: ofCommittee,
        sections: [
          { paragraphs: [t("casePapers.coverIntro")] },
          {
            rows: [
              [t("casePapers.coverKind"), say(`casePages.kind.${d.kind}`)],
              [t("casePapers.coverReceived"), day(d.receivedOn)],
              ...row(t("casePapers.coverBegun"), on("INQUIRY_BEGUN").slice(0, 1)),
              ...row(t("casePapers.coverHearings"), on("HEARING")),
              ...row(t("casePapers.coverEnded"), on("INQUIRY_ENDED").slice(-1)),
              [t("casePapers.coverReport"), day(dayIn(report.at))],
              [t("casePapers.coverFinding"), say(`caseWork.finding.${d.finding}`)],
              ...(appeal.either ? [[t("casePapers.coverAppeal"), day(appeal.either)] as [string, string]] : []),
            ],
          },
          { heading: t(d.kind === "RAGGING" ? "casePapers.coverActionsRagging" : "casePapers.coverActions"), paragraphs: asked.length > 0 ? [...new Set(asked.map((o) => [action(o.actionCode), lasts(o)].filter(Boolean).join(", ")))] : [t("casePapers.coverNoActions")] },
          ...(d.kind === "HARASSMENT" ? [{ paragraphs: [t("casePapers.coverCollege")] }] : []),
        ],
      };
    }
    case "SHOW_CAUSE": {
      const until = caseDays({ kind: d.kind, receivedAt: d.receivedAt }, [{ code: "SHOW_CAUSE", at: theStep!.at }], zone).find((x) => x.code === "ANSWER")?.dueOn;
      const proposed = d.orders.filter((o) => !o.relief && o.partyId === found.to && (o.state === "PROPOSED" || o.state === "APPROVED"));
      return {
        on: dayIn(theStep!.at),
        from: t("casePapers.fromCollege"),
        sections: [
          { paragraphs: [t(discipline ? "casePapers.causeIntroDiscipline" : "casePapers.causeIntro")] },
          ...(discipline ? words(t("casePapers.causeCharge"), d.charge) : []),
          ...(proposed.length > 0 && !discipline ? [{ heading: t("casePapers.causeProposed"), paragraphs: proposed.map((o) => [action(o.actionCode), lasts(o)].filter(Boolean).join(", ")) }] : []),
          ...words(t("casePapers.causeWords"), theStep!.note),
          { paragraphs: [until ? t("casePapers.causeAnswerBy", { date: day(until) }) : t("casePapers.causeAnswer")] },
        ],
      };
    }
    case "ORDER": {
      const o = d.orders.find((x) => x.id === found.about)!;
      const decided = o.decidedAt ?? o.proposedAt;
      const { meant, decision } = wordsOfOrder(o, steps);
      const reasons = [o.reasons, decision].map((x) => x.trim()).filter(Boolean);
      const authority = o.inNameOf ? say(`casePages.authority.${o.inNameOf}`) : t("casePapers.fromCollege");
      return {
        on: dayIn(decided),
        from: authority,
        sections: [
          { paragraphs: [t("casePapers.orderIntro", { who: authority, date: day(dayIn(decided)) })] },
          { rows: [[t("casePapers.orderWhat"), action(o.actionCode)], ...(meant ? [[t("casePapers.orderMeant"), typed(meant)] as [string, string]] : []), ...(lasts(o) ? [[t("casePapers.orderDays"), lasts(o)!] as [string, string]] : [])] },
          ...(reasons.length > 0 ? [{ heading: t("casePapers.orderReasons"), paragraphs: reasons.map(typed) }] : []),
          { paragraphs: o.relief || isRelief(o.actionCode) ? [t("casePapers.orderRelief")] : appealLines(d, to, zone, today, t, day) },
        ],
      };
    }
    case "NOT_UPHELD":
      return {
        on: last("FINDINGS_SERVED") ? dayIn(last("FINDINGS_SERVED")!.at) : today,
        from: ofCommittee,
        sections: [{ paragraphs: [t("casePapers.notUpheldIntro", { date: day(d.receivedOn) }), say(`casePapers.notUpheld.${d.finding}`), t("casePapers.notUpheldMeans"), t("casePapers.notUpheldAgain")] }],
      };
  }
}

/** The last day to appeal in a harassment case, for either side and for an employee under the Act; none for the other two kinds. */
function lastDays(d: CaseDetail, zone: string): { either: string | null; employee: string | null } {
  const days = caseDays({ kind: d.kind, receivedAt: d.receivedAt }, d.steps.filter((s) => !s.struck && s.code === "REPORT").map((s) => ({ code: s.code, at: s.at })), zone);
  const of = (code: string) => days.find((x) => x.code === code)?.dueOn ?? null;
  return { either: of("APPEAL"), employee: of("EMPLOYEE_APPEAL") };
}
/** To whom the person punished may appeal, and until when where a rule says so. */
function appealLines(d: CaseDetail, to: Making["to"], zone: string, today: string, t: Translate, day: (key: string) => string): string[] {
  if (d.kind === "RAGGING") return [t("casePapers.appealRagging")];
  if (d.kind === "DISCIPLINE") return [t("casePapers.appealDiscipline")];
  const { either, employee } = lastDays(d, zone);
  const line = (last: string, open: TranslationKey, past: TranslationKey) => t(last < today ? past : open, { date: day(last) });
  return [
    ...(either ? [line(either, "casePapers.appealUntil", "casePapers.appealPast")] : []),
    // The Act's time is an employee's own and that of a case about one; of a typed name nobody can say, and it is told (orders.ts, appealRight).
    ...(employee && (to?.student !== true || d.people.some((p) => p.part === "COMPLAINED_OF" && p.student === false)) ? [line(employee, "casePapers.appealEmployeeUntil", "casePapers.appealEmployeePast")] : []),
  ];
}
