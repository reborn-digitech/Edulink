import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { examMarksEntryResultSchema, examMarksSheetSchema, type ExamMarksSheet, type ExamSessionView } from "@edulink/contracts";
import { Button, Card, Failed, Field, Loading, Row, ShowMore, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { OfflineDecisionNote } from "@/screens/shared/desk";
import { marks } from "./words";

type SheetRow = ExamMarksSheet["rows"][number];

/**
 * A session's marks on the exam cell's phone (24 December 2026), the web's marks tab: each course with how many marks
 * stand, and the open course's sheet with a box for each examination part. Each mark is typed by two people and stands
 * when they agree; one carried from an earlier session shows that session and has no box. Drawn only for a session with
 * a course that has a table of its own. The university's file, corrections and grace stay on the web.
 */
export function MarksCard({ session, onDone, onError }: { session: ExamSessionView; onDone: (text: string) => void; onError: (text: string) => void }) {
  const t = useT();
  const th = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const query = useQuery({ queryKey: ["exam-cell", "marks", session.id, open], enabled: open !== null, queryFn: async () => examMarksSheetSchema.parse(unwrap(await api().get(`/api/v1/exam-cell/sessions/${session.id}/marks?courseId=${open}`))) });
  const sheet = open === null ? undefined : query.data;
  const boxes = (sheet?.rows ?? []).flatMap((r) => (sheet!.parts ?? [null]).map((p) => ({ studentMembershipId: r.studentMembershipId, partKey: p?.key, raw: (typed[boxOf(open!, r, p?.key)] ?? "").trim().toUpperCase() }))).filter((b) => b.raw !== "");
  const save = useMutation({
    mutationFn: async () => examMarksEntryResultSchema.parse(unwrap(await api().post(`/api/v1/exam-cell/sessions/${session.id}/marks`, { courseId: open, entries: boxes.map(({ raw, partKey, studentMembershipId }) => ({ studentMembershipId, ...(partKey ? { partKey } : {}), marks: raw === "AB" ? null : Number(raw), absent: raw === "AB" })) }))),
    onSuccess: (r) => {
      setTyped((had) => Object.fromEntries(Object.entries(had).filter(([k]) => !k.startsWith(`${open}|`))));
      onDone(t("examCell.marksEntered", { matched: r.matched, mismatched: r.mismatched, pending: r.pending }));
    },
    onError: (e: Error) => onError(e.message),
  });
  return (
    <Card title={t("examCell.marksStatus")}>
      {session.marks.map((m) => (
        <Row
          key={m.courseId}
          title={m.code}
          caption={m.parts === 0 ? t("examCell.marksFromCollege") : m.expected === 0 ? t("examCell.noMarksYet") : t(m.parts === undefined ? "examCell.marksCounts" : "examCell.marksCountsParts", { matched: m.matched, expected: m.expected, mismatched: m.mismatched })}
          onPress={m.parts === 0 ? undefined : () => setOpen(open === m.courseId ? null : m.courseId)}
        />
      ))}
      {open !== null && query.isPending ? <Loading /> : null}
      {open !== null && query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {sheet ? (
        <>
          <Text bold>{`${sheet.code} ${sheet.name}`}</Text>
          <ShowMore key={sheet.courseId} items={sheet.rows}>
            {(page) =>
              page.map((r) => (
                <View key={r.studentMembershipId} style={{ gap: th.space[2], paddingVertical: th.space[2], borderTopWidth: 1, borderColor: th.border }}>
                  <Row title={r.name} caption={[r.ticket ?? r.code, r.hall ? (!r.hall.present ? t("examCell.sheetHallAbsent") : r.hall.answerBook ? t("examCell.sheetHallBook", { book: r.hall.answerBook }) : t("examCell.sheetHallNoBook")) : null].filter(Boolean).join(" · ") || undefined} />
                  {(sheet.parts ?? [null]).map((p) => {
                    const m = p ? r.parts?.find((x) => x.key === p.key) : { ...r, milli: r.externalMilli, carried: null };
                    if (!m) return null;
                    const name = p ? t("examCell.partOutOf", { part: p.name, max: marks(p.maxMilli) }) : t("examCell.partOutOf", { part: t("examCell.colExternal"), max: marks(sheet.externalMaxMilli) });
                    const figure = (e: { milli: number | null; absent: boolean }) => (e.absent ? t("examCell.absentShort") : marks(e.milli));
                    const grace = m.graceMilli > 0 ? ` +${marks(m.graceMilli)}` : "";
                    const stands = m.carried
                      ? t("examCell.partCarried", { marks: marks(m.carried.milli), session: m.carried.sessionName }) + grace
                      : m.matched
                        ? figure(m) + grace
                        : [t(m.entry1 && m.entry2 ? "examCell.mismatch" : "examCell.waitingEntry"), ...[m.entry1, m.entry2].flatMap((e) => (e ? [`${figure(e)} (${e.by})`] : []))].join(" · ");
                    const box = boxOf(sheet.courseId, r, p?.key);
                    return (
                      <View key={box} style={{ gap: th.space[1] }}>
                        <Text variant="sm" tone={m.carried ? "muted" : undefined}>{`${name}: ${stands}`}</Text>
                        {(sheet.canEnter || r.open) && !m.carried ? <Field label={p ? t("examCell.yourEntryForPart", { name: r.name, part: p.name }) : t("examCell.yourEntryFor", { name: r.name })} placeholder={t("examCell.entryPlaceholder")} value={typed[box] ?? ""} onChangeText={(v) => setTyped((had) => ({ ...had, [box]: v }))} autoCapitalize="characters" maxLength={8} /> : null}
                      </View>
                    );
                  })}
                </View>
              ))
            }
          </ShowMore>
          {sheet.canEnter || sheet.rows.some((r) => r.open) ? (
            <>
              <Button label={t("examCell.saveEntry")} disabled={boxes.length === 0 || save.isPending} busy={save.isPending} onPress={() => save.mutate()} />
              <OfflineDecisionNote />
            </>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

const boxOf = (courseId: string, r: SheetRow, partKey: string | undefined) => `${courseId}|${r.studentMembershipId}|${partKey ?? ""}`;
