import "server-only";
import { academicYearOf, academicYearWindow, isPrintedResearch, isResearchDetailKind, NEAREST_RESEARCH_KIND, PATENT_STATUSES, researchCountsIn, researchDetailFields, type CitationSource, type ResearchDetail, type ResearcherIds } from "@edulink/contracts";
import { hardestFirst, holdersOf, lockYears, type Holder } from "./closed-records";
import { db } from "./db";
import { readJson, readJsonArray } from "./json";
import { RuleRefusal } from "./access-error";
import type { TranslationKey } from "./i18n/dictionary";

/**
 * WHAT AN ENTRY OF THE RESEARCH REGISTER SAYS, AND HOW IT COUNTS (24 December 2026): the one place that reads the entry's
 * JSON, names its teachers, checks what is typed and says which return holds it. The writers are in iqac.ts.
 */

export type ResearchTx = typeof db;
type Named = { facultyMembershipId: string | null; facultyIdsJson: string | null };

/** Every teacher on an entry, the first one first. */
export const teachersOn = (i: Named): string[] => [...new Set([i.facultyMembershipId, ...readJsonArray<string>(i.facultyIdsJson)].filter((x): x is string => Boolean(x)))];
/** The entries one of these teachers is on, wherever they stand among the teachers. */
export const onEntry = (membershipIds: readonly string[]) => [{ facultyMembershipId: { in: [...membershipIds] } }, ...membershipIds.map((id) => ({ facultyIdsJson: { contains: `"${id}"` } }))];
export const detailOf = (raw: string | null): ResearchDetail => readJson<ResearchDetail>(raw, {});
export const researcherIdsOf = (raw: string | null | undefined): ResearcherIds => readJson<ResearcherIds>(raw, {});

/** The kind as every phone knows it, with the exact one beside it where it came later. */
export const kindSent = (kind: string) => (isResearchDetailKind(kind) ? { kind: NEAREST_RESEARCH_KIND[kind] as never, detailKind: kind } : { kind: kind as never });

/**
 * Money given to a teacher for a conference is entered under the conference: it is support (NAAC 6.3.2), neither a book nor a
 * paper, unless the entry also says where the paper was printed.
 */
export function isBookOrPaper(i: { kind: string; amountLakhs: number | null; detailJson: string | null }): boolean {
  if (i.kind === "BOOK") return true;
  if (i.kind !== "CONFERENCE") return false;
  const d = detailOf(i.detailJson);
  return !((i.amountLakhs ?? 0) > 0) || Boolean(d.journal || d.publisher || d.doi || d.issn || d.isbn);
}

