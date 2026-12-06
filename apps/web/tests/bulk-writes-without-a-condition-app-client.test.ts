/**
 * THE APP'S OWN CLIENT REFUSES A BULK DELETE OR UPDATE WHOSE FILTER HOLDS NO CONDITION before it reaches a database
 * (src/lib/db.ts, under the suites' set-up): with no where, with an empty one, with its one field undefined, with the
 * shorthand of a variable never given a value, with `in: undefined`, and with an OR one of whose members holds no
 * condition. A bulk delete with a condition is let through.
 *
 * This file imports nothing that imports @/lib/db until it has pointed both of the app's addresses at a place where no
 * database answers, written whole below, and found that no client of the app is held and that this is not the jobs runner;
 * the variables are not put back, and the app's client is disconnected after the cases. Before every bulk call, on the
 * app's client, a connection must fail there with P1001 and then a read must fail to connect there, and the case stops by
 * a thrown error on any other outcome of either.
 */
import { afterAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";

/** Port 1 on the loopback, where nothing listens. */
const NOWHERE = "postgresql://zz_nobody@127.0.0.1:1/zz_nowhere";
/** The address as a failure to connect names it, quoted, so that another port on the loopback does not pass for it. */
const AT = "`127.0.0.1:1`";
/** The refusal, found by its words. */
const REFUSED = /^No bulk write without a condition: /;

const env = process.env as Record<string, string | undefined>;
env.DATABASE_URL = NOWHERE;
env.DATABASE_ADMIN_URL = NOWHERE;
if ((globalThis as { prisma?: unknown }).prisma !== undefined) throw new Error("a client of the app is already held in this file");
if (env.JOBS_RUNNER === "1") throw new Error("this file does not run as the jobs runner");
const { db } = await import("@/lib/db");

afterAll(async () => {
  await db.$disconnect();
});

const named = (error: unknown) => (error instanceof Error ? error.name : typeof error);

/** Before every bulk call: a connection asked of the app's client must fail at the address above with P1001, and then a read on it must fail to connect there. */
async function unreachable(): Promise<void> {
  let connected = true;
  try {
    await db.$connect();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientInitializationError && error.errorCode === "P1001" && error.message.includes(AT))) {
      throw new Error(`the connection before a bulk call did not fail with P1001 at 127.0.0.1:1: ${named(error)}`);
    }
    connected = false;
  }
  if (connected) throw new Error("the connection before a bulk call was made");
  let row: unknown;
  try {
    row = await db.notification.findFirst({ select: { id: true } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientInitializationError && error.message.includes(AT)) return;
    throw new Error(`the read before a bulk call did not fail to connect at 127.0.0.1:1: ${named(error)}`);
  }
  throw new Error(`the read before a bulk call answered, ${row === null ? "with no row" : "with a row"}`);
}

/** A call's outcome as a word: "unreachable" where it failed to connect at the address above, the refusal, or the error's name. */
async function failure(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return "answered";
  } catch (error) {
    if (error instanceof Prisma.PrismaClientInitializationError && error.message.includes(AT)) return "unreachable";
    return error instanceof Error && REFUSED.test(error.message) ? "refused" : named(error);
  }
}

describe("a bulk delete whose filter holds no condition is refused on the app's own client", () => {
  it("with no where", async () => {
    await unreachable();
    await expect(db.notification.deleteMany()).rejects.toThrow(REFUSED);
  });

  it("with an empty where", async () => {
    await unreachable();
    await expect(db.notification.deleteMany({ where: {} })).rejects.toThrow(REFUSED);
  });

  it("with its one field undefined", async () => {
    await unreachable();
    await expect(db.notification.deleteMany({ where: { userId: undefined } })).rejects.toThrow(REFUSED);
  });

  it("with the shorthand of a variable never given a value", async () => {
    let userId: string | undefined;
    await unreachable();
    await expect(db.notification.deleteMany({ where: { userId } })).rejects.toThrow(REFUSED);
  });

  it("with in: undefined", async () => {
    await unreachable();
    await expect(db.notification.deleteMany({ where: { id: { in: undefined } } })).rejects.toThrow(REFUSED);
  });

  it("with an OR one of whose members holds no condition, beside a member that holds one", async () => {
    await unreachable();
    await expect(db.notification.deleteMany({ where: { OR: [{ userId: undefined }, { titleKey: "zz-a-key" }] } })).rejects.toThrow(REFUSED);
  });
});

describe("a bulk update whose filter holds no condition is refused on the app's own client", () => {
  const data = { readAt: new Date("2026-01-01T00:00:00.000Z") };

  it("with no where", async () => {
    await unreachable();
    await expect(db.notification.updateMany({ data })).rejects.toThrow(REFUSED);
  });

  it("with an empty where", async () => {
    await unreachable();
    await expect(db.notification.updateMany({ where: {}, data })).rejects.toThrow(REFUSED);
  });

  it("with its one field undefined", async () => {
    await unreachable();
    await expect(db.notification.updateMany({ where: { userId: undefined }, data })).rejects.toThrow(REFUSED);
  });

  it("with the shorthand of a variable never given a value", async () => {
    let userId: string | undefined;
    await unreachable();
    await expect(db.notification.updateMany({ where: { userId }, data })).rejects.toThrow(REFUSED);
  });

  it("with in: undefined", async () => {
    await unreachable();
    await expect(db.notification.updateMany({ where: { id: { in: undefined } }, data })).rejects.toThrow(REFUSED);
  });

  it("with an OR one of whose members holds no condition, beside a member that holds one", async () => {
    await unreachable();
    await expect(db.notification.updateMany({ where: { OR: [{ userId: undefined }, { titleKey: "zz-a-key" }] }, data })).rejects.toThrow(REFUSED);
  });
});

describe("what the refusal leaves alone on the app's own client", () => {
  it("a bulk delete with a condition is let through: it then fails to connect (a guard)", async () => {
    await unreachable();
    expect(await failure(db.notification.deleteMany({ where: { userId: "zz-someone" } }))).toBe("unreachable");
  });
});
