/**
 * THE SIMULATOR (module IQAC, 5 Oct 2026), in the browser: the figures the
 * NAAC formulas read and the qualitative scores as inputs, starting at
 * today's, and the CGPA, the grade and the distance recomputed on every
 * change by THE SAME FUNCTIONS the predictor runs on the server
 * (lib/iqac-rules.ts through lib/accreditation-insights.ts, both pure) — no
 * second copy of a formula. NIRF's estimate beside it; the NBA SAR's
 * simulator below for an engineering department, or for one course where the
 * Board's present format is open (simulator-nba-report.tsx). Saving a scenario posts the
 * inputs; the server recomputes the result (iqac-insights.ts saveScenario).
 * A part is held to its whole as it is typed (A3-journeys-13): 50 passed of 3
 * appeared reads 3, and the server refuses a stored one that is not.
 */

export { NaacSimulator } from "./simulator-naac";
export { NbaSimulator } from "./simulator-nba";
export { NbaReportSimulator } from "./simulator-nba-report";
