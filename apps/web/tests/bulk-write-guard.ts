/**
 * NO BULK WRITE WITH NO CONDITION, UNDER VITEST.
 *
 * A clean-up that deletes or updates in bulk by a value its set-up assigns is still called where the set-up fails, or
 * passes its time limit, before assigning it; Prisma's client leaves out of a filter a field whose value is undefined; and
 * the suites connect as the database's owner. Such a write would then be sent with no condition. So, in every test file,
 * a top-level deleteMany, updateMany or updateManyAndReturn whose filter holds nothing the guard counts as a condition is
 * refused before it reaches a database: thrown to the caller in one sentence that names the model, the operation and each
 * part that holds no condition by its path, with no value of any field, and written as one line to the run's stderr that
 * also names the running test file and test.
 *
 * What the guard refuses, once undefined values are left out, as the client leaves them out: no where; an empty one; one
 * that holds no value at any depth (so `{ schoolId: undefined }`, an unset `{ schoolId }`, `{ id: { in: undefined } }`); a
 * field filter left holding only its `mode` ("insensitive" or "default"); and an OR, at any depth and beside other
 * conditions too, that is empty or one of whose members holds nothing the guard counts as a condition. `AND: []`,
 * `NOT: {}` and `notIn: []` are refused where nothing else in the filter is a condition, and `OR: []` wherever it stands:
 * nothing here shows what the engine does with them. An empty relation filter (`some`, `none`, `every`, `is` or `isNot`
 * given `{}`) names no value and is refused where it stands alone, though some of them are conditions. `in: []` is a
 * condition, matching nothing. Only a plain object or an array is looked into: a Date, a Decimal, a Buffer, null and
 * Prisma's DbNull, JsonNull and AnyNull are values. Prisma.skip reaches the guard as an empty object (the client hands an
 * extension its own copy of the arguments, which turns every object that is not an array, a Date, a Decimal, a buffer, a
 * field reference or one of Prisma's null values into a plain object of its enumerable keys), and so is counted as no
 * condition too.
 *
 * How it reaches every client a test file holds: tests/setup.ts, which vitest runs before every test file, mocks
 * @prisma/client with the module this file makes, so that every import of it, in a test file and in the code it imports,
 * the set-up's own client among them, gets a PrismaClient whose constructor returns the client extended by the guard, its
 * default export's too. Prisma runs query extensions in the order they were added, the first outermost, and builds a client
 * made by $extends, a transaction's client and each element of a batch $transaction from it, so the guard runs first on
 * each. It hooks the three bulk operations alone, so that no other call gains a layer, and for those it reads the
 * arguments and either throws or passes on that same object.
 */
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The module tests/setup.ts gives every import of @prisma/client: the real one, with its PrismaClient guarded. */
export async function guardedPrismaClientModule(importOriginal: <T = unknown>() => Promise<T>) {
  const actual = await importOriginal<typeof import("@prisma/client")>();
  const { expect } = await import("vitest");
  const isNoValue = (v: unknown) => v === undefined;
  const isPlainObject = (v: unknown): v is Record<string, unknown> => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
    const proto: unknown = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  };
  type Reading = { bears: boolean; orRefused: boolean; paths: string[] };
  // What a filter, or a part of one, holds once its undefined values are left out: whether it bears a condition, whether an
  // OR within it is empty or has a member that holds no condition, and the paths of the parts that hold none.
  const read = (v: unknown, path: string): Reading => {
    if (isNoValue(v)) return { bears: false, orRefused: false, paths: path ? [path] : [] };
    if (!isPlainObject(v)) return { bears: true, orRefused: false, paths: [] };
    const out: Reading = { bears: false, orRefused: false, paths: [] };
    const take = (r: Reading) => {
      out.paths.push(...r.paths);
      out.orRefused ||= r.orRefused;
      out.bears ||= r.bears;
    };
    const entries = Object.entries(v);
    if (entries.length === 0 && path) out.paths.push(`${path} (empty)`);
    for (const [key, value] of entries) {
      const at = path ? `${path}.${key}` : key;
      if (isNoValue(value)) {
        out.paths.push(at);
      } else if (key === "OR") {
        // An OR that is empty, or one of whose members holds no condition, is refused wherever it stands.
        const members = Array.isArray(value) ? value : [value];
        if (members.length === 0) take({ bears: false, orRefused: true, paths: [`${at} (empty)`] });
        members.forEach((member, i) => {
          const r = read(member, Array.isArray(value) ? `${at}.${i}` : at);
          take({ ...r, orRefused: r.orRefused || !r.bears });
        });
      } else if ((key === "AND" || key === "NOT") && Array.isArray(value)) {
        // Looked into like any object: it bears a condition where one of its members does.
        if (value.length === 0) out.paths.push(`${at} (empty)`);
        value.forEach((member, i) => take(read(member, `${at}.${i}`)));
      } else if (key === "notIn" && Array.isArray(value) && value.length === 0) {
        // notIn: [] is refused where nothing else in the filter is a condition.
        out.paths.push(`${at} (empty)`);
      } else if (key === "mode" && (value === "insensitive" || value === "default")) {
        // A filter's mode says how its other parts compare; it is no condition of its own. A column named mode, as four
        // models have, holds other words than these two, and a filter on it counts as a condition as before.
        out.paths.push(`${at} (a mode)`);
      } else {
        take(read(value, at));
      }
    }
    return out;
  };
  // The running test file, relative to apps/web, and the test, as vitest knows them: names, never a value. apps/web is found
  // here, inside the try, from this file's own path given as a string, as the suites find theirs, and with no URL object of
  // its own, so that the environment's URL is never used: a failure gives "?", never a thrown error, and nothing at this
  // module's top level can throw, so that the guard never fails a suite for the sake of its own line, in whichever
  // environment vitest runs it (its jsdom environment among them).
  const running = () => {
    try {
      const { testPath, currentTestName } = expect.getState();
      const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
      return `${testPath ? relative(web, testPath) : "?"} > ${currentTestName ?? "?"}`;
    } catch {
      return "? > ?";
    }
  };
  const refuse = (model: string, operation: string, args: unknown) => {
    const where = isPlainObject(args) ? args.where : undefined;
    const r = read(where, "");
    if (r.bears && !r.orRefused) return;
    const fields = r.paths.length > 0 ? `parts with no condition: ${r.paths.join(", ")}` : isNoValue(where) ? "no where" : "an empty where";
    process.stderr.write(`[bulk-write-guard] refused ${model}.${operation} (${fields}) in ${running()}\n`);
    throw new Error(`No bulk write without a condition: ${model}.${operation} was refused: once its undefined values are left out, its filter, or a member of an OR in it, holds nothing the guard counts as a condition (${fields}).`);
  };
  class GuardedPrismaClient extends actual.PrismaClient {
    constructor(...args: ConstructorParameters<typeof actual.PrismaClient>) {
      super(...args);
      const guarded = this.$extends({
        name: "bulk-write-guard",
        query: {
          $allModels: {
            async deleteMany({ model, operation, args, query }) {
              refuse(model, operation, args);
              return query(args);
            },
            async updateMany({ model, operation, args, query }) {
              refuse(model, operation, args);
              return query(args);
            },
            async updateManyAndReturn({ model, operation, args, query }) {
              refuse(model, operation, args);
              return query(args);
            },
          },
        },
      });
      return guarded as unknown as GuardedPrismaClient;
    }
  }
  const actualDefault = (actual as unknown as { default?: Record<string, unknown> }).default;
  return {
    ...actual,
    Prisma: actual.Prisma,
    PrismaClient: GuardedPrismaClient,
    default: actualDefault === undefined ? undefined : { ...actualDefault, PrismaClient: GuardedPrismaClient },
  };
}
