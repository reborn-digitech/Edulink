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
import { safeTimeZone, todayKey } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CheckboxField, SelectField, TextField } from "@/components/ui/field";
import { DateTimeField } from "@/components/ui/date-time-field";
import { ModuleOff } from "@/components/module-off";
import { Flash, Hidden, NotCollege, Table } from "@/components/college-office/parts";
import { HostelTiles, YearChips } from "@/components/college-office/year-tables";
import { BedConfirm } from "@/components/hostel/bed-confirm";
import { roomChangeAction, squadRoundAction } from "../../accounts/actions";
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
export default async function HostelSquadPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; year?: string }> }) {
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
  const [rounds, ht, hostels, boarders, rooms] = await Promise.all([
    listSquadRounds(ctx),
    hostelTable(ctx.schoolId, years.find((y) => y === sp.year)),
    db.hostel.findMany({ where: { schoolId: ctx.schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.hostelAllotment.findMany({ where: { schoolId: ctx.schoolId, ...liveAllotmentWhere(today) }, select: { id: true, bed: true, room: { select: { number: true } }, student: { select: { user: { select: { name: true } } } } }, take: 500 }),
    db.hostelRoom.findMany({ where: { schoolId: ctx.schoolId }, orderBy: [{ hostelId: "asc" }, { number: "asc" }], select: { id: true, number: true, beds: true, hostel: { select: { name: true } } } }),
  ]);
  const write = ctx.role !== "PRINCIPAL";
  const back = "/hostel/squad";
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
            <Table head={[t("collegeOffice.colWhen"), t("collegeOffice.colHostel"), t("collegeOffice.colMembers"), t("collegeOffice.note")]} testId="squad-rounds">
              {rounds.items.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3">{moment(r.at)}</td>
                  <td className="py-2 pr-3">{r.hostelName}</td>
                  <td className="py-2 pr-3">{r.members}</td>
                  <td className="py-2 pr-3">
                    {r.flagged ? <Badge tone="danger">{t("collegeOffice.flagged")}</Badge> : null} {r.note}
                  </td>
                </tr>
              ))}
            </Table>
          )}
          {write ? (
            <ActionForm action={squadRoundAction} className="grid gap-3 sm:grid-cols-2">
              <Hidden fields={{ back }} />
              <SelectField name="hostelId" required label={t("collegeOffice.colHostel")}>
                {hostels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </SelectField>
              <DateTimeField name="at" required label={t("collegeOffice.colWhen")} defaultTime="" />
              <TextField name="members" required minLength={3} label={t("collegeOffice.colMembers")} />
              <TextField name="note" label={t("collegeOffice.note")} />
              <CheckboxField name="flagged" label={t("collegeOffice.flagRound")} />
              <div className="sm:col-span-2">
                <Button type="submit">{t("collegeOffice.logRound")}</Button>
              </div>
            </ActionForm>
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
