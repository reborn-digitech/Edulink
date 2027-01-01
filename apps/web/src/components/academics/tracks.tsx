import { StudentIcon } from "@phosphor-icons/react/ssr";
import type { GuidedStudent, Track } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { isoToDisplayDate } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

export const TRACK_KIND_KEY: Record<string, TranslationKey> = { MINOR: "academics.trackMINOR", HONOURS: "academics.trackHONOURS", HONOURS_RESEARCH: "academics.trackHONOURS_RESEARCH" };
const STATE = { ACTIVE: { key: "academics.trackACTIVE", tone: "info" }, FINISHED: { key: "academics.trackFINISHED", tone: "ok" }, LEFT: { key: "academics.trackLEFT", tone: "neutral" } } as const;

/** "Minor in Data Science", the name as the certificate prints it. */
export const trackTitle = (t: Translate, x: { kind: string; name: string }) => t("academics.trackTitle", { kind: t(TRACK_KIND_KEY[x.kind] ?? "academics.trackMINOR"), name: x.name });
export const TrackBadge = ({ t, status }: { t: Translate; status: string }) => {
  const s = STATE[status as keyof typeof STATE] ?? STATE.ACTIVE;
  return <Badge tone={s.tone}>{t(s.key)}</Badge>;
};
/** From which semester, the credits passed of those asked, the guide, and the day it was finished. */
export const trackLine = (t: Translate, x: Track) => [t("academics.trackFrom", { semester: x.fromSemester }), t("academics.trackEarned", { earned: x.earnedTenths / 10, asked: x.creditsTenths / 10 }), x.guideName ? t("academics.trackGuide", { name: x.guideName }) : null, x.finishedOn ? t("academics.trackFinishedOn", { date: isoToDisplayDate(x.finishedOn) }) : null].filter(Boolean).join(" · ");

/** A student's own minors, honours and research year. */
export function StudentTracks({ t, tracks }: { t: Translate; tracks: readonly Track[] }) {
  return (
    <ul className="divide-y divide-border text-sm">
      {tracks.map((x) => (
        <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="min-w-0">
            <span className="font-medium text-fg">{trackTitle(t, x)}</span>
            <span className="block text-fg-muted">{trackLine(t, x)}</span>
          </span>
          <TrackBadge t={t} status={x.status} />
        </li>
      ))}
    </ul>
  );
}

/** A guide's own students of honours with research, on /faculty/supervision; nothing where there is none. */
export function GuidedStudentsCard({ t, students }: { t: Translate; students: readonly GuidedStudent[] }) {
  if (students.length === 0) return null;
  return (
    <Card>
      <CardHeader icon={<StudentIcon weight="duotone" className="size-5" />} title={t("academics.guidedTitle", { count: students.length })} description={t("academics.guidedBody")} />
      <CardBody>
        <ul className="divide-y divide-border text-sm">
          {students.map((x) => (
            <li key={x.trackId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="font-medium text-fg">{x.studentName}</span>
                <span className="block text-fg-muted">
                  {[x.studentCode, x.programmeCode, x.name, t("academics.guidedSince", { date: isoToDisplayDate(x.registeredOn) }), x.semester === null ? null : t("academics.guidedSemester", { semester: x.semester }), x.finishedOn ? t("academics.trackFinishedOn", { date: isoToDisplayDate(x.finishedOn) }) : null, x.left ? t("academics.trackStudentLeft") : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <TrackBadge t={t} status={x.status} />
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
