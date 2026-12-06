/**
 * A BULK DELETE OR UPDATE WHOSE FILTER HOLDS NO CONDITION IS REFUSED BEFORE IT REACHES A DATABASE, in every test file (the
 * suites' set-up, tests/bulk-write-guard.ts): with no where, with an empty one, with its one field undefined, with the
 * shorthand of a variable never given a value, with `in: undefined`, with a field filter left holding only its mode, with
 * an OR one of whose members holds no condition, at the top of the filter, below it and beside a real condition, with an
 * empty OR beside a real condition, and with an empty relation filter standing alone; on a client the suite makes for
 * itself, for an update that returns its rows, on an element of a batch $transaction, on a client made by $extends and on a
 * transaction's client made without starting a transaction; the module's default export holds the same guarded client as
 * its named one. An AND or a NOT with no member, an empty notIn and an empty OR are refused. The refusal names the parts
 * that hold no condition and no value, and its line on stderr names the test file and the test too. A bulk write with a
 * condition, `in: []` among them, and a write of one row are let through, and what is let through reaches the next layer
 * as it was given.
 *
 * Every call in this file is made on a client built on an address where no database answers, written whole below. Before
 * every bulk call, on that same client (for a transaction's client, the connection is asked of the client it was made
 * from), a connection must fail there with P1001 and then a read must fail to connect there, and the case stops by a thrown
 * error on any other outcome of either, so that a call let through, or a refusal that did not come, reaches no database.
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma, PrismaClient } from "@prisma/client";

/** Port 1 on the loopback, where nothing listens. */
const NOWHERE = "postgresql://zz_nobody@127.0.0.1:1/zz_nowhere";
/** The address as a failure to connect names it, quoted, so that another port on the loopback does not pass for it. */
const AT = "`127.0.0.1:1`";
/** The refusal, found by its words. */
const REFUSED = /^No bulk write without a condition: /;

type Reads = { notification: { findFirst(args: { select: { id: true } }): Promise<unknown> } };
type Connects = { $connect(): Promise<void> };

const named = (error: unknown) => (error instanceof Error ? error.name : typeof error);

/**
 * Before every bulk call: a connection asked of the client must fail at the address above with P1001, and then a read on
 * the same client must fail to connect there. A transaction's client has no $connect of its own, so its connection is
 * asked of the client it was made from.
 */
async function unreachable(client: Reads, connects: Connects = client as unknown as Connects): Promise<void> {
  let connected = true;
  try {
    await connects.$connect();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientInitializationError && error.errorCode === "P1001" && error.message.includes(AT))) {
      throw new Error(`the connection before a bulk call did not fail with P1001 at 127.0.0.1:1: ${named(error)}`);
    }
    connected = false;
  }
  if (connected) throw new Error("the connection before a bulk call was made");
  let row: unknown;
  try {
    row = await client.notification.findFirst({ select: { id: true } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientInitializationError && error.message.includes(AT)) return;
    throw new Error(`the read before a bulk call did not fail to connect at 127.0.0.1:1: ${named(error)}`);
  }
  throw new Error(`the read before a bulk call answered, ${row === null ? "with no row" : "with a row"}`);
}

/** A client on the address above, disconnected whatever the case does. */
async function onNowhere(work: (client: PrismaClient) => Promise<void>): Promise<void> {
  const client = new PrismaClient({ datasourceUrl: NOWHERE });
  try {
    await work(client);
  } finally {
    await client.$disconnect();
  }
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

describe("a bulk delete whose filter holds no condition is refused before it reaches a database", () => {
  it("with no where", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany()).rejects.toThrow(REFUSED);
    }));

  it("with an empty where", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: {} })).rejects.toThrow(REFUSED);
    }));

  it("with its one field undefined", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { userId: undefined } })).rejects.toThrow(REFUSED);
    }));

  it("with the shorthand of a variable never given a value", () =>
    onNowhere(async (c) => {
      let userId: string | undefined;
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { userId } })).rejects.toThrow(REFUSED);
    }));

  it("with in: undefined", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { id: { in: undefined } } })).rejects.toThrow(REFUSED);
    }));

  it("with a field filter left holding only its mode", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { titleKey: { equals: undefined, mode: "insensitive" } } })).rejects.toThrow(REFUSED);
    }));

  it("with an OR one of whose members holds no condition, beside a member that holds one", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { OR: [{ userId: undefined }, { titleKey: "zz-a-key" }] } })).rejects.toThrow(REFUSED);
    }));
});

