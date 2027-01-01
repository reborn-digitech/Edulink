import "server-only";
import {
  aicteLibraryAsked,
  libraryMinimumSchema,
  type LibraryCourse,
  type LibraryMinimum,
  type LibraryMinimumSave,
  type LibraryRegister,
  type LibraryRegisterFilter,
  type LibraryRegisterRow,
  type LibraryStock,
} from "@edulink/contracts";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { RuleRefusal } from "./access-error";
import { audit } from "./audit";
import { assertCollege } from "./modules";
import { formatDateKey, todayKey } from "./dates";
import { toCsv } from "./csv";
import { readJsonArray, writeJson } from "./json";
import { getLocale, getT } from "./i18n/server";
import { aicteFieldOf } from "./academics-rules";
import { normProgrammes, SEATED_NOW } from "./academics";
import { approvedSeats } from "./approval-seats";
import { assertUnchanged, deskOf, HELD_BOOK, libraryVersion, runningJournal } from "./library";
import { copyStateWords, SOURCE_KEY } from "./library-words";
import type { ExportFile } from "./export-file";
import type { ActiveContext } from "./session";

/**
 * THE ACCESSION REGISTER OF A COLLEGE'S LIBRARY, AND ITS STOCK BESIDE THE NUMBERS ASKED OF IT (29 Dec 2026; CAMPUS-04,
 * CAMPUS-14).
 *
 * The register is every copy the library was ever given a number for, in the order of the numbers: a copy lost or
 * withdrawn keeps its line, with the day and the reason. It names no borrower, so the quality coordinator reads it with
 * the desk and the principal; the desk alone writes (library.ts updateCopy, createTitle, addCopy, importCatalogue).
 *
 * What was not written down is said to be not on record: a copy without a price is counted beside the sum of the
 * prices, never as nothing paid, and a copy without its day is in no range of days.
 */

const HELD = ["AVAILABLE", "ISSUED", "REPAIR"];
const PAGE = 100;
/** Copies in one PDF, which a request can lay out in a few seconds; the rest come as its next parts. */
export const REGISTER_PDF_COPIES = 400;

async function readerOf(ctx: ActiveContext) {
  const desk = await deskOf(ctx, "figures");
  await assertCollege(desk.schoolId);
  return desk;
}

const STATE: Record<LibraryRegisterFilter["state"], Prisma.LibraryCopyWhereInput> = {
  ALL: {},
  HELD: { status: { in: HELD } },
  MISSING: { status: { in: HELD }, missingSince: { not: null } },
  LOST: { status: "LOST" },
  WITHDRAWN: { status: "WITHDRAWN" },
};
const whereOf = (schoolId: string, f: LibraryRegisterFilter): Prisma.LibraryCopyWhereInput => ({
  schoolId,
  ...STATE[f.state],
  ...(f.from || f.to ? { receivedOn: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}),
  ...(f.departmentId ? { title: { departmentId: f.departmentId === "NONE" ? null : f.departmentId } } : {}),
});

const ROW = { id: true, accession: true, receivedOn: true, pricePaise: true, supplier: true, billRef: true, source: true, rack: true, status: true, withdrawnOn: true, withdrawnReason: true, missingSince: true, title: { select: { id: true, title: true, author: true, edition: true, publisher: true, year: true, isbn: true, departmentId: true } } } as const;

/** The same filter as `whereOf`, for the one question the database puts in order itself. */
const sqlOf = (schoolId: string, f: LibraryRegisterFilter): Prisma.Sql =>
  Prisma.join(
    [
      Prisma.sql`c."schoolId" = ${schoolId}`,
      ...(f.state === "HELD" || f.state === "MISSING" ? [Prisma.sql`c."status" IN (${Prisma.join(HELD)})`] : f.state === "ALL" ? [] : [Prisma.sql`c."status" = ${f.state}`]),
      ...(f.state === "MISSING" ? [Prisma.sql`c."missingSince" IS NOT NULL`] : []),
      ...(f.from ? [Prisma.sql`c."receivedOn" >= ${f.from}`] : []),
      ...(f.to ? [Prisma.sql`c."receivedOn" <= ${f.to}`] : []),
      ...(f.departmentId ? [f.departmentId === "NONE" ? Prisma.sql`t."departmentId" IS NULL` : Prisma.sql`t."departmentId" = ${f.departmentId}`] : []),
    ],
    " AND ",
  );

