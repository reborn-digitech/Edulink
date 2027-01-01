import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import type { InternalSheet, StreamCode } from "@edulink/contracts";
import { attendedText, ByKind, clock, lectureKindLabel, percentText } from "./parts";
import type { Register, RegisterClass, ShortageRow } from "@/lib/academics-register";
import { isoToDisplayDate } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { TableScroll } from "@/components/ui/table-scroll";

/**
 * The papers of a course that an inspection asks for (ACAD-14): the register with its topics, the shortage list and the
 * internal marks. The browser prints them or saves them as a PDF. The office's pages and the teacher's share them.
 */

const HEAD = "py-1.5 pr-3 text-left font-semibold";
const CELL = "py-1.5 pr-3 align-top text-fg print:text-black";
const HEAD_ROW = "border-b border-border text-xs text-fg-muted print:border-black/20 print:text-black/70";
const NOTE = "mt-3 text-sm text-fg-muted print:text-black/70";
const NUMBER = `${CELL} text-right tabular-nums`;
/** A long word breaks inside its cell: a name, a code or a topic never widens the table past the paper. */
const LONG = "[overflow-wrap:anywhere]";
/** A student's number as colleges write it ("ENG25CO001") stands whole; a longer one still breaks. */
const CODE = "min-w-[15ch]";
/**
 * The narrowest paper is A4 between margins of 12.7 mm: 697 px across. Beside the roll number (twelve digits) and the
 * name (never under 150 px) it holds ten classes of 42 px, or as many heads of marks as `heads` finds room for.
 */
const ROLL = 108;
const CLASS = 42;
export const CLASSES_PER_TABLE = 10;
const HEADS_ROOM = 430;
const FIXED = "w-full min-w-[42rem] table-fixed print:min-w-0";
const LETTER: Record<string, TranslationKey> = { PRESENT: "academics.letterPRESENT", ABSENT: "academics.letterABSENT", LATE: "academics.letterLATE" };

export function PrintSheet({ back, backLabel, tools, title, lines, children }: { back: string; backLabel: string; tools: ReactNode; title: string; lines: (string | null)[]; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-5xl print:max-w-none">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={back} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg">
          <ArrowLeftIcon weight="bold" className="size-4" aria-hidden />
          {backLabel}
        </Link>
        {tools}
      </div>
      <div className="rounded-[var(--radius-lg)] border border-border bg-surface p-6 print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black sm:p-8">
        <header className="border-b border-border pb-4 print:border-black/20">
          <h1 className="text-xl font-bold tracking-tight text-fg print:text-black">{title}</h1>
          {lines.filter(Boolean).map((l) => (
            <p key={l} className="mt-1 text-sm text-fg-muted print:text-black/70">{l}</p>
          ))}
        </header>
        {children}
      </div>
    </article>
  );
}

