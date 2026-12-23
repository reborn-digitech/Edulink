import "server-only";
import { db } from "./db";
import { RuleRefusal } from "./rule-refusal";
import { deleteStoredFile } from "./storage";
import type { StoredFile } from "./storage";

/**
 * A FILE ITS OWN UPLOADER HAS JUST SENT (24 Dec 2026), and no other. `spendFile` (iqac.ts) takes any file the college
 * already holds, whoever uploaded it: right for minutes cited twice, and wrong wherever naming a file opens it to
 * somebody new. On a case, a point's reply or a complaint, a person who knew a file's id could hang another's paper on
 * their own row and read it by that row's rule. So these take only a file on the caller's own unspent ticket, once.
 */
type Client = Pick<typeof db, "uploadTicket" | "iqacFile">;
export type Uploader = { schoolId: string; userId: string; membershipId: string };

/**
 * The caller's own fresh upload, spent now; refused as an unknown file when the ticket is another's, spent before, or
 * the college holds the file already. With `keepAs` it becomes one of the college's stored files of that purpose
 * (IqacFile); without, the caller's row alone names it, as a case's step does. Call it inside the caller's own
 * `$tenantTransaction` with its `tx`, so that a refusal further on leaves the ticket unspent.
 */
export async function takeOwnUpload(who: Uploader, fileId: string, keepAs: { purpose: string; title: string } | null = null, client: Client = db): Promise<string> {
  const refused = () => new RuleRefusal("iqac.refuseFile", 422, undefined, "fileId");
  if (await client.iqacFile.findFirst({ where: { fileId }, select: { fileId: true } })) throw refused();
  const spent = await client.uploadTicket.updateMany({ where: { fileId, userId: who.userId, consumedAt: null }, data: { consumedAt: new Date() } });
  if (spent.count !== 1) throw refused();
  if (keepAs) await client.iqacFile.create({ data: { schoolId: who.schoolId, fileId, title: keepAs.title.slice(0, 200), purpose: keepAs.purpose, uploadedByUserId: who.userId, uploadedByMembershipId: who.membershipId } });
  return fileId;
}

/** The ticket for a file a web form has just stored itself (storeFile), so that the form goes the same way as the phone. */
export async function ticketForStored(userId: string, stored: Pick<StoredFile, "fileId" | "mime" | "size">): Promise<string> {
  await db.uploadTicket.create({ data: { userId, fileId: stored.fileId, mime: stored.mime, size: stored.size } });
  return stored.fileId;
}

/** After a failure, throws away the file a form had stored; not once its ticket is spent, as a row that was written holds it then. */
export async function dropUnlessHeld(stored: Pick<StoredFile, "fileId">): Promise<void> {
  if ((await db.uploadTicket.count({ where: { fileId: stored.fileId, consumedAt: { not: null } } })) === 0) await deleteStoredFile(stored.fileId);
}