/**
 * The numbers of the copies a filter names, in their order: 9 before 10, and one number is one copy's alone. They come as
 * one text, as a page turn in a library of forty thousand books needs each of them to know its place and a hundred of the
 * copies; for the order every run of digits is filled up with zeros to thirty places, the most a number has.
 */
async function inOrder(schoolId: string, f: LibraryRegisterFilter): Promise<string[]> {
  const title = f.departmentId ? Prisma.sql`JOIN "LibraryTitle" t ON t."id" = c."titleId"` : Prisma.empty;
  const [row] = await db.$tenantTransaction(async (tx) => (tx as unknown as Prisma.TransactionClient).$queryRaw<{ numbers: string | null }[]>`SELECT string_agg(c."accession", chr(10)) AS numbers FROM "LibraryCopy" c ${title} WHERE ${sqlOf(schoolId, f)}`);
  const keyed = (row?.numbers?.split("\n") ?? []).map((number) => ({ number, key: number.toUpperCase().replace(/\d+/g, (run) => run.padStart(30, "0")) }));
  return keyed.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : x.number < y.number ? -1 : 1)).map((k) => k.number);
}

async function rowsOf(schoolId: string, numbers: readonly string[]): Promise<LibraryRegisterRow[]> {
  const departments = new Map((await db.department.findMany({ where: { schoolId }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));
  const found = new Map<string, LibraryRegisterRow>();
  for (let at = 0; at < numbers.length; at += 5000) {
    for (const { title, source, status, ...c } of await db.libraryCopy.findMany({ where: { schoolId, accession: { in: numbers.slice(at, at + 5000) } }, select: ROW })) {
      const { id: titleId, title: name, departmentId, ...book } = title;
      found.set(c.accession, { ...c, ...book, titleId, title: name, departmentName: departmentId ? (departments.get(departmentId) ?? null) : null, source: source as LibraryRegisterRow["source"], status: status as LibraryRegisterRow["status"] });
    }
  }
  return numbers.flatMap((n) => found.get(n) ?? []);
}

export async function libraryRegister(ctx: ActiveContext, { page, ...filter }: LibraryRegisterFilter & { page: number }): Promise<LibraryRegister> {
  const desk = await readerOf(ctx);
  const where = whereOf(desk.schoolId, filter);
  const held = { AND: [where, STATE.HELD] };
  const [numbers, missing, byStatus, worth, noPrice, noDate] = await Promise.all([
    inOrder(desk.schoolId, filter),
    db.libraryCopy.count({ where: { AND: [where, STATE.MISSING] } }),
    db.libraryCopy.groupBy({ by: ["status"], where, _count: { _all: true } }),
    db.libraryCopy.aggregate({ where: held, _sum: { pricePaise: true } }),
    db.libraryCopy.count({ where: { AND: [held, { pricePaise: null }] } }),
    db.libraryCopy.count({ where: { AND: [where, { receivedOn: null }] } }),
  ]);
  const count = (states: string[]) => byStatus.filter((s) => states.includes(s.status)).reduce((n, s) => n + s._count._all, 0);
  const pages = Math.max(1, Math.ceil(numbers.length / PAGE));
  const at = Math.min(page, pages);
  return {
    page: at,
    pages,
    totals: { copies: numbers.length, held: count(HELD), missing, lost: count(["LOST"]), withdrawn: count(["WITHDRAWN"]), heldPaise: worth._sum.pricePaise, noPrice, noDate },
    rows: await rowsOf(desk.schoolId, numbers.slice((at - 1) * PAGE, at * PAGE)),
    canEdit: desk.role === "LIBRARIAN" || desk.role === "ADMIN",
  };
}

/** The register as a file: a sheet holds every copy the filter names, a PDF four hundred at a time. Audited. */
export async function libraryRegisterFile(ctx: ActiveContext, { format, part, ...filter }: LibraryRegisterFilter & { format: "pdf" | "csv" | "xlsx"; part: number }): Promise<ExportFile | { pdf: Buffer; filename: string }> {
  const desk = await readerOf(ctx);
  const [t, locale, numbers] = await Promise.all([getT(), getLocale(), inOrder(desk.schoolId, filter)]);
  const parts = Math.max(1, Math.ceil(numbers.length / REGISTER_PDF_COPIES));
  const at = Math.min(part, parts);
  const rows = await rowsOf(desk.schoolId, format === "pdf" ? numbers.slice((at - 1) * REGISTER_PDF_COPIES, at * REGISTER_PDF_COPIES) : numbers);
  const today = todayKey(desk.timeZone);
  const day = (key: string | null) => (key ? formatDateKey(key, { day: "2-digit", month: "2-digit", year: "numeric" }) : "");
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "library.register.export", targetType: "School", targetId: desk.schoolId, meta: { format, copies: rows.length, state: filter.state, ...(format === "pdf" ? { part: at } : {}) } });
  if (format !== "pdf") {
    const heads = [t("library.colAccession"), t("library.colReceivedOn"), t("library.colTitle"), t("library.colAuthor"), t("library.fieldEdition"), t("library.fieldPublisher"), t("library.fieldYear"), t("library.fieldIsbn"), t("library.fieldDepartment"), t("library.fieldSource"), t("library.fieldSupplier"), t("library.fieldBill"), t("library.colPriceRupees"), t("library.colRack"), t("library.colStatus"), t("library.colMissingSince"), t("library.colWithdrawnOn"), t("library.colReason")];
    const cells = (r: LibraryRegisterRow) => [r.accession, day(r.receivedOn), r.title, r.author, r.edition, r.publisher, r.year, r.isbn, r.departmentName, r.source ? t(SOURCE_KEY[r.source]) : "", r.supplier, r.billRef, r.pricePaise === null ? "" : (r.pricePaise / 100).toFixed(2), r.rack, copyStateWords(t, r), day(r.missingSince), day(r.withdrawnOn), r.withdrawnReason];
    // The byte-order mark is what makes Excel read Hindi and Marathi words as they are written.
    return { filename: `accession-register-${today}.csv`, csv: `\uFEFF${toCsv(rows.map((r) => { const c = cells(r); return Object.fromEntries(heads.map((h, i) => [h, c[i] ?? ""])); }), heads)}` };
  }
  const { renderRegisterPdf } = await import("./library-register-pdf");
  const school = await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { name: true } });
  return { filename: `accession-register-${today}${parts > 1 ? `-${at}` : ""}.pdf`, pdf: await renderRegisterPdf({ schoolName: school.name, t, locale, rows, day, today, from: rows.length ? (at - 1) * REGISTER_PDF_COPIES + 1 : 0, total: numbers.length, part: at, parts }) };
}