/** Each teacher's publications: a paper of two counts once for each, a retracted one for nobody. */
export async function publicationsByTeacher(schoolId: string): Promise<Map<string, number>> {
  const rows = await db.researchItem.findMany({ where: { schoolId, kind: "PUBLICATION", retractedOn: null }, select: { facultyMembershipId: true, facultyIdsJson: true } });
  const out = new Map<string, number>();
  for (const r of rows) for (const id of teachersOn(r)) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/** The teachers an entry may name, for the form's lists. */
export async function researchTeachers(schoolId: string): Promise<{ id: string; name: string }[]> {
  const rows = await db.membership.findMany({ where: { schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, orderBy: { user: { name: "asc" } }, select: { id: true, user: { select: { name: true } } } });
  return rows.map((r) => ({ id: r.id, name: r.user.name }));
}

/** Patents by the calendar year of each step, as the ranking and the engineering report ask for them; the newest year first. */
export function patentYears(items: readonly { kind: string; retractedOn: string | null; detailJson: string | null }[]) {
  const years = new Map<number, { year: number; filed: number; published: number; granted: number }>();
  const add = (day: string | undefined, step: "filed" | "published" | "granted") => {
    if (!day) return;
    const year = Number(day.slice(0, 4));
    const row = years.get(year) ?? years.set(year, { year, filed: 0, published: 0, granted: 0 }).get(year)!;
    row[step] += 1;
  };
  for (const i of items) {
    if (i.kind !== "PATENT") continue;
    const p = detailOf(i.detailJson).patent;
    add(p?.filedOn, "filed");
    add(p?.publishedOn, "published");
    add(p?.grantedOn, "granted");
  }
  return [...years.values()].sort((a, b) => b.year - a.year);
}

/** The latest count of each entry by each source, added up; the h-index is of the entries on this register alone. */
export function citationTotals(items: readonly { retractedOn: string | null; detailJson: string | null }[]) {
  const by = new Map<CitationSource, number[]>();
  for (const i of items) {
    if (i.retractedOn) continue;
    const latest = new Map<CitationSource, { on: string; count: number }>();
    for (const c of detailOf(i.detailJson).citations ?? []) if ((latest.get(c.source)?.on ?? "") <= c.on) latest.set(c.source, c);
    for (const [source, c] of latest) (by.get(source) ?? by.set(source, []).get(source)!).push(c.count);
  }
  return [...by].map(([source, counts]) => ({ source, papers: counts.length, count: counts.reduce((a, n) => a + n, 0), hIndex: counts.sort((a, b) => b - a).filter((n, i) => n >= i + 1).length }));
}

/** The words of a paper as a list prints it: its title, where it was printed and its identifier. */
export function citedTitle(title: string, detailJson: string | null): string {
  const d = detailOf(detailJson);
  const place = [d.journal, d.volume && (d.issue ? `${d.volume}(${d.issue})` : d.volume), d.pages].filter(Boolean).join(", ");
  return [title, place, d.doi && `DOI ${d.doi}`, d.patent?.grantNo ?? d.patent?.applicationNo].filter(Boolean).join(" · ");
}

/* What is typed ---------------------------------------------------------------- */

const refuse = (key: TranslationKey, field: string, vars?: Record<string, string | number>) => new RuleRefusal(key, 422, vars, field);

/** "https://doi.org/10.1000/ABC" and "doi:10.1000/abc" are one identifier: it is kept bare and in small letters, as capitals do not tell two apart. */
function doiOf(typed: string): string {
  const doi = typed.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "");
  if (!/^10\.\d{4,9}\/\S+$/.test(doi)) throw refuse("papers.refuseDoi", "detail.doi");
  return doi;
}
const sumOf = (digits: string, weight: (i: number) => number) => [...digits].reduce((a, c, i) => a + (c === "X" ? 10 : Number(c)) * weight(i), 0);
/** The last figure of an ISSN or an ISBN is worked out from the others, so a slip of the hand shows. */
function issnOf(typed: string): string {
  const s = typed.toUpperCase().replace(/[^0-9X]/g, "");
  if (!/^\d{7}[\dX]$/.test(s) || sumOf(s, (i) => 8 - i) % 11 !== 0) throw refuse("papers.refuseIssn", "detail.issn");
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
function isbnOf(typed: string): string {
  const s = typed.toUpperCase().replace(/[^0-9X]/g, "");
  const right = /^\d{13}$/.test(s) ? sumOf(s, (i) => (i % 2 ? 3 : 1)) % 10 === 0 : /^\d{9}[\dX]$/.test(s) && sumOf(s, (i) => 10 - i) % 11 === 0;
  if (!right) throw refuse("papers.refuseIsbn", "detail.isbn");
  return s;
}

function patentOf(p: NonNullable<ResearchDetail["patent"]>, today: string): ResearchDetail["patent"] {
  const days = [["filedOn", p.filedOn], ["publishedOn", p.publishedOn], ["grantedOn", p.grantedOn]] as const;
  const field = (name: string) => `detail.patent.${name}`;
  // A status says that this step has been taken, so its day is asked and no later step may have one.
  const reached = p.status ? PATENT_STATUSES.indexOf(p.status) : -1;
  if (reached < 0 && days.some(([, d]) => d)) throw refuse("papers.refusePatentStatus", field("status"));
  if (reached >= 0 && !days[reached]![1]) throw refuse("papers.refusePatentDay", field(days[reached]![0]));
  let before = "";
  for (const [i, [name, day]] of days.entries()) {
    if (!day) continue;
    if (i > reached) throw refuse("papers.refusePatentStatus", field("status"));
    if (day > today) throw refuse("papers.refuseFuture", field(name));
    if (day < before) throw refuse("papers.refusePatentOrder", field(name));
    before = day;
  }
  return p;
}

/** What is said of an entry, checked and put in one form; what does not belong to its kind is dropped. Null: nothing said. */
export function cleanDetail(kind: string, said: ResearchDetail, of: { today: string; amountLakhs: number | null }): string | null {
  const allowed = researchDetailFields(kind);
  const d = Object.fromEntries(Object.entries(said).filter(([k, v]) => allowed.includes(k as keyof ResearchDetail) && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))) as ResearchDetail;
  if (d.doi) d.doi = doiOf(d.doi);
  if (d.issn) d.issn = issnOf(d.issn);
  if (d.isbn) d.isbn = isbnOf(d.isbn);
  if (d.publishedOn && d.publishedOn > of.today) throw refuse("papers.refuseFuture", "detail.publishedOn");
  if (d.patent) {
    const p = Object.fromEntries(Object.entries(d.patent).filter(([, v]) => v !== undefined && v !== "" && v !== false)) as NonNullable<ResearchDetail["patent"]>;
    if (Object.keys(p).length) d.patent = patentOf(p, of.today);
    else delete d.patent;
  }
  if (d.citations) {
    if (d.citations.some((c) => c.on > of.today)) throw refuse("papers.refuseFuture", "detail.citations");
    // One count for a source and a day: the last one typed.
    d.citations = [...new Map(d.citations.map((c) => [`${c.source} ${c.on}`, c])).values()].sort((a, b) => a.on.localeCompare(b.on) || a.source.localeCompare(b.source));
  }
  if (d.usedPaise !== undefined && of.amountLakhs !== null && d.usedPaise > Math.round(of.amountLakhs * 1e7)) throw refuse("papers.refuseUsed", "detail.usedPaise");
  return Object.keys(d).length ? JSON.stringify(d) : null;
}

export function checkRetraction(kind: string, retractedOn: string | null, detailJson: string | null, today: string): void {
  if (!retractedOn) {
    // Nobody would see the reason on the list, though it may speak of misconduct.
    if (detailOf(detailJson).retractedReason) throw refuse("papers.refuseRetractDay", "retractedOn");
    return;
  }
  if (!isPrintedResearch(kind)) throw refuse("papers.refuseRetractKind", "retractedOn");
  if (retractedOn > today) throw refuse("papers.refuseFuture", "retractedOn");
  const { publishedOn } = detailOf(detailJson);
  if (publishedOn && retractedOn < publishedOn) throw refuse("papers.refuseRetractEarly", "retractedOn");
}

/** The teachers named, each a teacher of this college (or one the entry `held` already, whatever became of them since) and each person once. Money given to teachers is entered for each of them, as the returns count by teacher. */
export async function checkTeachers(tx: ResearchTx, schoolId: string, ids: readonly string[], item: { kind: string; amountLakhs: number | null }, held: readonly string[] = []): Promise<string[]> {
  const asked = [...new Set(ids)];
  const rows = asked.length ? await tx.membership.findMany({ where: { id: { in: asked }, schoolId, OR: [{ role: { in: ["FACULTY", "HOD"] } }, { id: { in: [...held] } }] }, select: { id: true, userId: true } }) : [];
  const userOf = new Map(rows.map((r) => [r.id, r.userId]));
  if (asked.some((id) => !userOf.has(id) && !held.includes(id))) throw refuse("iqac.refuseNotTeacher", "facultyMembershipId");
  const each = asked.filter((id, i) => asked.findIndex((x) => (userOf.get(x) ?? x) === (userOf.get(id) ?? id)) === i);
  if (each.length > 1 && (item.kind === "SEED_MONEY" || (item.kind === "CONFERENCE" && (item.amountLakhs ?? 0) > 0))) throw refuse("papers.refuseShared", "facultyIds");
  return each;
}

/* Under the lock --------------------------------------------------------------- */

/** Every writer of the college's register takes this first: two teachers may enter one paper, or change one entry, at once. */
export async function lockRegister(tx: ResearchTx, schoolId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`iqac-research:${schoolId}`}))`;
}

/** The entry of this college that already has the DOI. */
export async function entryWithDoi(tx: ResearchTx, schoolId: string, detailJson: string | null, not?: string) {
  const { doi } = detailOf(detailJson);
  if (!doi) return null;
  const rows = await tx.researchItem.findMany({ where: { schoolId, detailJson: { contains: '"doi"' }, ...(not ? { id: { not } } : {}) }, select: { id: true, kind: true, title: true, year: true, amountLakhs: true, facultyMembershipId: true, facultyIdsJson: true, fileId: true, detailJson: true, endsOn: true, createdAt: true } });
  return rows.find((r) => detailOf(r.detailJson).doi === doi) ?? null;
}

/* What a paper holds ----------------------------------------------------------- */

type Entry = { kind: string; year: number; endsOn: string | null };
const HELD = {
  AQAR: { PRINCIPAL: "papers.refuseSentYearly", SIGNED: "papers.refuseSignedYearly", FILED: "papers.refuseFiledYearly" },
  SSR: { PRINCIPAL: "papers.refuseSentStudy", SIGNED: "papers.refuseSignedStudy", FILED: "papers.refuseFiledStudy" },
} as const;
const heldBy = (h: Holder): Record<string, string> => (h.kind === "AQAR" ? { year: h.year } : { years: h.years });

/** What the national survey asks of the register: how many of each of these there were in the year, and how many agreements were in force in it (aishe-blocks.ts). */
const SURVEYED = ["PUBLICATION", "PATENT", "PROJECT", "CONSULTANCY"];
const surveyedAs = (e: Entry | null, year: number): string | null => {
  if (!e) return null;
  if (e.kind === "MOU") return e.year <= year && (e.endsOn === null || e.endsOn >= academicYearWindow(year).from) ? e.kind : null;
  return e.year === year && SURVEYED.includes(e.kind) ? e.kind : null;
};

const extended = (was: Entry, is: Entry): boolean => was.endsOn !== null && is.endsOn !== null && is.endsOn > was.endsOn;

/**
 * Refused while a yearly report or a self-study made since the entry was written down holds it (closed-records.ts), or once
 * the national survey that counts it is filed, as nobody signs the survey here. In the transaction that holds the register's
 * lock; it takes the years' own, as the sending of a report does. `to`: the entry as it would stand, null where it goes.
 * `under`: the activities of an agreement whose days change, as a report counts it in the years of the work done under it.
 * `lastDayAlone`: nothing else of an agreement changes, which every report whose years are over by both last days counts as
 * before: one that ends later is given its last day, as the survey of each year asks which agreements are in force. One
 * that is extended, from a last day to a later one, takes nothing from what any report counted.
 * `sentOnly`: what else a report counts of an entry (whether it is retracted, its department): this may be written once the
 * paper is signed, but the principal signs what the register says.
 * `moves`: a detail would take the entry from one count to another, which is closed as the counts themselves are.
 */
export async function assertNotHeld(tx: ResearchTx, schoolId: string, item: Entry & { createdAt: Date }, to: Entry | null, opts: { under?: readonly { at: string; createdAt: Date }[]; lastDayAlone?: boolean; sentOnly?: boolean; moves?: boolean } = {}): Promise<void> {
  const under = opts.under ?? [];
  await lockYears(tx, schoolId, [item.year, ...(to ? [to.year] : []), ...under.map((a) => academicYearOf(a.at))]);
  const holders = await holdersOf(schoolId, tx);
  const [held] = hardestFirst([...holders(item.year, item.createdAt), ...under.flatMap((a) => holders(a.at, a.createdAt > item.createdAt ? a.createdAt : item.createdAt))]).filter((h) => (opts.lastDayAlone && to ? !extended(item, to) && [item, to].some((e) => e.endsOn !== null && e.endsOn < h.to) : !opts.sentOnly || h.standing === "PRINCIPAL"));
  if (held && opts.moves) throw new RuleRefusal(held.kind === "AQAR" ? "papers.refuseMovesYearly" : "papers.refuseMovesStudy", 409, heldBy(held), "detail.journal");
  if (held) throw new RuleRefusal(HELD[held.kind][held.standing], 409, heldBy(held));
  if (opts.sentOnly || opts.moves) return;
  const [into] = to && to.year !== item.year ? holders(to.year, item.createdAt) : [];
  if (into) throw new RuleRefusal(into.kind === "AQAR" ? "papers.refuseIntoYearly" : "papers.refuseIntoStudy", 409, heldBy(into), "year");
  const surveys = await tx.collegeFiling.findMany({ where: { schoolId, kind: "AISHE", status: "FILED", generatedAt: { gte: item.createdAt } }, orderBy: { year: "asc" }, select: { year: true } });
  for (const { year } of surveys) {
    const [was, is] = [surveyedAs(item, year), surveyedAs(to, year)];
    if (was !== is) throw new RuleRefusal(was ? "papers.refuseFiledSurvey" : "papers.refuseIntoSurvey", 409, { year: researchCountsIn(year) }, was ? undefined : "year");
  }
}