const cut = <T,>(rows: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

/** The width of a head of marks, by its longest word, and the heads cut into tables that each fit the paper. */
const headWidth = (head: string) => Math.min(150, Math.max(56, 16 + 8 * Math.max(...head.split(/\s+/).map((w) => w.length))));
export function headBlocks<T extends { head: string }>(heads: readonly T[]): (T & { width: number })[][] {
  const blocks: (T & { width: number })[][] = [];
  let left = 0;
  for (const h of heads) {
    const width = headWidth(h.head);
    if (width > left) {
      blocks.push([]);
      left = HEADS_ROOM;
    }
    blocks.at(-1)!.push({ ...h, width });
    left -= width;
  }
  return blocks;
}

/** The widths of a table whose columns are fixed: the roll number, the name with what is left, and the others. */
function Widths({ others }: { others: number[] }) {
  return (
    <colgroup>
      <col style={{ width: ROLL }} />
      <col />
      {others.map((width, i) => <col key={i} style={{ width }} />)}
    </colgroup>
  );
}

export function RegisterSheet({ t, register: r, streams }: { t: Translate; register: Register; streams: readonly StreamCode[] }) {
  const heading = (k: Pick<RegisterClass, "kind"> & { batch?: string | null }) => [lectureKindLabel(k.kind, t, streams), k.batch ? t("streamRecords.batchN", { name: k.batch }) : null].filter(Boolean).join(", ");
  const nameOf = (s: Register["students"][number]) => `${s.name}${s.standing === "LEFT" ? ` (${t("academics.registerLeft")})` : s.standing === "MOVED" ? ` (${t("academics.registerMoved")})` : ""}`;
  return (
    <>
      <p className={NOTE}>{t("academics.registerPrintNote")}</p>
      {r.unmarked ? <p className={NOTE}>{t(r.unmarked === 1 ? "academics.registerUnmarkedOne" : "academics.registerUnmarked", { n: r.unmarked })}</p> : null}
      {r.classes.length === 0 ? <p className={NOTE}>{t("academics.registerNone")}</p> : null}
      {cut(r.classes, CLASSES_PER_TABLE).map((classes) => (
        <TableScroll key={classes[0]!.id}>
          <table className={`mt-5 text-xs ${FIXED}`} data-testid="register-block">
            <Widths others={classes.map(() => CLASS)} />
            <thead>
              <tr className={HEAD_ROW}>
                <th scope="col" className={HEAD}>{t("academics.fieldRoll")}</th>
                <th scope="col" className={HEAD}>{t("academics.colStudent")}</th>
                {classes.map((k) => (
                  <th key={k.id} scope="col" className="px-1 py-1.5 text-center font-semibold tabular-nums">
                    <span className="block whitespace-nowrap">{isoToDisplayDate(k.dateKey).slice(0, 5)}</span>
                    <span className="block whitespace-nowrap font-normal">{clock(k.startMinute, k.endMinute).slice(0, 5)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border print:divide-black/20">
              {r.students.map((s) => (
                <tr key={s.id} className="break-inside-avoid">
                  <td className={`${CELL} ${LONG} tabular-nums`}>{s.rollNumber ?? "—"}</td>
                  <th scope="row" className={`${CELL} ${LONG} text-left font-normal`}>{nameOf(s)}</th>
                  {classes.map((k) => (
                    <td key={k.id} className="px-1 py-1.5 text-center text-fg print:text-black">{s.marks[k.id] ? t(LETTER[s.marks[k.id]!]!) : "·"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ))}
      {r.students.length ? (
        <section className="mt-6 break-inside-avoid-page">
          <h2 className="text-base font-semibold text-fg print:text-black">{t("academics.registerTotals")}</h2>
          <p className={NOTE}>{t("academics.registerTotalsBody")}</p>
          <TableScroll>
            <table className="mt-2 w-full text-sm print:text-xs">
              <thead>
                <tr className={HEAD_ROW}>
                  <th scope="col" className={HEAD}>{t("academics.fieldRoll")}</th>
                  <th scope="col" className={HEAD}>{t("academics.colCode")}</th>
                  <th scope="col" className={HEAD}>{t("academics.colStudent")}</th>
                  <th scope="col" className={`${HEAD} text-right`}>{t("academics.colAttendedHere")}</th>
                  <th scope="col" className={`${HEAD} text-right`}>{t("academics.colPercent")}</th>
                  <th scope="col" className={`${HEAD} text-right`}>{t("academics.colRule")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border print:divide-black/20">
                {r.students.map((s) => (
                  <tr key={s.id} className="break-inside-avoid">
                    <td className={`${CELL} tabular-nums`}>{s.rollNumber ?? "—"}</td>
                    <td className={`${CELL} ${LONG} ${CODE}`}>{s.studentCode ?? "—"}</td>
                    <th scope="row" className={`${CELL} ${LONG} text-left font-normal`}>{nameOf(s)}</th>
                    <td className={NUMBER}>{attendedText(t, s)}</td>
                    <td className={NUMBER}>{s.course ? <ByKind t={t} a={s.course}>{(x) => percentText(x.percent)}</ByKind> : percentText(s.percent)}</td>
                    <td className={NUMBER}>{s.course ? <RuleOf t={t} a={s.course} /> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </section>
      ) : null}
      {r.classes.length ? (
        <section className="mt-6">
          <h2 className="text-base font-semibold text-fg print:text-black">{t("academics.registerClasses")}</h2>
          <TableScroll>
            <table className="mt-2 w-full text-sm print:text-xs">
              <thead>
                <tr className={HEAD_ROW}>
                  <th scope="col" className={HEAD}>{t("academics.fieldDate")}</th>
                  <th scope="col" className={HEAD}>{t("academics.singleKind")}</th>
                  <th scope="col" className={HEAD}>{t("academics.colTopic")}</th>
                  <th scope="col" className={HEAD}>{t("academics.colTakenBy")}</th>
                  <th scope="col" className={`${HEAD} text-right`}>{t("academics.colAttended")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border print:divide-black/20">
                {r.classes.map((k) => (
                  <tr key={k.id} className="break-inside-avoid">
                    <td className={`${CELL} whitespace-nowrap tabular-nums`}>{`${isoToDisplayDate(k.dateKey)} ${clock(k.startMinute, k.endMinute)}`}</td>
                    <td className={CELL}>{heading(k)}</td>
                    <td className={`${CELL} ${LONG}`}>{k.topic ?? "—"}</td>
                    <td className={`${CELL} ${LONG}`}>{k.takenBy ?? "—"}</td>
                    <td className={NUMBER}>{t("academics.attendedOf", { attended: k.attended, held: k.marked })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </section>
      ) : null}
      {r.notHeld.length ? (
        <section className="mt-6 break-inside-avoid-page">
          <h2 className="text-base font-semibold text-fg print:text-black">{t("academics.notHeldTitle")}</h2>
          <p className={NOTE}>{t("academics.notHeldBody")}</p>
          <ul className="mt-2 space-y-1 text-sm text-fg print:text-black">
            {r.notHeld.map((k) => <li key={k.id}>{`${isoToDisplayDate(k.dateKey)} ${clock(k.startMinute, k.endMinute)} · ${heading(k)} · ${k.reason}`}</li>)}
          </ul>
        </section>
      ) : null}
      <p className="mt-10 text-sm text-fg print:text-black">{t("academics.signTeacherHead")}</p>
    </>
  );
}

/** The percentage asked, theory's and practical's each where the council judges them apart. */
function RuleOf({ t, a }: { t: Translate; a: NonNullable<Register["students"][number]["course"]> }) {
  if (!a.parts) return `${a.threshold}%`;
  return a.parts.map((p) => <span key={p.kind} className="block">{`${t(p.kind === "THEORY" ? "academics.partTHEORY" : "academics.partPRACTICAL")}: ${p.threshold}%`}</span>);
}

export function ShortageSheet({ t, rows }: { t: Translate; rows: ShortageRow[] }) {
  if (!rows.length) return <p className={NOTE}>{t("academics.shortageNone")}</p>;
  return (
    <>
      <p className={NOTE}>{t("academics.shortageNote")}</p>
      <TableScroll>
        <table className="mt-4 w-full text-sm print:text-xs">
          <thead>
            <tr className={HEAD_ROW}>
              <th scope="col" className={HEAD}>{t("academics.colCourse")}</th>
              <th scope="col" className={HEAD}>{t("academics.fieldRoll")}</th>
              <th scope="col" className={HEAD}>{t("academics.colCode")}</th>
              <th scope="col" className={HEAD}>{t("academics.colStudent")}</th>
              <th scope="col" className={`${HEAD} text-right`}>{t("academics.colAttended")}</th>
              <th scope="col" className={`${HEAD} text-right`}>{t("academics.colPercent")}</th>
              <th scope="col" className={`${HEAD} text-right`}>{t("academics.colRule")}</th>
              <th scope="col" className={HEAD}>{t("academics.colStanding")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border print:divide-black/20">
            {rows.map((r) => (
              <tr key={`${r.offeringId}|${r.studentMembershipId}`} className="break-inside-avoid">
                <td className={CELL}>{[r.courseCode, r.divisionName].filter(Boolean).join(" · ")}</td>
                <td className={`${CELL} tabular-nums`}>{r.rollNumber ?? "—"}</td>
                <td className={`${CELL} ${LONG} ${CODE}`}>{r.studentCode ?? "—"}</td>
                <th scope="row" className={`${CELL} ${LONG} text-left font-normal`}>{r.name}</th>
                <td className={NUMBER}><ByKind t={t} a={r}>{(x) => attendedText(t, x)}</ByKind></td>
                <td className={NUMBER}><ByKind t={t} a={r}>{(x) => percentText(x.percent)}</ByKind></td>
                <td className={NUMBER}><RuleOf t={t} a={r} /></td>
                <td className={CELL}>{t(r.condoned ? "academics.shortageExcused" : "academics.shortageShort")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <p className="mt-10 text-sm text-fg print:text-black">{t("academics.signHeadPrincipal")}</p>
    </>
  );
}

export function MarksSheet({ t, sheet }: { t: Translate; sheet: InternalSheet }) {
  if (!sheet.components.length || !sheet.students.length) return <p className={NOTE}>{t(sheet.students.length ? "academics.componentsNone" : "academics.noRegistered")}</p>;
  // With one part its figure is the total.
  const parts = sheet.parts && sheet.parts.length > 1 ? sheet.parts : [];
  const open = sheet.components.filter((k) => !k.moderated).length;
  type Student = InternalSheet["students"][number];
  const heads: { key: string; head: string; of: (s: Student) => ReactNode }[] = [
    ...sheet.components.map((k) => ({ key: k.id, head: `${k.name} (${k.maxMarks})`, of: (s: Student) => (s.marks[k.id] === undefined ? "—" : (s.marks[k.id] ?? t("academics.absentShort"))) })),
    ...parts.map((p) => ({ key: `part ${p.key}`, head: `${p.name} (${p.max})`, of: (s: Student) => s.parts?.[p.key] ?? "—" })),
    { key: "total", head: t("academics.colTotal", { max: sheet.internalMax }), of: (s: Student) => s.total ?? "—" },
  ];
  return (
    <>
      <p className={NOTE}>{t(sheet.locked ? "academics.marksPrintLocked" : "academics.marksPrintOpen")}</p>
      {open ? <p className={NOTE}>{t(open === 1 ? "academics.marksPrintUnsignedOne" : "academics.marksPrintUnsigned", { n: open })}</p> : null}
      {headBlocks(heads).map((block) => (
        <TableScroll key={block[0]!.key}>
          <table className={`mt-4 text-sm ${FIXED}`} data-testid="marks-block">
            <Widths others={block.map((h) => h.width)} />
            <thead>
              <tr className={HEAD_ROW}>
                <th scope="col" className={HEAD}>{t("academics.fieldRoll")}</th>
                <th scope="col" className={HEAD}>{t("academics.colStudent")}</th>
                {block.map((h) => <th key={h.key} scope="col" className={`${HEAD} break-words text-right align-top`}>{h.head}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border print:divide-black/20">
              {sheet.students.map((s) => (
                <tr key={s.studentMembershipId} className="break-inside-avoid">
                  <td className={`${CELL} ${LONG} text-xs tabular-nums`}>{s.rollNumber ?? "—"}</td>
                  <th scope="row" className={`${CELL} ${LONG} text-left font-normal`}>{s.name}</th>
                  {block.map((h) => <td key={h.key} className={NUMBER}>{h.of(s)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ))}
      <p className="mt-10 text-sm text-fg print:text-black">{t("academics.signTeacherHead")}</p>
    </>
  );
}
