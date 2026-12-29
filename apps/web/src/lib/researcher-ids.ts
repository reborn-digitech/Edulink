import "server-only";
import type { z } from "zod";
import type { researcherIdsSaveSchema, ResearcherIdKind, ResearcherIds } from "@edulink/contracts";
import { RESEARCHER_IDS } from "@edulink/contracts";
import { db } from "./db";
import { RuleRefusal } from "./access-error";
import { audit } from "./audit";
import { iqacActor } from "./iqac";
import { lockRegister, researcherIdsOf, type ResearchTx } from "./research-items";
import type { ActiveContext } from "./session";

/**
 * A TEACHER'S PUBLIC RESEARCHER NUMBERS (24 December 2026): ORCID, Scopus and the like, by which the citation databases tell
 * two people of one name apart. The teacher writes their own, the office anybody's, on the record the office keeps. The
 * numbers are public; a password is never asked.
 */

/** ORCID's own check: the last character is worked out from the fifteen before it (ISO 7064, MOD 11-2). */
function orcidOf(typed: string): string | null {
  const s = typed.toUpperCase().replace(/^HTTPS?:\/\/ORCID\.ORG\//, "").replace(/[^0-9X]/g, "");
  if (!/^\d{15}[\dX]$/.test(s)) return null;
  const total = [...s.slice(0, 15)].reduce((a, c) => (a + Number(c)) * 2, 0);
  const last = (12 - (total % 11)) % 11;
  return s[15] === (last === 10 ? "X" : String(last)) ? s.match(/.{4}/g)!.join("-") : null;
}
const FORM: Record<Exclude<ResearcherIdKind, "orcid">, RegExp> = { scopus: /^\d{5,20}$/, webOfScience: /^[A-Za-z0-9-]{4,40}$/, vidwan: /^\d{1,20}$/, googleScholar: /^[\w-]{6,40}$/ };

export async function saveResearcherIds(ctx: ActiveContext, input: z.infer<typeof researcherIdsSaveSchema>): Promise<{ membershipId: string; ids: ResearcherIds }> {
  const actor = await iqacActor(ctx, ["ADMIN", "FACULTY", "HOD"]);
  const membershipId = actor.role === "ADMIN" ? input.membershipId : actor.membershipId;
  if (!membershipId || (input.membershipId && input.membershipId !== membershipId)) throw new RuleRefusal("iqac.refuseNotTeacher", 422, undefined, "membershipId");
  const typed: Partial<Record<ResearcherIdKind, string | null>> = {};
  for (const kind of RESEARCHER_IDS) {
    const said = input.ids[kind];
    if (said === undefined) continue;
    const number = said === "" ? null : kind === "orcid" ? orcidOf(said) : FORM[kind].test(said) ? said : null;
    if (said !== "" && number === null) throw new RuleRefusal(kind === "orcid" ? "papers.refuseOrcid" : "papers.refuseNumber", 422, undefined, `ids.${kind}`);
    typed[kind] = number;
  }
  const ids = await db.$tenantTransaction(async (raw) => {
    const tx = raw as ResearchTx;
    await lockRegister(tx, actor.schoolId);
    const records = await tx.facultyRecord.findMany({ where: { schoolId: actor.schoolId, OR: [{ membershipId }, { researcherIdsJson: { not: null } }] }, select: { membershipId: true, researcherIdsJson: true, membership: { select: { userId: true } } } });
    const own = records.find((r) => r.membershipId === membershipId);
    if (!own) throw new RuleRefusal("papers.refuseNoRecord", 409);
    const held = researcherIdsOf(own.researcherIdsJson);
    const next = Object.fromEntries(RESEARCHER_IDS.flatMap((k) => { const v = typed[k] === undefined ? held[k] : typed[k]; return v ? [[k, v]] : []; })) as ResearcherIds;
    // One person may hold two places; two people never share a number.
    for (const k of RESEARCHER_IDS) if (next[k] && next[k] !== held[k] && records.some((r) => r.membership.userId !== own.membership.userId && researcherIdsOf(r.researcherIdsJson)[k] === next[k])) throw new RuleRefusal("papers.refuseNumberTaken", 409, undefined, `ids.${k}`);
    const changed = RESEARCHER_IDS.filter((k) => next[k] !== held[k]);
    if (!changed.length) return held;
    await tx.facultyRecord.update({ where: { membershipId }, data: { researcherIdsJson: Object.keys(next).length ? JSON.stringify(next) : null, updatedByUserId: actor.userId } });
    await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.researcherIds.save", targetType: "Membership", targetId: membershipId, meta: { changed } }, tx);
    return next;
  });
  return { membershipId, ids };
}
