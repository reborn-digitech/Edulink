import type { RankingBasis } from "@edulink/contracts";

/** The years a ranking figure is of, and whom it leaves out: beside every NIRF figure of the desk. */
export function RankingLines({ basis }: { basis: RankingBasis | undefined }) {
  if (!basis) return null;
  return (
    <ul className="space-y-1 text-sm text-fg-muted" data-testid="ranking-lines">
      {basis.lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