/* ------------------------------------------------------------------ the stock beside the numbers asked of it */

const minimumsOf = (raw: string | null | undefined): LibraryMinimum[] => readJsonArray<unknown>(raw).flatMap((m) => { const read = libraryMinimumSchema.safeParse(m); return read.success ? [read.data] : []; });
const minimumVersion = (m: LibraryMinimum | undefined) => libraryVersion(m?.titles ?? null, m?.volumes ?? null, m?.journals ?? null, m?.eResources ?? null, m?.seats ?? null);

/**
 * THE STOCK BY DEPARTMENT, beside what AICTE's handbook asks (council-norms.ts AICTE_LIBRARY, for the courses AICTE
 * approves alone) and the college's own numbers. A book given to no department counts for the college and is said beside
 * the table. AICTE asks the first hundred or fifty titles once for the college, so they stand on the college's line.
 */
export async function libraryStock(ctx: ActiveContext): Promise<LibraryStock> {
  const desk = await readerOf(ctx);
  const { schoolId } = desk;
  const today = todayKey(desk.timeZone);
  const session = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 6 ? 1 : 0);
  const [departments, books, volumes, journals, eResources, settings, programmes, seatsIn, seated] = await Promise.all([
    db.department.findMany({ where: { schoolId }, orderBy: [{ code: "asc" }, { id: "asc" }], select: { id: true, code: true, name: true } }),
    db.libraryTitle.groupBy({ by: ["departmentId"], where: { schoolId, ...HELD_BOOK }, _count: { _all: true } }),
    db.libraryTitle.findMany({ where: { schoolId, ...HELD_BOOK }, select: { departmentId: true, _count: { select: { copies: { where: { status: { in: HELD } } } } } } }),
    // A journal whose subscription has ended is on the shelves and is not one the library takes.
    db.libraryTitle.groupBy({ by: ["departmentId"], where: { schoolId, ...runningJournal(today) }, _count: { _all: true } }),
    db.libraryEResource.count({ where: { schoolId, active: true } }),
    db.librarySettings.findUnique({ where: { schoolId }, select: { minimumsJson: true } }),
    normProgrammes(schoolId),
    approvedSeats(schoolId),
    db.studentProgramme.groupBy({ by: ["programmeId"], where: { schoolId, ...SEATED_NOW }, _count: { _all: true } }),
  ]);
  const under = programmes.flatMap((p) => { const field = aicteFieldOf(p); return field ? [{ ...p, field }] : []; });
  const begun = under.filter((p) => p.startYear !== null && p.startYear <= session);
  const asked = aicteLibraryAsked(begun.map((p) => ({ key: p.id, field: p.field, level: p.level as LibraryCourse["level"], years: session - p.startYear! + 1, seatsFirstYear: seatsIn(p, session).seats, students: seated.find((s) => s.programmeId === p.id)?._count._all ?? 0 })));
  const nameOf = new Map(programmes.map((p) => [p.id, p]));
  const known = new Set(departments.map((d) => d.id));
  const minimums = minimumsOf(settings?.minimumsJson);
  // A department since removed leaves its books with the college, as those given to none.
  const at = (rows: { departmentId: string | null; n: number }[], id: string | null) => rows.filter((r) => (id === null ? !r.departmentId || !known.has(r.departmentId) : r.departmentId === id)).reduce((n, r) => n + r.n, 0);
  const counted = {
    titles: books.map((b) => ({ departmentId: b.departmentId, n: b._count._all })),
    volumes: volumes.map((b) => ({ departmentId: b.departmentId, n: b._count.copies })),
    journals: journals.map((b) => ({ departmentId: b.departmentId, n: b._count._all })),
  };
  const all = (rows: { n: number }[]) => rows.reduce((n, r) => n + r.n, 0);
  const measure = (held: number | null, aicte: number | null, own: number | undefined) => {
    const least = Math.max(aicte ?? 0, own ?? 0);
    return { held, aicte, own: own ?? null, short: held === null || (aicte === null && own === undefined) ? null : Math.max(0, least - held) };
  };
  const sum = (of: typeof asked.courses, k: "titles" | "volumes" | "journals") => (of.length ? of.reduce((n, c) => n + c[k], 0) : null);
  const whole = minimums.find((m) => m.departmentId === "");
  const plus = (a: number | null, b: number) => (a === null ? null : a + b);
  return {
    college: {
      titles: measure(all(counted.titles), plus(sum(asked.courses, "titles"), asked.shared.titles), whole?.titles),
      volumes: measure(all(counted.volumes), plus(sum(asked.courses, "volumes"), asked.shared.volumes), whole?.volumes),
      journals: measure(all(counted.journals), sum(asked.courses, "journals"), whole?.journals),
      eResources: measure(eResources, null, whole?.eResources),
      seats: measure(null, asked.seats, whole?.seats),
      version: minimumVersion(whole),
    },
    departments: departments.map((d) => {
      const own = minimums.find((m) => m.departmentId === d.id);
      const courses = asked.courses.filter((c) => nameOf.get(c.key)?.departmentId === d.id);
      return {
        departmentId: d.id,
        code: d.code,
        name: d.name,
        titles: measure(at(counted.titles, d.id), sum(courses, "titles"), own?.titles),
        volumes: measure(at(counted.volumes, d.id), sum(courses, "volumes"), own?.volumes),
        journals: measure(at(counted.journals, d.id), sum(courses, "journals"), own?.journals),
        version: minimumVersion(own),
      };
    }),
    noDepartment: { titles: at(counted.titles, null), volumes: at(counted.volumes, null), journals: at(counted.journals, null) },
    courses: asked.courses.map((c) => ({ code: nameOf.get(c.key)!.code, name: nameOf.get(c.key)!.name, years: c.years, divisions: c.divisions, titles: c.titles, volumes: c.volumes })),
    noFirstYear: under.filter((p) => p.startYear === null).map((p) => p.code),
    notBegun: under.flatMap((p) => (p.startYear !== null && p.startYear > session ? [{ code: p.code, session: `${p.startYear}-${String((p.startYear + 1) % 100).padStart(2, "0")}` }] : [])),
    noRow: asked.notCompared.map((k) => nameOf.get(k)!.code),
    canEdit: desk.role === "LIBRARIAN" || desk.role === "ADMIN",
  };
}

