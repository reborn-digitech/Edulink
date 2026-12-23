import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { nbaProgrammeLineSchema, nbaReportSchema } from "@edulink/contracts";
import { z } from "zod";
import { Card, Failed, Loading, Row, Text } from "@/components";
import type { TranslationKey } from "@edulink/i18n";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

type T = (key: TranslationKey, values?: Record<string, string | number>) => string;
/** Of the councils' two answers, only what this card shows. */
const coursesSchema = z.object({ nbaProgrammes: z.array(nbaProgrammeLineSchema).optional() });
const reportSchema = z.object({ missing: z.array(z.object({ text: z.string() })).optional(), report: nbaReportSchema.pick({ year: true, format: true, totals: true, criteria: true }) });
/** The report's whole marks, in every format. */
const FULL_MARKS = 1000;

/** Marks and, always beside them, how many items are open: alone they would read as a result. */
const totalWords = (t: T, x: { all: number; max: number; openItems: number }) => `${t("nbaReport.page.total", { all: x.all, max: x.max })} ${x.openItems === 0 ? t("nbaReport.page.openNone") : x.openItems === 1 ? t("nbaReport.page.openItemsOne") : t("nbaReport.page.openItems", { count: x.openItems })}`;
export const paperTotal = (figures: Record<string, number>, t: T): string | null => (figures.totalMarks === undefined || figures.openItems === undefined ? null : totalWords(t, { all: figures.totalMarks, max: FULL_MARKS, openItems: figures.openItems }));

/**
 * The engineering reports as the web's pages show them today (24 Dec 2026), read from the same doors: a course is pressed
 * and its marks, what is open in them and what is missing are drawn. Nothing is filled in here, and nothing is drawn
 * where the college has no such report.
 */
export function NbaReportsCard() {
  const t = useT();
  const th = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const council = useQuery({ queryKey: ["iqac", "council"], queryFn: async () => coursesSchema.parse(unwrap(await api().get("/api/v1/iqac/council"))) });
  const report = useQuery({ queryKey: ["iqac", "nba-report", chosen], enabled: chosen !== null, queryFn: async () => reportSchema.parse(unwrap(await api().get(`/api/v1/iqac/council/nba?programmeId=${chosen}`))) });
  const courses = council.data?.nbaProgrammes ?? [];
  if (!courses.length) return null;
  const r = report.data?.report;
  return (
    <Card title={t("nbaReport.page.phoneTitle")} testID="nba-reports">
      <Text variant="sm" tone="muted">{t("nbaReport.page.phoneBody")}</Text>
      {courses.map((c) => (
        <View key={c.id} style={{ gap: th.space[2] }}>
          <Row title={`${c.code} · ${c.name}`} caption={c.none ?? undefined} onPress={c.none === null ? () => setChosen(chosen === c.id ? null : c.id) : undefined} />
          {chosen !== c.id ? null : report.isError ? (
            <Failed message={report.error.message} onRetry={() => void report.refetch()} />
          ) : !r ? (
            <Loading />
          ) : (
            <>
              <Text>{`${r.year}-${String((r.year + 1) % 100).padStart(2, "0")} · ${r.format ? totalWords(t, r.totals) : t("nbaReport.missAutonomy")}`}</Text>
              <Text variant="sm" tone="muted">{t("nbaReport.page.notResult")}</Text>
              {r.criteria.map((x) => (
                <Text key={x.code} variant="sm">{`${x.code}. ${x.text}: ${totalWords(t, { all: Math.round((x.worked + x.typed + x.judged) * 100) / 100, max: x.marks, openItems: x.openItems })}`}</Text>
              ))}
              {report.data?.missing?.length ? <Text variant="sm">{t("nbaReport.page.missingTitle")}</Text> : null}
              {report.data?.missing?.map((m) => (
                <Text key={m.text} variant="sm" tone="muted">{m.text}</Text>
              ))}
            </>
          )}
        </View>
      ))}
    </Card>
  );
}
