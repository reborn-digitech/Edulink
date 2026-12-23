import "server-only";
import { isCollegeKind, type InstitutionKind } from "@edulink/contracts";
import { db } from "./db";
import { DICTIONARIES, translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locales";
import { sentenceFor } from "./i18n/core";
import { forSchool } from "./tenant-context";

/*
 * Whose words a message speaks in when it is made or read outside the request of the person it is for: a notice, a
 * push, a mail, a job's summary. A college has its own form of some sentences (`atCollege` in the dictionaries), and a
 * message takes them when the institution it is ABOUT is a college, whoever sends it and wherever its reader is now.
 */

/** Whether a college reads this sentence differently: only then is the kind of the place worth a read. */
export function readsDifferentlyAtCollege(key: TranslationKey | null | undefined): boolean {
  if (!key) return false;
  const english = DICTIONARIES[DEFAULT_LOCALE];
  return sentenceFor(english, key, true) !== sentenceFor(english, key, false) || Object.values(DICTIONARIES).some((d) => sentenceFor(d, key, true) !== sentenceFor(d, key, false));
}

/**
 * The kind for a message about a person's own account and no institution's (their sign-in address was changed): a
 * college's when every place they or their children are active at is a college, as their own pages are drawn.
 */
export async function kindForPerson(userId: string): Promise<InstitutionKind | null> {
  const [own, children] = await Promise.all([
    db.membership.findMany({ where: { userId, status: "ACTIVE", leftAt: null }, select: { schoolId: true } }),
    db.guardianship.findMany({ where: { parentUserId: userId, status: "ACTIVE" }, select: { studentSchoolId: true } }),
  ]);
  return kindOfPlaces([...own.map((m) => m.schoolId), ...children.map((g) => g.studentSchoolId)]);
}

/** One institution's kind, read as the server: the words of a page or a notice need it where its reader may not open the institution's row. */
async function kindAt(schoolId: string): Promise<InstitutionKind | null> {
  const school = await forSchool(schoolId, () => db.school.findUnique({ where: { id: schoolId }, select: { kind: true } }));
  return (school?.kind as InstitutionKind | undefined) ?? null;
}

/** The kind to speak in about several places at once: a college's only when every one of them is a college. */
export async function kindOfPlaces(schoolIds: readonly string[]): Promise<InstitutionKind | null> {
  const kinds = await Promise.all([...new Set(schoolIds)].map(kindAt));
  return kinds.find((kind) => !isCollegeKind(kind)) ?? kinds[0] ?? null;
}

/**
 * The words each stored notice is said again in. A list holds notices of every place its reader has been at, so each
 * row speaks as its own institution, and `own` (the reader's own words) only for a row that names none.
 */
export async function wordsOfNotices(rows: readonly { schoolId: string | null }[], locale: Locale, own: Translate): Promise<(row: { schoolId: string | null }) => Translate> {
  const ids = [...new Set(rows.map((r) => r.schoolId).filter((id): id is string => id !== null))];
  if (ids.length === 0) return () => own;
  const kinds = new Map((await db.school.findMany({ where: { id: { in: ids } }, select: { id: true, kind: true } })).map((s) => [s.id, s.kind]));
  // A place its reader has left is closed to them, and its notices are still theirs: the server reads its kind, and no more.
  for (const id of ids) if (!kinds.has(id)) kinds.set(id, (await kindAt(id)) ?? "SCHOOL");
  const school = translator(locale);
  const college = translator(locale, "COLLEGE");
  return (row) => (row.schoolId === null ? own : isCollegeKind(kinds.get(row.schoolId)) ? college : school);
}