describe("a bulk update whose filter holds no condition is refused before it reaches a database", () => {
  const data = { readAt: new Date("2026-01-01T00:00:00.000Z") };

  it("with no where", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.updateMany({ data })).rejects.toThrow(REFUSED);
    }));

  it("with an empty where", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.updateMany({ where: {}, data })).rejects.toThrow(REFUSED);
    }));

  it("with its one field undefined", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.updateMany({ where: { userId: undefined }, data })).rejects.toThrow(REFUSED);
    }));

  it("with the shorthand of a variable never given a value", () =>
    onNowhere(async (c) => {
      let userId: string | undefined;
      await unreachable(c);
      await expect(c.notification.updateMany({ where: { userId }, data })).rejects.toThrow(REFUSED);
    }));

  it("with in: undefined", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.updateMany({ where: { id: { in: undefined } }, data })).rejects.toThrow(REFUSED);
    }));

  it("with an OR one of whose members holds no condition, beside a member that holds one", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.updateMany({ where: { OR: [{ userId: undefined }, { titleKey: "zz-a-key" }] }, data })).rejects.toThrow(REFUSED);
    }));

  it("an update that returns its rows, with an empty where", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.updateManyAndReturn({ where: {}, data })).rejects.toThrow(REFUSED);
    }));
});

describe("a bulk write whose filter holds no condition is refused on an element of a batch and on a client made by $extends", () => {
  it("a bulk delete with an empty where, as an element of a batch $transaction", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.$transaction([c.notification.deleteMany({ where: {} })])).rejects.toThrow(REFUSED);
    }));

  it("a bulk update with its one field undefined, as an element of a batch $transaction", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.$transaction([c.notification.updateMany({ where: { userId: undefined }, data: { readAt: new Date("2026-01-01T00:00:00.000Z") } })])).rejects.toThrow(REFUSED);
    }));

  it("a bulk delete with no where, on a client made by $extends", () =>
    onNowhere(async (c) => {
      const extended = c.$extends({ name: "zz-plain" });
      await unreachable(extended);
      await expect(extended.notification.deleteMany()).rejects.toThrow(REFUSED);
    }));

  it("a bulk update with an OR member that holds no condition, on a client made by $extends", () =>
    onNowhere(async (c) => {
      const extended = c.$extends({ name: "zz-plain" });
      await unreachable(extended);
      await expect(extended.notification.updateMany({ where: { OR: [{ userId: undefined }, { titleKey: "zz-a-key" }] }, data: { readAt: new Date("2026-01-01T00:00:00.000Z") } })).rejects.toThrow(REFUSED);
    }));
});

describe("an OR anywhere in a filter, one of whose members holds no condition or that is empty, and an empty relation filter standing alone, are refused", () => {
  it("a bulk delete with an OR below the top of its filter, one of whose members holds no condition", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { AND: [{ titleKey: "zz-a-key" }, { OR: [{ userId: undefined }, { bodyKey: "zz-b" }] }] } })).rejects.toThrow(REFUSED);
    }));

  it("a bulk delete with an OR one of whose members holds no condition, beside a real condition", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { userId: "zz-someone", OR: [{ titleKey: undefined }, { bodyKey: "zz-b" }] } })).rejects.toThrow(REFUSED);
    }));

  it("a bulk delete with an empty OR beside a real condition", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { userId: "zz-someone", OR: [] } })).rejects.toThrow(REFUSED);
    }));

  it("a bulk delete whose filter is an empty relation filter standing alone", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      await expect(c.notification.deleteMany({ where: { user: { is: {} } } })).rejects.toThrow(REFUSED);
    }));
});

describe("a bulk delete whose filter is an AND or a NOT with no member, an empty notIn or an empty OR is refused", () => {
  it("an AND or a NOT with no member, an empty notIn and an empty OR", () =>
    onNowhere(async (c) => {
      const answers: string[] = [];
      for (const where of [{ AND: [] }, { NOT: {} }, { id: { notIn: [] } }, { OR: [] }]) {
        await unreachable(c);
        answers.push(await failure(c.notification.deleteMany({ where })));
      }
      expect(answers).toEqual(["refused", "refused", "refused", "refused"]);
    }));
});

