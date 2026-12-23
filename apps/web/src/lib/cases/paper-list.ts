import { FINDINGS_WITHOUT_ORDER, type CaseDetail, type CasePaperCode, type CasePrintQuery } from "@edulink/contracts";

/**
 * WHICH PAPERS A CASE CAN PRINT for whoever reads it (24 Dec 2026), worked out from the case as their seat was given it, so
 * that a paper says nothing its reader may not know. The two pages list these and the print door looks its answer up here.
 */
export type CasePaper = { paper: CasePaperCode; /** The step or the order it is of. */ about: string | null; /** The person it goes to; null where the case names none, and the name is then written by hand. */ to: string | null };

/** What the committee must do before a copy or a call to a hearing goes out (waitsForPolice). */
const waits = (d: CaseDetail) => (d.warnings ?? []).includes("POLICE_FIRST");
const standing = (d: CaseDetail, code: string) => d.steps.filter((s) => s.code === code && !s.struck && !s.withheld);
const withPart = (d: CaseDetail, ...parts: string[]) => d.people.filter((p) => parts.includes(p.part)).map((p) => p.id);
/** A step names whom it is about, or goes to each of those it can be about. */
const goesTo = (d: CaseDetail, partyId: string | null, ...parts: string[]): (string | null)[] => (partyId ? [partyId] : withPart(d, ...parts));

export function papersOf(d: CaseDetail): CasePaper[] {
  if (d.policeAlone) return [];
  // The case is this seat's own work: the committee's, and in discipline the office's.
  const own = d.may.includes("people");
  const complaint = d.kind !== "DISCIPLINE";
  const out: CasePaper[] = [];
  const add = (paper: CasePaperCode, about: string | null, to: (string | null)[]) => out.push(...to.map((x) => ({ paper, about, to: x })));
  // In ragging the person complained of is given the committee's own words, once they stand, and never the complaint.
  if (complaint && own && d.text.trim() && !waits(d)) add("COPY", null, withPart(d, "COMPLAINED_OF").filter((id) => d.kind !== "RAGGING" || toldWords(standing(d, "COPY_SENT"), (s) => !s.partyId || s.partyId === id) !== ""));
  if (!waits(d)) for (const s of standing(d, "HEARING_NOTICE")) add("HEARING_NOTICE", s.id, goesTo(d, s.partyId, ...(complaint ? ["COMPLAINANT", "AFFECTED"] : []), "COMPLAINED_OF"));
  if (complaint && own && d.finding && standing(d, "REPORT").length > 0) add("REPORT_COVER", null, [null]);
  for (const s of standing(d, "SHOW_CAUSE")) add("SHOW_CAUSE", s.id, goesTo(d, s.partyId, "COMPLAINED_OF"));
  // A proposal binds nobody yet, and one that was set aside binds nobody any more.
  for (const o of d.orders) if (o.state === "APPROVED") add("ORDER", o.id, [o.partyId]);
  if (d.kind === "RAGGING" && d.finding && NOT_UPHELD.includes(d.finding)) add("NOT_UPHELD", null, withPart(d, "COMPLAINANT", "AFFECTED"));
  return out;
}
/** A complaint of ragging that was looked into and not upheld. A false one, and one from before the case desk, is answered otherwise. */
const NOT_UPHELD: readonly string[] = FINDINGS_WITHOUT_ORDER.filter((f) => f === "NOT_PROVED" || f === "NO_SUBSTANCE");

/** The one paper that was asked for, why there is none, or that it must be said which. */
export function paperFor(d: CaseDetail, q: Pick<CasePrintQuery, "paper" | "about" | "to">): CasePaper | "NONE" | "WHICH" | "POLICE_FIRST" {
  const same = papersOf(d).filter((p) => p.paper === q.paper && (!q.about || p.about === q.about) && (!q.to || p.to === q.to));
  if (same.length === 1) return same[0]!;
  if (same.length > 1) return "WHICH";
  return waits(d) && !d.policeAlone && (q.paper === "COPY" || q.paper === "HEARING_NOTICE") ? "POLICE_FIRST" : "NONE";
}

/** What the committee wrote for somebody complained of for ragging: its latest words about them. */
export const toldWords = <S extends { code: string; note: string }>(steps: readonly S[], theirs: (s: S) => boolean): string => steps.filter((s) => s.code === "COPY_SENT" && s.note.trim() && theirs(s)).at(-1)?.note ?? "";

/** The actions whose name says nothing by itself: the proposal's note says what is meant (orders.ts asks for it). */
export const SAY_WHAT: readonly string[] = ["OTHER", "RELIEF_OTHER", "SERVICE_RULES"];
type Decided = { partyId: string | null; actionCode: string; decidedAt: Date | string | null; note: string };
type DecisionStep = { code: string; partyId: string | null; at: Date | string; note: string };
/**
 * The words of the decision, and what is meant by an action whose name does not say it. The reasons of the decision stand
 * under the proposal's note in the same field, and again in its step. Two orders of one sitting stand at the same minute: the
 * step is this order's where its words stand under the order's own.
 */
export function wordsOfOrder(o: Decided, steps: readonly DecisionStep[]): { meant: string; decision: string } {
  const minute = o.decidedAt && new Date(o.decidedAt).getTime();
  const decision = steps.find((s) => ["ORDER", "RELIEF_GIVEN", "NOTE"].includes(s.code) && s.partyId === o.partyId && new Date(s.at).getTime() === minute && s.note !== "" && (o.note === s.note || o.note.endsWith(`\n${s.note}`)))?.note ?? "";
  const meant = decision && o.note.endsWith(`\n${decision}`) ? o.note.slice(0, -decision.length - 1) : o.note === decision ? "" : o.note;
  return { meant: SAY_WHAT.includes(o.actionCode) ? meant.trim() : "", decision };
}

