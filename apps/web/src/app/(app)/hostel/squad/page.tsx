import type { Metadata } from "next";
import { momentFormatter } from "@/lib/school-zone";
import { ShieldCheckIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { hostelTable, listSquadRounds, tableYears } from "@/lib/college-campus";
import { getLocale, getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { liveAllotmentWhere } from "@/lib/hostel";
import { roundPlaces } from "@/lib/squad-rounds";
import { safeTimeZone, todayKey } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { RoundForm, RoundTable } from "@/components/duties/rounds";
import { ModuleOff } from "@/components/module-off";
import { Flash, Hidden, NotCollege } from "@/components/college-office/parts";
import { HostelTiles, YearChips } from "@/components/college-office/year-tables";
import { BedConfirm } from "@/components/hostel/bed-confirm";
import { removeSquadRoundAction, roomChangeAction, squadRoundAction } from "../../accounts/actions";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.squadTitle") };
}

/**
 * THE COLLEGE HOSTEL'S EXTRAS (4 Oct 2026; the warden and the office): the
 * anti-ragging squad's rounds, a boarder's move to another bed, and the
 * year's occupancy and discipline for criterion 5.
 */
export default async function HostelSquadPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; year?: string; fix?: string }> }) {
  const ctx = await requireRole("WARDEN", "ADMIN", "PRINCIPAL");
  const moment = await momentFormatter(ctx.schoolId);
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  const sp = await searchParams;
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  if (!(await isModuleOn(ctx.schoolId, "HOSTEL"))) return <ModuleOff page module="HOSTEL" t={t} college />;
  // The boarders on the room-change picker are the live ones: an approved expulsion's place ends on its day (liveAllotmentWhere).
  const school = await db.school.findUnique({ where: { id: ctx.schoolId }, select: { timezone: true } });
  const today = todayKey(safeTimeZone(school?.timezone));
  const years = await tableYears(ctx.schoolId);
  const [rounds, ht, places, boarders, rooms] = await Promise.all([
    listSquadRounds(ctx),
    hostelTable(ctx.schoolId, years.find((y) => y === sp.year)),
    roundPlaces(ctx.schoolId),
    db.hostelAllotment.findMany({ where: { schoolId: ctx.schoolId, ...liveAllotmentWhere(today) }, select: { id: true, bed: true, room: { select: { number: true } }, student: { select: { user: { select: { name: true } } } } }, take: 500 }),
    db.hostelRoom.findMany({ where: { schoolId: ctx.schoolId }, orderBy: [{ hostelId: "asc" }, { number: "asc" }], select: { id: true, number: true, beds: true, hostel: { select: { name: true } } } }),
  ]);
  const write = ctx.role !== "PRINCIPAL";
  const back = "/hostel/squad";
  const was = write && sp.fix ? rounds.items.find((r) => r.id === sp.fix && r.version) : undefined;
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.squadTitle")} description={t("collegeOffice.squadIntro")} />
      <Flash ok={sp.ok} error={sp.error} />
      <YearChips years={years} current={ht.academicYear} base={back} t={t} />
      <HostelTiles ht={ht} t={t} locale={locale} />
      <Card>
        <CardHeader icon={<ShieldCheckIcon weight="duotone" className="size-5" />} title={t("collegeOffice.squadRoundsTitle")} description={years.length > 1 ? t("collegeOffice.squadRoundsEveryYear") : undefined} />
        <CardBody className="space-y-4">
          {rounds.items.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("collegeOffice.squadNone")}</p>
          ) : (
            <>
              {(rounds.total ?? 0) > rounds.items.length ? <p className="text-sm text-fg-muted">{t("duties.antiRagging.roundsAll", { shown: rounds.items.length, total: rounds.total ?? 0 })}</p> : null}
              {ctx.role === "ADMIN" || ctx.role === "PRINCIPAL" ? null : <p className="text-sm text-fg-muted">{t("duties.antiRagging.noteReaders")}</p>}
              <RoundTable rounds={rounds.items} fix={write ? back : null} t={t} when={moment} />
            </>
          )}
          {write ? (
            <>
              {was ? <h2 className="text-sm font-medium">{t("duties.antiRagging.correctTitle")}</h2> : null}
              <RoundForm places={places} me="" was={was} back={back} zone={safeTimeZone(school?.timezone)} save={squadRoundAction} remove={removeSquadRoundAction} t={t} />
            </>
          ) : null}
        </CardBody>
      </Card>
      {write && boarders.length > 0 ? (
        <Card>
          <CardHeader title={t("collegeOffice.roomChangeTitle")} />
          <CardBody>
            <ActionForm action={roomChangeAction} className="grid gap-3 sm:grid-cols-4">
              <Hidden fields={{ back }} />
              <SelectField name="allotmentId" required label={t("collegeOffice.boarder")}>
                {boarders.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.student.user.name} · {b.room.number}/{b.bed}
                  </option>
                ))}
              </SelectField>
              <SelectField name="roomId" required label={t("collegeOffice.room")}>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {/* The number first: a narrow box cuts the end of the line off. */}
                    {r.number} · {r.hostel.name}
                  </option>
                ))}
              </SelectField>
              <TextField name="bed" type="number" min={1} max={100} required label={t("collegeOffice.bed")} />
              <BedConfirm about={["allotmentId", "roomId", "bed"]} />
              <div className="flex items-end">
                <Button type="submit" variant="secondary">{t("collegeOffice.move")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