/** The numbers the college holds one department, or the whole college, to. All left empty, its line is taken off. */
export async function saveLibraryMinimum(ctx: ActiveContext, { version, ...input }: LibraryMinimumSave): Promise<LibraryStock> {
  const desk = await deskOf(ctx);
  await assertCollege(desk.schoolId);
  if (input.departmentId && !(await db.department.findFirst({ where: { id: input.departmentId, schoolId: desk.schoolId }, select: { id: true } }))) throw new RuleRefusal("library.refuseNoDepartment", 422, undefined, "departmentId");
  // A department has no reading room and no e-resource of its own.
  const next: LibraryMinimum = input.departmentId ? { departmentId: input.departmentId, titles: input.titles, volumes: input.volumes, journals: input.journals } : input;
  await db.librarySettings.upsert({ where: { schoolId: desk.schoolId }, create: { schoolId: desk.schoolId }, update: {} });
  const wrote = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM "LibrarySettings" WHERE "schoolId" = ${desk.schoolId} FOR UPDATE`;
    const list = minimumsOf((await tx.librarySettings.findUnique({ where: { schoolId: desk.schoolId }, select: { minimumsJson: true } }))?.minimumsJson);
    const now = list.find((m) => m.departmentId === next.departmentId);
    if (minimumVersion(now) === minimumVersion(next)) return false;
    assertUnchanged(version, minimumVersion(now));
    const empty = Object.entries(next).every(([k, v]) => k === "departmentId" || v === undefined);
    await tx.librarySettings.update({ where: { schoolId: desk.schoolId }, data: { minimumsJson: writeJson([...list.filter((m) => m.departmentId !== next.departmentId), ...(empty ? [] : [next])]), updatedByUserId: desk.userId } });
    return true;
  });
  if (wrote) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "library.minimums", targetType: next.departmentId ? "Department" : "School", targetId: next.departmentId || desk.schoolId });
  return libraryStock(ctx);
}
