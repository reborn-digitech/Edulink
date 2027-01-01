import "server-only";
import path from "node:path";
import React from "react";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatPaise, type Locale } from "@edulink/i18n";
import type { LibraryRegisterRow } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { copyStateWords, SOURCE_KEY } from "./library-words";

/**
 * The accession register on paper: A4 on its side, a line to a copy in the order of the numbers, its head on every
 * page. A copy lost, withdrawn or missing says so in its last column, with the day.
 */
const FONT_DIR = path.join(process.cwd(), "src", "lib", "pdf-fonts");
let registered = false;
function ensureFonts() {
  if (registered) return;
  Font.register({ family: "Mukta", fonts: [{ src: path.join(FONT_DIR, "Mukta-Regular.ttf") }, { src: path.join(FONT_DIR, "Mukta-Bold.ttf"), fontWeight: 700 }] });
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}

const MUTED = "#5b6472";
const LINE = "#c7ced9";
const s = StyleSheet.create({
  page: { paddingTop: 28, paddingBottom: 34, paddingHorizontal: 28, fontFamily: ["Mukta", "Helvetica"] as unknown as string, fontSize: 8, color: "#1b1f2a" },
  title: { fontSize: 13, fontWeight: 700 },
  sub: { color: MUTED, marginBottom: 8 },
  head: { flexDirection: "row", backgroundColor: "#f1f4f8", paddingVertical: 3, paddingHorizontal: 3, fontWeight: 700 },
  row: { flexDirection: "row", borderBottomWidth: 0.4, borderBottomColor: LINE, paddingVertical: 2, paddingHorizontal: 3 },
  footer: { position: "absolute", left: 28, right: 28, bottom: 14, fontSize: 7, color: MUTED, textAlign: "center" },
});
/** A word longer than a column (a number of a bill, a code) is parted by the letters, as the library breaks a line at a space alone. */
const fit = (text: string, most: number) => text.replace(new RegExp(`\\S{${most}}(?=\\S)`, "g"), "$& ");

export async function renderRegisterPdf(input: { schoolName: string; t: Translate; locale: Locale; rows: readonly LibraryRegisterRow[]; day: (key: string | null) => string; today: string; from: number; total: number; part: number; parts: number }): Promise<Buffer> {
  ensureFonts();
  const { t, day } = input;
  const columns: { head: string; flex: number; right?: true; cell: (r: LibraryRegisterRow) => string }[] = [
    { head: t("library.colAccession"), flex: 1.2, cell: (r) => fit(r.accession, 14) },
    { head: t("library.colReceivedOn"), flex: 1.1, cell: (r) => day(r.receivedOn) || "—" },
    { head: t("library.colAuthor"), flex: 1.8, cell: (r) => r.author || "—" },
    { head: t("library.colTitle"), flex: 3.6, cell: (r) => [r.title, r.edition].filter(Boolean).join(", ") },
    { head: t("library.colPublisherYear"), flex: 1.7, cell: (r) => [r.publisher, r.year].filter(Boolean).join(", ") || "—" },
    { head: t("library.colSourceSupplier"), flex: 1.8, cell: (r) => [r.source ? t(SOURCE_KEY[r.source]) : "", r.supplier ?? ""].filter(Boolean).join(": ") || "—" },
    { head: t("library.fieldBill"), flex: 1.1, cell: (r) => fit(r.billRef ?? "—", 14) },
    { head: t("library.colPrice"), flex: 1.1, right: true, cell: (r) => (r.pricePaise === null ? "—" : formatPaise(r.pricePaise, input.locale, { always: true })) },
    { head: t("library.colRemark"), flex: 2, cell: (r) => (r.status === "WITHDRAWN" ? [`${copyStateWords(t, r)}${r.withdrawnOn ? ` ${day(r.withdrawnOn)}` : ""}`, r.withdrawnReason ?? ""].filter(Boolean).join(": ") : r.missingSince ? `${t("library.copyMissing")} ${day(r.missingSince)}${r.status === "LOST" ? `, ${copyStateWords(t, r)}` : ""}` : r.status === "LOST" ? copyStateWords(t, r) : "") },
  ];
  const style = (c: (typeof columns)[number]) => ({ flex: c.flex, paddingRight: 5, ...(c.right ? { textAlign: "right" as const } : {}) });
  const doc = (
    <Document title={t("library.registerTitle")} author={input.schoolName} creator="Shalaghar">
      <Page size="A4" orientation="landscape" style={s.page}>
        <Text style={s.title}>{`${input.schoolName}: ${t("library.registerTitle")}`}</Text>
        <Text style={s.sub}>
          {[t("library.registerPrinted", { date: day(input.today) }), input.rows.length ? t("library.registerPart", { from: input.from, to: input.from + input.rows.length - 1, total: input.total }) : t("library.registerNone")].join(" ")}
        </Text>
        <View style={s.head} fixed>
          {columns.map((c) => <Text key={c.head} style={style(c)}>{c.head}</Text>)}
        </View>
        {input.rows.map((r) => (
          <View key={r.id} style={s.row} wrap={false}>
            {columns.map((c) => <Text key={c.head} style={style(c)}>{c.cell(r)}</Text>)}
          </View>
        ))}
        <Text style={s.footer} fixed render={({ pageNumber, totalPages }) => `${t("library.registerTitle")} · ${pageNumber}/${totalPages}`} />
      </Page>
    </Document>
  );
  return Buffer.from(await renderToBuffer(doc));
}
