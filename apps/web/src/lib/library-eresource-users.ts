import "server-only";
import type { EResourceUsers } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { collegeDesk, type Desk } from "./college-office";
import { formatDateKey, todayKey } from "./dates";
import { collegeZone } from "./on-the-rolls";
import { toCsv } from "./csv";
import { readJsonArray, writeJson } from "./json";
import { getT } from "./i18n/server";
import type { ExportFile } from "./export-file";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * WHOM THE LIBRARY ASKED A PROVIDER TO GIVE ACCESS TO (29 Dec 2026; CAMPUS-29): the people of a college on one
 * e-resource, each with the day. The library's desk alone reads and writes the list; the quality coordinator and the
 * principal see the membership without it. One who has left stays on it, marked, until the desk has had the access
 * closed at the provider and takes the line off. No password is asked for or kept.
 */

const DESK: readonly Role[] = ["LIBRARIAN", "ADMIN"];
const MEMBERS: readonly Role[] = ["STUDENT", "FACULTY", "HOD", "PRINCIPAL", "ADMIN", "LIBRARIAN", "WARDEN", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS"];
const PAGE = 100;
/** What some providers take in one file. */
export const USERS_BATCH = 50;
type Given = { membershipId: string; givenOn: string };
type Tx = typeof db;

const givenOf = (raw: string | null): Given[] => readJsonArray<Partial<Given> | null>(raw).filter((g): g is Given => typeof g?.membershipId === "string" && typeof g.givenOn === "string");
const PERSON = { id: true, role: true, status: true, leftAt: true, studentCode: true, user: { select: { name: true, preferredName: true, email: true } } } as const;

async function resourceAt(d: Desk, id: string) {
  const row = await db.libraryEResource.findFirst({ where: { id, schoolId: d.schoolId }, select: { id: true, name: true, usersJson: true } });
  if (!row) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  return row;
}

/** The list in full, those who have left first, then by name. */
async function peopleOf(schoolId: string, given: readonly Given[]): Promise<EResourceUsers["users"]> {
  const members = new Map((await db.membership.findMany({ where: { schoolId, id: { in: given.map((g) => g.membershipId) } }, select: PERSON })).map((m) => [m.id, m]));
  return given
    .map((g) => {
      const m = members.get(g.membershipId);
      return { membershipId: g.membershipId, name: m ? (m.user.preferredName ?? m.user.name) : "—", code: m?.studentCode ?? null, email: m?.user.email ?? null, role: m?.role ?? "", givenOn: g.givenOn, left: !m || m.status !== "ACTIVE" || m.leftAt !== null };
    })
    .sort((a, b) => Number(b.left) - Number(a.left) || a.name.localeCompare(b.name) || (a.membershipId < b.membershipId ? -1 : 1));
}

export async function eResourceUsers(ctx: ActiveContext, id: string, page = 1): Promise<EResourceUsers> {
  const d = await collegeDesk(ctx, DESK, "LIBRARY");
  const row = await resourceAt(d, id);
  const users = await peopleOf(d.schoolId, givenOf(row.usersJson));
  const pages = Math.max(1, Math.ceil(users.length / PAGE));
  const at = Math.min(page, pages);
  return { resourceId: row.id, name: row.name, total: users.length, left: users.filter((u) => u.left).length, page: at, pages, users: users.slice((at - 1) * PAGE, at * PAGE) };
}

/** Adds people by student code, library card or e-mail address: those of the college who are here now. A code nobody here answers to is handed back. */
export async function addEResourceUsers(ctx: ActiveContext, id: string, codes: readonly string[]): Promise<EResourceUsers> {
  const d = await collegeDesk(ctx, DESK, "LIBRARY");
  await resourceAt(d, id);
  const asked = [...new Map(codes.map((c) => [c.trim().toLowerCase(), c.trim()])).values()].filter(Boolean);
  const same = asked.map((c) => ({ equals: c, mode: "insensitive" as const }));
  const found = await db.membership.findMany({
    where: { schoolId: d.schoolId, status: "ACTIVE", leftAt: null, role: { in: [...MEMBERS] }, OR: same.flatMap((is) => [{ studentCode: is }, { user: { email: is } }, { libraryMember: { is: { cardNumber: is } } }]) },
    orderBy: { id: "asc" },
    select: { id: true, studentCode: true, user: { select: { email: true } }, libraryMember: { select: { cardNumber: true } } },
  });
  const [ids, notFound] = [new Set<string>(), [] as string[]];
  for (const code of asked) {
    const is = (v: string | null | undefined) => v?.toLowerCase() === code.toLowerCase();
    const person = found.find((m) => is(m.studentCode) || is(m.user.email) || is(m.libraryMember?.cardNumber));
    if (person) ids.add(person.id);
    else notFound.push(code);
  }
  const today = todayKey(await collegeZone(d.schoolId));
  const added = await db.$tenantTransaction(async (raw) => {
    const now = await lockedList(raw as Tx, id);
    const fresh = [...ids].filter((m) => !now.some((g) => g.membershipId === m));
    if (fresh.length) await (raw as Tx).libraryEResource.update({ where: { id }, data: { usersJson: writeJson([...now, ...fresh.map((membershipId) => ({ membershipId, givenOn: today }))]) } });
    return fresh.length;
  });
  if (added) await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "library.eresource.users", targetType: "LibraryEResource", targetId: id, meta: { added } });
  return { ...(await eResourceUsers(ctx, id)), added, already: ids.size - added, notFound };
}

