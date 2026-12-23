import "server-only";
import { isRelief } from "@edulink/contracts";
import { dateKeyInZone } from "../dates";
import { db } from "../db";
import { CONFIDENTIAL_COMPLAINTS } from "../iqac-confidential";
import { forCaseDesk, forSchool } from "../tenant-context";

/** The complainant hears the finding when it is served on them, or by the decision that follows it: never first from a file. */
const TOLD = ["FINDINGS_SERVED", "ORDER"];

/**
 * What a person's own download (person-export.ts) says of the cases they are in: a complaint of theirs with its result,
 * and an order against them, with nobody else's name. Null: nothing, and then the download has no such section, as now.
 *
 * A guardian's download says nothing of it. Nor does anybody's say that a case about them is open, or that they are a
 * witness in one. The words are the complainant's own alone: what the college wrote, the reasons of an order too, can name
 * somebody else, and is read on the person's own page.
 */
export async function casesExport(of: { schoolId: string; studentMembershipId: string; role: "STUDENT" | "PARENT" }): Promise<Record<string, unknown>[] | null> {
  if (of.role !== "STUDENT") return null;
  const { schoolId, studentMembershipId: me } = of;
  const now = new Date();
  return forSchool(schoolId, () =>
    forCaseDesk(async () => {
      const { timezone } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
      const on = (at: Date | null | undefined) => (at ? dateKeyInZone(at, timezone) : null);
      const complaints = await db.grievance.findMany({
        where: { schoolId, kind: { in: [...CONFIDENTIAL_COMPLAINTS] }, OR: [{ byMembershipId: me }, { caseFile: { is: { parties: { some: { part: "COMPLAINANT", membershipId: me } } } } }] },
        orderBy: [{ filedAt: "asc" }, { id: "asc" }],
        select: { kind: true, text: true, status: true, filedAt: true, caseFile: { select: { reference: true, receivedAt: true, closedAt: true, findingCode: true, steps: { where: { struckAt: null, at: { lte: now }, code: { in: TOLD } }, select: { id: true } } } } },
      });
      const punished = await db.caseFile.findMany({
        where: { schoolId, orders: { some: { party: { is: { part: "COMPLAINED_OF", membershipId: me } }, state: { in: ["APPROVED", "SET_ASIDE"] }, inNameOf: { not: null } } } },
        orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
        select: { kind: true, reference: true, orders: { where: { party: { is: { part: "COMPLAINED_OF", membershipId: me } }, state: { in: ["APPROVED", "SET_ASIDE"] }, inNameOf: { not: null } }, orderBy: [{ decidedAt: "asc" }, { id: "asc" }], select: { actionCode: true, fromOn: true, toOn: true, decidedAt: true, inNameOf: true, state: true } } },
      });
      const items = [
        ...complaints.map(({ caseFile: f, ...g }) => ({
          part: "COMPLAINANT", kind: g.kind, reference: f?.reference ?? null, receivedOn: on(f?.receivedAt ?? g.filedAt), words: g.text, state: g.status,
          finding: f && (f.closedAt || f.steps.length > 0) ? f.findingCode : null, closedOn: on(f?.closedAt),
        })),
        // Interim relief binds for a while and punishes nobody: it is no order against them.
        ...punished.flatMap((f) => {
          const orders = f.orders.filter((o) => !isRelief(o.actionCode)).map((o) => ({ action: o.actionCode, fromOn: o.fromOn, toOn: o.toOn, decidedOn: on(o.decidedAt), inNameOf: o.inNameOf, state: o.state }));
          return orders.length > 0 ? [{ part: "COMPLAINED_OF", kind: f.kind, reference: f.reference, orders }] : [];
        }),
      ];
      return items.length > 0 ? items : null;
    }),
  );
}
