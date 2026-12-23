import type { CourseFigures, CourseResultView, ResultPart } from "@edulink/contracts";
import { milliText, passMarkMilli } from "@/lib/exam-cell-rules";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * A COURSE BY ITS PARTS, in words: "Theory 42 of 100, passed", "Self-learning 9 of 25, needs 10". It knows nothing of who
 * reads it: no session, no role, and never who typed a mark, so the exam cell's page, the student's and the grade card
 * can all draw it. `partLines` and `missedLines` give the sentences alone, for a paper. A course without a table of its
 * own has no parts, and nothing is drawn for it.
 */
type Course = Pick<CourseResultView, "heads" | "total" | "totalMilli" | "maxMilli"> & { parts?: readonly (Omit<ResultPart, "carriedFrom"> & { carriedFrom: { sessionName: string } | null })[] };
type Judged = { name: string; milli: number | null; maxMilli: number; graceMilli?: number; minPercent: number | null; met: boolean | null; absent?: boolean; carriedFrom?: { sessionName: string } | null };

/** Marks that reach the pass mark, though the head is not passed: a paper under it was missed, and that paper is what is named. */
const reached = (x: Judged): boolean => x.minPercent !== null && x.milli !== null && x.milli + (x.graceMilli ?? 0) >= passMarkMilli(x.maxMilli, x.minPercent);

/** Courses by code and name, in one line. */
export const courseNames = (courses: readonly { code: string; name: string }[]): string => courses.map((c) => `${c.code} ${c.name}`).join(", ");

/** One part or head as judged, with its pass mark where it fell short, the grace in it and the session a carried mark was won in. */
export function judgedLine(t: Translate, x: Judged): string {
  const needed = x.minPercent === null ? "" : milliText(passMarkMilli(x.maxMilli, x.minPercent));
  const has = { name: x.name, marks: x.milli === null ? "—" : milliText(x.milli + (x.graceMilli ?? 0)), of: milliText(x.maxMilli) };
  const line = x.absent ? (needed ? t("examCell.partAbsentNeeds", { name: x.name, needed }) : t("examCell.partAbsent", { name: x.name })) : x.met === null || (!x.met && reached(x)) ? t("examCell.partPlain", has) : x.met ? t("examCell.partPassed", has) : t("examCell.partNeeds", { ...has, needed });
  return [line, x.graceMilli ? t("examCell.partGrace", { marks: milliText(x.graceMilli) }) : null, x.carriedFrom ? t("examCell.resultPartCarried", { session: x.carriedFrom.sessionName }) : null].filter(Boolean).join(" · ");
}

/** What the student fell short of, each with its pass mark; empty where every pass mark was met. */
export function missedLines(t: Translate, course: Course): string[] {
  const { parts = [], heads = [], total } = course;
  const short = [...heads.filter((h) => h.met === false && !reached(h)), ...parts.filter((p) => p.met === false || p.absent)].map((x) => judgedLine(t, x));
  // A head with one part of its own name says the same twice.
  return [...new Set(total && !total.met ? [...short, t("examCell.totalNeeds", { marks: milliText(course.totalMilli), of: milliText(course.maxMilli), needed: milliText(passMarkMilli(course.maxMilli, total.minPercent)) })] : short)];
}

/** Every head with its parts beneath it, then the parts that stand under none. */
export function partLines(t: Translate, course: Course): { key: string; line: string; under: { key: string; line: string }[] }[] {
  const { parts = [], heads = [] } = course;
  const of = (head: string | null) => parts.filter((p) => p.head === head).map((p) => ({ key: p.key, line: judgedLine(t, p) }));
  return [...heads.map((h) => ({ key: `HEAD:${h.key}`, line: judgedLine(t, h), under: of(h.key) })), ...of(null).map((p) => ({ ...p, under: [] }))];
}

export function CourseParts({ course, t }: { course: Course; t: Translate }) {
  if (!course.parts?.length) return null;
  const missed = missedLines(t, course);
  return (
    <div className="mt-1 text-xs">
      {missed.map((line) => (
        <p key={line} className="text-danger">
          {line}
        </p>
      ))}
      <details className="text-fg-muted">
        <summary className="cursor-pointer font-medium text-accent-strong">{t("examCell.partsTitle")}</summary>
        <ul className="mt-1 space-y-1">
          {partLines(t, course).map((x) => (
            <li key={x.key}>
              {x.line}
              {x.under.length ? (
                <ul className="ms-4">
                  {x.under.map((p) => (
                    <li key={p.key}>{p.line}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

/** How many of those who sat a course reached each of its own pass marks, in one line; null where its table sets none, or it has no table. */
export const partRatesLine = (t: Translate, parts: readonly { name: string; appeared: number; passed: number }[] | undefined): string | null => (parts?.length ? t("examCell.partRates", { list: parts.map((p) => t("examCell.partRate", { name: p.name, passed: p.passed, appeared: p.appeared })).join(" · ") }) : null);

/** The courses of a draft with the figures they are judged by: the maximum, part by part, and every pass mark in marks. */
export function FiguresToConfirm({ figures, t }: { figures: readonly CourseFigures[]; t: Translate }) {
  const line = (name: string, max: number, minPercent: number | null) => (minPercent === null ? t("examCell.figureMax", { name, max }) : t("examCell.figureNeeds", { name, max, needed: milliText(passMarkMilli(max * 1000, minPercent)) }));
  return (
    <ul className="divide-y divide-border text-sm">
      {figures.map((f) => (
        <li key={f.courseId} className="py-2">
          <p>
            <span className="font-medium text-fg">{f.code}</span> <span className="text-fg-muted">{f.name}</span>
          </p>
          <p className="text-fg">{f.minPercent > 0 ? line(t("examCell.figureWhole"), f.max, f.minPercent) : t("examCell.figureNoTotal", { max: f.max })}</p>
          <p className="text-fg-muted">{[...f.heads.map((h) => line(h.name, h.max, h.minPercent)), ...f.parts.map((p) => line(p.name ?? t(p.givenBy === "COLLEGE" ? "examCell.colInternal" : "examCell.colExternal"), p.max, p.minPercent))].join(" · ")}</p>
          {f.ownTable ? null : <p className="text-xs text-fg-muted">{t("examCell.figureAsScheme")}</p>}
        </li>
      ))}
    </ul>
  );
}