/** The list as it stands, under the row's lock: two desks adding at once keep both. */
async function lockedList(tx: Tx, id: string): Promise<Given[]> {
  await tx.$queryRaw`SELECT 1 FROM "LibraryEResource" WHERE "id" = ${id} FOR UPDATE`;
  return givenOf((await tx.libraryEResource.findUnique({ where: { id }, select: { usersJson: true } }))?.usersJson ?? null);
}

/** Takes one person off the list, once the provider has closed the access. */
export async function removeEResourceUser(ctx: ActiveContext, id: string, membershipId: string): Promise<EResourceUsers> {
  const d = await collegeDesk(ctx, DESK, "LIBRARY");
  await resourceAt(d, id);
  const removed = await db.$tenantTransaction(async (raw) => {
    const now = await lockedList(raw as Tx, id);
    const rest = now.filter((g) => g.membershipId !== membershipId);
    if (rest.length === now.length) return false;
    await (raw as Tx).libraryEResource.update({ where: { id }, data: { usersJson: rest.length ? writeJson(rest) : null } });
    return true;
  });
  if (removed) await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "library.eresource.users", targetType: "LibraryEResource", targetId: id, meta: { removed: 1 } });
  return eResourceUsers(ctx, id);
}

/** Those who are here, as a file for the provider: all of them, or one batch. The batches are cut from the whole list in the order it was added and whoever left is left out afterwards, so that somebody leaving between two files moves nobody from one to the other; a batch may hold fewer than fifty. Audited. */
export async function eResourceUsersFile(ctx: ActiveContext, id: string, batch?: number): Promise<ExportFile> {
  const d = await collegeDesk(ctx, DESK, "LIBRARY");
  const [row, t] = await Promise.all([resourceAt(d, id), getT()]);
  const given = givenOf(row.usersJson);
  const people = new Map((await peopleOf(d.schoolId, given)).filter((p) => !p.left).map((p) => [p.membershipId, p]));
  const rows = (batch ? given.slice((batch - 1) * USERS_BATCH, batch * USERS_BATCH) : given).flatMap((g) => people.get(g.membershipId) ?? []);
  const heads = [t("library.colName"), t("library.colStudentCode"), t("library.colEmail"), t("library.colGivenOn")];
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "library.eresource.usersExport", targetType: "LibraryEResource", targetId: id, meta: { people: rows.length, ...(batch ? { batch } : {}) } });
  return { filename: `e-resource-users${batch ? `-${batch}` : ""}.csv`, csv: `\uFEFF${toCsv(rows.map((p) => ({ [heads[0]!]: p.name, [heads[1]!]: p.code ?? "", [heads[2]!]: p.email ?? "", [heads[3]!]: formatDateKey(p.givenOn, { day: "2-digit", month: "2-digit", year: "numeric" }) })), heads)}` };
}
