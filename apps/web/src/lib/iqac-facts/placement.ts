import "server-only";
import { factGroup, stillStudying } from "./context";

/**
 * PLACEMENT: the placement module's own table, computed on read (placementTable). Of the window's batches only those
 * whose last year of study is over: one still studying is neither placed nor outgoing (EXTRA-Q12).
 */
export const placement = factGroup("placement", ["outgoingPassed", "placedPassed", "higherPassed", "outgoing", "placed", "higherStudies"], async (c, { set, because }) => {
  const { passedOutcome, placementTable } = await import("../placement-analytics");
  const tables = await Promise.all(c.over.map((y) => placementTable(c.schoolId, y + 1)));
  const withBatch = tables.filter((x) => x.finalYear > 0);
  // Beside it, the same batches among the students who passed: only the affiliated colleges' progression metric reads
  // these (naacFacts in iqac-facts.ts); NIRF and the autonomous manual keep the figures of every final-year student.
  const passedOnes = await Promise.all(withBatch.map((x) => passedOutcome(c.schoolId, x.batchYear)));
  if (passedOnes.length) {
    set("outgoingPassed", passedOnes.reduce((a, x) => a + x.passed, 0));
    set("placedPassed", passedOnes.reduce((a, x) => a + x.placed, 0));
    set("higherPassed", passedOnes.reduce((a, x) => a + x.higherStudies, 0));
    const noResult = passedOnes.reduce((a, x) => a + x.noResult, 0);
    if (noResult > 0) because("outgoingPassed", `results:${noResult}`);
    const unmarked = passedOnes.reduce((a, x) => a + x.unmarkedOffers, 0);
    if (unmarked > 0) because("placedPassed", `unmarked:${unmarked}`);
  }
  if (withBatch.length) {
    const evidence = withBatch.map((x) => ({ type: "PlacementTable", id: String(x.batchYear), label: String(x.batchYear) }));
    set("outgoing", withBatch.reduce((a, x) => a + x.finalYear, 0), { module: "PLACEMENT", evidence });
    set("placed", withBatch.reduce((a, x) => a + x.placed, 0), { evidence });
    // Offers nobody has marked as a job or an internship are counted, and the page and the report say how many.
    const unmarked = withBatch.reduce((a, x) => a + (x.unmarkedOffers ?? 0), 0);
    if (unmarked > 0) because("placed", `unmarked:${unmarked}`);
    set("higherStudies", withBatch.reduce((a, x) => a + x.higherStudies, 0), { evidence });
  } else for (const k of ["outgoing", "placed", "higherStudies"] as const) set(k, null, { module: "PLACEMENT" });
  const studying = stillStudying(c);
  if (studying) because("outgoing", studying);
});
