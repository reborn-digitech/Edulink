import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * research: what an entry of the research register says besides its kind, title, year and index (a paper's journal, authors
 * and identifiers, a patent's numbers and days, citations with their day, a grant's agency), and a teacher's public
 * researcher numbers. Kept as JSON on ResearchItem.detailJson and FacultyRecord.researcherIdsJson.
 */

/**
 * The kinds that came after RESEARCH_KINDS. An installed phone reads `kind` by the old list and refuses a word it does not
 * know, so the exact kind travels in `detailKind` and `kind` carries the nearest old one.
 */
export const RESEARCH_DETAIL_KINDS = ["TEACHING_CASE", "FELLOWSHIP", "PROTOTYPE"] as const;
export const researchDetailKindSchema = z.enum(RESEARCH_DETAIL_KINDS);
export type ResearchDetailKind = z.infer<typeof researchDetailKindSchema>;
export const NEAREST_RESEARCH_KIND = { TEACHING_CASE: "BOOK", FELLOWSHIP: "AWARD", PROTOTYPE: "PATENT" } as const satisfies Record<ResearchDetailKind, string>;
export const isResearchDetailKind = (kind: string): kind is ResearchDetailKind => (RESEARCH_DETAIL_KINDS as readonly string[]).includes(kind);

export const PATENT_STATUSES = ["FILED", "PUBLISHED", "GRANTED"] as const;
export const patentStatusSchema = z.enum(PATENT_STATUSES);
export const CITATION_SOURCES = ["SCOPUS", "WEB_OF_SCIENCE", "GOOGLE_SCHOLAR", "OTHER"] as const;
export const citationSourceSchema = z.enum(CITATION_SOURCES);
export type CitationSource = z.infer<typeof citationSourceSchema>;
export const RESEARCH_LEVELS = ["STATE", "NATIONAL", "INTERNATIONAL"] as const;
export const researchLevelSchema = z.enum(RESEARCH_LEVELS);

const words = (max: number) => z.string().trim().max(max).optional();
export const researchDetailSchema = z.object({
  journal: words(300),
  publisher: words(200),
  volume: words(40),
  issue: words(40),
  pages: words(40),
  publishedOn: realDateKey.optional(),
  doi: words(200),
  issn: words(20),
  isbn: words(30),
  /** The authors, or a patent's inventors, as printed, so that a teacher who has left is still named. */
  authors: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
  /** The college's name as printed on the paper. */
  affiliation: words(300),
  patent: z.object({ applicationNo: words(60), grantNo: words(60), office: words(100), status: patentStatusSchema.optional(), filedOn: realDateKey.optional(), publishedOn: realDateKey.optional(), grantedOn: realDateKey.optional(), prototype: z.boolean().optional() }).optional(),
  citations: z.array(z.object({ source: citationSourceSchema, count: z.number().int().min(0).max(1_000_000), on: realDateKey })).max(60).optional(),
  agency: words(200),
  level: researchLevelSchema.optional(),
  /** Of the money given, how much is spent, in whole paise. */
  usedPaise: z.number().int().min(0).max(1_000_000_000_000).optional(),
  retractedReason: words(500),
});
export type ResearchDetail = z.infer<typeof researchDetailSchema>;

const PRINTED = ["journal", "publisher", "volume", "issue", "pages", "publishedOn", "doi", "issn", "isbn", "authors", "affiliation", "citations", "retractedReason"] as const;
/** What may be said of each kind; the forms show these and the server keeps no other. */
const DETAIL_FIELDS: Record<string, readonly (keyof ResearchDetail)[]> = {
  PUBLICATION: PRINTED,
  BOOK: PRINTED,
  CONFERENCE: PRINTED,
  TEACHING_CASE: PRINTED,
  PATENT: ["authors", "patent"],
  PROTOTYPE: ["authors"],
  PROJECT: ["agency", "usedPaise"],
  SEED_MONEY: ["agency", "usedPaise"],
  CONSULTANCY: ["agency"],
  AWARD: ["agency", "level"],
  FELLOWSHIP: ["agency", "level"],
};
export const researchDetailFields = (kind: string): readonly (keyof ResearchDetail)[] => DETAIL_FIELDS[kind] ?? [];
/** A paper, a book, a conference's paper or a teaching case: what can be printed, cited and retracted. */
export const isPrintedResearch = (kind: string): boolean => researchDetailFields(kind).includes("journal");

/** An entry of 2027 counts in the academic year 2027-28 (TA-075): the calendar year belongs to the academic year it starts. */
export const researchCountsIn = (year: number): string => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

const typedNumber = z.string().trim().max(80);
/** A teacher's public researcher numbers. An empty one is taken off; one left out stays. */
export const RESEARCHER_IDS = ["orcid", "scopus", "webOfScience", "vidwan", "googleScholar"] as const;
export type ResearcherIdKind = (typeof RESEARCHER_IDS)[number];
export const researcherIdsSchema = z.object({ orcid: z.string().optional(), scopus: z.string().optional(), webOfScience: z.string().optional(), vidwan: z.string().optional(), googleScholar: z.string().optional() });
export type ResearcherIds = z.infer<typeof researcherIdsSchema>;
export const researcherIdsSaveSchema = z.object({
  /** The office's, for a teacher; a teacher leaves it out and writes their own. */
  membershipId: z.string().min(1).max(64).optional(),
  ids: z.object({ orcid: typedNumber.optional(), scopus: typedNumber.optional(), webOfScience: typedNumber.optional(), vidwan: typedNumber.optional(), googleScholar: typedNumber.optional() }),
});
export const researcherIdsSavedSchema = z.object({ membershipId: z.string(), ids: researcherIdsSchema });
