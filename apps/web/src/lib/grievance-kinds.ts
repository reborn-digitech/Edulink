import { GRIEVANCE_KINDS, type GrievanceKindExact } from "@edulink/contracts";

type Kind = (typeof GRIEVANCE_KINDS)[number];
/** What a complaint is about, as an answer says it: an installed phone refuses a kind that is not on the first list, so a later one goes out as OTHER with the kind itself beside it. */
export const sentKind = (kind: string): { kind: Kind; kindExact?: string } => ((GRIEVANCE_KINDS as readonly string[]).includes(kind) ? { kind: kind as Kind } : { kind: "OTHER", kindExact: kind });
/** The kind to name on a page. */
export const kindOf = (g: { kind: string; kindExact?: string }): GrievanceKindExact => (g.kindExact ?? g.kind) as GrievanceKindExact;
