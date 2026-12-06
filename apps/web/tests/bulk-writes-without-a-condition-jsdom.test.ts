// @vitest-environment jsdom
/**
 * UNDER VITEST'S JSDOM ENVIRONMENT TOO, A BULK DELETE WHOSE FILTER HOLDS NO CONDITION IS REFUSED BEFORE IT REACHES A
 * DATABASE: the suites' set-up loads the guard in this environment as in node's (tests/bulk-write-guard.ts), and its line on
 * stderr names this file relative to apps/web and the test.
 *
 * Every call in this file is made on a client built on an address where no database answers, written whole below. Before
 * the bulk call, on that same client, a connection must fail there with P1001 and then a read must fail to connect there,
 * and the case stops by a thrown error on any other outcome of either; the client is disconnected whatever the case does.
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma, PrismaClient } from "@prisma/client";

/** Port 1 on the loopback, where nothing listens. */
const NOWHERE = "postgresql://zz_nobody@127.0.0.1:1/zz_nowhere";
/** The address as a failure to connect names it, quoted, so that another port on the loopback does not pass for it. */
const AT = "`127.0.0.1:1`";

const named = (error: unknown) => (error instanceof Error ? error.name : typeof error);

/** Before the bulk call: a connection asked of the client must fail at the address above with P1001, and then a read on it must fail to connect there. */
async function unreachable(client: PrismaClient): Promise<void> {
  let connected = true;
  try {
    await client.$connect();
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

describe("under vitest's jsdom environment, a bulk delete whose filter holds no condition is refused", () => {
  it("with its one field undefined: its sentence and its one line on stderr whole, the line naming this file relative to apps/web and the test", async () => {
    const client = new PrismaClient({ datasourceUrl: NOWHERE });
    try {
      await unreachable(client);
      const written = vi.spyOn(process.stderr, "write");
      // The calls are copied before the spy is restored, since restoring it clears them.
      let calls: unknown[][] = [];
      let message = "no refusal";
      try {
        await client.notification.deleteMany({ where: { userId: undefined } });
      } catch (error) {
        message = error instanceof Error ? error.message : typeof error;
      } finally {
        calls = written.mock.calls.map((call) => [...call]);
        written.mockRestore();
      }
      expect(message).toBe(
        "No bulk write without a condition: Notification.deleteMany was refused: once its undefined values are left out, its filter, or a member of an OR in it, holds nothing the guard counts as a condition (parts with no condition: userId).",
      );
      const lines = calls.map((call) => String(call[0])).filter((line) => line.startsWith("[bulk-write-guard]"));
      expect(lines).toEqual([
        `[bulk-write-guard] refused Notification.deleteMany (parts with no condition: userId) in tests/bulk-writes-without-a-condition-jsdom.test.ts > ${expect.getState().currentTestName}\n`,
      ]);
    } finally {
      await client.$disconnect();
    }
  });
});
