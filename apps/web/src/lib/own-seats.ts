import "server-only";
import { seatName } from "./council-seat";
import { db } from "./db";
import { dateKeyInZone, safeTimeZone } from "./dates";
import { getT } from "./i18n/server";
import type { TranslationKey } from "./i18n/dictionary";
import { readJson, readJsonArray } from "./json";
import { forSchool } from "./tenant-context";

/**
 * A PERSON'S OWN SEATS AND THE LIBRARY'S E-RESOURCES THEY WERE GIVEN, for their own copy of their data (29 December 2026;
 * person-export.ts, staff-export.ts): in the words of the committees' and the council's pages, in the reader's language.
 * Nobody else on a committee, in an election or on a provider's list is named, and nothing a committee decided is told.
 * Somebody the office typed by name alone, with no account, cannot be told from a namesake and is not found here.
 */
export type OwnSeat = {
  committee: string;
  kind: string;
  /** The seat in the page's words; null on a council that names none. */
  seat: string | null;
  role: string | null;
  from: string | null;
  to: string | null;
  /** Only on the students' council, for whoever stood: the post, and the votes where they were counted. */
  stoodFor?: { post: string; heldOn: string; votes: number | null; elected: boolean }[];
};

type Listed = { membershipId?: string | null; role?: string; seat?: string | null };
type Election = { heldOn: string; posts: { post: string; candidates: { membershipId: string | null; votes: number | null; elected: boolean }[] }[] };

/** Every seat these memberships of one person hold or held, and the council elections they stood in, the oldest first. */
export async function ownSeats(schoolId: string, membershipIds: readonly string[]): Promise<OwnSeat[]> {
  if (membershipIds.length === 0) return [];
  const mine = new Set(membershipIds);
  const [t, { zone, seats, councils }] = await Promise.all([
    getT(),
    forSchool(schoolId, async () => {
      const [school, seats, councils] = await Promise.all([
        db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
        db.committeeMember.findMany({ where: { schoolId, membershipId: { in: [...mine] } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { seat: true, role: true, joinedOn: true, termEndsOn: true, leftAt: true, committee: { select: { name: true, kind: true } } } }),
        db.committee.findMany({ where: { schoolId, kind: "STUDENT_COUNCIL" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { name: true, kind: true, membersJson: true, electionJson: true, termFrom: true, termTo: true } }),
      ]);
      return { zone: safeTimeZone(school.timezone), seats, councils };
    }),
  ]);
  const kind = (k: string) => t(`iqac.committeeKind.${k}` as TranslationKey);
  const sat = seats.map((s) => ({
    committee: s.committee.name,
    kind: kind(s.committee.kind),
    seat: t(`iqac.committeeSeat.${s.seat}` as TranslationKey),
    role: s.role || null,
    from: s.joinedOn,
    to: [s.termEndsOn, s.leftAt ? dateKeyInZone(s.leftAt, zone) : null].filter((d): d is string => d !== null).sort()[0] ?? null,
  }));
  const council = councils.flatMap((c): OwnSeat[] => {
    const seat = readJsonArray<Listed | null>(c.membersJson).find((m) => m?.membershipId && mine.has(m.membershipId));
    const election = readJson<Election | null>(c.electionJson, null);
    const stoodFor = (election?.posts ?? []).flatMap((p) => p.candidates.filter((x) => x.membershipId && mine.has(x.membershipId)).map((x) => ({ post: p.post, heldOn: election!.heldOn, votes: x.votes, elected: x.elected })));
    if (!seat && stoodFor.length === 0) return [];
    // How a seat by lot was filled is said to nobody on the council's page (councilView), so not here either.
    const named = seat?.seat && seat.seat !== "BY_LOT" ? seatName(t, seat.seat) : null;
    return [{ committee: c.name, kind: kind(c.kind), seat: named, role: seat?.role || null, from: seat ? c.termFrom : null, to: seat ? c.termTo : null, ...(stoodFor.length ? { stoodFor } : {}) }];
  });
  return [...sat, ...council].sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
}

/** The library's e-resources whose provider was asked to give one of these memberships access, each with the day. */
export async function ownEResources(schoolId: string, membershipIds: readonly string[]): Promise<{ name: string; kind: string; givenOn: string }[]> {
  if (membershipIds.length === 0) return [];
  const mine = new Set(membershipIds);
  const [t, rows] = await Promise.all([getT(), forSchool(schoolId, () => db.libraryEResource.findMany({ where: { schoolId, usersJson: { not: null } }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { name: true, kind: true, usersJson: true } }))]);
  return rows.flatMap((r) =>
    readJsonArray<{ membershipId?: string; givenOn?: string } | null>(r.usersJson)
      .filter((u): u is { membershipId: string; givenOn: string } => typeof u?.membershipId === "string" && typeof u.givenOn === "string" && mine.has(u.membershipId))
      .map((u) => ({ name: r.name, kind: t(`collegeOffice.ekind${r.kind}` as TranslationKey), givenOn: u.givenOn })),
  );
}
