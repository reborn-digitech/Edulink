import { useState } from "react";
import { View } from "react-native";
import { academicYearOf, type ActivityDetailView, type activitySchema } from "@edulink/contracts";
import { formatPaise, type TranslationKey } from "@edulink/i18n";
import type { z } from "zod";
import { Button, Row, Text } from "@/components";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Chips, formatDateKey } from "../staff/shared";
import { openWeb } from "../family/shared";

type RegisterActivity = z.infer<typeof activitySchema>;

export const yearWords = (year: number): string => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

/** The academic years there is something of; "" is every year, where the list gives that. */
export function YearChips({ years, year, all = false, onChange }: { years: number[]; year?: number; all?: boolean; onChange: (year: number | undefined) => void }) {
  const t = useT();
  if (years.length < 2) return null;
  return <Chips label={t("iqac.activityDetail.yearField")} value={year === undefined ? "" : String(year)} options={[...(all ? [{ value: "", label: t("iqac.activityDetail.allYears") }] : []), ...years.map((y) => ({ value: String(y), label: yearWords(y) }))]} onChange={(v) => onChange(v === "" ? undefined : Number(v))} />;
}

export function useActivityDays(): (a: { at: string; endsOn?: string | null }) => string {
  const t = useT();
  const { locale } = useLocale();
  const day = (key: string) => formatDateKey(key, locale, { day: "numeric", month: "short", year: "numeric" });
  return (a) => (a.endsOn && a.endsOn !== a.at ? t("iqac.activityDetail.datesLine", { from: day(a.at), to: day(a.endsOn) }) : day(a.at));
}

/** What was said of an activity, a line each; nothing where nothing was. */
export function useActivityLines(): (a: { detail?: ActivityDetailView; people?: { name: string; part: string | null }[] }) => string[] {
  const t = useT();
  const { locale } = useLocale();
  const tt = (key: string) => t(key as TranslationKey);
  return ({ detail: d = {}, people = [] }) =>
    (
      [
        ["iqac.activityDetail.peopleField", people.map((p) => (p.part ? `${p.name} (${tt(`iqac.activityDetail.part.${p.part}`)})` : p.name)).join(", ")],
        ["iqac.activityDetail.organiserField", d.organiser],
        ["iqac.activityDetail.heldField", d.held && tt(`iqac.activityDetail.held.${d.held}`)],
        ["iqac.activityDetail.placeField", d.place],
        ["iqac.activityDetail.partnerField", d.partner],
        ["iqac.activityDetail.sponsorField", d.sponsor],
        ["iqac.activityDetail.budgetField", d.budgetPaise === undefined ? "" : formatPaise(d.budgetPaise, locale)],
        ["iqac.activityDetail.menField", d.men],
        ["iqac.activityDetail.womenField", d.women],
        ["iqac.activityDetail.outcomeField", d.outcome],
        ["iqac.activityDetail.themesField", d.themes?.map((k) => tt(`iqac.activityDetail.theme.${k}`)).join(", ")],
        ["iqac.activityDetail.goalsField", d.goals?.map((g) => `${g}. ${tt(`iqac.activityDetail.goal.${g}`)}`).join(", ")],
      ] as const
    )
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([label, v]) => `${t(label)}: ${v}`);
}

/** Why an activity is closed, and what opens it. The server's words for how the report stands may grow. */
export function closedWords(t: ReturnType<typeof useT>, a: { closedBy?: string | null; closedAs?: string | null }): string | null {
  if (a.closedBy !== "YEARLY_REPORT" && a.closedBy !== "SELF_STUDY") return null;
  const now = a.closedAs === "PRINCIPAL" || a.closedAs === "SIGNED" || a.closedAs === "FILED" ? t(`iqac.activityDetail.closedNow.${a.closedAs}`) : null;
  return [t(`iqac.activityDetail.closed.${a.closedBy}`), now].filter(Boolean).join(" ");
}

/** One activity of the register: pressed, it says the rest, and opens its document and its form on the web, in its own year, as the list of all years holds the newest alone. */
export function ActivityRow({ a, canEdit, back }: { a: RegisterActivity; canEdit: boolean; back: string }) {
  const t = useT();
  const th = useTheme();
  const [open, setOpen] = useState(false);
  const days = useActivityDays();
  const lines = useActivityLines()(a);
  // The unit's own, with its students' hours, is corrected on the unit's desk.
  const editable = canEdit && !a.closedBy && !((a.kind === "NSS" || a.kind === "NCC") && typeof a.hours === "number");
  const closed = canEdit ? closedWords(t, a) : null;
  const caption = [t(`iqac.activityKind.${a.kind}` as TranslationKey), t("iqac.activityLine", { date: days(a), n: a.participants }), a.mark ? t(`iqac.mark.${a.mark}` as TranslationKey) : null, a.kind === "VALUE_ADDED_COURSE" && a.hours ? t(a.hours === 1 ? "iqac.courseHoursOne" : "iqac.courseHours", { n: a.hours }) : null].filter(Boolean).join(" · ");
  if (!lines.length && !editable && !closed && !a.fileId) return <Row title={a.title} caption={caption} />;
  return (
    <View>
      <Row title={a.title} caption={caption} onPress={() => setOpen((o) => !o)} />
      {open ? (
        <View style={{ gap: th.space[2], paddingBottom: th.space[3] }}>
          {lines.map((l) => (
            <Text key={l} variant="sm">
              {l}
            </Text>
          ))}
          {closed ? (
            <Text variant="sm" tone="muted">
              {closed}
            </Text>
          ) : null}
          {a.fileId ? <Button label={t("iqac.activityDetail.openFile")} variant="secondary" onPress={() => openWeb(`/api/files/${encodeURIComponent(a.fileId!)}`)} /> : null}
          {editable ? <Button label={t("iqac.activityDetail.onWeb")} variant="secondary" onPress={() => openWeb(`${back}?year=${academicYearOf(a.at)}&activity=${encodeURIComponent(a.id)}`)} /> : null}
        </View>
      ) : null}
    </View>
  );
}
