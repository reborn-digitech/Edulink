import type { Metadata } from "next";
import { DoorIcon } from "@phosphor-icons/react/ssr";
import { collegeRoomsQuerySchema } from "@edulink/contracts";
import { EditBox, RemoveEntry } from "@/components/academics/entry-edit";
import { OfficeTop } from "@/components/academics/parts";
import { CouncilRooms, RoomForm, RoomList } from "@/components/academics/rooms";
import { ModuleOff } from "@/components/module-off";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { sessionLabel } from "@/lib/approvals";
import { formatDateKey } from "@/lib/dates";
import { getT } from "@/lib/i18n/server";
import { collegeRooms } from "@/lib/room-norms";
import { academicsGate, one, type SearchParams } from "../shared";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("collegeRooms.title") };
}

const PAGE = "/admin/academics/rooms";

/** Every room with its measured area, and what AICTE asks of the college's approved seats beside what there is (29 December 2026). The office writes; the principal and the quality desk read. */
export default async function RoomsPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, locale, on, college, streams } = await academicsGate("IQAC");
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const query = collegeRoomsQuerySchema.safeParse({ session: one(params.session) || undefined });
  const v = await collegeRooms(ctx, query.success ? query.data : {});
  // The other year is kept while a room is changed.
  const kept = v.session === v.sessions[0] ? "" : `session=${v.session}`;
  const back = kept ? `${PAGE}?${kept}` : PAGE;
  const chosen = v.canWrite ? v.rooms.find((r) => r.id === one(params.edit)) : undefined;
  const picker = (
    <DataToolbar
      label={t("collegeRooms.sessionField")}
      facets={[{ key: "session", label: t("collegeRooms.sessionField"), as: "select", value: kept ? String(v.session) : "", options: v.sessions.map((y, i) => ({ value: i === 0 ? "" : String(y), label: sessionLabel(y) })) }]}
      labels={{ clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") }}
    />
  );
  return (
    <div className="space-y-6">
      {ctx.role === "IQAC" ? <PageHeader title={t("collegeRooms.title")} description={t("collegeRooms.intro")} back={{ href: "/admin/approvals/aicte", label: t("aicteSheet.title") }} /> : <OfficeTop t={t} current="rooms" params={params} description={t("collegeRooms.intro")} />}
      {v.council ? <CouncilRooms t={t} streams={streams} session={v.session} council={v.council} picker={picker} /> : <p className="text-sm text-fg-muted">{t("collegeRooms.councilNone")}</p>}
      <Card data-testid="room-list">
        <CardHeader icon={<DoorIcon weight="duotone" className="size-5" />} title={t("collegeRooms.listTitle")} description={t("collegeRooms.listBody")} />
        <CardBody className="space-y-5">
          {v.rooms.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("collegeRooms.none")} description={t(v.canWrite ? "collegeRooms.noneYours" : "collegeRooms.noneBody")} />
          ) : (
            <RoomList t={t} streams={streams} rooms={v.rooms} departments={v.departments} day={(key) => formatDateKey(key, { dateStyle: "medium" }, locale)} change={v.canWrite ? `${PAGE}?${kept ? `${kept}&` : ""}edit=` : null} />
          )}
          {chosen ? (
            <EditBox t={t} name={chosen.name} back={back}>
              <RoomForm key={chosen.version} t={t} streams={streams} departments={v.departments} room={chosen} />
              <RemoveEntry t={t} kind="ROOM" id={chosen.id} name={chosen.name} back={back} />
            </EditBox>
          ) : null}
          {v.canWrite && !chosen ? (
            <section className="space-y-3" aria-labelledby="add-room">
              <h3 id="add-room" className="font-semibold">{t("collegeRooms.addTitle")}</h3>
              <RoomForm t={t} streams={streams} departments={v.departments} />
            </section>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
