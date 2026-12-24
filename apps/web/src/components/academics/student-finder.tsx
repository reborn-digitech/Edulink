import Form from "next/form";
import { SEATS_PAGE, type AcademicsStructure } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { Pager } from "@/components/ui/pager";
import type { Translate } from "@/lib/i18n/dictionary";

export type SeatFilter = { q?: string; programmeId?: string; divisionId?: string; page: number };

/** What the address asks of the list of students. A division of another programme than the one chosen is dropped: it would leave nobody. */
export function seatFilterOf(params: Record<string, string | string[] | undefined>, divisions: AcademicsStructure["divisions"]): SeatFilter {
  const said = (name: string) => (typeof params[name] === "string" ? params[name].trim() || undefined : undefined);
  const programmeId = said("programme");
  const division = divisions.find((d) => d.id === said("division"));
  return {
    q: said("q")?.slice(0, 80),
    programmeId,
    divisionId: division && (!programmeId || division.programmeId === programmeId) ? division.id : undefined,
    page: Math.min(10_000, Math.max(1, Number.parseInt(said("page") ?? "1", 10) || 1)),
  };
}

/** The filter as an address carries it, the page left out. */
export const filterParams = (f: SeatFilter): Record<string, string> => ({ ...(f.q ? { q: f.q } : {}), ...(f.programmeId ? { programme: f.programmeId } : {}), ...(f.divisionId ? { division: f.divisionId } : {}) });

/**
 * Finds students by name, code or PRN, programme and division, and turns the pages of the list below it, on the office's
 * list and wherever a student is picked. The browser stays on the page, so what is typed or ticked beside it is kept.
 */
export function StudentFinder({ t, path, filter, seats, programmes, divisions }: { t: Translate; path: string; filter: SeatFilter; seats: { seats: unknown[]; seatsTotal?: number; page?: number }; programmes: { id: string; code: string; name: string }[]; divisions: AcademicsStructure["divisions"] }) {
  const listed = programmes.map((p) => p.id);
  const offered = divisions.filter((d) => (filter.programmeId ? d.programmeId === filter.programmeId : listed.includes(d.programmeId)));
  const page = seats.page ?? 1;
  const total = seats.seatsTotal ?? seats.seats.length;
  const pages = Math.max(1, Math.ceil(total / SEATS_PAGE));
  const from = total ? (page - 1) * SEATS_PAGE + 1 : 0;
  const to = total ? from + seats.seats.length - 1 : 0;
  const kept = filterParams(filter);
  return (
    <div className="space-y-3" data-testid="student-finder">
      <Form key={JSON.stringify(kept)} action={path} scroll={false} className="grid items-end gap-3 sm:grid-cols-4">
        <TextField label={t("academics.findStudent")} name="q" type="search" maxLength={80} defaultValue={filter.q ?? ""} />
        <SelectField label={t("academics.fieldProgramme")} name="programme" defaultValue={filter.programmeId ?? ""}>
          <option value="">{t("collegeOffice.placingAllProgrammes")}</option>
          {programmes.map((p) => <option key={p.id} value={p.id}>{`${p.code} · ${p.name}`}</option>)}
        </SelectField>
        <SelectField label={t("academics.fieldDivision")} name="division" defaultValue={filter.divisionId ?? ""}>
          <option value="">{t("academics.allDivisions")}</option>
          {offered.map((d) => <option key={d.id} value={d.id}>{`${d.name} · ${d.academicYear}`}</option>)}
        </SelectField>
        <div>
          <Button type="submit" variant="secondary">{t("academics.findButton")}</Button>
        </div>
      </Form>
      <p className="text-sm text-fg" role="status">{total ? t("academics.findCount", { total }) : t("academics.findNone")}</p>
      <Pager page={page} pages={pages} from={from} to={to} total={total} hrefFor={(n) => `${path}?${new URLSearchParams({ ...kept, page: String(n) })}`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total }), pageOf: t("people.pageOf", { page, pages }) }} />
    </div>
  );
}
