import type { ReactNode } from "react";
import { AICTE_LIBRARY_MORE, AICTE_OTHER_AREAS, COUNCIL_NORM_SOURCES, ROOM_KINDS, type CollegeRooms, type RoomCount, type StreamCode } from "@edulink/contracts";
import { saveRoomFactsAction } from "@/app/(app)/admin/academics/actions";
import { ChangeLink } from "@/components/academics/entry-edit";
import { roomKindLabel } from "@/components/academics/parts";
import { LINK, NUM, TD, TH } from "@/components/module-flash";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CheckboxField, SelectField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { TableScroll } from "@/components/ui/table-scroll";
import { sessionLabel } from "@/lib/approvals";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/** The rooms page's parts (29 December 2026): the list with its form, and AICTE's count beside it. */
type Of = { t: Translate; streams: readonly StreamCode[] };
type Room = CollegeRooms["rooms"][number];
type Council = NonNullable<CollegeRooms["council"]>;

/** One form adds a room and changes one; a refusal keeps every box. */
export function RoomForm({ t, streams, departments, room }: Of & { departments: CollegeRooms["departments"]; room?: Room }) {
  return (
    <ActionForm action={saveRoomFactsAction} className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {room ? (
        <>
          <input type="hidden" name="id" value={room.id} />
          <input type="hidden" name="version" value={room.version} />
        </>
      ) : null}
      <TextField label={t("academics.fieldName")} name="name" required maxLength={60} defaultValue={room?.name} />
      <SelectField label={t("academics.fieldRoomKind")} name="kind" defaultValue={room?.kind ?? "CLASSROOM"}>
        {ROOM_KINDS.map((k) => <option key={k} value={k}>{roomKindLabel(k, t, streams)}</option>)}
      </SelectField>
      <TextField label={t("academics.fieldCapacity")} name="capacity" type="number" required min={1} max={2000} defaultValue={room?.capacity ?? 60} />
      <TextField label={t("collegeRooms.fieldArea")} name="areaSqm" type="number" min={0.01} max={20000} step={0.01} hint={t("collegeRooms.fieldAreaHint")} defaultValue={room?.areaSqm ?? undefined} />
      <TextField label={t("collegeRooms.fieldBuilding")} name="building" maxLength={80} defaultValue={room?.building ?? undefined} />
      <TextField label={t("collegeRooms.fieldFloor")} name="floor" maxLength={40} defaultValue={room?.floor ?? undefined} />
      <SelectField label={t("collegeRooms.fieldDepartment")} name="departmentId" defaultValue={room?.departmentId ?? ""}>
        <option value="">{t("collegeRooms.noDepartment")}</option>
        {departments.map((d) => <option key={d.id} value={d.id}>{`${d.code} ${d.name}`}</option>)}
      </SelectField>
      <SelectField label={t("collegeRooms.fieldProjector")} name="projector" defaultValue={room?.projector === true ? "yes" : room?.projector === false ? "no" : ""}>
        <option value="">{t("collegeRooms.notSaid")}</option>
        <option value="yes">{t("pupilRecord.yes")}</option>
        <option value="no">{t("pupilRecord.no")}</option>
      </SelectField>
      <FileField label={t("collegeRooms.fieldPhoto")} name="photo" accept="image/*" hint={room?.photoFileId ? t("collegeRooms.fieldPhotoAgain") : undefined} />
      {room?.photoFileId ? <CheckboxField name="dropPhoto" value="1" label={t("collegeRooms.dropPhoto")} /> : null}
      <div className="self-end">
        <Button type="submit">{t(room ? "common.save" : "academics.addRoom")}</Button>
      </div>
    </ActionForm>
  );
}

