import "server-only";
import { db } from "../db";
import { agreementInForce } from "./activities";
import { factGroup } from "./context";
import { isBookOrPaper, teachersOn } from "../research-items";

/** The research register: papers, books, grants, consultancy, agreements, awards and the support given to teachers. */
export const research = factGroup("research", ["papers", "books", "grantLakhs", "seedLakhs", "consultancyLakhs", "mous", "teachersAwarded", "teachersSupported", "bookChapters", "seedGrantLakhs"], async (c, { set, because }) => {
  // The window's own years, as the filings (governance.ts, TA-075): a calendar year belongs to the academic year it starts.
  const inWindow = await db.researchItem.findMany({ where: { schoolId: c.schoolId, retractedOn: null, year: { gte: c.years[0]!, lte: c.years[c.years.length - 1]! } }, select: { id: true, kind: true, title: true, year: true, indexing: true, amountLakhs: true, facultyMembershipId: true, facultyIdsJson: true, detailJson: true } });
  const ofKind = (...kinds: string[]) => inWindow.filter((r) => kinds.includes(r.kind));
  const rows = (xs: { id: string; title: string }[]) => xs.map((x) => ({ type: "ResearchItem", id: x.id, label: x.title }));
  const papers = ofKind("PUBLICATION").filter((r) => r.indexing === "UGC_CARE" || r.indexing === "SCOPUS" || r.indexing === "WEB_OF_SCIENCE");
  set("papers", papers.length, { evidence: rows(papers) });
  // Money given to a teacher for a conference is support, counted below, and no paper.
  const books = inWindow.filter(isBookOrPaper);
  set("books", books.length, { evidence: rows(books) });
  // The autonomous manual of 2023 asks for books and chapters alone, without the papers of a conference (3.4.4).
  set("bookChapters", ofKind("BOOK").length, { evidence: rows(ofKind("BOOK")) });
  const lakhs = (xs: { amountLakhs: number | null }[]) => Math.round(xs.reduce((a, x) => a + (x.amountLakhs ?? 0), 0) * 100) / 100;
  set("grantLakhs", lakhs(ofKind("PROJECT")), { evidence: rows(ofKind("PROJECT")) });
  set("seedLakhs", lakhs(ofKind("SEED_MONEY")), { evidence: rows(ofKind("SEED_MONEY")) });
  // "Seed money grant less than one lakh per faculty shall not be considered" (3.1.2 of the autonomous manual, 2023).
  const seed = ofKind("SEED_MONEY").filter((r) => (r.amountLakhs ?? 0) >= 1);
  set("seedGrantLakhs", lakhs(seed), { evidence: rows(seed) });
  set("consultancyLakhs", lakhs(ofKind("CONSULTANCY")), { evidence: rows(ofKind("CONSULTANCY")) });
  // An agreement counts by the work done under it, not by the year it was signed (NAAC 3.5.1): in force on the day of at
  // least one activity of the period. It runs from its year to `endsOn`, or on, where no end is said.
  const agreements = await db.researchItem.findMany({ where: { schoolId: c.schoolId, kind: "MOU", retractedOn: null, year: { lte: c.years[c.years.length - 1]! + 1 }, OR: [{ endsOn: null }, { endsOn: { gte: c.windowFrom } }] }, orderBy: [{ year: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, year: true, endsOn: true } });
  const working = agreements.filter((a) => c.activities.some((x) => x.agreementId === a.id && agreementInForce(a, x.at)));
  set("mous", working.length, { evidence: rows(working) });
  const idle = agreements.filter((a) => a.year <= c.years[c.years.length - 1]! && !working.includes(a)).length;
  if (idle > 0) because("mous", `agreements:${idle}`);
  // A fellowship is an award (the metric asks for awards, recognition and fellowships); each teacher on the entry is one.
  const awards = ofKind("AWARD", "FELLOWSHIP");
  const awarded = new Set(awards.flatMap((r) => teachersOn(r).filter((id) => !c.leftOut.get(r.year)?.has(id))));
  set("teachersAwarded", awarded.size, { evidence: rows(awards) });
  // By the year, among that year's full-time teachers. An affiliated college's count starts at Rs 5,000 to a teacher in
  // the year (NAAC 6.3.2); the council's papers give two least amounts for an autonomous one, so any support counts there.
  const leastSupport = c.autonomous ? 0 : 0.05;
  const supportedIn = (y: number) => c.fullTimeBy.get(y)!.filter((p) => {
    // To the rupee, not to the thousand `lakhs` rounds to: Rs 4,500 is not Rs 5,000.
    const lakh = Math.round(ofKind("CONFERENCE").filter((r) => r.year === y && r.facultyMembershipId && p.ids.includes(r.facultyMembershipId)).reduce((a, r) => a + (r.amountLakhs ?? 0), 0) * 1e5) / 1e5;
    return lakh > 0 && lakh >= leastSupport;
  }).length;
  set("teachersSupported", c.average(supportedIn), { evidence: rows(ofKind("CONFERENCE").filter((r) => (r.amountLakhs ?? 0) > 0)) });
});
