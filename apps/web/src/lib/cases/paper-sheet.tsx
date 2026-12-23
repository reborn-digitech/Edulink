import "server-only";
import path from "node:path";
import React from "react";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

/**
 * THE SHEET THE PAPERS OF THE CASE DESK ARE DRAWN ON (24 Dec 2026): a letter from the college, black on white, in Mukta from the
 * bundled files so that Devanagari draws. It is made when somebody asks for it and no copy is kept. Its caller has asked
 * who is reading and has written the opening down.
 */
const FONT_DIR = path.join(process.cwd(), "src", "lib", "pdf-fonts");
let registered = false;
function ensureFonts() {
  if (registered) return;
  Font.register({ family: "Mukta", fonts: [{ src: path.join(FONT_DIR, "Mukta-Regular.ttf") }, { src: path.join(FONT_DIR, "Mukta-Bold.ttf"), fontWeight: 700 }] });
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}

export type Sheet = {
  /** The file's own title, which a viewer shows and keeps: a reference or a year, and never what kind of case or whom. */
  fileTitle: string;
  college: string;
  address: string;
  title: string;
  /** Reference, date and whom it goes to. */
  facts: [string, string][];
  sections: { heading?: string; rows?: [string, string][]; paragraphs?: string[]; table?: { head: string[]; rows: string[][] } }[];
  sign: string[];
  footer: string;
  pageOf: (page: number, pages: number) => string;
};

const INK = "#1b1f2a";
const MUTED = "#5b6472";
const LINE = "#d6dce6";

const s = StyleSheet.create({
  // No line height here: the layout library multiplies the page's by its letter size once more on every page, so a footer that
  // inherits it is not drawn, and past some twelve pages no PDF is made at all (iqac-pdf.tsx). It stands on each part.
  page: { paddingTop: 44, paddingBottom: 58, paddingHorizontal: 56, fontFamily: ["Mukta", "Helvetica"] as unknown as string, fontSize: 10.5, color: INK },
  college: { fontSize: 15, fontWeight: 700, lineHeight: 1.3, textAlign: "center" },
  address: { fontSize: 8.5, color: MUTED, lineHeight: 1.35, textAlign: "center" },
  title: { fontSize: 14, fontWeight: 700, lineHeight: 1.35, textAlign: "center", marginTop: 14, marginBottom: 12 },
  part: { fontSize: 10.5, lineHeight: 1.45 },
  heading: { fontSize: 11, fontWeight: 700, lineHeight: 1.4, marginTop: 12, marginBottom: 3 },
  row: { flexDirection: "row", paddingVertical: 2 },
  k: { width: "38%", color: MUTED, paddingRight: 8 },
  v: { width: "62%" },
  para: { marginTop: 5 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE, paddingVertical: 3 },
  th: { flex: 1, color: MUTED, fontSize: 9, paddingRight: 6 },
  td: { flex: 1, paddingRight: 6 },
  wide: { flex: 2.4 },
  sign: { marginTop: 40, alignSelf: "flex-end", width: 230, borderTopWidth: 0.75, borderTopColor: INK, paddingTop: 4, fontSize: 9.5, lineHeight: 1.4 },
  footer: { position: "absolute", left: 56, right: 56, bottom: 24, fontSize: 7.5, color: MUTED, textAlign: "center" },
});

const Row = ({ k, v }: { k: string; v: string }) => (
  <View style={s.row}>
    <Text style={s.k}>{k}</Text>
    <Text style={s.v}>{v}</Text>
  </View>
);

export async function drawSheet(d: Sheet): Promise<Buffer> {
  ensureFonts();
  return Buffer.from(
    await renderToBuffer(
      <Document title={d.fileTitle} creator="Shalaghar">
        <Page size="A4" style={s.page}>
          <Text style={s.college}>{d.college}</Text>
          {d.address ? <Text style={s.address}>{d.address}</Text> : null}
          <Text style={s.title}>{d.title}</Text>
          <View style={s.part}>
            {d.facts.map(([k, v]) => (
              <Row key={k} k={k} v={v} />
            ))}
          </View>
          {d.sections.map((x, i) => (
            <View key={i} style={s.part}>
              {x.heading ? <Text style={s.heading} minPresenceAhead={40}>{x.heading}</Text> : null}
              {x.rows?.map(([k, v], j) => (
                <Row key={j} k={k} v={v} />
              ))}
              {x.table ? (
                <View>
                  <View style={s.tr}>
                    {x.table.head.map((h, j) => (
                      <Text key={j} style={j === 0 ? [s.th, s.wide] : s.th}>{h}</Text>
                    ))}
                  </View>
                  {x.table.rows.map((r, j) => (
                    <View key={j} style={s.tr} wrap={false}>
                      {r.map((c, k) => (
                        <Text key={k} style={k === 0 ? [s.td, s.wide] : s.td}>{c}</Text>
                      ))}
                    </View>
                  ))}
                </View>
              ) : null}
              {x.paragraphs?.map((p, j) => (
                <Text key={j} style={s.para}>{p}</Text>
              ))}
            </View>
          ))}
          {d.sign.length > 0 ? (
            <View style={s.sign} wrap={false}>
              {d.sign.map((line) => (
                <Text key={line}>{line}</Text>
              ))}
            </View>
          ) : null}
          <Text style={s.footer} fixed render={({ pageNumber, totalPages }) => `${d.footer} · ${d.pageOf(pageNumber, totalPages ?? pageNumber)}`} />
        </Page>
      </Document>,
    ),
  );
}