function Table({ label, heads, children }: { label: string; heads: { text: string; number?: boolean }[]; children: ReactNode }) {
  return (
    <TableScroll label={label}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            {heads.map((h) => <th key={h.text} scope="col" className={h.number ? `${TH} text-right` : TH}>{h.text}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </TableScroll>
  );
}

export function RoomList({ t, streams, rooms, departments, day, change }: Of & { rooms: Room[]; departments: CollegeRooms["departments"]; day: (key: string) => string; change: string | null }) {
  const muted = (text: string) => <span className="text-fg-muted">{text}</span>;
  return (
    <Table
      label={t("collegeRooms.listTitle")}
      heads={[{ text: t("collegeRooms.colRoom") }, { text: t("collegeRooms.colWhere") }, { text: t("collegeRooms.colArea"), number: true }, { text: t("collegeRooms.colSeats"), number: true }, { text: t("collegeRooms.colProjector") }, { text: t("collegeRooms.colPhoto") }]}
    >
      {rooms.map((r) => (
        <tr key={r.id}>
          <th scope="row" className={`${TD} text-left font-medium`}>
            {r.name}
            <span className="block text-xs font-normal text-fg-muted">{[roomKindLabel(r.kind, t, streams), departments.find((d) => d.id === r.departmentId)?.code].filter(Boolean).join(" · ")}</span>
            {change ? <ChangeLink t={t} href={`${change}${r.id}`} name={r.name} /> : null}
          </th>
          <td className={TD}>{[r.building, r.floor].filter(Boolean).join(", ") || muted(t("collegeRooms.notSaid"))}</td>
          <td className={NUM}>{r.areaSqm === null ? muted(t("collegeRooms.notMeasured")) : t("collegeRooms.sqm", { n: r.areaSqm })}</td>
          <td className={NUM}>{r.capacity}</td>
          <td className={TD}>{r.projector === null ? muted(t("collegeRooms.notSaid")) : t(r.projector ? "pupilRecord.yes" : "pupilRecord.no")}</td>
          <td className={TD}>
            {r.photoFileId ? (
              <a className={LINK} href={`/api/files/${r.photoFileId}`} target="_blank" rel="noreferrer" aria-label={t("collegeRooms.photoAlt", { name: r.name })}>
                {r.photoOn ? t("collegeRooms.photoOf", { date: day(r.photoOn) }) : t("collegeRooms.colPhoto")}
              </a>
            ) : (
              <span aria-hidden>–</span>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}

function Result({ t, c }: { t: Translate; c: RoomCount }) {
  if (!c.short && !c.toMeasure) return <>{t("collegeRooms.enough")}</>;
  return (
    <>
      {c.short ? <span className="block font-semibold text-danger">{t("collegeRooms.short", { n: c.short })}</span> : null}
      {c.toMeasure ? <span className="block text-warn">{t("collegeRooms.toMeasure", { n: c.toMeasure })}</span> : null}
    </>
  );
}
const counted = (t: Translate, first: TranslationKey) => [{ text: t(first) }, ...(["colAsked", "colThere", "colEnough", "colSmall", "colNotMeasured"] as const).map((k) => ({ text: t(`collegeRooms.${k}`), number: true })), { text: t("collegeRooms.colResult") }];
const Counts = ({ t, c }: { t: Translate; c: RoomCount }) => (
  <>
    {[c.asked, c.there, c.largeEnough, c.tooSmall, c.notMeasured].map((n, i) => <td key={i} className={NUM}>{n}</td>)}
    <td className={TD}><Result t={t} c={c} /></td>
  </>
);

export function CouncilRooms({ t, streams, session, council, picker }: Of & { session: number; council: Council; picker: ReactNode }) {
  const codes = (why: "NO_TABLE" | "NO_SEATS") => council.notCompared.filter((x) => x.why === why).map((x) => x.code).join(", ");
  const fields = council.kinds.flatMap((k) => k.lines.map((l) => l.code));
  return (
    <>
      <Card data-testid="council-rooms">
        <CardHeader title={t("collegeRooms.councilTitle", { session: sessionLabel(session) })} description={t("collegeRooms.councilBody", { seats: council.intake })} />
        <CardBody className="space-y-5 text-sm">
          {picker}
          <p className="text-fg-muted">{t("collegeRooms.edition", { edition: COUNCIL_NORM_SOURCES.AICTE_HANDBOOK_ROOMS.title })}</p>
          {council.normsCover ? null : <p className="text-warn">{t("aicteSheet.editionOld", { session: sessionLabel(session) })}</p>}
          {codes("NO_TABLE") ? <p className="text-warn">{t("collegeRooms.notCompared", { courses: codes("NO_TABLE") })}</p> : null}
          {codes("NO_SEATS") ? <p className="text-warn">{t("collegeRooms.noSeats", { courses: codes("NO_SEATS") })}</p> : null}
          {council.beyondTable.map((b) => <p key={b.field} className="text-warn">{t("collegeRooms.beyondTable", { field: t(`collegeRooms.field.${b.field}` as TranslationKey), upTo: b.printedUpTo, seats: b.seats })}</p>)}
          {council.kinds.length ? (
            <>
              <section className="space-y-2">
                <h3 className="font-semibold">{t("collegeRooms.kindsTitle")}</h3>
                <Table label={t("collegeRooms.kindsTitle")} heads={counted(t, "collegeRooms.colKind")}>
                  {council.kinds.map((k) => (
                    <tr key={k.kind}>
                      <th scope="row" className={`${TD} text-left font-medium`}>
                        {roomKindLabel(k.kind, t, streams)}
                        {k.lines.map((l) => <span key={l.code} className="block text-xs font-normal text-fg-muted">{t("collegeRooms.line", { what: t(`collegeRooms.lineOf.${l.code}` as TranslationKey), n: l.rooms, area: l.areaSqm, page: l.page })}</span>)}
                      </th>
                      <Counts t={t} c={k} />
                    </tr>
                  ))}
                </Table>
              </section>
              <section className="space-y-2">
                <h3 className="font-semibold">{t("collegeRooms.areasTitle")}</h3>
                <Table label={t("collegeRooms.areasTitle")} heads={[{ text: t("collegeRooms.colKind") }, ...(["colAreaAsked", "colAreaThere", "colThere", "colNotMeasured"] as const).map((k) => ({ text: t(`collegeRooms.${k}`), number: true })), { text: t("collegeRooms.colResult") }]}>
                  {council.areas.map((a) => (
                    <tr key={a.kind}>
                      <th scope="row" className={`${TD} text-left font-medium`}>{roomKindLabel(a.kind, t, streams)}</th>
                      <td className={NUM}>{t("collegeRooms.sqm", { n: a.askedSqm })}</td>
                      <td className={NUM}>{a.measuredSqm > 0 ? t("collegeRooms.sqm", { n: a.measuredSqm }) : "–"}</td>
                      <td className={NUM}>{a.there}</td>
                      <td className={NUM}>{a.notMeasured}</td>
                      <td className={TD}>{a.shortSqm === null ? <span className="text-warn">{t("collegeRooms.areaUnknown")}</span> : a.shortSqm > 0 ? <span className="font-semibold text-danger">{t("collegeRooms.shortArea", { n: a.shortSqm })}</span> : t("collegeRooms.enough")}</td>
                    </tr>
                  ))}
                </Table>
              </section>
              <ul className="space-y-1 text-fg-muted">
                <li>{t("collegeRooms.projectors", { there: council.projectors.there, asked: council.projectors.asked })} {council.projectors.notSaid ? t("collegeRooms.projectorsNotSaid", { n: council.projectors.notSaid }) : null}</li>
                <li>{t("collegeRooms.libraryNote", { area: AICTE_LIBRARY_MORE.areaSqm, per: AICTE_LIBRARY_MORE.perSeats, beyond: AICTE_LIBRARY_MORE.beyondSeats })}</li>
                <li>{t("collegeRooms.areasNote", { seats: AICTE_OTHER_AREAS.printedUpToSeats })}</li>
                <li>{t("collegeRooms.noteKind")}</li>
                {fields.includes("WORKSHOP") ? <li>{t("collegeRooms.noteX")}</li> : null}
                <li>{t("collegeRooms.noteShared")}</li>
              </ul>
            </>
          ) : null}
        </CardBody>
      </Card>
      {council.departments.some((d) => d.asked > 0) ? (
        <Card data-testid="council-departments">
          <CardHeader title={t("collegeRooms.departmentsTitle")} description={t("collegeRooms.departmentsBody")} />
          <CardBody className="space-y-3 text-sm">
            <Table label={t("collegeRooms.departmentsTitle")} heads={counted(t, "collegeRooms.colDepartment")}>
              {council.departments.map((d) => (
                <tr key={d.departmentId}>
                  <th scope="row" className={`${TD} text-left font-medium`}>
                    {d.name}
                    {d.courses.map((c) => <span key={c.code} className="block text-xs font-normal text-fg-muted">{t(c.workshopSqm === null ? "collegeRooms.course" : "collegeRooms.courseWorkshop", { code: c.code, seats: c.seats, years: c.years, rooms: c.classRooms, labs: c.laboratories, area: c.workshopSqm ?? 0 })}</span>)}
                  </th>
                  <Counts t={t} c={d} />
                </tr>
              ))}
            </Table>
            {council.labsNoDepartment ? <p className="text-warn">{t("collegeRooms.labsNoDepartment", { n: council.labsNoDepartment })}</p> : null}
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
