import type { Metadata } from "next";
import { IdentificationCardIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ENTRY_LIST_PAGE } from "@edulink/contracts";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { NUM, TD, TH } from "@/components/module-flash";
import { OfficeTop } from "@/components/academics/parts";
import { filterParams, seatFilterOf, StudentFinder } from "@/components/academics/student-finder";
import { academicsStructure, listSeats } from "@/lib/academics";
import { getT } from "@/lib/i18n/server";
import { academicsGate, one, type SearchParams } from "../shared";
import { EntryList } from "./entry-list";
import { entryWords } from "./entry-words";
import { SeatForm } from "./seat-form";
import { TableScroll } from "@/components/ui/table-scroll";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.tabStudents") };
}

/** Each student's seat: programme, scheme, year and semester, division with roll number, the university's PRN, and how the student entered, fifty to a page and searched by name, code, programme and division; with ?entry=NOT_SAID, the list of those of whom that is not said. */
export default async function StudentsPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, canEdit, streams } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const programmeId = one(params.programme);
  const student = one(params.student) ?? "";
  const unsaid = one(params.entry) === "NOT_SAID";
  const asked = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);
  const s = await academicsStructure(ctx);
  const filter = seatFilterOf(params, s.divisions);
  // The student whose seat is being changed is on the form, also where the list stands at another page.
  const [seats, own] = await Promise.all([
    listSeats(ctx, unsaid ? { programmeId, entry: "NOT_SAID" as const, page: asked } : filter),
    !unsaid && canEdit && student ? listSeats(ctx, { studentMembershipId: student }) : null,
  ]);
  const beside = <T extends { studentMembershipId: string }>(rows: T[], more: T[] = []) => [...more.filter((x) => !rows.some((r) => r.studentMembershipId === x.studentMembershipId)), ...rows];
  // The year a new seat enters by: the academic year that is running, not the calendar's, which from January to May is the next intake.
  const now = new Date();
  const year = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const notSaid = seats.entryNotSaid ?? 0;
  const href = (more: Record<string, string>) => `/admin/academics/students?${new URLSearchParams({ ...(programmeId ? { programme: programmeId } : {}), ...more })}`;
  const searched = Object.keys(filterParams(filter)).length > 0;
  if (unsaid) {
    const pages = Math.max(1, Math.ceil(notSaid / ENTRY_LIST_PAGE));
    const page = Math.min(asked, pages);
    return (
      <div className="space-y-6">
        <OfficeTop t={t} current="students" params={params} />
        <Card>
          <CardHeader icon={<IdentificationCardIcon weight="duotone" className="size-5" />} title={t("academics.entryListTitle")} description={t(canEdit ? "academics.entryListBody" : "collegeOffice.placingReadOnly")} />
          <CardBody className="space-y-4">
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span data-testid="entry-not-said">{t("academics.entryCount", { n: notSaid })}</span>
              <Link href={href({})} className="font-medium text-accent-strong hover:underline">{t("academics.entryAllSeats")}</Link>
            </p>
            {seats.seats.length === 0 ? (
              <EmptyState className="border-0 bg-transparent py-4" title={t("academics.entryListNone")} description={t("academics.entryListNoneBody")} />
            ) : (
              <EntryList canEdit={canEdit} years={Math.max(1, ...s.programmes.map((p) => p.durationYears))} rows={seats.seats.map((x) => ({ id: x.studentMembershipId, name: x.name, studentCode: x.studentCode, programmeCode: x.programmeCode, entryYear: x.entryYear, yearOfStudy: x.yearOfStudy }))} />
            )}
            {pages > 1 ? (
              <nav className="flex items-center gap-3 text-sm" aria-label={t("collegeOffice.placingPages", { page, pages })}>
                {page > 1 ? <Link href={href({ entry: "NOT_SAID", page: String(page - 1) })} className="font-medium text-accent-strong hover:underline">{t("collegeOffice.placingPrevious")}</Link> : null}
                <span>{t("collegeOffice.placingPages", { page, pages })}</span>
                {page < pages ? <Link href={href({ entry: "NOT_SAID", page: String(page + 1) })} className="font-medium text-accent-strong hover:underline">{t("collegeOffice.placingNext")}</Link> : null}
              </nav>
            ) : null}
          </CardBody>
        </Card>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <OfficeTop t={t} current="students" params={params} />
      <Card>
        <CardHeader icon={<IdentificationCardIcon weight="duotone" className="size-5" />} title={t("academics.seatsTitle")} description={t("academics.seatsBody")} />
        <CardBody className="space-y-4">
          <p className="text-sm"><Link href="/admin/academics/tracks" className="font-medium text-accent-strong hover:underline">{t("academics.tracksTitle")}</Link>{streams.length === 0 || streams.includes("ENGINEERING") ? <Link href="/admin/academics/points" className="ml-4 font-medium text-accent-strong hover:underline">{t("activityPoints.officeTitle")}</Link> : null}</p>
          {notSaid > 0 ? (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span data-testid="entry-not-said">{t("academics.entryCount", { n: notSaid })}</span>
              <Link href={href({ entry: "NOT_SAID" })} className="font-medium text-accent-strong hover:underline">{t(canEdit ? "academics.entryFill" : "academics.entrySee")}</Link>
            </p>
          ) : null}
          <StudentFinder t={t} path="/admin/academics/students" filter={filter} seats={seats} programmes={s.programmes} divisions={s.divisions} />
          {seats.unseatedTotal ? <p className="text-sm text-fg">{t("academics.unseatedListed", { shown: seats.unseated.length, total: seats.unseatedTotal })}</p> : null}
          {seats.seats.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t(searched ? "academics.findNone" : "academics.seatsNone")} description={t(searched ? "academics.findNoneBody" : "academics.seatsNoneBody")} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("academics.colStudent")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldProgramme")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldSemester")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldDivision")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.fieldRoll")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldPrn")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldEntryKind")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {seats.seats.map((x) => (
                    <tr key={x.studentMembershipId}>
                      <td className={TD}>
                        <span className="font-medium text-fg">{x.name}</span> <span className="text-fg-muted">{x.studentCode ?? ""}</span>
                        {canEdit ? (
                          <Link href={`/admin/academics/students?${new URLSearchParams({ ...filterParams(filter), page: String(filter.page), student: x.studentMembershipId })}#seat`} aria-label={t("academics.changeSeatOf", { name: x.name })} className="ml-2 font-medium text-accent-strong hover:underline">
                            {t("academics.changeSeat")}
                          </Link>
                        ) : null}
                      </td>
                      <td className={TD}>{x.programmeCode}</td>
                      <td className={TD}>{t("academics.semesterYear", { semester: x.semester, year: x.yearOfStudy })}</td>
                      <td className={TD}>{x.divisionName ?? "—"}</td>
                      <td className={NUM}>{x.rollNumber ?? "—"}</td>
                      <td className={TD}>{x.prn ?? "—"}</td>
                      <td className={TD}>{entryWords(t, x.entryKind, x.entryYearOfStudy)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {canEdit && s.programmes.length && s.schemes.length ? (
            <SeatForm
              key={student}
              student={student}
              list={new URLSearchParams({ ...filterParams(filter), page: String(filter.page) }).toString()}
              seats={beside(seats.seats, own?.seats)}
              unseated={beside(seats.unseated, own?.unseated)}
              programmes={s.programmes.map((p) => ({ id: p.id, code: p.code, durationYears: p.durationYears }))}
              schemes={s.schemes.map((sc) => ({ id: sc.id, name: sc.name, programmeId: sc.programmeId }))}
              divisions={s.divisions.map((d) => ({ id: d.id, name: d.name, programmeId: d.programmeId }))}
              year={year}
            />
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
