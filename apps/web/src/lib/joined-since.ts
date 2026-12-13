import "server-only";
import { db } from "./db";

/**
 * A DATE OF BIRTH AND A LEGAL NAME ARE WRITTEN ONTO AN ACCOUNT ONLY WHERE NO ACCOUNT HAS BEEN JOINED INTO IT SINCE
 * THEIR WRITER BEGAN TO ASK WHETHER THEY MAY BE WRITTEN. A joining of two accounts (account-merge.ts) gives the
 * account it keeps the other account's places. A writer (birthdate.ts, legal-name.ts) reads the accounts joined into
 * the account before the first of its answers (accountsJoinedInto) and hands its one statement to
 * writeUnlessJoinedSince, which runs it in a tenant transaction of its own and, once the statement holds the account's
 * row, reads them again: a joining takes that row before it moves a place, so none ends from then until the
 * transaction does. Where the two readings are not the same the transaction is undone and nothing is written; where
 * the statement touches no row nothing is written either. The writer then asks for the save to be made again, and a
 * save made again asks every answer of the account as it then stands. User carries no row-level policy, so the
 * readings answer the same under any binding and under none.
 */

/** A client the accounts are read through: the app's own, or a transaction's. */
type Accounts = Pick<typeof db, "user">;

/**
 * The accounts joined into an account, as one reading that a later one is compared with. Asked through the app's own
 * client, or through a transaction's where the reading is to stand inside it. Asked for no account, or for an empty
 * one, it refuses before anything is read.
 */
export async function accountsJoinedInto(userId: string, client: Accounts = db): Promise<string[]> {
  if (typeof userId !== "string" || userId.length === 0) throw new Error("accountsJoinedInto: asked for no account");
  const joined = await client.user.findMany({ where: { mergedIntoUserId: userId }, select: { id: true } });
  return joined.map((account) => account.id).sort();
}

/** Whether two readings name the same accounts, in whatever order each lists them. */
export function sameAccounts(a: readonly string[], b: readonly string[]): boolean {
  const [x, y] = [[...a].sort(), [...b].sort()];
  return x.length === y.length && x.every((id, at) => id === y[at]);
}

/** Thrown inside the statement's transaction where the two readings are not the same, so that it is undone. */
class JoinedSince extends Error {}

/**
 * A writer's one statement, run in a tenant transaction of its own, with the second reading made once the statement
 * holds the account's row. Answers "written" where the statement touched the account's one row and the second reading
 * is the same as `before`; "no row" where it touched none, nothing being written; and "joined since" where the two
 * readings are not the same, the transaction undone and nothing written. A statement that touches more than one row is
 * refused: it is thrown inside the transaction, which is undone.
 */
export async function writeUnlessJoinedSince(
  userId: string,
  before: readonly string[],
  statement: (tx: typeof db) => Promise<{ count: number }>,
): Promise<"written" | "no row" | "joined since"> {
  try {
    return await db.$tenantTransaction(async (rawTx) => {
      const tx = rawTx as typeof db;
      const { count } = await statement(tx);
      if (count === 0) return "no row" as const;
      if (count !== 1) throw new Error(`writeUnlessJoinedSince: its statement touched ${count} rows`);
      const after = await accountsJoinedInto(userId, tx);
      if (!sameAccounts(before, after)) throw new JoinedSince();
      return "written" as const;
    });
  } catch (error) {
    if (error instanceof JoinedSince) return "joined since";
    throw error;
  }
}