/** The address of a paper at its door. It names no person: the ids are the case's own. */
export function paperHref(caseId: string, p: CasePaper, language: string): string {
  const q = new URLSearchParams({ paper: p.paper, ...(p.about ? { about: p.about } : {}), ...(p.to ? { to: p.to } : {}), language });
  return `/api/v1/cases/${caseId}/print?${q}`;
}

/* --------------------------------------------- the words as they are printed */

export type NamedParty = { id: string; part: string; typedName: string | null; member: { user: { name: string; preferredName: string | null } } | null };
const namesOf = (p: NamedParty) => [p.member?.user.name, p.member?.user.preferredName, p.typedName].filter((x): x is string => !!x?.trim());
/**
 * Whose names are left out of what this person is given: the witnesses' always, and in ragging also those of whoever reported
 * it, for the rules protect them, and of the student it was done to where it goes to the person complained of or to nobody known.
 */
export function namesLeftOut(kind: string, parties: readonly NamedParty[], to: string | null): { hidden: string[]; others: string[] } {
  const reader = parties.find((p) => p.id === to)?.part;
  const kept = kind === "RAGGING" && reader !== "COMPLAINANT";
  const parts = ["WITNESS", ...(kept ? ["COMPLAINANT"] : []), ...(kept && (!reader || reader === "COMPLAINED_OF") ? ["AFFECTED"] : [])];
  const hides = (p: NamedParty) => p.id !== to && parts.includes(p.part);
  // A member who stepped aside may be the very one who reported it: standing here twice, their name is left out all the same.
  const others = parties.filter((p) => !hides(p) && p.part !== "STEPPED_ASIDE").flatMap(namesOf);
  const same = new Set(others.map((n) => n.trim().toLowerCase()));
  return { hidden: parties.filter(hides).flatMap(namesOf).filter((n) => !same.has(n.trim().toLowerCase())), others };
}

const letters = "\\p{L}\\p{M}\\p{N}";
const plain = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Words of a name that stand before one and name nobody. */
const TITLES = ["shri", "smt", "kumari", "prof", "miss", "mrs", "the", "श्री", "श्रीमती", "कुमारी", "सौ"];
const wordsOf = (name: string) => name.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => [...w].length >= 3 && !TITLES.includes(w.toLowerCase()));
/** What Marathi writes onto the end of a name ("आशाने", "रावांनी"), and Hindi at times: the name goes and the ending stays. */
const ENDINGS = "(?:ां)?(?:ने|नी|ला|ना|शी|चा|ची|चे|चं|च्या|वर|कडे|कडून|साठी|मुळे|सोबत|बरोबर|जवळ|हून|को|का|की|के|से)";
const ends = (name: string) => (/\p{Script=Devanagari}$/u.test(name) ? `(?=${ENDINGS}?(?![${letters}]))` : `(?![${letters}])`);
/**
 * What somebody wrote, with these names left out, the witnesses' above all: each whole name in any capitals, and each word of it that is
 * no other person's in the case, as a name is written or all in capitals. A word in small letters stands, as many a name is
 * an everyday word too ("more", "date"), and so does a name spelt otherwise: whoever hands the paper over reads it first,
 * and the page says so.
 */
export function withoutNames(text: string, witnesses: readonly string[], others: readonly string[], leftOut: string): string {
  const known = new Set(others.flatMap(wordsOf).map((w) => w.toLowerCase()));
  const given = witnesses.map((n) => n.trim().replace(/\s+/g, " "));
  // "Smt. Asha Rao" is written "Asha Rao" as well.
  const bare = given.map((n) => n.split(" ").filter((w) => !TITLES.includes(w.toLowerCase().replace(/\.$/, ""))).join(" ")).filter((n) => n.includes(" "));
  const whole = [...new Set([...given, ...bare])].filter((n) => n.length >= 2).sort((a, b) => b.length - a.length);
  const single = [...new Set(whole.flatMap(wordsOf))].filter((w) => !known.has(w.toLowerCase()) && !/^[a-z0-9]/.test(w));
  let out = text;
  for (const n of whole) out = out.replace(new RegExp(`(?<![${letters}])${n.split(" ").map(plain).join("\\s+")}${ends(n)}`, "giu"), leftOut);
  for (const w of new Set(single.flatMap((x) => [x, x.toUpperCase()]))) out = out.replace(new RegExp(`(?<![${letters}])${plain(w)}${ends(w)}`, "gu"), leftOut);
  return out;
}

/** The letters the paper's typeface holds: Latin, Devanagari, and the signs that go with them. */
const NOT_IN_TYPE = /[^\s\u0020-\u024F\u0900-\u097F\u1CD0-\u1CFF\u2000-\u206F\u20A8\u20B9\uA8E0-\uA8FF]+/gu;
const LONGEST_WORD = 40;
/** Fit to be printed: a run of letters the typeface lacks is marked, and a word longer than a line is broken, so that none of it runs off the page. */
export function printable(text: string): { text: string; lacks: boolean } {
  const kept = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B\uFEFF]/g, "");
  const out = kept.replace(NOT_IN_TYPE, "[...]");
  return { text: out.replace(new RegExp(`\\S{${LONGEST_WORD}}(?=\\S)`, "gu"), "$& "), lacks: out !== kept };
}
