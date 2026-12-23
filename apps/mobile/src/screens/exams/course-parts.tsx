import { useState } from "react";
import { View } from "react-native";
import type { CourseResultView } from "@edulink/contracts";
import { Button, Text } from "@/components";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { marks as said } from "./words";

type Judged = { name: string; milli: number | null; maxMilli: number; graceMilli?: number; minPercent: number | null; met: boolean | null; absent?: boolean; carriedFrom?: { sessionName: string } | null };
const needs = (x: Judged) => (x.maxMilli * (x.minPercent ?? 0)) / 100;
const reached = (x: Judged) => x.minPercent !== null && x.milli !== null && x.milli + (x.graceMilli ?? 0) >= needs(x);

/**
 * A course by its parts, in the words of the web's components/exam-cell/course-parts.tsx: what was missed with its pass
 * mark, and every part behind a button. Of a cancelled paper only that it was. Nothing for a course without its own table.
 */
export function CourseParts({ course }: { course: Pick<CourseResultView, "code" | "parts" | "heads" | "total" | "cancelled" | "totalMilli" | "maxMilli"> }) {
  const t = useT();
  const th = useTheme();
  const [open, setOpen] = useState(false);
  const { parts = [], heads = [], total } = course;
  if (course.cancelled)
    return (
      <Text variant="sm" tone="danger">
        {t("examCell.courseCancelled")}
      </Text>
    );
  if (parts.length === 0) return null;
  const line = (x: Judged) => {
    const needed = x.minPercent === null ? "" : said(needs(x));
    const has = { name: x.name, marks: said(x.milli === null ? null : x.milli + (x.graceMilli ?? 0)), of: said(x.maxMilli) };
    const text = x.absent ? (needed ? t("examCell.partAbsentNeeds", { name: x.name, needed }) : t("examCell.partAbsent", { name: x.name })) : x.met === null || (!x.met && reached(x)) ? t("examCell.partPlain", has) : x.met ? t("examCell.partPassed", has) : t("examCell.partNeeds", { ...has, needed });
    return [text, x.graceMilli ? t("examCell.partGrace", { marks: said(x.graceMilli) }) : null, x.carriedFrom ? t("examCell.resultPartCarried", { session: x.carriedFrom.sessionName }) : null].filter(Boolean).join(" · ");
  };
  const missed = [...heads.filter((h) => h.met === false && !reached(h)), ...parts.filter((p) => p.met === false || p.absent)].map(line);
  if (total && !total.met) missed.push(t("examCell.totalNeeds", { marks: said(course.totalMilli), of: said(course.maxMilli), needed: said((course.maxMilli * total.minPercent) / 100) }));
  const under = (head: string | null) => parts.filter((p) => p.head === head).map((p) => ({ key: p.key, text: line(p), inner: head !== null }));
  return (
    <View style={{ gap: th.space[1] }}>
      {[...new Set(missed)].map((x) => (
        <Text key={x} variant="sm" tone="danger">
          {x}
        </Text>
      ))}
      <Button variant="ghost" label={t("examCell.partsTitle")} accessibilityLabel={`${t("examCell.partsTitle")}: ${course.code}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} />
      {open
        ? [...heads.flatMap((h) => [{ key: `HEAD:${h.key}`, text: line(h), inner: false }, ...under(h.key)]), ...under(null)].map((x) => (
            <Text key={x.key} variant="sm" tone="muted" style={x.inner ? { marginStart: th.space[4] } : undefined}>
              {x.text}
            </Text>
          ))
        : null}
    </View>
  );
}