describe("a bulk write whose filter holds no condition is refused on a transaction's client", () => {
  it("a bulk delete with an empty where, on the client Prisma hands a transaction's work, made here without starting one", () =>
    onNowhere(async (c) => {
      // Made by the client's own method, with a transaction id of this suite's own: no transaction is started.
      const tx = (c as unknown as { _createItxClient(transaction: { kind: "itx"; id: string }): PrismaClient })._createItxClient({ kind: "itx", id: "zz-no-such-transaction" });
      await unreachable(tx, c);
      await expect(tx.notification.deleteMany({ where: {} })).rejects.toThrow(REFUSED);
    }));
});

describe("the refusal names what was refused, and no value", () => {
  it("its sentence names the model, the operation and each part that holds no condition by its path, and none of the values given", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      let message = "no refusal";
      try {
        await c.notification.deleteMany({ where: { id: { in: undefined }, OR: [{ userId: undefined }, { titleKey: "zz-a-value-never-printed" }] } });
      } catch (error) {
        message = error instanceof Error ? error.message : typeof error;
      }
      expect(message).toBe(
        "No bulk write without a condition: Notification.deleteMany was refused: once its undefined values are left out, its filter, or a member of an OR in it, holds nothing the guard counts as a condition (parts with no condition: id.in, OR.0.userId).",
      );
    }));

  it("its one line on stderr names the same, the test file and the test, and none of the values given", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      const written = vi.spyOn(process.stderr, "write");
      // The calls are copied before the spy is restored, since restoring it clears them.
      let calls: unknown[][] = [];
      try {
        expect(await failure(c.notification.deleteMany({ where: { userId: undefined, OR: [{ titleKey: "zz-a-value-never-printed" }, { bodyKey: undefined }] } }))).toBe("refused");
      } finally {
        calls = written.mock.calls.map((call) => [...call]);
        written.mockRestore();
      }
      const lines = calls.map((call) => String(call[0])).filter((line) => line.startsWith("[bulk-write-guard]"));
      expect(lines).toEqual([
        `[bulk-write-guard] refused Notification.deleteMany (parts with no condition: userId, OR.1.bodyKey) in tests/bulk-writes-without-a-condition.test.ts > ${expect.getState().currentTestName}\n`,
      ]);
    }));
});

describe("the module every file imports", () => {
  it("holds the same guarded client in its default export as in its named one", async () => {
    const imported = (await import("@prisma/client")) as unknown as { default?: { PrismaClient?: unknown } };
    expect(imported.default?.PrismaClient).toBe(PrismaClient);
  });
});

describe("what the refusal leaves alone", () => {
  it("a bulk delete with a condition, in: [] among them, is let through: on this client it then fails to connect (a guard)", () =>
    onNowhere(async (c) => {
      const answers: string[] = [];
      for (const where of [{ userId: "zz-someone" }, { id: { in: [] } }, { userId: "zz-someone", titleKey: undefined }, { titleKey: { equals: "zz-a-key", mode: "insensitive" as const } }]) {
        await unreachable(c);
        answers.push(await failure(c.notification.deleteMany({ where })));
      }
      expect(answers).toEqual(["unreachable", "unreachable", "unreachable", "unreachable"]);
    }));

  it("a call let through reaches the next layer as it was given (a guard)", () =>
    onNowhere(async (c) => {
      const seen: { operation: string; args: unknown }[] = [];
      const observed = c.$extends({
        name: "zz-next-layer",
        query: { $allModels: { async $allOperations({ operation, args, query }) { seen.push({ operation, args: structuredClone(args) }); return query(args); } } },
      });
      const given = { where: { userId: "zz-someone", createdAt: { lt: new Date("2026-01-01T00:00:00.000Z") }, OR: [{ titleKey: "zz-a-key" }, { bodyKey: { in: ["zz-b", "zz-c"] } }] } };
      await unreachable(observed);
      expect(await failure(observed.notification.deleteMany(structuredClone(given)))).toBe("unreachable");
      expect(seen.filter((s) => s.operation === "deleteMany").map((s) => s.args)).toEqual([given]);
    }));

  it("a delete or an update of one row is let through: on this client it then fails to connect (a guard)", () =>
    onNowhere(async (c) => {
      await unreachable(c);
      const answers = [await failure(c.notification.delete({ where: { id: "zz-no-such-row" } })), await failure(c.notification.update({ where: { id: "zz-no-such-row" }, data: { readAt: new Date("2026-01-01T00:00:00.000Z") } }))];
      expect(answers).toEqual(["unreachable", "unreachable"]);
    }));
});
