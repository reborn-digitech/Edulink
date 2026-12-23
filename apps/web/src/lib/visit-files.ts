import "server-only";
import { db } from "./db";
import { confidentialMinutes, NOT_EVIDENCE } from "./iqac-confidential";

/** Of these files of the quality cell (IqacFile ids), those a line of evidence opens to this head of department. */
export async function filesShownToHead(head: { schoolId: string; membershipId: string; userId: string }, iqacFileIds: readonly string[]): Promise<Set<string>> {
  if (iqacFileIds.length === 0) return new Set();
  const { schoolId } = head;
  const heads = await db.department.findMany({ where: { schoolId, hodMembershipId: head.membershipId }, select: { id: true } });
  if (heads.length === 0) return new Set();
  // Only a visit made for one programme: the form of one made before did not say that the head would see its files.
  const lines = await db.peerVisitItem.findMany({
    where: {
      schoolId,
      kind: "EVIDENCE",
      linkKind: "FILE",
      linkId: { in: [...iqacFileIds] },
      createdByUserId: { not: head.userId },
      visit: { schoolId, framework: "NBA", programmeId: { not: null }, departmentId: { in: heads.map((d) => d.id) } },
    },
    select: { linkId: true, createdByUserId: true },
  });
  if (lines.length === 0) return new Set();
  // The coordinator's lines alone, one who has since left included: a head writes lines too, and would open any file by naming it.
  const coordinators = await db.membership.findMany({ where: { schoolId, role: "IQAC", userId: { in: [...new Set(lines.map((l) => l.createdByUserId))] } }, select: { userId: true } });
  const by = new Set(coordinators.map((m) => m.userId));
  const named = lines.flatMap((l) => (l.linkId && by.has(l.createdByUserId) ? [l.linkId] : []));
  const files = await db.iqacFile.findMany({ where: { schoolId, id: { in: named }, purpose: { notIn: NOT_EVIDENCE } }, select: { id: true, fileId: true } });
  const minutes = await confidentialMinutes(schoolId, files.map((f) => f.fileId));
  return new Set(files.filter((f) => !minutes.has(f.fileId)).map((f) => f.id));
}
